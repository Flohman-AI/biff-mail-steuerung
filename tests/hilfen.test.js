import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base64ZuText, ergebnisText, laeufeNachId, laufArtText, laufStatusText, markdownBloecke,
  naechsterGeplanterLauf, textZuBase64, zeilenDiff,
} from "../hilfen.js";
import { aufLaufWarten } from "../aktionen.js";

test("Base64 hin und zurück mit Umlauten und Gedankenstrich", () => {
  const text = "Ein Thread – ein Thema: Zahnärztin, Größe, 37,90 €\n";
  assert.equal(base64ZuText(textZuBase64(text)), text);
  // GitHub liefert Base64 mit Zeilenumbrüchen
  const mitUmbruch = textZuBase64(text).replace(/(.{20})/g, "$1\n");
  assert.equal(base64ZuText(mitUmbruch), text);
});

test("große Texte sprengen den Stack nicht", () => {
  const text = "ä".repeat(200000);
  assert.equal(base64ZuText(textZuBase64(text)), text);
});

test("Laufstatus und Art", () => {
  assert.equal(laufStatusText({ status: "completed", conclusion: "success" }), "erfolgreich");
  assert.equal(laufStatusText({ status: "completed", conclusion: "failure" }), "fehlgeschlagen");
  assert.equal(laufStatusText({ status: "in_progress" }), "läuft");
  assert.equal(laufStatusText({ status: "queued" }), "wartet");
  assert.equal(laufArtText("schedule"), "Zeitplan");
});

test("Ergebnisse nach run_id", () => {
  const karte = laeufeNachId({ laeufe: [{ run_id: "7", verarbeitet: 2, entwuerfe: 3, fehler: 1, neue_fakten: 0 }] });
  assert.equal(ergebnisText(karte.get("7")), "2 Mails · 3 Entwürfe · 1 Fehler");
  assert.equal(ergebnisText(karte.get("8")), "");
  assert.equal(laeufeNachId(null).size, 0);
});

test("nächster geplanter Lauf im Zeitfenster", () => {
  const plan = { minutenTakt: 20, stundeVonUtc: 5, stundeBisUtc: 21 };
  assert.equal(naechsterGeplanterLauf(new Date("2026-11-26T10:05:30Z"), plan).toISOString(), "2026-11-26T10:20:00.000Z");
  assert.equal(naechsterGeplanterLauf(new Date("2026-11-26T21:45:00Z"), plan).toISOString(), "2026-11-27T05:00:00.000Z");
  assert.equal(naechsterGeplanterLauf(new Date("2026-11-26T02:00:00Z"), plan).toISOString(), "2026-11-26T05:00:00.000Z");
});

test("Zeilen-Diff", () => {
  const diff = zeilenDiff("a\nb\nc", "a\nB\nc\nd");
  assert.deepEqual(diff.map((d) => `${d.art}:${d.zeile}`), ["gleich:a", "weg:b", "neu:B", "gleich:c", "neu:d"]);
});

test("Markdown-Bausteine", () => {
  const bloecke = markdownBloecke("# Fakten\n\n## Feste Regeln\n- Ein Thread\n- _(Platzhalter: x)_\nText");
  assert.deepEqual(bloecke, [
    { typ: "titel", text: "Fakten" },
    { typ: "abschnitt", text: "Feste Regeln" },
    { typ: "punkt", text: "Ein Thread" },
    { typ: "punkt", text: "(Platzhalter: x)" },
    { typ: "text", text: "Text" },
  ]);
});

test("aufLaufWarten findet den neuen Lauf und wartet bis fertig", async () => {
  const start = new Date("2026-11-26T10:00:00Z");
  const antworten = [
    { workflow_runs: [{ id: 1, created_at: "2026-11-26T09:00:00Z", status: "completed" }] }, // alter Lauf
    { workflow_runs: [{ id: 2, created_at: "2026-11-26T10:00:03Z", status: "queued" }] },
    { workflow_runs: [{ id: 2, created_at: "2026-11-26T10:00:03Z", status: "completed", conclusion: "success" }] },
  ];
  const api = { repoPfad: (p) => p, anfrage: async () => antworten.shift() };
  const gesehen = [];
  const lauf = await aufLaufWarten(api, "agent.yml", start, {
    warteFn: async () => {}, beiStatus: (l) => gesehen.push(l && l.id),
  });
  assert.equal(lauf.id, 2);
  assert.deepEqual(gesehen, [null, 2, 2]);
});

import { neueVersionVerfuegbar, versionAnzeige } from "../hilfen.js";

