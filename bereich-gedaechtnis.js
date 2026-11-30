// Bereich „Gedächtnis“: memory/fakten_und_vereinbarungen.md ansehen und bearbeiten (#29).
// Gespeichert wird als Commit direkt auf main (Ausnahme für memory/, CLAUDE.md Abschnitt 7).
import { ApiFehler } from "./api.js?v=__VERSION__";
import { dateiLesen, dateiSchreiben, element, knopf } from "./aktionen.js?v=__VERSION__";
import {
  gedaechtnisEintraege, gedaechtnisSuche, hervorheben, markdownBloecke, fristDeutsch, zeilenDiff,
} from "./hilfen.js?v=__VERSION__";

const FAKTEN = "memory/fakten_und_vereinbarungen.md";
const HISTORIE = "memory/historie_zusammenfassung.md";
const AUFGABEN = "memory/aufgaben.md";
const MAX_TREFFER = 100;

function darstellung(text) {
  const box = element("div");
  for (const block of markdownBloecke(text)) {
    const klasse = { titel: "md-titel", abschnitt: "md-abschnitt", punkt: "md-punkt", text: "" }[block.typ];
    box.append(element("div", { text: block.text, klasse }));
  }
  if (!box.childElementCount) box.append(element("p", { text: "(leer)", klasse: "leise" }));
  return box;
}

