// Bereich „Gedächtnis“: memory/fakten_und_vereinbarungen.md ansehen und bearbeiten (#29).
// Gespeichert wird als Commit direkt auf main (Ausnahme für memory/, CLAUDE.md Abschnitt 7).
import { ApiFehler } from "./api.js?v=__VERSION__";
import { bestaetigen, dateiLesen, dateiSchreiben, element, knopf, neuLadenKnopf } from "./aktionen.js?v=__VERSION__";
import { belegBereich } from "./beleg.js?v=__VERSION__";
import {
  faktenArchivieren, faktenZeilen, faktenZurueckholen, gedaechtnisEintraege, gedaechtnisSuche, hervorheben,
  markdownBloecke, fristDeutsch, tokenSchaetzung, zeilenDiff,
} from "./hilfen.js?v=__VERSION__";

const FAKTEN = "memory/fakten_und_vereinbarungen.md";
const HISTORIE = "memory/historie_zusammenfassung.md";
const AUFGABEN = "memory/aufgaben.md";
const ARCHIV = "memory/archiv.md";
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
  let archivStand = null; // { text, sha } oder null (Datei fehlt noch)
  const gewaehlt = new Map(); // Schlüssel → Eintrag (Fakten oder Archiv)
  let waehlArt = ""; // "fakten" | "archiv"
  let eintraege = []; // durchsuchbare Einträge aus allen Memory-Dateien
  const status = element("p", { klasse: "status", attribute: { role: "status", "aria-live": "polite" } });
  const ansicht = element("div", {}, []);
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

  // --- Fakten auswählen und archivieren ----------------------------------------------------
  const faktenBox = element("div", { klasse: "fakten-box" });
  const archivBox = element("details", { klasse: "archiv-box" });
  const leiste = element("div", { klasse: "auswahl-leiste", attribute: { hidden: "", role: "region", "aria-label": "Auswahl" } });
  const schluessel = (e) => `${e.abschnitt}\n${e.zeile}`;

  function auswahlLeiste() {
    if (!gewaehlt.size) { leiste.hidden = true; return; }
    const tokens = [...gewaehlt.values()].reduce((summe, e) => summe + tokenSchaetzung(e.zeile), 0);
    const archivieren = waehlArt === "fakten";
    leiste.replaceChildren(
      element("span", {
        text: archivieren
          ? `${gewaehlt.size} ausgewählt · spart ca. ${tokens} Tokens je Lauf`
          : `${gewaehlt.size} ausgewählt`,
      }),
      knopf(archivieren ? "Archivieren" : "Zurückholen", () => umlagern(), "knopf"),
      knopf("Auswahl aufheben", () => { gewaehlt.clear(); anzeigenListen(); }, "knopf knopf-leise"),
    );
    leiste.hidden = false;
  }

  function eintragZeile(e, art) {
    const feld = element("input", { klasse: "kasten", attribute: { type: "checkbox" } });
    feld.checked = gewaehlt.has(schluessel(e));
    feld.addEventListener("change", () => {
      if (waehlArt !== art) { gewaehlt.clear(); waehlArt = art; }
      if (feld.checked) gewaehlt.set(schluessel(e), e); else gewaehlt.delete(schluessel(e));
      anzeigenListen();
    });
    const meta = [e.kategorie, e.datum ? fristDeutsch(e.datum) : "", e.archiviertAm ? `archiviert ${fristDeutsch(e.archiviertAm)}` : ""].filter(Boolean).join(" · ");
    return element("li", { klasse: `fakt${feld.checked ? " fakt-gewaehlt" : ""}` }, [
      element("label", {}, [feld, element("span", {}, [
        meta ? element("span", { text: meta, klasse: "fakt-meta" }) : null,
        element("span", { text: e.text, klasse: "fakt-text" }),
      ])]),
    ]);
  }

  function abschnittsListe(eintraegeListe, art, offen) {
    const nachAbschnitt = new Map();
    for (const e of eintraegeListe) {
      if (!nachAbschnitt.has(e.abschnitt)) nachAbschnitt.set(e.abschnitt, []);
      nachAbschnitt.get(e.abschnitt).push(e);
    }
    return [...nachAbschnitt].map(([name, liste]) => {
      const alle = element("button", {
        text: liste.every((e) => gewaehlt.has(schluessel(e))) ? "Keine wählen" : "Alle wählen",
        klasse: "chip", attribute: { type: "button" },
      });
      alle.addEventListener("click", (ereignis) => {
        ereignis.preventDefault();
        if (waehlArt !== art) { gewaehlt.clear(); waehlArt = art; }
        const alleGewaehlt = liste.every((e) => gewaehlt.has(schluessel(e)));
        for (const e of liste) { if (alleGewaehlt) gewaehlt.delete(schluessel(e)); else gewaehlt.set(schluessel(e), e); }
        anzeigenListen();
      });
      const kopf = element("summary", {}, [
        element("span", { text: `${name} · ${liste.length}`, klasse: "abschnitt-name" }),
        element("span", { text: `ca. ${tokenSchaetzung(liste.map((e) => e.zeile).join("\n"))} Tokens`, klasse: "leise" }),
        alle,
      ]);
      const details = element("details", { klasse: "fakten-abschnitt", attribute: { "data-name": name, ...(offen ? { open: "" } : {}) } }, [
        kopf, element("ul", { klasse: "fakten-liste" }, liste.map((e) => eintragZeile(e, art))),
      ]);
      return details;
    });
  }

  function anzeigenListen() {
    if (!stand) return;
    const fakten = faktenZeilen(stand.text);
    const gesamt = tokenSchaetzung(fakten.map((e) => e.zeile).join("\n"));
    const offen = new Set([...faktenBox.querySelectorAll("details[open]")].map((d) => d.dataset.name));
    faktenBox.replaceChildren(
      element("p", { klasse: "leise", text: `${fakten.length} Fakten im Prompt, ca. ${gesamt} Tokens bei jedem Agent-Lauf. Wähle Fakten aus, die nicht mehr gebraucht werden, und archiviere sie.` }),
      ...abschnittsListe(fakten, "fakten", false),
    );
    for (const d of faktenBox.querySelectorAll("details")) {
      if (offen.has(d.dataset.name) || [...gewaehlt.values()].some((e) => e.abschnitt === d.dataset.name)) d.open = true;
    }
    const archivListe = archivStand ? faktenZeilen(archivStand.text) : [];
    const archivOffen = archivBox.open;
    archivBox.replaceChildren(
      element("summary", { text: `Archiv · ${archivListe.length} ${archivListe.length === 1 ? "Eintrag" : "Einträge"} (kosten keine Tokens)` }),
      ...(archivListe.length
        ? abschnittsListe(archivListe, "archiv", true)
        : [element("p", { klasse: "leise", text: "Noch nichts archiviert." })]),
    );
    archivBox.open = archivOffen;
    auswahlLeiste();
  }

  async function umlagern() {
    const archivieren = waehlArt === "fakten";
    const auswahl = [...gewaehlt.values()].map((e) => ({ abschnitt: e.abschnitt, zeile: e.zeile }));
    if (!auswahl.length) return;
    const ok = await bestaetigen(
      archivieren ? "Fakten archivieren?" : "Fakten zurückholen?",
      [
        archivieren
          ? `${auswahl.length} ${auswahl.length === 1 ? "Fakt wird" : "Fakten werden"} ins Archiv verschoben. Der Agent kennt ${auswahl.length === 1 ? "ihn" : "sie"} ab dem nächsten Lauf nicht mehr und es fallen dafür keine Tokens mehr an.`
          : `${auswahl.length} ${auswahl.length === 1 ? "Eintrag wird" : "Einträge werden"} wieder in den Prompt aufgenommen und kosten ab dem nächsten Lauf Tokens.`,
        "Das lässt sich jederzeit rückgängig machen.",
      ],
      archivieren ? "Archivieren" : "Zurückholen",
    );
    if (!ok) return;
    for (const b of leiste.querySelectorAll("button")) b.disabled = true;
    status.textContent = "Wird gespeichert …";
    try {
      // Frisch lesen, damit zwischenzeitliche Änderungen (z. B. durch den Agent) nicht überschrieben werden.
      const [f, a] = await Promise.all([dateiLesen(api, FAKTEN), dateiLesen(api, ARCHIV)]);
      if (!f) throw new Error("Die Fakten-Datei gibt es in main nicht.");
      const r = archivieren
        ? faktenArchivieren(f.text, a ? a.text : "", auswahl)
        : faktenZurueckholen(f.text, a ? a.text : "", auswahl);
      // Reihenfolge: erst dort schreiben, wo der Eintrag hinkommt. Schlägt der zweite Schritt fehl, gibt es
      // einen Eintrag doppelt, aber keinen verlorenen.
      if (archivieren) {
        await dateiSchreiben(api, ARCHIV, r.archiv, a ? a.sha : undefined, "memory: Fakten archiviert (Steuerseite)");
        await dateiSchreiben(api, FAKTEN, r.fakten, f.sha, "memory: Fakten archiviert (Steuerseite)");
      } else {
        await dateiSchreiben(api, FAKTEN, r.fakten, f.sha, "memory: Fakten zurückgeholt (Steuerseite)");
        await dateiSchreiben(api, ARCHIV, r.archiv, a.sha, "memory: Fakten zurückgeholt (Steuerseite)");
      }
      gewaehlt.clear();
      await laden();
      status.textContent = archivieren ? `${r.anzahl} archiviert.` : `${r.anzahl} zurückgeholt.`;
    } catch (fehler) {
      status.textContent = fehler instanceof ApiFehler && (fehler.status === 409 || fehler.status === 422)
        ? "Nicht gespeichert: Die Datei wurde inzwischen geändert. Bitte neu laden und erneut auswählen."
        : fehler.message;
      for (const b of leiste.querySelectorAll("button")) b.disabled = false;
    }
  }

  ansicht.append(faktenBox, archivBox, leiste);

  async function laden() {
    status.textContent = "Wird geladen …";
    try {
      const [fakten, hist, aufgaben, archiv] = await Promise.all([
        dateiLesen(api, FAKTEN), dateiLesen(api, HISTORIE), dateiLesen(api, AUFGABEN), dateiLesen(api, ARCHIV),
      ]);
      archivStand = archiv;
      gewaehlt.clear();
      stand = fakten || { text: "", sha: undefined };
      eintraege = [
        ...gedaechtnisEintraege("Fakten", fakten ? fakten.text : ""),
        ...gedaechtnisEintraege("Historie", hist ? hist.text : ""),
        ...gedaechtnisEintraege("Offene Themen", aufgaben ? aufgaben.text : ""),
      ];
      suchen();
      anzeigenListen();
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
      neuLadenKnopf(() => { modus(false); return laden(); }),
    ]),
    element("p", { klasse: "leise", text: "Fakten und Vereinbarungen, die der Agent bei jeder Antwort berücksichtigt." }),
    status,
    element("label", { text: "Gedächtnis durchsuchen", attribute: { for: "gedaechtnis-suche" } }),
    feldBox,
    beispiele,
    quellenZeile,
    kategorienZeile,
    suchBox,
    belegBereich(api),
    ansicht,
    bearbeitenKnopf,
    bearbeiten,
    historie,
  );
  laden();
}

export function stoppen() {}