test("Version: Platzhalter ergibt dev, echte Version bleibt", () => {
  assert.equal(versionAnzeige("__VERSION__"), "dev");
  assert.equal(versionAnzeige(""), "dev");
  assert.equal(versionAnzeige(undefined), "dev");
  assert.equal(versionAnzeige("a1b2c3d"), "a1b2c3d");
});

test("Neue Version: nur bei echter, abweichender Version", () => {
  assert.equal(neueVersionVerfuegbar("a1b2c3d", "a1b2c3d"), false);
  assert.equal(neueVersionVerfuegbar("a1b2c3d", "e4f5a6b"), true);
  assert.equal(neueVersionVerfuegbar("a1b2c3d", ""), false);
  assert.equal(neueVersionVerfuegbar("__VERSION__", "e4f5a6b"), false); // lokal nie
});

import { workflowHinweis, workflowSeitenLink } from "../hilfen.js";
import { workflowPruefen, workflowStarten } from "../aktionen.js";
// Gleiche URL wie in den Modulen (mit ?v=…), sonst gäbe es zwei Klassen und instanceof schlüge fehl.
import { ApiFehler } from "../api.js?v=__VERSION__";

test("Workflow-Hinweis nur bei nicht aktivem Zustand", () => {
  assert.equal(workflowHinweis("active"), "");
  assert.equal(workflowHinweis(null), "");
  assert.match(workflowHinweis("disabled_manually"), /ausgeschaltet/);
  assert.match(workflowHinweis("disabled_inactivity", "Entwürfe"), /Entwürfe.*Inaktivität/);
  assert.match(workflowHinweis("disabled_fork"), /deaktiviert/);
  assert.equal(
    workflowSeitenLink("Flohman-AI", "biff-mail-agent", "agent.yml"),
    "https://github.com/Flohman-AI/biff-mail-agent/actions/workflows/agent.yml",
  );
});

test("Start eines ausgeschalteten Workflows (422) liefert verständliche Meldung", async () => {
  const api = {
    repoPfad: (rest) => `/repos/x/y${rest}`,
    anfrage: async () => { throw new ApiFehler("GitHub hat die Anfrage abgelehnt (ungültige Angaben).", 422); },
  };
  await assert.rejects(() => workflowStarten(api, "agent.yml"), /ausgeschaltet|lässt sich gerade nicht starten/);
  const api500 = { repoPfad: (r) => r, anfrage: async () => { throw new ApiFehler("GitHub ist gerade nicht erreichbar.", 502); } };
  await assert.rejects(() => workflowStarten(api500, "agent.yml"), /nicht erreichbar/); // andere Fehler bleiben
});

// Minimales DOM-Ersatzobjekt für workflowPruefen (nur textContent/replaceChildren/hidden).
function fakeZiel() {
  return { hidden: true, inhalt: [], replaceChildren(...k) { this.inhalt = k; } };
}

test("workflowPruefen: aktiv blockiert nicht, ausgeschaltet zeigt Hinweis", async () => {
  globalThis.document ??= { createElement: () => ({ setAttribute() {}, append() {} }) };
  const aktiv = { repoPfad: (r) => r, anfrage: async () => ({ state: "active" }) };
  const z1 = fakeZiel();
  assert.deepEqual(await workflowPruefen(aktiv, "agent.yml", "Agent", z1), { kannStarten: true, zustand: "active" });
  assert.equal(z1.hidden, true);
  const aus = { repoPfad: (r) => r, anfrage: async () => ({ state: "disabled_manually" }) };
  const z2 = fakeZiel();
  assert.deepEqual(await workflowPruefen(aus, "agent.yml", "Agent", z2), { kannStarten: false, zustand: "disabled_manually" });
  assert.equal(z2.hidden, false);
  assert.match(z2.inhalt[0], /ausgeschaltet/);
  // Fehler beim Abfragen blockiert nicht
  const kaputt = { repoPfad: (r) => r, anfrage: async () => { throw new Error("x"); } };
  assert.equal((await workflowPruefen(kaputt, "agent.yml", "Agent", fakeZiel())).kannStarten, true);
});

import {
  aufgabenParsen, aufgabenSortieren, aufgabenText, mailAnzeige, kommentarBereinigen, fristDeutsch, fristEinlesen, fristStatus,
} from "../hilfen.js";

const AUFGABEN = `# Offene Themen

## Vorschläge
- [ ] Zusage zum Ausflug

## Offen
- [ ] Beleg nachreichen (Frist: 2026-12-10)
- [ ] Arzttermin klären
- [ ] Rechnung prüfen (Frist: 2026-12-01)

## Erledigt
- [x] Spange nachstellen (erledigt: 2026-11-20)
`;

