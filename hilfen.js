// Reine Hilfsfunktionen ohne DOM und ohne Netzwerk (in Node testbar).

// Base64 (wie von der GitHub-Contents-API geliefert) → Text (UTF-8).
export function base64ZuText(b64) {
  const binaer = atob(String(b64 || "").replace(/\s/g, ""));
  const bytes = Uint8Array.from(binaer, (z) => z.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

// Text (UTF-8) → Base64, in Blöcken (große Dateien sprengen sonst den Stack).
export function textZuBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binaer = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binaer += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binaer);
}

export function zeitDeutsch(iso) {
  if (!iso) return "–";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "–";
  return d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

// Status eines Workflow-Laufs in Worte fassen.
export function laufStatusText(lauf) {
  if (!lauf) return "unbekannt";
  if (lauf.status !== "completed") return lauf.status === "queued" ? "wartet" : "läuft";
  return { success: "erfolgreich", failure: "fehlgeschlagen", cancelled: "abgebrochen", skipped: "übersprungen" }[
    lauf.conclusion
  ] || lauf.conclusion || "beendet";
}

export function laufArtText(ereignis) {
  return { schedule: "Zeitplan", workflow_dispatch: "von Hand", testlauf: "Testlauf" }[ereignis] || ereignis || "–";
}

// Ergebnis-Zahlen aus laeufe.json (steuerung-cache) nach run_id.
export function laeufeNachId(laeufeJson) {
  const karte = new Map();
  for (const eintrag of (laeufeJson && laeufeJson.laeufe) || []) {
    if (eintrag && eintrag.run_id) karte.set(String(eintrag.run_id), eintrag);
  }
  return karte;
}

export function ergebnisText(eintrag) {
  if (!eintrag) return "";
  const teile = [`${eintrag.verarbeitet ?? 0} Mails`, `${eintrag.entwuerfe ?? 0} Entwürfe`];
  if (eintrag.fehler) teile.push(`${eintrag.fehler} Fehler`);
  if (eintrag.neue_fakten) teile.push(`${eintrag.neue_fakten} neue Fakten`);
  return teile.join(" · ");
}

// Nächster geplanter Lauf (ungefähr; GitHub startet oft einige Minuten später).
// Plan: { minutenTakt, stundeVonUtc, stundeBisUtc } oder { minutenTakt, stunden: [UTC-Stunden], tage: [0–6, 0 = Sonntag] }.
export function naechsterGeplanterLauf(jetzt, plan) {
  const { minutenTakt } = plan;
  const stunden = plan.stunden || null;
  const tage = plan.tage || null;
  const t = new Date(jetzt.getTime());
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(Math.floor(t.getUTCMinutes() / minutenTakt) * minutenTakt + minutenTakt);
  const schritte = 8 * 24 * (60 / minutenTakt);
  for (let i = 0; i < schritte; i++) {
    const h = t.getUTCHours();
    const stundeOk = stunden ? stunden.includes(h) : h >= plan.stundeVonUtc && h <= plan.stundeBisUtc;
    if (stundeOk && (!tage || tage.includes(t.getUTCDay()))) return t;
    t.setUTCMinutes(t.getUTCMinutes() + minutenTakt);
  }
  return null;
}

// --- Zeitplan (cron in agent.yml) -------------------------------------------------------------

export const TAKTE = Object.freeze([5, 10, 15, 20, 30, 60]);
const CRON_ZEILE = /^(\s*-\s*cron:\s*)"([^"]*)"(.*)$/m;

function bereicheLesen(feld, max) {
  const menge = new Set();
  for (const teil of feld.split(",")) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(teil);
    if (!m) return null;
    const von = Number(m[1]);
    const bis = m[2] === undefined ? von : Number(m[2]);
    if (von > bis || bis > max) return null;
    for (let i = von; i <= bis; i++) menge.add(i);
  }
  return [...menge].sort((x, y) => x - y);
}

function bereicheSchreiben(zahlen) {
  const teile = [];
  for (let i = 0; i < zahlen.length;) {
    let j = i;
    while (j + 1 < zahlen.length && zahlen[j + 1] === zahlen[j] + 1) j++;
    teile.push(j > i ? `${zahlen[i]}-${zahlen[j]}` : String(zahlen[i]));
    i = j + 1;
  }
  return teile.join(",");
}

// „*/20 5-21 * * *“ → { takt, stunden, tage } oder null, wenn der Ausdruck nicht in dieses Schema passt.
export function cronParsen(text) {
  const felder = String(text || "").trim().split(/\s+/);
  if (felder.length !== 5 || felder[2] !== "*" || felder[3] !== "*") return null;
  let takt;
  if (felder[0] === "0") takt = 60;
  else {
    const m = /^\*\/(\d+)$/.exec(felder[0]);
    takt = m ? Number(m[1]) : 0;
  }
  if (!TAKTE.includes(takt)) return null;
  const stunden = felder[1] === "*" ? Array.from({ length: 24 }, (_, i) => i) : bereicheLesen(felder[1], 23);
  let tage = felder[4] === "*" ? [0, 1, 2, 3, 4, 5, 6] : bereicheLesen(felder[4].replace(/7/g, "0"), 6);
  if (!stunden || !tage) return null;
  tage = [...new Set(tage)].sort((x, y) => x - y);
  return { takt, stunden, tage };
}

