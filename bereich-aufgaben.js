// Bereich „Offene Themen“: Checkliste zum Abhaken (#42). Die Daten liegen in
// memory/aufgaben.md (main). Gespeichert wird als Commit direkt auf main (Ausnahme für memory/,
// CLAUDE.md Abschnitt 7). Der Agent legt nur Vorschläge an; übernommen wird hier.
import { ApiFehler } from "./api.js?v=__VERSION__";
import { beefKnopf } from "./beef.js?v=__VERSION__";
import { WORKFLOWS } from "./config.js?v=__VERSION__";
import {
  aufLaufWarten, cacheJsonLesen, dateiLesen, dateiSchreiben, element, knopf, knopfMitIcon, neuLadenKnopf, SYMBOLE, workflowPruefen, workflowStarten,
} from "./aktionen.js?v=__VERSION__";
import {
  aufgabenParsen, aufgabenSortieren, aufgabenText, mailAnzeige, kommentarBereinigen, KOMMENTAR_MAX, datumIso, fristDeutsch, fristEinlesen, fristStatus,
} from "./hilfen.js?v=__VERSION__";

const DATEI = "memory/aufgaben.md";

// Die geöffnete Mail liegt nur kurz im Daten-Branch; beim Schließen/Abmelden wird sie dort gelöscht.
let offeneApi = null;
let mailOffen = false;

async function mailAufraeumen() {
  const api = offeneApi;
  if (!api || !mailOffen) return;
  mailOffen = false;
  try {
    await workflowStarten(api, WORKFLOWS.mailAnzeigen, { aktion: "leeren", mail_id: "" });
  } catch { /* best effort: der Cache wird beim nächsten Lauf ohnehin ersetzt */ }
}

// Moderne Checkbox (gleiche Optik wie im Gedächtnis); als Knopf mit role="checkbox" für Aktionen.
function haken(gesetzt, beschriftung, beiKlick) {
  const b = element("button", { klasse: "kasten haken-knopf", attribute: { type: "button", role: "checkbox", "aria-checked": String(gesetzt), "aria-label": beschriftung, title: beschriftung } });
  b.addEventListener("click", beiKlick);
  return b;
}