test("Aufgaben: Parsen mit Fristen und Erledigt-Datum", () => {
  const d = aufgabenParsen(AUFGABEN);
  assert.deepEqual(d.vorschlaege, [{ text: "Zusage zum Ausflug", frist: "", erledigt: "" }]);
  assert.equal(d.offen.length, 3);
  assert.deepEqual(d.offen[0], { text: "Beleg nachreichen", frist: "2026-12-10", erledigt: "" });
  assert.deepEqual(d.erledigt[0], { text: "Spange nachstellen", frist: "", erledigt: "2026-11-20" });
  assert.deepEqual(aufgabenParsen(""), { vorschlaege: [], offen: [], erledigt: [] });
  assert.deepEqual(aufgabenParsen(undefined).offen, []);
});

test("Aufgaben: Text hin und zurück bleibt gleich (Erledigt bleibt erhalten)", () => {
  const d = aufgabenParsen(AUFGABEN);
  const text = aufgabenText(d);
  assert.deepEqual(aufgabenParsen(text), d);
  assert.ok(text.startsWith("# Offene Themen"));
  assert.ok(text.includes("- [x] Spange nachstellen (erledigt: 2026-11-20)"));
  // Leere Datei ergibt alle drei Abschnitte
  const leer = aufgabenText({ vorschlaege: [], offen: [], erledigt: [] });
  for (const titel of ["## Vorschläge", "## Offen", "## Erledigt"]) assert.ok(leer.includes(titel));
});

test("Aufgaben: Sortierung nach Frist, dann ohne Frist in Dateireihenfolge", () => {
  const sortiert = aufgabenSortieren(aufgabenParsen(AUFGABEN).offen).map((e) => e.text);
  assert.deepEqual(sortiert, ["Rechnung prüfen", "Beleg nachreichen", "Arzttermin klären"]);
});

test("Aufgaben: Fristen einlesen und bewerten", () => {
  assert.equal(fristEinlesen("01.12.2026"), "2026-12-01");
  assert.equal(fristEinlesen("2026-12-01"), "2026-12-01");
  assert.equal(fristEinlesen("  "), "");
  assert.equal(fristEinlesen("31.02.2026"), null);
  assert.equal(fristEinlesen("morgen"), null);
  assert.equal(fristDeutsch("2026-12-01"), "01.12.2026");
  const heute = new Date(2026, 11, 1);
  assert.equal(fristStatus("2026-11-30", heute), "faellig");
  assert.equal(fristStatus("2026-12-01", heute), "heute");
  assert.equal(fristStatus("2026-12-03", heute), "bald");
  assert.equal(fristStatus("2026-12-20", heute), "");
  assert.equal(fristStatus("", heute), "");
});

test("Aufgaben: Mail-Verweis wird gelesen und beim Speichern erhalten", () => {
  const roh = `# Offene Themen

## Vorschläge
- [ ] Zusage bis 01.12.2026 {Mail: <orig@example.net>, Datum: 2026-11-20}

## Offen
- [ ] Beleg (Frist: 2026-12-10) {Mail: <b@example.net>}
- [ ] Ohne Verweis

## Erledigt
- [x] Alt (erledigt: 2026-11-01) {Mail: <c@example.net>, Datum: 2026-10-30}
`;
  const d = aufgabenParsen(roh);
  assert.deepEqual(d.vorschlaege[0], {
    text: "Zusage bis 01.12.2026", frist: "", erledigt: "", mailId: "<orig@example.net>", mailDatum: "2026-11-20",
  });
  assert.equal(d.offen[0].frist, "2026-12-10");
  assert.equal(d.offen[0].mailId, "<b@example.net>");
  assert.equal(d.offen[1].mailId, undefined);
  assert.equal(d.erledigt[0].erledigt, "2026-11-01");
  const text = aufgabenText(d);
  assert.ok(text.includes("- [ ] Zusage bis 01.12.2026 {Mail: <orig@example.net>, Datum: 2026-11-20}"));
  assert.ok(text.includes("- [ ] Beleg (Frist: 2026-12-10) {Mail: <b@example.net>}"));
  assert.ok(text.includes("- [x] Alt (erledigt: 2026-11-01) {Mail: <c@example.net>, Datum: 2026-10-30}"));
  assert.deepEqual(aufgabenParsen(text), d);
});

test("Aufgaben: ungültige Mail-ID wird nicht geschrieben", () => {
  const text = aufgabenText({ vorschlaege: [], offen: [{ text: "X", frist: "", erledigt: "", mailId: "<a b>" }], erledigt: [] });
  assert.ok(text.includes("- [ ] X\n"));
  assert.ok(!text.includes("Mail:"));
});