export function cronBauen({ takt, stunden, tage }) {
  if (!TAKTE.includes(takt)) throw new Error("Ungültiger Takt.");
  const s = [...new Set(stunden)].filter((x) => Number.isInteger(x) && x >= 0 && x <= 23).sort((x, y) => x - y);
  const t = [...new Set(tage)].filter((x) => Number.isInteger(x) && x >= 0 && x <= 6).sort((x, y) => x - y);
  if (!s.length) throw new Error("Mindestens eine Stunde wählen.");
  if (!t.length) throw new Error("Mindestens einen Wochentag wählen.");
  return `${takt === 60 ? "0" : `*/${takt}`} ${s.length === 24 ? "*" : bereicheSchreiben(s)} * * ${t.length === 7 ? "*" : bereicheSchreiben(t)}`;
}

export function cronAusYaml(yaml) {
  const m = CRON_ZEILE.exec(String(yaml || ""));
  return m ? m[2] : null;
}

// Ersetzt nur den Cron-Ausdruck; alles andere in der Datei bleibt unverändert.
export function cronInYaml(yaml, cron) {
  if (!/^[0-9*/,\- ]+$/.test(cron)) throw new Error("Ungültiger Cron-Ausdruck.");
  const treffer = String(yaml).match(new RegExp(CRON_ZEILE.source, "gm"));
  if (!treffer || treffer.length !== 1) throw new Error("In agent.yml wurde nicht genau ein Zeitplan gefunden.");
  return yaml.replace(CRON_ZEILE, (_, vor, __, nach) => `${vor}"${cron}"${nach}`);
}

// UTC-Stunden ↔ lokale Stunden (nur ganze Stunden Abstand; sonst unverändert).
export function stundenZuLokal(stundenUtc, versatz) {
  return stundenUtc.map((h) => (h + versatz + 24) % 24).sort((x, y) => x - y);
}
export function stundenZuUtc(stundenLokal, versatz) {
  return stundenLokal.map((h) => (h - versatz + 24) % 24).sort((x, y) => x - y);
}

// Aufeinanderfolgende Stunden (auch über Mitternacht) → { von, bis } oder null.
export function stundenFenster(stunden) {
  const s = [...new Set(stunden)].sort((x, y) => x - y);
  if (!s.length) return null;
  if (s.length === 24) return { von: 0, bis: 23 };
  for (const start of s) {
    let ok = true;
    for (let i = 0; i < s.length; i++) if (!s.includes((start + i) % 24)) { ok = false; break; }
    if (ok) return { von: start, bis: (start + s.length - 1) % 24 };
  }
  return null;
}

export function stundenAusFenster(von, bis) {
  const liste = [];
  for (let h = von; ; h = (h + 1) % 24) { liste.push(h); if (h === bis || liste.length === 24) break; }
  return liste;
}

// Grobe Schätzung: jeder Lauf kostet mindestens eine Actions-Minute.
export function laeufeProMonat({ takt, stunden, tage }) {
  return Math.round((60 / takt) * stunden.length * tage.length * (52 / 12));
}

// Zeilenweiser Vergleich (LCS) für „Änderungen anzeigen“: [{art: "gleich"|"neu"|"weg", zeile}].
export function zeilenDiff(alt, neu) {
  const a = String(alt).replace(/\r\n/g, "\n").split("\n");
  const b = String(neu).replace(/\r\n/g, "\n").split("\n");
  const n = a.length, m = b.length;
  const l = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      l[i][j] = a[i] === b[j] ? l[i + 1][j + 1] + 1 : Math.max(l[i + 1][j], l[i][j + 1]);
    }
  }
  const aus = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { aus.push({ art: "gleich", zeile: a[i] }); i++; j++; }
    else if (l[i + 1][j] >= l[i][j + 1]) { aus.push({ art: "weg", zeile: a[i] }); i++; }
    else { aus.push({ art: "neu", zeile: b[j] }); j++; }
  }
  while (i < n) aus.push({ art: "weg", zeile: a[i++] });
  while (j < m) aus.push({ art: "neu", zeile: b[j++] });
  return aus;
}