export function starten(api, bereich) {
  bereich.replaceChildren();
  let stand = null; // { text, sha } beim Laden
  let eintraege = []; // durchsuchbare Einträge aus allen Memory-Dateien
  const status = element("p", { klasse: "status", attribute: { role: "status", "aria-live": "polite" } });
  const ansicht = element("div");
  const editor = element("textarea", { attribute: { "aria-label": "Fakten und Vereinbarungen bearbeiten", spellcheck: "true" } });
  const diffBox = element("div", { klasse: "diff" });
  const bearbeiten = element("div", { attribute: { hidden: "" } }, [
    editor,
    knopf("Änderungen anzeigen", () => diffZeigen(), "knopf knopf-zweitrangig"),
    diffBox,
    knopf("Speichern", () => speichern()),
    knopf("Abbrechen", () => modus(false), "knopf knopf-leise"),
  ]);
  const bearbeitenKnopf = knopf("Bearbeiten", () => modus(true), "knopf knopf-zweitrangig");
  const historie = element("details", {}, [element("summary", { text: "Historie (Zusammenfassung) anzeigen" })]);

  // --- Suche --------------------------------------------------------------------------------
  const QUELLEN = [
    { wert: "", name: "Alle" },
    { wert: "Fakten", name: "Fakten" },
    { wert: "Historie", name: "Historie" },
    { wert: "Offene Themen", name: "Themen" },
  ];
  const BEISPIELE = ["Frist", "Überweisung", "Arzt", "Rechnung"];
  let quelle = "";
  let kategorie = "";

  const suchfeld = element("input", {
    attribute: { id: "gedaechtnis-suche", type: "search", placeholder: "Stichwort suchen", "aria-label": "Gedächtnis durchsuchen", autocomplete: "off", maxlength: "200" },
  });
  const loeschen = knopf("×", () => { suchfeld.value = ""; quelle = ""; kategorie = ""; suchen(); suchfeld.focus(); }, "suche-loeschen");
  loeschen.setAttribute("aria-label", "Suche zurücksetzen");
  loeschen.hidden = true;
  const feldBox = element("div", { klasse: "suche-feld" }, [suchfeld, loeschen]);
  const quellenZeile = element("div", { klasse: "chips", attribute: { role: "group", "aria-label": "Quelle" } });
  quellenZeile.hidden = true;
  const kategorienZeile = element("div", { klasse: "chips", attribute: { role: "group", "aria-label": "Kategorie" } });
  const beispiele = element("div", { klasse: "suche-beispiele" }, [
    element("span", { text: "Zum Beispiel:", klasse: "leise" }),
    ...BEISPIELE.map((b) => knopf(b, () => { suchfeld.value = b; suchen(); }, "chip")),
  ]);
  const trefferInfo = element("p", { klasse: "suche-info", attribute: { role: "status", "aria-live": "polite" } });
  const trefferListe = element("ul", { klasse: "liste suchtreffer" });
  const suchBox = element("div", { klasse: "suche-ergebnis", attribute: { hidden: "" } }, [trefferInfo, trefferListe]);

  const chip = (text, aktiv, beiKlick, zahl) => {
    const c = knopf(zahl === undefined ? text : `${text} · ${zahl}`, beiKlick, `chip${aktiv ? " chip-aktiv" : ""}`);
    c.setAttribute("aria-pressed", String(aktiv));
    return c;
  };

  function suchen() {
    const anfrage = suchfeld.value.trim();
    const aktiv = !!(anfrage || quelle || kategorie);
    loeschen.hidden = !aktiv;
    suchBox.hidden = !aktiv;
    beispiele.hidden = aktiv;
    const bearbeitet = !bearbeiten.hidden;
    ansicht.hidden = aktiv || bearbeitet;
    bearbeitenKnopf.hidden = aktiv || bearbeitet;
    historie.hidden = aktiv || bearbeitet;
    if (!aktiv) { quellenZeile.hidden = true; kategorienZeile.replaceChildren(); return; }

    // Zahlen je Quelle und Kategorie gelten für die aktuelle Anfrage.
    const nachKategorie = gedaechtnisSuche(eintraege, anfrage, { kategorie });
    const nachQuelle = gedaechtnisSuche(eintraege, anfrage, { quelle });
    const zahlQuelle = (q) => (q ? nachKategorie.filter((t) => t.eintrag.quelle === q).length : nachKategorie.length);
    quellenZeile.replaceChildren(...QUELLEN.map((q) => chip(q.name, quelle === q.wert, () => { quelle = q.wert; suchen(); }, zahlQuelle(q.wert))));
    quellenZeile.hidden = false;
    const kategorien = [...new Set(eintraege.map((e) => e.kategorie).filter(Boolean))].sort();
    kategorienZeile.replaceChildren(...(kategorien.length ? [
      chip("Alle Kategorien", !kategorie, () => { kategorie = ""; suchen(); }),
      ...kategorien.map((k) => chip(k, kategorie === k, () => { kategorie = kategorie === k ? "" : k; suchen(); },
        nachQuelle.filter((t) => t.eintrag.kategorie === k).length)),
    ] : []));

    const treffer = gedaechtnisSuche(eintraege, anfrage, { quelle, kategorie });
    trefferInfo.textContent = treffer.length
      ? `${treffer.length} ${treffer.length === 1 ? "Eintrag" : "Einträge"} gefunden${treffer.length > MAX_TREFFER ? `, die ersten ${MAX_TREFFER} werden angezeigt` : ""}.`
      : "Nichts gefunden. Alle Suchwörter müssen im selben Eintrag vorkommen – versuch es mit weniger oder kürzeren Wörtern.";
    trefferListe.replaceChildren(...treffer.slice(0, MAX_TREFFER).map(({ eintrag, treffer: stellen }) => {
      const klasse = { Fakten: "quelle-fakten", Historie: "quelle-historie", "Offene Themen": "quelle-themen" }[eintrag.quelle] || "";
      const einzelheiten = [eintrag.abschnitt, eintrag.datum ? fristDeutsch(eintrag.datum) : "", eintrag.kategorie].filter(Boolean).join(" · ");
      return element("li", { klasse: `treffer ${klasse}` }, [
        element("div", { klasse: "treffer-kopf" }, [
          element("span", { text: eintrag.quelle === "Offene Themen" ? "Thema" : eintrag.quelle, klasse: "treffer-quelle" }),
          element("span", { text: einzelheiten, klasse: "leise" }),
        ]),
        element("div", { klasse: "treffer-text" },
          hervorheben(eintrag.text, stellen).map((t) => (t.treffer ? element("mark", { text: t.text }) : document.createTextNode(t.text)))),
      ]);
    }));
  }
  suchfeld.addEventListener("input", suchen);

  function modus(bearbeitenAn) {
    bearbeiten.hidden = !bearbeitenAn;
    ansicht.hidden = bearbeitenAn;
    bearbeitenKnopf.hidden = bearbeitenAn;
    diffBox.replaceChildren();
    if (bearbeitenAn && stand) editor.value = stand.text;
    if (!bearbeitenAn) status.textContent = "";
    suchen();
  }

  function diffZeigen() {
    if (!stand) return;
    const zeilen = zeilenDiff(stand.text, editor.value).filter((z) => z.art !== "gleich");
    diffBox.replaceChildren(...(zeilen.length
      ? zeilen.map((z) => element("div", { text: `${z.art === "neu" ? "+ " : "− "}${z.zeile}`, klasse: `diff-${z.art}` }))
      : [element("p", { text: "Keine Änderungen.", klasse: "leise" })]));
  }

  async function laden() {
    status.textContent = "Wird geladen …";
    try {
      const [fakten, hist, aufgaben] = await Promise.all([
        dateiLesen(api, FAKTEN), dateiLesen(api, HISTORIE), dateiLesen(api, AUFGABEN),
      ]);
      stand = fakten || { text: "", sha: undefined };
      eintraege = [
        ...gedaechtnisEintraege("Fakten", fakten ? fakten.text : ""),
        ...gedaechtnisEintraege("Historie", hist ? hist.text : ""),
        ...gedaechtnisEintraege("Offene Themen", aufgaben ? aufgaben.text : ""),
      ];
      suchen();
      ansicht.replaceChildren(darstellung(stand.text));
      historie.replaceChildren(historie.firstChild, darstellung(hist ? hist.text : ""));
      status.textContent = fakten ? "" : "Die Datei gibt es in main noch nicht.";
    } catch (fehler) {
      status.textContent = fehler.message;
    }
  }

  async function speichern() {
    if (!stand) return;
    if (editor.value === stand.text) {
      status.textContent = "Keine Änderungen zu speichern.";
      return;
    }
    diffZeigen();
    if (!confirm("Änderungen am Gedächtnis speichern? Der Agent nutzt sie ab dem nächsten Lauf.")) return;
    for (const b of bearbeiten.querySelectorAll("button")) b.disabled = true;
    status.textContent = "Wird gespeichert …";
    try {
      const text = editor.value.endsWith("\n") ? editor.value : editor.value + "\n";
      await dateiSchreiben(api, FAKTEN, text, stand.sha, "memory: über Steuerseite bearbeitet");
      modus(false);
      await laden();
      status.textContent = "Gespeichert.";
    } catch (fehler) {
      status.textContent = fehler instanceof ApiFehler && (fehler.status === 409 || fehler.status === 422)
        ? "Nicht gespeichert: Die Datei wurde inzwischen geändert (z. B. vom Agent). Deine Änderungen stehen noch im Feld – bitte kopieren, „Abbrechen“, neu laden und erneut einfügen."
        : fehler.message;
    } finally {
      for (const b of bearbeiten.querySelectorAll("button")) b.disabled = false;
    }
  }

  bereich.append(
    element("div", { klasse: "zeile" }, [
      element("h2", { text: "Gedächtnis" }),
      knopf("Neu laden", () => { modus(false); laden(); }, "knopf knopf-leise"),
    ]),
    element("p", { klasse: "leise", text: "Fakten und Vereinbarungen, die der Agent bei jeder Antwort berücksichtigt." }),
    status,
    element("label", { text: "Gedächtnis durchsuchen", attribute: { for: "gedaechtnis-suche" } }),
    feldBox,
    beispiele,
    quellenZeile,
    kategorienZeile,
    suchBox,
    ansicht,
    bearbeitenKnopf,
    bearbeiten,
    historie,
  );
  laden();
}

export function stoppen() {}