test("Mail anzeigen: Ergebnis prüfen", () => {
  const id = "<orig@example.net>";
  assert.equal(mailAnzeige(null, id).art, "fehlt");
  assert.equal(mailAnzeige({ id: "<andere@x>", gefunden: true }, id).art, "fehlt");
  assert.equal(mailAnzeige({ id, gefunden: false }, id).art, "nicht-gefunden");
  const m = mailAnzeige({ id, gefunden: true, datum: "2026-11-20T08:00:00", rolle: "Gegenseite", betreff: "B", text: "T" }, id);
  assert.deepEqual(m, { art: "mail", kopf: "20.11.2026 · von: Gegenseite", betreff: "B", text: "T" });
});

test("Aufgaben: Kommentare werden gelesen, erhalten und bereinigt", () => {
  const roh = `# Offene Themen

## Offen
- [ ] Beleg (Frist: 2026-12-10) {Mail: <b@example.net>}
  - Kommentar (2026-11-30): Erster Hinweis
  - Kommentar (2026-12-01): Zweiter Hinweis mit (Frist: x) und {Klammern}
- [ ] Ohne Kommentar

## Erledigt
- [x] Alt (erledigt: 2026-11-01)
  - Kommentar (2026-10-30): Notiz
`;
  const d = aufgabenParsen(roh);
  assert.deepEqual(d.offen[0].kommentare, [
    { datum: "2026-11-30", text: "Erster Hinweis" },
    { datum: "2026-12-01", text: "Zweiter Hinweis mit (Frist: x) und {Klammern}" },
  ]);
  assert.equal(d.offen[0].frist, "2026-12-10");
  assert.equal(d.offen[0].mailId, "<b@example.net>");
  assert.equal(d.offen[1].kommentare, undefined);
  assert.equal(d.erledigt[0].kommentare[0].text, "Notiz");
  assert.deepEqual(aufgabenParsen(aufgabenText(d)), d);
  const text = aufgabenText(d);
  assert.ok(text.includes("- [ ] Beleg (Frist: 2026-12-10) {Mail: <b@example.net>}\n  - Kommentar (2026-11-30): Erster Hinweis\n"));

  d.offen[1].kommentare = [{ datum: "2026-12-02", text: "Zeile 1\n- [ ] eingeschmuggelt\n## Offen" }, { datum: "kaputt", text: "x" }];
  const text2 = aufgabenText(d);
  const zurueck = aufgabenParsen(text2);
  assert.equal(zurueck.offen.length, 2);
  assert.equal(zurueck.offen[1].kommentare.length, 1);
  assert.equal(zurueck.offen[1].kommentare[0].text, "Zeile 1 - [ ] eingeschmuggelt ## Offen");
});

test("Kommentar bereinigen: Leerraum, Länge", () => {
  assert.equal(kommentarBereinigen("  a \n b  "), "a b");
  assert.equal(kommentarBereinigen("x".repeat(2000)).length, 1000);
  assert.equal(kommentarBereinigen(null), "");
});

import { gedaechtnisEintraege, gedaechtnisSuche, hervorheben, suchbegriffe } from "../hilfen.js";

const FAKTEN_BEISPIEL = `# Fakten und Vereinbarungen

Kopftext ohne Abschnitt.

## Feste Regeln
- Ein Thread – ein Thema: Jedes Thema bekommt eine eigene E-Mail.

## Automatisch ergänzt
- 2026-11-24 [Frist] Zusage bis 01.12.2026 zum Klavierunterricht
- 2026-11-25 [Vereinbarung] Übergaben um **16 Uhr** an der Schule
`;

test("Suche: Begriffe mit Anführungszeichen und Akzenten", () => {
  assert.deepEqual(suchbegriffe(`Zahnspange "20 %"  Über`), ["zahnspange", "20 %", "uber"]);
  assert.deepEqual(suchbegriffe("   "), []);
});

test("Suche: Einträge, Kategorie, UND-Verknüpfung, Filter", () => {
  const e = [
    ...gedaechtnisEintraege("Fakten", FAKTEN_BEISPIEL),
    ...gedaechtnisEintraege("Offene Themen", "# Offene Themen\n\n## Offen\n- [ ] Zahnspange klären (Frist: 2026-12-03)\n  - Kommentar (2026-11-30): Plan kommt Freitag\n"),
  ];
  assert.equal(e.length, 4);
  assert.deepEqual(e[1], { quelle: "Fakten", abschnitt: "Automatisch ergänzt", text: "Zusage bis 01.12.2026 zum Klavierunterricht", datum: "2026-11-24", kategorie: "Frist" });
  assert.equal(e[2].text, "Übergaben um 16 Uhr an der Schule");
  assert.equal(gedaechtnisSuche(e, "klavier").length, 1);
  assert.equal(gedaechtnisSuche(e, "KLAVIER zusage").length, 1);
  assert.equal(gedaechtnisSuche(e, "klavier schule").length, 0);
  assert.equal(gedaechtnisSuche(e, "ubergaben").length, 1); // Akzente egal
  assert.equal(gedaechtnisSuche(e, "frist").length, 2); // Kategorie bzw. Text
  assert.equal(gedaechtnisSuche(e, "", { kategorie: "Frist" }).length, 1);
  assert.equal(gedaechtnisSuche(e, "plan", { quelle: "Offene Themen" }).length, 1);
  assert.equal(gedaechtnisSuche(e, "plan", { quelle: "Fakten" }).length, 0);
  assert.equal(gedaechtnisSuche(e, "").length, 4);
});