export function starten(api, bereich) {
  bereich.replaceChildren();
  offeneApi = api;
  let stand = { text: "", sha: undefined };
  let beschaeftigt = false;

  const status = element("p", { klasse: "status", attribute: { role: "status", "aria-live": "polite" } });
  const vorschlagBox = element("div");
  const offenUeberschrift = element("h3", { text: "Offen" });
  const listeBox = element("ul", { klasse: "liste" });
  const erledigtBox = element("ul", { klasse: "liste" });
  const erledigtZaehler = element("summary", { text: "Erledigt" });
  const erledigt = element("details", {}, [erledigtZaehler, erledigtBox]);
  const mailHinweis = element("p", { klasse: "leise", attribute: { hidden: "" } });
  const mailKopf = element("p", { klasse: "leise" });
  const mailBetreff = element("h3");
  const mailText = element("pre", { klasse: "mail-text" });
  const mailBox = element("section", { klasse: "eintrag", attribute: { hidden: "", "aria-label": "Mail" } }, [
    mailBetreff, mailKopf, mailText,
    knopf("Schließen", () => mailSchliessen(), "knopf knopf-leise"),
  ]);
  const neuText = element("input", {
    attribute: { id: "aufgabe-text", type: "text", placeholder: "Neues Thema, z. B. „Beleg nachreichen“", "aria-label": "Neues Thema", maxlength: "300" },
  });
  const neuFrist = element("input", {
    attribute: { id: "aufgabe-frist", type: "date", "aria-label": "Frist (optional)" },
  });

  function sperren(an) {
    beschaeftigt = an;
    for (const b of bereich.querySelectorAll("button")) b.disabled = an;
  }

  async function laden() {
    status.textContent = "Wird geladen …";
    try {
      const datei = await dateiLesen(api, DATEI);
      stand = datei || { text: "", sha: undefined };
      zeigen();
      status.textContent = "";
    } catch (fehler) {
      status.textContent = fehler.message;
    }
  }

  // Ändert die Daten und speichert. mutator(daten) verändert die Listen; false = nichts zu tun.
  async function aendern(mutator, erfolg) {
    if (beschaeftigt) return;
    const daten = aufgabenParsen(stand.text);
    if (mutator(daten) === false) return;
    sperren(true);
    status.textContent = "Wird gespeichert …";
    try {
      await dateiSchreiben(api, DATEI, aufgabenText(daten), stand.sha, "memory: Offene Themen über Steuerseite geändert");
      await laden();
      status.textContent = erfolg;
    } catch (fehler) {
      const konflikt = fehler instanceof ApiFehler && (fehler.status === 409 || fehler.status === 422);
      await laden();
      status.textContent = konflikt
        ? "Nicht gespeichert: Die Liste wurde inzwischen geändert (z. B. vom Agent). Sie wurde neu geladen – bitte noch einmal versuchen."
        : fehler.message;
    } finally {
      sperren(false);
    }
  }

  function mailSchliessen() {
    mailBox.hidden = true;
    mailText.textContent = "";
    mailAufraeumen();
  }

  async function mailZeigen(e) {
    if (beschaeftigt) return;
    sperren(true);
    mailBox.hidden = true;
    status.textContent = "Mail wird geholt … (ca. 30–60 Sekunden)";
    try {
      const pruefung = await workflowPruefen(api, WORKFLOWS.mailAnzeigen, "Mail anzeigen", mailHinweis);
      if (!pruefung.kannStarten) { status.textContent = ""; return; }
      mailOffen = true;
      const start = await workflowStarten(api, WORKFLOWS.mailAnzeigen, { aktion: "anzeigen", mail_id: e.mailId });
      const lauf = await aufLaufWarten(api, WORKFLOWS.mailAnzeigen, start, {
        beiStatus: (l, s) => { status.textContent = `Mail wird geholt … ${s} s`; },
      });
      if (lauf.conclusion !== "success") {
        status.textContent = "Fehlgeschlagen. Details im Log des Workflows „Mail anzeigen“ (ohne Inhalte).";
        return;
      }
      const ergebnis = mailAnzeige(await cacheJsonLesen(api, "mail.json"), e.mailId);
      if (ergebnis.art === "mail") {
        mailBetreff.textContent = ergebnis.betreff || "(ohne Betreff)";
        mailKopf.textContent = ergebnis.kopf;
        mailText.textContent = ergebnis.text;
        mailBox.hidden = false;
        status.textContent = "";
      } else {
        status.textContent = ergebnis.art === "nicht-gefunden"
          ? "Die Mail wurde im Postfach nicht gefunden."
          : "Die Mail konnte nicht gelesen werden. Bitte noch einmal versuchen.";
      }
    } catch (fehler) {
      status.textContent = fehler.message;
    } finally {
      sperren(false);
    }
  }

  const mailKnopf = (e) => (e.mailId ? knopfMitIcon("Mail anzeigen", SYMBOLE.mail, () => mailZeigen(e), "knopf knopf-aktion") : null);
  const beefHinweis = element("p", { klasse: "leise", attribute: { hidden: "" } });
  const beefMailKnopf = (e) => (e.mailId ? beefKnopf(api, e.mailId, status, beefHinweis, sperren) : null);

  // Kommentare unter einem Thema (eingerückte Zeilen in aufgaben.md). Nur bei offenen Themen bearbeitbar.
  function gleich(a, b) { return a.text === b.text && a.frist === b.frist; }

  function kommentarListe(e, bearbeitbar) {
    const kommentare = e.kommentare || [];
    if (!kommentare.length) return null;
    return element("ul", { klasse: "kommentare" }, kommentare.map((k) => element("li", { klasse: "kommentar" }, [
      element("div", { klasse: "leise", text: fristDeutsch(k.datum) }),
      element("div", { text: k.text, klasse: "kommentar-text" }),
      bearbeitbar ? knopfMitIcon("Entfernen", SYMBOLE.schliessen, () => aendern((d) => {
        const i = d.offen.findIndex((x) => gleich(x, e));
        if (i < 0) return false;
        const j = (d.offen[i].kommentare || []).findIndex((x) => x.datum === k.datum && x.text === k.text);
        if (j < 0) return false;
        d.offen[i].kommentare.splice(j, 1);
      }, "Kommentar gelöscht."), "knopf knopf-aktion knopf-gefahr") : null,
    ])));
  }

  function kommentarFormular(e) {
    const feld = element("textarea", {
      klasse: "kommentar-feld",
      attribute: { rows: "3", maxlength: String(KOMMENTAR_MAX), "aria-label": "Kommentar zu diesem Thema" },
    });
    const form = element("div", { klasse: "kommentar-form", attribute: { hidden: "" } }, [
      feld,
      element("div", { klasse: "zeile" }, [
        knopf("Speichern", () => {
          const text = kommentarBereinigen(feld.value);
          if (!text) { status.textContent = "Bitte einen Kommentar eingeben."; return; }
          aendern((d) => {
            const i = d.offen.findIndex((x) => gleich(x, e));
            if (i < 0) return false;
            (d.offen[i].kommentare ||= []).push({ datum: datumIso(), text });
          }, "Kommentar gespeichert.");
        }),
        knopf("Abbrechen", () => { feld.value = ""; form.hidden = true; }, "knopf knopf-leise"),
      ]),
    ]);
    const auf = knopfMitIcon("Kommentar", SYMBOLE.kommentar, () => { form.hidden = !form.hidden; if (!form.hidden) feld.focus(); }, "knopf knopf-aktion");
    return { auf, form };
  }

  function fristMarke(frist) {
    if (!frist) return null;
    const art = fristStatus(frist);
    const text = { faellig: "überfällig · ", heute: "heute · ", bald: "bald · " }[art] || "";
    return element("span", { text: `Frist ${text}${fristDeutsch(frist)}`, klasse: `marke${art ? ` frist-${art}` : ""}` });
  }

  // Ein Thema: Kopfzeile mit Haken, Titel und Marken; Kommentare und Aktionen erst nach dem Aufklappen.
  const aufgeklappt = new Set();

  function themaZeile(e) {
    const schluessel = `${e.text}|${e.frist}`;
    const k = kommentarFormular(e);
    const zahl = (e.kommentare || []).length;
    const art = e.frist ? fristStatus(e.frist) : "";
    const marken = [
      fristMarke(e.frist),
      e.mailId ? element("span", { text: "Mail", klasse: "marke" }) : null,
      zahl ? element("span", { text: zahl === 1 ? "1 Kommentar" : `${zahl} Kommentare`, klasse: "marke" }) : null,
    ].filter(Boolean);
    const details = element("details", { klasse: "aufgabe-details" }, [
      element("summary", { klasse: "aufgabe-summary" }, [
        element("span", { text: e.text, klasse: "aufgabe-text" }),
        marken.length ? element("span", { klasse: "marken" }, marken) : null,
      ]),
      kommentarListe(e, true),
      element("div", { klasse: "zeile aktionen" }, [
        mailKnopf(e),
        beefMailKnopf(e),
        k.auf,
        knopfMitIcon("Ändern", SYMBOLE.stift, () => bearbeiten(e), "knopf knopf-aktion"),
        knopfMitIcon("Löschen", SYMBOLE.papierkorb, () => {
          if (!confirm(`„${e.text}“ löschen?`)) return;
          aendern((d) => {
            const i = d.offen.findIndex((x) => gleich(x, e));
            if (i < 0) return false;
            d.offen.splice(i, 1);
          }, "Gelöscht.");
        }, "knopf knopf-aktion knopf-gefahr"),
      ]),
      k.form,
    ]);
    details.open = aufgeklappt.has(schluessel);
    details.addEventListener("toggle", () => {
      if (details.open) aufgeklappt.add(schluessel); else aufgeklappt.delete(schluessel);
    });
    return element("li", { klasse: `eintrag aufgabe${art ? ` rand-${art}` : ""}` }, [
      element("div", { klasse: "aufgabe-kopf" }, [
        haken(false, "Als erledigt markieren", () => aendern((d) => {
          const i = d.offen.findIndex((x) => gleich(x, e));
          if (i < 0) return false;
          const [eintrag] = d.offen.splice(i, 1);
          d.erledigt.unshift({ ...eintrag, frist: "", erledigt: datumIso() });
        }, "Als erledigt markiert.")),
        details,
      ]),
    ]);
  }

  function zeigen() {
    const daten = aufgabenParsen(stand.text);

    vorschlagBox.replaceChildren();
    if (daten.vorschlaege.length) {
      vorschlagBox.append(
        element("h3", { text: "Vorschläge vom Agenten" }),
        element("p", { klasse: "leise", text: "Wird erst übernommen, wenn du es bestätigst." }),
        element("ul", { klasse: "liste" }, daten.vorschlaege.map((v) => element("li", { klasse: "eintrag" }, [
          element("div", { text: v.text }),
          kommentarListe(v, false),
          element("div", { klasse: "zeile" }, [
            mailKnopf(v),
            knopf("Übernehmen", () => aendern((d) => {
              const i = d.vorschlaege.findIndex((x) => x.text === v.text);
              if (i < 0) return false;
              d.offen.push(d.vorschlaege.splice(i, 1)[0]);
            }, "Übernommen.")),
            knopf("Verwerfen", () => aendern((d) => {
              const i = d.vorschlaege.findIndex((x) => x.text === v.text);
              if (i < 0) return false;
              d.vorschlaege.splice(i, 1);
            }, "Verworfen."), "knopf knopf-leise"),
          ]),
        ]))),
      );
    }

    const offen = aufgabenSortieren(daten.offen);
    offenUeberschrift.textContent = `Offen (${offen.length})`;
    listeBox.replaceChildren(...(offen.length ? offen.map(themaZeile) : [element("li", { text: "Nichts offen.", klasse: "leise" })]));

    erledigtZaehler.textContent = `Erledigt (${daten.erledigt.length})`;
    erledigtBox.replaceChildren(...daten.erledigt.map((e) => element("li", { klasse: "eintrag aufgabe" }, [
      element("div", { klasse: "aufgabe-kopf" }, [
        haken(true, "Wieder öffnen", () => aendern((d) => {
          const i = d.erledigt.findIndex((x) => x.text === e.text && x.erledigt === e.erledigt);
          if (i < 0) return false;
          const [eintrag] = d.erledigt.splice(i, 1);
          d.offen.push({ ...eintrag, frist: "", erledigt: "" });
        }, "Wieder geöffnet.")),
        element("div", { klasse: "erledigt-inhalt" }, [
          element("div", { text: e.text, klasse: "erledigt-text" }),
          kommentarListe(e, false),
          element("div", { klasse: "leise", text: e.erledigt ? `Erledigt am ${fristDeutsch(e.erledigt)}` : "Erledigt" }),
        ]),
      ]),
    ])));
  }

  function bearbeiten(e) {
    const text = prompt("Thema ändern:", e.text);
    if (text === null) return;
    const neu = text.replace(/\s+/g, " ").trim();
    if (!neu) { status.textContent = "Der Text darf nicht leer sein."; return; }
    const eingabe = prompt("Frist (TT.MM.JJJJ, leer = keine):", fristDeutsch(e.frist));
    if (eingabe === null) return;
    const frist = fristEinlesen(eingabe);
    if (frist === null) { status.textContent = "Die Frist ist ungültig. Bitte TT.MM.JJJJ eingeben."; return; }
    aendern((d) => {
      const i = d.offen.findIndex((x) => x.text === e.text && x.frist === e.frist);
      if (i < 0) return false;
      d.offen[i] = { ...d.offen[i], text: neu, frist, erledigt: "" };
    }, "Geändert.");
  }

  function hinzufuegen() {
    const text = neuText.value.replace(/\s+/g, " ").trim();
    if (!text) { status.textContent = "Bitte ein Thema eingeben."; return; }
    const frist = fristEinlesen(neuFrist.value);
    if (frist === null) { status.textContent = "Die Frist ist ungültig."; return; }
    aendern((d) => { d.offen.push({ text, frist, erledigt: "" }); }, "Hinzugefügt.").then(() => {
      if (!status.textContent.startsWith("Nicht") ) { neuText.value = ""; neuFrist.value = ""; }
    });
  }

  bereich.append(
    element("div", { klasse: "zeile" }, [
      element("h2", { text: "Offene Themen" }),
      neuLadenKnopf(() => laden()),
    ]),
    element("p", { klasse: "leise", text: "Tippe auf ein Thema für Kommentare und weitere Aktionen. Änderungen werden sofort gespeichert." }),
    status,
    mailHinweis,
    beefHinweis,
    mailBox,
    vorschlagBox,
    offenUeberschrift,
    listeBox,
    element("details", { klasse: "neu-thema" }, [
      element("summary", { text: "Neues Thema hinzufügen" }),
      element("label", { text: "Thema", attribute: { for: "aufgabe-text" } }),
      neuText,
      element("label", { text: "Frist (optional)", attribute: { for: "aufgabe-frist" } }),
      neuFrist,
      knopf("Hinzufügen", () => hinzufuegen(), "knopf knopf-zweitrangig"),
    ]),
    erledigt,
  );
  laden();
}

export function stoppen() {
  mailAufraeumen();
}