// Einfache Markdown-Darstellung als Bausteine (ohne HTML-Ausgabe): [{typ, text}].
export function markdownBloecke(text) {
  const bloecke = [];
  for (const roh of String(text || "").replace(/\r\n/g, "\n").split("\n")) {
    const zeile = roh.trimEnd();
    if (!zeile.trim()) continue;
    let m;
    if ((m = /^#\s+(.*)$/.exec(zeile))) bloecke.push({ typ: "titel", text: m[1] });
    else if ((m = /^#{2,}\s+(.*)$/.exec(zeile))) bloecke.push({ typ: "abschnitt", text: m[1] });
    else if ((m = /^\s*[-*]\s+(.*)$/.exec(zeile))) bloecke.push({ typ: "punkt", text: m[1].replace(/^_\((.*)\)_$/, "($1)") });
    else bloecke.push({ typ: "text", text: zeile });
  }
  return bloecke;
}

// --- Version (#36) -----------------------------------------------------------------------

// Zeigt die Version an; ein nicht ersetzter Platzhalter („__…__“) ergibt „dev“.
export function versionAnzeige(version) {
  const v = String(version || "").trim();
  return !v || /^__\w+__$/.test(v) ? "dev" : v;
}

// True, wenn auf GitHub Pages eine andere Version liegt als die geladene. Lokal („dev“) nie.
export function neueVersionVerfuegbar(aktuell, veroeffentlicht) {
  const a = versionAnzeige(aktuell);
  const v = String(veroeffentlicht || "").trim();
  return a !== "dev" && v !== "" && v !== a;
}

// --- Workflow-Zustand (#43) ------------------------------------------------------------

// Hinweistext, wenn ein Workflow nicht gestartet werden kann; leer, wenn er aktiv ist.
export function workflowHinweis(zustand, name = "Agent") {
  if (!zustand || zustand === "active") return "";
  if (zustand === "disabled_manually") return `Der Workflow „${name}“ ist ausgeschaltet.`;
  if (zustand === "disabled_inactivity") return `Der Workflow „${name}“ wurde wegen Inaktivität deaktiviert.`;
  return `Der Workflow „${name}“ ist deaktiviert.`;
}

// Link zur Workflow-Seite bei GitHub (dort lässt er sich wieder einschalten).
export function workflowSeitenLink(besitzer, repo, datei) {
  return `https://github.com/${encodeURIComponent(besitzer)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(datei)}`;
}

// --- Offene Themen (Checkliste, #42) ---------------------------------------------------------

export const AUFGABEN_KOPF =
  "# Offene Themen\n\n" +
  "Checkliste für die Steuerseite. Der Agent schlägt nur unter „Vorschläge“ etwas vor; " +
  "übernommen wird es erst auf der Steuerseite. Dieses Format bitte nicht von Hand umbauen:\n" +
  "`- [ ] Text (Frist: JJJJ-MM-TT)`, erledigt: `- [x] Text (erledigt: JJJJ-MM-TT)`.\n";

const ABSCHNITTE = { "vorschläge": "vorschlaege", offen: "offen", erledigt: "erledigt" };
const FRIST_ENDE = /\s*\(Frist:\s*(\d{4}-\d{2}-\d{2})\)\s*$/;
// Verweis auf die Quellmail (#47): {Mail: <Message-ID>, Datum: JJJJ-MM-TT} am Zeilenende.
const MAIL_ENDE = /\s*\{Mail:\s*(<[^<>{}\s"\\,]{1,200}>)(?:,\s*Datum:\s*(\d{4}-\d{2}-\d{2}))?\s*\}\s*$/;
// Kommentar zu einem Thema: eingerückte Folgezeile „  - Kommentar (JJJJ-MM-TT): Text“.
const KOMMENTAR_ZEILE = /^\s{2,}[-*]\s*Kommentar\s*\((\d{4}-\d{2}-\d{2})\):\s*(.*?)\s*$/;
export const KOMMENTAR_MAX = 1000;
const ERLEDIGT_ENDE = /\s*\(erledigt:\s*(\d{4}-\d{2}-\d{2})\)\s*$/;

// memory/aufgaben.md → { vorschlaege, offen, erledigt }, je [{ text, frist, erledigt }].
export function aufgabenParsen(text) {
  const daten = { vorschlaege: [], offen: [], erledigt: [] };
  let abschnitt = null;
  let letzter = null;
  for (const roh of String(text || "").replace(/\r\n/g, "\n").split("\n")) {
    const ueberschrift = /^##\s+(.*?)\s*$/.exec(roh);
    if (ueberschrift) {
      abschnitt = ABSCHNITTE[ueberschrift[1].toLowerCase()] || null;
      letzter = null;
      continue;
    }
    const kommentar = KOMMENTAR_ZEILE.exec(roh);
    if (kommentar) {
      if (letzter && kommentar[2]) (letzter.kommentare ||= []).push({ datum: kommentar[1], text: kommentar[2] });
      continue;
    }
    const zeile = /^\s*[-*]\s*\[([ xX])\]\s*(.*?)\s*$/.exec(roh);
    if (!zeile || !abschnitt) continue;
    let rest = zeile[2];
    let frist = "";
    let erledigt = "";
    let mail = null;
    const m = MAIL_ENDE.exec(rest);
    if (m) { mail = { mailId: m[1], mailDatum: m[2] || "" }; rest = rest.replace(MAIL_ENDE, ""); }
    const e = ERLEDIGT_ENDE.exec(rest);
    if (e) { erledigt = e[1]; rest = rest.replace(ERLEDIGT_ENDE, ""); }
    const f = FRIST_ENDE.exec(rest);
    if (f) { frist = f[1]; rest = rest.replace(FRIST_ENDE, ""); }
    letzter = null;
    if (rest.trim()) {
      letzter = { text: rest.trim(), frist, erledigt, ...(mail || {}) };
      daten[abschnitt].push(letzter);
    }
  }
  return daten;
}

function mailVerweis(eintrag) {
  if (!eintrag.mailId || !MAIL_ENDE.test(` {Mail: ${eintrag.mailId}}`)) return "";
  return ` {Mail: ${eintrag.mailId}${eintrag.mailDatum ? `, Datum: ${eintrag.mailDatum}` : ""}}`;
}

export function kommentarBereinigen(text) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, KOMMENTAR_MAX);
}

function aufgabenZeile(eintrag, erledigt) {
  const text = String(eintrag.text).replace(/\s+/g, " ").trim();
  const zeile = erledigt
    ? `- [x] ${text}${eintrag.erledigt ? ` (erledigt: ${eintrag.erledigt})` : ""}${mailVerweis(eintrag)}`
    : `- [ ] ${text}${eintrag.frist ? ` (Frist: ${eintrag.frist})` : ""}${mailVerweis(eintrag)}`;
  const kommentare = (eintrag.kommentare || [])
    .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k.datum) && kommentarBereinigen(k.text))
    .map((k) => `  - Kommentar (${k.datum}): ${kommentarBereinigen(k.text)}`);
  return [zeile, ...kommentare].join("\n");
}

// Inhalt von mail.json (Cache) → Anzeige. Prüft, dass es die angeforderte Mail ist.
export function mailAnzeige(daten, mailId) {
  if (!daten || typeof daten !== "object" || daten.id !== mailId) return { art: "fehlt" };
  if (!daten.gefunden) return { art: "nicht-gefunden" };
  const teile = [];
  if (daten.datum) teile.push(fristDeutsch(String(daten.datum).slice(0, 10)));
  if (daten.rolle) teile.push(`von: ${daten.rolle}`);
  return { art: "mail", kopf: teile.join(" · "), betreff: String(daten.betreff || ""), text: String(daten.text || "") };
}

// beef.json → { art: "text", text } | { art: "nicht-gefunden" } | { art: "fehlt" }. Nur für die gewünschte Mail.
export function beefAnzeige(daten, mailId) {
  if (!daten || typeof daten !== "object" || daten.id !== mailId) return { art: "fehlt" };
  if (!daten.gefunden) return { art: "nicht-gefunden" };
  return { art: "text", text: String(daten.text || "") };
}

export function aufgabenText(daten) {
  const teil = (titel, liste, erledigt) => [`## ${titel}`, ...liste.map((e) => aufgabenZeile(e, erledigt)), ""];
  return [
    AUFGABEN_KOPF,
    ...teil("Vorschläge", daten.vorschlaege, false),
    ...teil("Offen", daten.offen, false),
    ...teil("Erledigt", daten.erledigt, true),
  ].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// Offene Einträge: mit Frist zuerst (früheste oben), danach ohne Frist; sonst Reihenfolge der Datei.
export function aufgabenSortieren(liste) {
  return liste
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      if (a.e.frist && b.e.frist && a.e.frist !== b.e.frist) return a.e.frist < b.e.frist ? -1 : 1;
      if (!!a.e.frist !== !!b.e.frist) return a.e.frist ? -1 : 1;
      return a.i - b.i;
    })
    .map(({ e }) => e);
}

export function datumIso(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function gueltigesDatum(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00`);
  return !Number.isNaN(d.getTime()) && datumIso(d) === text;
}

export function fristDeutsch(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

// Eingabe „01.12.2026“ oder „2026-12-01“ → ISO; leer → ""; ungültig → null.
export function fristEinlesen(eingabe) {
  const t = String(eingabe || "").trim();
  if (!t) return "";
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  const iso = de ? `${de[3]}-${de[2].padStart(2, "0")}-${de[1].padStart(2, "0")}` : t;
  return gueltigesDatum(iso) ? iso : null;
}

// „faellig“ (überfällig), „heute“, „bald“ (innerhalb von 3 Tagen) oder "".
export function fristStatus(frist, heute = new Date()) {
  if (!gueltigesDatum(frist || "")) return "";
  const h = datumIso(heute);
  if (frist < h) return "faellig";
  if (frist === h) return "heute";
  const grenze = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() + 3);
  return frist <= datumIso(grenze) ? "bald" : "";
}

// --- Gedächtnis durchsuchen --------------------------------------------------------------

// Kleinbuchstaben ohne Akzente; ordnet jedem normalisierten Zeichen seine Position im Original zu.
function normalisiert(text) {
  let norm = "";
  const index = [];
  [...String(text || "")].reduce((pos, zeichen) => {
    const n = zeichen.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (const c of n) { norm += c; index.push(pos); }
    return pos + zeichen.length;
  }, 0);
  return { norm, index };
}

// „zahnspange "20 %" 2026“ → ["zahnspange", "20 %", "2026"]; Anführungszeichen = Wortgruppe.
export function suchbegriffe(anfrage) {
  const begriffe = [];
  for (const m of String(anfrage || "").matchAll(/"([^"]+)"|(\S+)/g)) {
    const roh = (m[1] ?? m[2]).trim();
    const n = normalisiert(roh).norm;
    if (n) begriffe.push(n);
  }
  return begriffe;
}

// Memory-Dateien → durchsuchbare Einträge { quelle, abschnitt, text, datum, kategorie }.
export function gedaechtnisEintraege(quelle, text) {
  const eintraege = [];
  if (quelle === "Offene Themen") {
    const daten = aufgabenParsen(text);
    const namen = { vorschlaege: "Vorschläge", offen: "Offen", erledigt: "Erledigt" };
    for (const [schluessel, liste] of Object.entries(daten)) {
      for (const e of liste) {
        const kommentare = (e.kommentare || []).map((k) => ` – Kommentar (${fristDeutsch(k.datum)}): ${k.text}`).join("");
        const frist = e.frist ? ` (Frist: ${fristDeutsch(e.frist)})` : "";
        eintraege.push({ quelle, abschnitt: namen[schluessel], text: `${e.text}${frist}${kommentare}`, datum: "", kategorie: "" });
      }
    }
    return eintraege;
  }
  let abschnitt = "";
  for (const roh of String(text || "").replace(/\r\n/g, "\n").split("\n")) {
    const zeile = roh.trim();
    let m;
    if ((m = /^#{2,}\s+(.*)$/.exec(zeile))) { abschnitt = m[1]; continue; }
    if (!abschnitt || !zeile || zeile.startsWith("#")) continue;
    let inhalt = ((m = /^[-*]\s+(.*)$/.exec(zeile)) ? m[1] : zeile).replace(/\*\*/g, "").replace(/^_\((.*)\)_$/, "($1)");
    let datum = "";
    let kategorie = "";
    const auto = /^(\d{4}-\d{2}-\d{2})\s+\[([^\]]+)\]\s+(.*)$/.exec(inhalt);
    if (auto) { datum = auto[1]; kategorie = auto[2]; inhalt = auto[3]; }
    eintraege.push({ quelle, abschnitt, text: inhalt, datum, kategorie });
  }
  return eintraege;
}

// Alle Begriffe müssen vorkommen (UND). Filter: { quelle, kategorie } (leer = alle).
// Ergebnis: [{ eintrag, treffer: [[von, bis], …] }] – Positionen im Originaltext des Eintrags.
export function gedaechtnisSuche(eintraege, anfrage, { quelle = "", kategorie = "" } = {}) {
  const begriffe = suchbegriffe(anfrage);
  const ergebnis = [];
  for (const eintrag of eintraege) {
    if (quelle && eintrag.quelle !== quelle) continue;
    if (kategorie && eintrag.kategorie !== kategorie) continue;
    const { norm, index } = normalisiert(eintrag.text);
    const kopf = normalisiert(`${eintrag.abschnitt} ${eintrag.kategorie} ${eintrag.datum}`).norm;
    const treffer = [];
    let alle = true;
    for (const b of begriffe) {
      let von = norm.indexOf(b);
      if (von < 0) {
        if (kopf.includes(b)) continue; // Begriff passt zum Abschnitt/Kategorie/Datum
        alle = false;
        break;
      }
      while (von >= 0) {
        const ende = von + b.length - 1;
        treffer.push([index[von], index[ende] + 1]);
        von = norm.indexOf(b, von + b.length);
      }
    }
    if (alle) ergebnis.push({ eintrag, treffer });
  }
  return ergebnis;
}

// Text in Stücke mit/ohne Treffer teilen (zum Hervorheben ohne HTML).
export function hervorheben(text, treffer) {
  const sortiert = [...treffer].sort((a, b) => a[0] - b[0]);
  const stuecke = [];
  let pos = 0;
  for (const [von, bis] of sortiert) {
    if (bis <= pos) continue;
    const start = Math.max(von, pos);
    if (start > pos) stuecke.push({ text: text.slice(pos, start), treffer: false });
    stuecke.push({ text: text.slice(start, bis), treffer: true });
    pos = bis;
  }
  if (pos < text.length) stuecke.push({ text: text.slice(pos), treffer: false });
  return stuecke;
}

// --- Fakten archivieren (Archiv = memory/archiv.md, wird nie in den Prompt geladen) ------------

const ARCHIV_MARKE = /\s*\{archiviert:\s*(\d{4}-\d{2}-\d{2})\}\s*$/;
export const ARCHIV_KOPF = "# Archiv\n\nArchivierte Fakten. Der Agent liest diese Datei nicht; sie kostet keine Tokens. Zurückholen geht auf der Steuerseite (Gedächtnis).";

// Ungefähre Tokenzahl (deutscher Text: grob ein Token je 3,5 Zeichen).
export function tokenSchaetzung(text) {
  return Math.ceil(String(text || "").length / 3.5);
}

// Aufzählungszeilen unter „## Abschnitt“ → [{ abschnitt, zeile, text, datum, kategorie }].
// `zeile` ist die Originalzeile ohne Marke und dient zum Wiederfinden.
export function faktenZeilen(text) {
  const liste = [];
  let abschnitt = "";
  for (const roh of String(text || "").replace(/\r\n/g, "\n").split("\n")) {
    const zeile = roh.trimEnd();
    let m;
    if ((m = /^##\s+(.*)$/.exec(zeile))) { abschnitt = m[1].trim(); continue; }
    if (!abschnitt || !/^\s*[-*]\s+\S/.test(zeile)) continue;
    const marke = ARCHIV_MARKE.exec(zeile);
    const ohneMarke = marke ? zeile.replace(ARCHIV_MARKE, "") : zeile;
    let inhalt = ohneMarke.replace(/^\s*[-*]\s+/, "");
    let datum = "";
    let kategorie = "";
    const auto = /^(\d{4}-\d{2}-\d{2})\s+\[([^\]]+)\]\s+(.*)$/.exec(inhalt);
    if (auto) { datum = auto[1]; kategorie = auto[2]; inhalt = auto[3]; }
    liste.push({ abschnitt, zeile: ohneMarke, text: inhalt.replace(/\*\*/g, ""), datum, kategorie, archiviertAm: marke ? marke[1] : "" });
  }
  return liste;
}

function zeilenListe(text) {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
}

// Entfernt je Auswahl { abschnitt, zeile } die erste passende Zeile im Abschnitt.
// Gibt { text, entfernt } zurück oder wirft Error, wenn eine Zeile nicht mehr zu finden ist.
function zeilenEntfernen(text, auswahl, istArchiv) {
  const zeilen = zeilenListe(text);
  const entfernt = [];
  for (const a of auswahl) {
    let abschnitt = "";
    let index = -1;
    for (let i = 0; i < zeilen.length && index < 0; i++) {
      let m;
      if ((m = /^##\s+(.*)$/.exec(zeilen[i]))) { abschnitt = m[1].trim(); continue; }
      const z = istArchiv ? zeilen[i].replace(ARCHIV_MARKE, "") : zeilen[i];
      if (abschnitt === a.abschnitt && z.trimEnd() === a.zeile) index = i;
    }
    if (index < 0) throw new Error("Ein Eintrag wurde inzwischen geändert oder entfernt. Bitte neu laden.");
    entfernt.push({ abschnitt: a.abschnitt, zeile: a.zeile });
    zeilen.splice(index, 1);
  }
  return { text: zeilen.join("\n") + "\n", entfernt };
}

// Hängt Zeilen unter „## Abschnitt“ an (Abschnitt wird bei Bedarf am Ende angelegt).
function zeilenAnhaengen(text, eintraege) {
  const zeilen = text ? zeilenListe(text) : [];
  for (const e of eintraege) {
    let start = -1;
    for (let i = 0; i < zeilen.length; i++) {
      const m = /^##\s+(.*)$/.exec(zeilen[i]);
      if (m && m[1].trim() === e.abschnitt) { start = i; break; }
    }
    if (start < 0) {
      if (zeilen.length && zeilen[zeilen.length - 1].trim()) zeilen.push("");
      zeilen.push(`## ${e.abschnitt}`, e.zeile);
      continue;
    }
    let ende = start + 1;
    while (ende < zeilen.length && !/^#{1,2}\s/.test(zeilen[ende])) ende++;
    while (ende > start + 1 && !zeilen[ende - 1].trim()) ende--; // hinter die letzte Zeile des Abschnitts
    zeilen.splice(ende, 0, e.zeile);
  }
  return zeilen.join("\n") + "\n";
}

// Verschiebt ausgewählte Fakten ins Archiv. Gibt { fakten, archiv, anzahl } zurück.
export function faktenArchivieren(faktenText, archivText, auswahl, heute = datumIso()) {
  const { text, entfernt } = zeilenEntfernen(faktenText, auswahl, false);
  const basis = String(archivText || "").trim() ? archivText : ARCHIV_KOPF + "\n";
  const archiv = zeilenAnhaengen(basis, entfernt.map((e) => ({ abschnitt: e.abschnitt, zeile: `${e.zeile} {archiviert: ${heute}}` })));
  return { fakten: text, archiv, anzahl: entfernt.length };
}

// Holt ausgewählte Archiv-Einträge in ihren ursprünglichen Abschnitt zurück.
export function faktenZurueckholen(faktenText, archivText, auswahl) {
  const { text, entfernt } = zeilenEntfernen(archivText, auswahl, true);
  const fakten = zeilenAnhaengen(faktenText, entfernt);
  return { fakten, archiv: text, anzahl: entfernt.length };
}

// --- Beleg-Suche: Stichwort im Postfach suchen (belege.json aus dem Daten-Branch) ---------------
// Gleiche Regeln wie im Agenten (beleg_suche.py): Steuerzeichen und Anführungszeichen raus, 2–60 Zeichen.
export function belegStichwort(text) {
  const rein = String(text || "").replace(/[\u0000-\u001f\u007f"]/g, " ").replace(/\s+/g, " ").trim();
  return rein.length >= 2 && rein.length <= 60 ? rein : "";
}

// „2026-11-26T19:16“ → „26.11.2026, 19:16“ (leer, wenn das Format nicht passt).
export function belegZeit(zeit) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(zeit || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}, ${m[4]}:${m[5]}` : "";
}

export function belegAnzeige(daten, stichwort) {
  if (!daten || typeof daten !== "object" || daten.schema !== 1 || daten.stichwort !== belegStichwort(stichwort)) {
    return { art: "fehlt" };
  }
  const text = (wert) => (typeof wert === "string" ? wert : "");
  const treffer = (Array.isArray(daten.treffer) ? daten.treffer : []).filter((t) => t && typeof t === "object").map((t) => ({
    zeit: belegZeit(t.zeit),
    richtung: text(t.richtung) || "Unbekannt",
    ordner: text(t.ordner),
    betreff: text(t.betreff),
    auszug: text(t.auszug),
  }));
  return treffer.length ? { art: "liste", treffer } : { art: "leer" };
}

// --- Kostenanzeige: kosten.json (Tokenverbrauch je Tag und Lauftyp) in Dollar umrechnen ----------
// Preise in US-Dollar je Million Tokens (Claude Sonnet 5.5, Stand Dezember 2026). Nur eine Schätzung;
// maßgeblich ist die Abrechnung bei Anthropic.
export const PREISE = Object.freeze({ eingabe: 2, cache_schreiben: 2.5, cache_lesen: 0.1, ausgabe: 10 });
export const PREIS_MODELL = "claude-sonnet-5-5";
export const KOSTEN_WARNUNG = 0.8; // ab diesem Anteil des Startguthabens: Warnfarbe
export const LAUF_ARTEN = Object.freeze({
  agent: "Agent (neue Mails)", testlauf: "Testlauf", beef: "Beef-Modus", verknuepfen: "Themen verknüpfen",
  entwuerfe: "Entwurf überarbeiten", historie: "Historie aufbauen",
});

export function kostenEinheit(zahlen) {
  const n = (w) => (typeof w === "number" && Number.isFinite(w) && w > 0 ? w : 0);
  return (n(zahlen && zahlen.eingabe) * PREISE.eingabe + n(zahlen && zahlen.cache_schreiben) * PREISE.cache_schreiben
    + n(zahlen && zahlen.cache_lesen) * PREISE.cache_lesen + n(zahlen && zahlen.ausgabe) * PREISE.ausgabe) / 1e6;
}

// Ergebnis: { art: "fehlt" | "kein-start" | "ok", start, verbraucht, rest, anteil, warnung, monat, jeArt, aufrufe, modellHinweis }
export function kostenRechnen(daten, jetzt = new Date()) {
  if (!daten || typeof daten !== "object" || daten.schema !== 1) return { art: "fehlt" };
  const tage = daten.tage && typeof daten.tage === "object" ? daten.tage : {};
  const monat = `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, "0")}`;
  const proArt = new Map();
  let verbraucht = 0, imMonat = 0, aufrufe = 0;
  for (const [tag, arten] of Object.entries(tage)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tag) || !arten || typeof arten !== "object") continue;
    for (const [art, zahlen] of Object.entries(arten)) {
      const k = kostenEinheit(zahlen);
      const a = zahlen && Number.isFinite(zahlen.aufrufe) ? zahlen.aufrufe : 0;
      verbraucht += k; aufrufe += a;
      if (tag.startsWith(monat)) imMonat += k;
      const alt = proArt.get(art) || { art, name: LAUF_ARTEN[art] || art, kosten: 0, aufrufe: 0 };
      alt.kosten += k; alt.aufrufe += a;
      proArt.set(art, alt);
    }
  }
  const jeArt = [...proArt.values()].sort((a, b) => b.kosten - a.kosten);
  const s = daten.start;
  const start = s && typeof s === "object" && Number.isFinite(s.guthaben) && /^\d{4}-\d{2}-\d{2}$/.test(String(s.datum)) ? { datum: s.datum, guthaben: s.guthaben } : null;
  const modellHinweis = typeof daten.modell === "string" && daten.modell && daten.modell !== PREIS_MODELL ? daten.modell : "";
  if (!start) return { art: "kein-start", verbraucht, monat: imMonat, jeArt, aufrufe, modellHinweis };
  const rest = start.guthaben - verbraucht;
  const anteil = start.guthaben > 0 ? Math.min(1, Math.max(0, verbraucht / start.guthaben)) : 1;
  return { art: "ok", start, verbraucht, rest, anteil, warnung: anteil >= KOSTEN_WARNUNG, monat: imMonat, jeArt, aufrufe, modellHinweis };
}

// 1,2345 → „1,23 $“; sehr kleine Beträge genauer: „0,004 $“.
export function dollarText(betrag) {
  const b = Number.isFinite(betrag) ? betrag : 0;
  const stellen = Math.abs(b) > 0 && Math.abs(b) < 0.01 ? 3 : 2;
  return `${b.toFixed(stellen).replace(".", ",")} $`;
}

// Eingabe „5,22“ oder „5.22“ → Zahl oder null.
export function guthabenEinlesen(text) {
  const t = String(text || "").trim().replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  const z = Number(t);
  return z >= 0 && z <= 100000 ? z : null;
}

// --- Kontakte: memory/kontakte.md (Ansprechpartner mit Telefon, E-Mail, Adresse, weiteren Punkten) ---
// Der Agent liest diese Datei nicht (sie kostet keine Tokens). Format je Kontakt:
//   ## Name
//   - Rolle: …   - Telefon: …   - E-Mail: …   - Adresse: …   - Weitere Punkte: … (Folgezeilen mit zwei Leerzeichen)
export const KONTAKTE_KOPF = "# Kontakte\n\nAnsprechpartner (Steuerseite, Reiter Kontakte). Der Agent liest diese Datei nicht; sie kostet keine Tokens.";
export const KONTAKT_FELDER = Object.freeze([
  { schluessel: "rolle", name: "Rolle / Einrichtung", max: 120 },
  { schluessel: "telefon", name: "Telefon", max: 40 },
  { schluessel: "email", name: "E-Mail", max: 120 },
  { schluessel: "adresse", name: "Adresse", max: 200 },
  { schluessel: "notiz", name: "Weitere Punkte", max: 1000, mehrzeilig: true },
]);
export const KONTAKT_NAME_MAX = 80;
export const KONTAKTE_MAX = 300;
const KONTAKT_LABEL = new Map([["Rolle", "rolle"], ["Telefon", "telefon"], ["E-Mail", "email"], ["Adresse", "adresse"], ["Weitere Punkte", "notiz"]]);
const KONTAKT_LABEL_NAME = new Map([...KONTAKT_LABEL].map(([l, k]) => [k, l]));

const einzeilig = (t, max) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function kontaktBereinigen(k) {
  const aus = { name: einzeilig(k && k.name, KONTAKT_NAME_MAX).replace(/^#+\s*/, "") };
  for (const f of KONTAKT_FELDER) {
    const roh = k && k[f.schluessel];
    aus[f.schluessel] = f.mehrzeilig
      ? String(roh ?? "").replace(/\r\n?/g, "\n").split("\n").map((z) => z.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n").slice(0, f.max)
      : einzeilig(roh, f.max);
  }
  return aus;
}

export function kontakteParsen(text) {
  const liste = [];
  let aktuell = null;
  let letztes = "";
  for (const zeile of String(text || "").split(/\r?\n/)) {
    const kopf = /^##\s+(.+?)\s*$/.exec(zeile);
    if (kopf) {
      aktuell = { name: kopf[1], rolle: "", telefon: "", email: "", adresse: "", notiz: "" };
      liste.push(aktuell);
      letztes = "";
      continue;
    }
    if (!aktuell) continue;
    const feld = /^- ([^:]+):\s?(.*)$/.exec(zeile);
    if (feld && KONTAKT_LABEL.has(feld[1])) {
      letztes = KONTAKT_LABEL.get(feld[1]);
      aktuell[letztes] = feld[2].trim();
    } else if (/^ {2}\S/.test(zeile) && letztes === "notiz") {
      aktuell.notiz += `\n${zeile.trim()}`;
    }
  }
  return liste.map(kontaktBereinigen).filter((k) => k.name);
}

export function kontakteText(liste) {
  const bloecke = liste.map(kontaktBereinigen).filter((k) => k.name).map((k) => {
    const zeilen = [`## ${k.name}`];
    for (const f of KONTAKT_FELDER) {
      if (!k[f.schluessel]) continue;
      const [erste, ...rest] = k[f.schluessel].split("\n");
      zeilen.push(`- ${KONTAKT_LABEL_NAME.get(f.schluessel)}: ${erste}`, ...rest.map((z) => `  ${z}`));
    }
    return zeilen.join("\n");
  });
  return `${KONTAKTE_KOPF}\n\n${bloecke.join("\n\n")}${bloecke.length ? "\n" : ""}`;
}

export function kontakteSortieren(liste) {
  return [...liste].sort((a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" }));
}

export function kontakteFiltern(liste, anfrage) {
  const worte = String(anfrage || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!worte.length) return liste;
  return liste.filter((k) => {
    const heu = [k.name, k.rolle, k.telefon, k.email, k.adresse, k.notiz].join("\n").toLowerCase();
    return worte.every((w) => heu.includes(w));
  });
}

// „+49 6341 123-45“ → „tel:+49634112345“; sonst leer.
export function telefonLink(telefon) {
  const t = String(telefon || "").trim();
  if (!/^\+?[\d\s()\/.-]{5,}$/.test(t)) return "";
  const ziffern = t.replace(/[^\d+]/g, "");
  return /^\+?\d{5,}$/.test(ziffern) ? `tel:${ziffern}` : "";
}

export function mailLink(adresse) {
  const a = String(adresse || "").trim();
  return /^[^\s@<>"',;:?&]+@[^\s@<>"',;:?&]+\.[^\s@<>"',;:?&]+$/.test(a) ? `mailto:${a}` : "";
}