test("Hervorheben: Positionen im Original (auch mit Umlauten)", () => {
  const e = gedaechtnisEintraege("Fakten", FAKTEN_BEISPIEL);
  const [r] = gedaechtnisSuche(e, "uebergaben ubergaben");
  assert.equal(r, undefined);
  const [treffer] = gedaechtnisSuche(e, "ubergaben schule");
  const teile = hervorheben(treffer.eintrag.text, treffer.treffer);
  assert.deepEqual(teile.filter((t) => t.treffer).map((t) => t.text), ["Übergaben", "Schule"]);
  assert.equal(teile.map((t) => t.text).join(""), treffer.eintrag.text);
  assert.deepEqual(hervorheben("abc", []), [{ text: "abc", treffer: false }]);
});

import { tokenWarnung, tokenWarnungText } from "../aktionen.js";

test("Token-Warnung: Text und Bestätigung per Pop-up", async () => {
  const text = tokenWarnungText("Ein API-Aufruf.");
  assert.ok(text.includes("Claude API") && text.includes("Tokens") && text.includes("Ein API-Aufruf."));
  let gefragt = "";
  assert.equal(await tokenWarnung("x", async (t) => { gefragt = t; return false; }), false);
  assert.equal(gefragt, "x");
  assert.equal(await tokenWarnung("x", async () => true), true);
});

import { faktenArchivieren, faktenZeilen, faktenZurueckholen, tokenSchaetzung } from "../hilfen.js";

const FAKTEN_ARCHIV_TEST = `# Fakten

## Feste Regeln
- Regel eins

## Automatisch ergänzt
- 2026-11-26 [Termin] Klavier am Montag.
- 2026-11-26 [Betrag] 2 Euro Kuchen.

## Arztkontakte
- Zahnarzt: Termin
`;

test("faktenZeilen liest Abschnitt, Datum, Kategorie", () => {
  const z = faktenZeilen(FAKTEN_ARCHIV_TEST);
  assert.equal(z.length, 4);
  assert.deepEqual([z[1].abschnitt, z[1].datum, z[1].kategorie, z[1].text], ["Automatisch ergänzt", "2026-11-26", "Termin", "Klavier am Montag."]);
  assert.equal(z[0].zeile, "- Regel eins");
});

test("Archivieren verschiebt Zeile mit Marke, Zurückholen stellt sie wieder her", () => {
  const z = faktenZeilen(FAKTEN_ARCHIV_TEST);
  const r = faktenArchivieren(FAKTEN_ARCHIV_TEST, "", [z[1]], "2026-12-02");
  assert.equal(r.anzahl, 1);
  assert.ok(!r.fakten.includes("Klavier"));
  assert.ok(r.fakten.includes("2 Euro Kuchen") && r.fakten.includes("## Arztkontakte"));
  assert.ok(r.archiv.startsWith("# Archiv"));
  assert.ok(r.archiv.includes("## Automatisch ergänzt\n- 2026-11-26 [Termin] Klavier am Montag. {archiviert: 2026-12-02}"));
  const a = faktenZeilen(r.archiv);
  assert.equal(a[0].archiviertAm, "2026-12-02");
  assert.equal(a[0].zeile, z[1].zeile);
  const zurueck = faktenZurueckholen(r.fakten, r.archiv, [a[0]]);
  assert.equal(zurueck.anzahl, 1);
  assert.ok(zurueck.fakten.includes("- 2026-11-26 [Termin] Klavier am Montag.\n- 2026-11-26 [Betrag] 2 Euro Kuchen.") || zurueck.fakten.includes("Klavier am Montag.\n"));
  assert.ok(!zurueck.fakten.includes("archiviert"));
  assert.ok(!faktenZeilen(zurueck.archiv).length);
});

test("Archivieren: zweiter Eintrag aus anderem Abschnitt, geänderte Datei wird erkannt", () => {
  const z = faktenZeilen(FAKTEN_ARCHIV_TEST);
  const r1 = faktenArchivieren(FAKTEN_ARCHIV_TEST, "", [z[1]], "2026-12-02");
  const r2 = faktenArchivieren(r1.fakten, r1.archiv, [z[3]], "2026-12-03");
  assert.ok(r2.archiv.includes("## Arztkontakte\n- Zahnarzt: Termin {archiviert: 2026-12-03}"));
  assert.equal(r2.archiv.match(/## Automatisch ergänzt/g).length, 1);
  assert.throws(() => faktenArchivieren(FAKTEN_ARCHIV_TEST.replace("Klavier", "Geige"), "", [z[1]]), /neu laden/);
});

test("Zurückholen legt fehlenden Abschnitt wieder an; Tokenschätzung", () => {
  const archiv = "# Archiv\n\n## Alt\n- Etwas {archiviert: 2026-12-02}\n";
  const a = faktenZeilen(archiv);
  const r = faktenZurueckholen("# Fakten\n", archiv, [a[0]]);
  assert.ok(r.fakten.endsWith("## Alt\n- Etwas\n"));
  assert.equal(tokenSchaetzung("a".repeat(70)), 20);
});

import {
  cronAusYaml, cronBauen, cronInYaml, cronParsen, laeufeProMonat, stundenAusFenster, stundenFenster, stundenZuLokal, stundenZuUtc,
} from "../hilfen.js";

test("Cron lesen und bauen", () => {
  const p = cronParsen("*/20 5-21 * * *");
  assert.equal(p.takt, 20);
  assert.equal(p.stunden.length, 17);
  assert.equal(p.tage.length, 7);
  assert.equal(cronBauen(p), "*/20 5-21 * * *");
  assert.equal(cronBauen({ takt: 60, stunden: [22, 23, 0, 1], tage: [1, 2, 3, 4, 5] }), "0 0-1,22-23 * * 1-5");
  assert.equal(cronBauen({ takt: 15, stunden: [8], tage: [6, 0] }), "*/15 8 * * 0,6");
  assert.deepEqual(cronParsen("0 0-1,22-23 * * 1-5").stunden, [0, 1, 22, 23]);
  assert.equal(cronParsen("*/7 5-21 * * *"), null);
  assert.equal(cronParsen("*/20 5-21 1 * *"), null);
  assert.throws(() => cronBauen({ takt: 20, stunden: [], tage: [1] }), /Stunde/);
  assert.throws(() => cronBauen({ takt: 3, stunden: [1], tage: [1] }), /Takt/);
});

test("Cron in agent.yml ersetzen, Rest bleibt unverändert", () => {
  const yaml = 'on:\n  schedule:\n    - cron: "*/20 5-21 * * *"  # Kommentar\n  workflow_dispatch:\n';
  assert.equal(cronAusYaml(yaml), "*/20 5-21 * * *");
  assert.equal(cronInYaml(yaml, "*/10 6-20 * * 1-5"), 'on:\n  schedule:\n    - cron: "*/10 6-20 * * 1-5"  # Kommentar\n  workflow_dispatch:\n');
  assert.throws(() => cronInYaml(yaml + '    - cron: "0 1 * * *"\n', "*/5 * * * *"), /nicht genau/);
  assert.throws(() => cronInYaml(yaml, '*/5 * * * *"; rm'), /Ungültig/);
});

test("Lokale Stunden, Fenster, Monatsschätzung, nächster Lauf mit Wochentagen", () => {
  assert.deepEqual(stundenZuLokal([5, 6, 22], 1), [6, 7, 23]);
  assert.deepEqual(stundenZuUtc([6, 23], 1), [5, 22]);
  assert.deepEqual(stundenFenster([22, 23, 0, 1]), { von: 22, bis: 1 });
  assert.equal(stundenFenster([1, 5]), null);
  assert.deepEqual(stundenAusFenster(22, 1), [22, 23, 0, 1]);
  assert.equal(laeufeProMonat({ takt: 20, stunden: Array.from({ length: 17 }, (_, i) => i + 5), tage: [0, 1, 2, 3, 4, 5, 6] }), 1547);
  const plan = { minutenTakt: 60, stunden: [8], tage: [1] }; // montags 8 Uhr UTC
  assert.equal(naechsterGeplanterLauf(new Date("2026-12-03T10:00:00Z"), plan).toISOString(), "2026-12-07T08:00:00.000Z");
});

import { beefAnzeige } from "../hilfen.js";

test("Beef-Ergebnis nur für die gewünschte Mail", () => {
  assert.deepEqual(beefAnzeige({ id: "<a@x>", gefunden: true, text: "T" }, "<a@x>"), { art: "text", text: "T" });
  assert.equal(beefAnzeige({ id: "<b@x>", gefunden: true, text: "T" }, "<a@x>").art, "fehlt");
  assert.equal(beefAnzeige({ id: "<a@x>", gefunden: false }, "<a@x>").art, "nicht-gefunden");
  assert.equal(beefAnzeige(null, "<a@x>").art, "fehlt");
});

import { belegAnzeige, belegStichwort, belegZeit } from "../hilfen.js";

test("belegStichwort: bereinigt und prüft die Länge", () => {
  assert.equal(belegStichwort('  Zahn "spange" \n'), "Zahn spange");
  assert.equal(belegStichwort("a"), "");
  assert.equal(belegStichwort("x".repeat(61)), "");
});

test("belegZeit: deutsches Format, sonst leer", () => {
  assert.equal(belegZeit("2026-11-26T19:16"), "26.11.2026, 19:16");
  assert.equal(belegZeit("kaputt"), "");
});

test("belegAnzeige: Liste, leer, fehlt", () => {
  const daten = { schema: 1, stichwort: "Februar", treffer: [{ zeit: "2026-11-26T19:16", richtung: "Michael", ordner: "Gesendet", betreff: "B", auszug: "A" }, 5] };
  const e = belegAnzeige(daten, " Februar ");
  assert.equal(e.art, "liste");
  assert.deepEqual(e.treffer, [{ zeit: "26.11.2026, 19:16", richtung: "Michael", ordner: "Gesendet", betreff: "B", auszug: "A" }]);
  assert.equal(belegAnzeige({ ...daten, treffer: [] }, "Februar").art, "leer");
  assert.equal(belegAnzeige(daten, "Klavier").art, "fehlt");
  assert.equal(belegAnzeige(null, "Februar").art, "fehlt");
  assert.equal(belegAnzeige({ ...daten, schema: 2 }, "Februar").art, "fehlt");
});

import { dollarText, guthabenEinlesen, kostenEinheit, kostenRechnen } from "../hilfen.js";

test("kostenEinheit: Listenpreise je Million Tokens", () => {
  assert.equal(kostenEinheit({ eingabe: 1_000_000, ausgabe: 1_000_000, cache_schreiben: 1_000_000, cache_lesen: 1_000_000 }), 2 + 10 + 2.5 + 0.1);
  assert.equal(kostenEinheit(null), 0);
  assert.equal(kostenEinheit({ eingabe: -5, ausgabe: "x" }), 0);
});

test("kostenRechnen: Rest, Monat, je Lauftyp, Warnung", () => {
  const daten = {
    schema: 1, modell: "claude-sonnet-5-5", start: { datum: "2026-12-03", guthaben: 5 },
    tage: {
      "2026-11-30": { agent: { aufrufe: 1, eingabe: 1_000_000, cache_schreiben: 0, cache_lesen: 0, ausgabe: 0 } },
      "2026-12-03": { agent: { aufrufe: 2, eingabe: 0, cache_schreiben: 0, cache_lesen: 0, ausgabe: 100_000 }, beef: { aufrufe: 1, eingabe: 500_000, cache_schreiben: 0, cache_lesen: 0, ausgabe: 0 } },
    },
  };
  const r = kostenRechnen(daten, new Date(2026, 11, 15));
  assert.equal(r.art, "ok");
  assert.ok(Math.abs(r.verbraucht - 4) < 1e-9);
  assert.ok(Math.abs(r.monat - 2) < 1e-9);
  assert.ok(Math.abs(r.rest - 1) < 1e-9);
  assert.equal(r.warnung, true);
  assert.deepEqual(r.jeArt.map((a) => [a.art, a.aufrufe]), [["agent", 3], ["beef", 1]]);
  assert.equal(r.modellHinweis, "");
  assert.equal(kostenRechnen({ ...daten, modell: "claude-opus-5-5" }).modellHinweis, "claude-opus-5-5");
});

test("kostenRechnen: ohne Start, ohne Daten, Müll", () => {
  assert.equal(kostenRechnen(null).art, "fehlt");
  assert.equal(kostenRechnen({ schema: 2 }).art, "fehlt");
  const r = kostenRechnen({ schema: 1, start: null, tage: { kaputt: 5, "2026-12-03": null } });
  assert.equal(r.art, "kein-start");
  assert.equal(r.verbraucht, 0);
  assert.equal(kostenRechnen({ schema: 1, start: { datum: "x", guthaben: 5 }, tage: {} }).art, "kein-start");
});

test("dollarText und guthabenEinlesen", () => {
  assert.equal(dollarText(5.2234), "5,22 $");
  assert.equal(dollarText(0.0042), "0,004 $");
  assert.equal(dollarText(0), "0,00 $");
  assert.equal(guthabenEinlesen(" 5,22 "), 5.22);
  assert.equal(guthabenEinlesen("5.2"), 5.2);
  for (const schlecht of ["", "abc", "-1", "5,223", "1e3"]) assert.equal(guthabenEinlesen(schlecht), null);
});

import { readFileSync } from "node:fs";

test("Jede Aktion mit Token-Verbrauch fragt vorher im gleichen Pop-up nach", () => {
  const quelle = (datei) => readFileSync(new URL(`../${datei}`, import.meta.url), "utf8");
  // Datei → Aufruf, der Tokens verbraucht und deshalb nur nach tokenWarnung(...) laufen darf.
  const pflicht = {
    "bereich-agent.js": "WORKFLOWS.agent, { ohne_filter",
    "beef.js": 'aktion: "erstellen"',
    "bereich-entwuerfe.js": 'aktion("vorschlag"',
    "bereich-zeitplan.js": '"enable"',
  };
  for (const [datei, aufruf] of Object.entries(pflicht)) {
    const text = quelle(datei);
    assert.ok(text.includes(aufruf), `${datei}: ${aufruf} nicht gefunden`);
    assert.ok(text.indexOf("tokenWarnung(") !== -1 && text.indexOf("tokenWarnung(") < text.indexOf(aufruf), `${datei}: tokenWarnung muss vor dem Start kommen`);
  }
});

import { kontaktBereinigen, kontakteFiltern, kontakteParsen, kontakteSortieren, kontakteText, mailLink, telefonLink } from "../hilfen.js";

test("Kontakte: Text → Liste → Text bleibt stabil, mehrzeilige Punkte bleiben erhalten", () => {
  const liste = [
    { name: "Praxis Münz Weber", rolle: "Kinderarzt", telefon: "+49 6341 12345", email: "praxis@example.org", adresse: "Hauptstr. 1, 76829 Landau", notiz: "Herr Köller\nMo–Fr 8–12 Uhr" },
    { name: "Frau Schrick", rolle: "", telefon: "", email: "", adresse: "", notiz: "" },
  ];
  const text = kontakteText(liste);
  assert.ok(text.includes("## Praxis Münz Weber\n- Rolle: Kinderarzt\n- Telefon: +49 6341 12345"));
  assert.ok(text.includes("- Weitere Punkte: Herr Köller\n  Mo–Fr 8–12 Uhr"));
  assert.deepEqual(kontakteParsen(text), liste);
  assert.equal(kontakteText(kontakteParsen(text)), text);
  assert.equal(kontakteText([]).endsWith("keine Tokens.\n\n"), true);
});

test("Kontakte: Eingaben werden bereinigt, Einschleusen von Zeilen geht nicht", () => {
  const k = kontaktBereinigen({ name: "## Eve\n## Zweiter", telefon: "1\n- E-Mail: x", notiz: " a \r\n\n b ", rolle: "r".repeat(500) });
  assert.equal(k.name, "Eve ## Zweiter");
  assert.equal(k.telefon, "1 - E-Mail: x");
  assert.equal(k.notiz, "a\nb");
  assert.equal(k.rolle.length, 120);
  assert.equal(kontakteParsen(kontakteText([k])).length, 1);
  assert.deepEqual(kontakteParsen("irgendwas\n## A\n- Unbekannt: x\n- Telefon: 123"), [{ name: "A", rolle: "", telefon: "123", email: "", adresse: "", notiz: "" }]);
});

test("Kontakte: sortieren, filtern, Links", () => {
  const a = { name: "Zahnarzt", rolle: "", telefon: "", email: "", adresse: "Landau", notiz: "" };
  const b = { name: "Ärztin", rolle: "", telefon: "", email: "", adresse: "", notiz: "Montag" };
  assert.deepEqual(kontakteSortieren([a, b]).map((k) => k.name), ["Ärztin", "Zahnarzt"]);
  assert.deepEqual(kontakteFiltern([a, b], "landau").map((k) => k.name), ["Zahnarzt"]);
  assert.equal(kontakteFiltern([a, b], "  ").length, 2);
  assert.equal(telefonLink("+49 (6341) 123-45"), "tel:+49634112345");
  assert.equal(telefonLink("javascript:alert(1)"), "");
  assert.equal(telefonLink("12"), "");
  assert.equal(mailLink("a.b@example.org"), "mailto:a.b@example.org");
  assert.equal(mailLink("x@y.de?subject=1,z@a.de"), "");
  assert.equal(mailLink("kein mail"), "");
});
