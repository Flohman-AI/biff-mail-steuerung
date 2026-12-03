// Bereich „Kontakte“: Ansprechpartner mit Telefon, E-Mail, Adresse und weiteren Punkten.
// Gespeichert wird als Commit direkt auf main in memory/kontakte.md (Ausnahme für memory/, CLAUDE.md Abschnitt 7).
// Der Agent liest die Datei nicht (kein Tokenverbrauch). Alle Inhalte nur per textContent.
import { ApiFehler } from "./api.js?v=__VERSION__";
import { SYMBOLE, dateiLesen, dateiSchreiben, element, knopf, knopfMitIcon, neuLadenKnopf } from "./aktionen.js?v=__VERSION__";
import {
  KONTAKTE_MAX, KONTAKT_FELDER, KONTAKT_NAME_MAX, kontaktBereinigen, kontakteFiltern, kontakteParsen, kontakteSortieren,
  kontakteText, mailLink, telefonLink,
} from "./hilfen.js?v=__VERSION__";

const DATEI = "memory/kontakte.md";

export function starten(api, bereich) {
  bereich.replaceChildren();
  let stand = null; // { text, sha } oder null (Datei fehlt noch)
  let kontakte = [];
  const status = element("p", { klasse: "status", attribute: { role: "status", "aria-live": "polite" } });
  const liste = element("ul", { klasse: "liste kontakte" });
  const suchfeld = element("input", {
    attribute: { id: "kontakte-suche", type: "search", placeholder: "Name, Ort, Nummer …", "aria-label": "Kontakte durchsuchen", autocomplete: "off", maxlength: "100" },
  });
  suchfeld.addEventListener("input", () => zeigen());

  function zeile(beschriftung, wert, link) {
    if (!wert) return null;
    const inhalt = link
      ? element("a", { text: wert, attribute: { href: link } })
      : element("span", { text: wert, klasse: "kontakt-wert" });
    return element("div", { klasse: "kontakt-zeile" }, [element("span", { text: beschriftung, klasse: "leise kontakt-label" }), inhalt]);
  }

  function karte(k) {
    return element("li", { klasse: "eintrag" }, [element("details", { klasse: "aufgabe-details kontakt" }, [
      element("summary", { klasse: "aufgabe-summary kontakt-kopf" }, [
        element("span", { text: k.name, klasse: "kontakt-name" }),
        k.rolle ? element("span", { text: k.rolle, klasse: "leise" }) : null,
      ].filter(Boolean)),
      zeile("Telefon", k.telefon, telefonLink(k.telefon)),
      zeile("E-Mail", k.email, mailLink(k.email)),
      zeile("Adresse", k.adresse, ""),
      zeile("Weitere Punkte", k.notiz, ""),
      element("div", { klasse: "zeile aktionen" }, [
        knopfMitIcon("Ändern", SYMBOLE.stift, () => formular(k), "knopf knopf-aktion"),
        knopfMitIcon("Löschen", SYMBOLE.papierkorb, () => loeschen(k), "knopf knopf-aktion knopf-gefahr"),
      ]),
    ].filter(Boolean))]);
  }

  function zeigen() {
    const sichtbar = kontakteFiltern(kontakteSortieren(kontakte), suchfeld.value);
    if (!kontakte.length) {
      liste.replaceChildren(element("li", { klasse: "leise", text: "Noch keine Kontakte. Mit „Neuer Kontakt“ den ersten anlegen." }));
    } else if (!sichtbar.length) {
      liste.replaceChildren(element("li", { klasse: "leise", text: "Keine Treffer." }));
    } else {
      liste.replaceChildren(...sichtbar.map(karte));
    }
  }

  async function laden() {
    status.textContent = "Wird geladen …";
    try {
      stand = await dateiLesen(api, DATEI);
      kontakte = stand ? kontakteParsen(stand.text) : [];
      status.textContent = "";
      zeigen();
    } catch (fehler) {
      status.textContent = fehler.message;
    }
  }

  async function speichern(neueListe, nachricht, erfolg) {
    const text = kontakteText(neueListe);
    try {
      const antwort = await dateiSchreiben(api, DATEI, text, stand ? stand.sha : undefined, nachricht);
      stand = { text, sha: antwort && antwort.content ? antwort.content.sha : undefined };
      kontakte = kontakteParsen(text);
      status.textContent = erfolg;
      zeigen();
      if (!stand.sha) await laden();
      return true;
    } catch (fehler) {
      status.textContent = fehler instanceof ApiFehler && (fehler.status === 409 || fehler.status === 422)
        ? "Nicht gespeichert: Die Datei wurde inzwischen geändert. Bitte neu laden und erneut versuchen."
        : fehler.message;
      return false;
    }
  }

  async function loeschen(k) {
    if (!confirm(`Kontakt „${k.name}“ löschen?`)) return;
    await speichern(kontakte.filter((x) => x !== k), "memory: Kontakt gelöscht (Steuerseite)", "Kontakt gelöscht.");
  }

  // Dialog zum Anlegen (k = null) oder Ändern.
  function formular(k) {
    const dialog = document.createElement("dialog");
    dialog.className = "token-dialog kontakt-dialog";
    dialog.setAttribute("aria-labelledby", "kontakt-titel");
    const meldung = element("p", { klasse: "status", attribute: { role: "alert" } });
    const felder = new Map();
    const name = element("input", { attribute: { id: "kontakt-name", type: "text", maxlength: String(KONTAKT_NAME_MAX), autocomplete: "off", value: k ? k.name : "" } });
    const inhalt = [
      element("h2", { text: k ? "Kontakt ändern" : "Neuer Kontakt", attribute: { id: "kontakt-titel" } }),
      element("label", { text: "Name oder Ansprechpartner", attribute: { for: "kontakt-name" } }),
      name,
    ];
    const typen = { telefon: "tel", email: "email" };
    for (const f of KONTAKT_FELDER) {
      const id = `kontakt-${f.schluessel}`;
      const eingabe = f.mehrzeilig
        ? element("textarea", { attribute: { id, rows: "4", maxlength: String(f.max) } })
        : element("input", { attribute: { id, type: typen[f.schluessel] || "text", maxlength: String(f.max), autocomplete: "off" } });
      eingabe.value = k ? k[f.schluessel] : "";
      felder.set(f.schluessel, eingabe);
      inhalt.push(element("label", { text: f.name, attribute: { for: id } }), eingabe);
    }
    inhalt.push(meldung, element("div", { klasse: "token-dialog-knoepfe" }, [
      knopf("Abbrechen", () => dialog.close(), "knopf knopf-zweitrangig"),
      knopf("Speichern", async () => {
        const neu = kontaktBereinigen({ name: name.value, ...Object.fromEntries([...felder].map(([s, e]) => [s, e.value])) });
        if (!neu.name) { meldung.textContent = "Bitte einen Namen eingeben."; return; }
        if (!k && kontakte.length >= KONTAKTE_MAX) { meldung.textContent = `Es sind höchstens ${KONTAKTE_MAX} Kontakte möglich.`; return; }
        const liste2 = k ? kontakte.map((x) => (x === k ? neu : x)) : [...kontakte, neu];
        const ok = await speichern(liste2, `memory: Kontakt ${k ? "geändert" : "angelegt"} (Steuerseite)`, k ? "Kontakt gespeichert." : "Kontakt angelegt.");
        if (ok) dialog.close(); else meldung.textContent = status.textContent;
      }),
    ]));
    dialog.append(...inhalt);
    dialog.addEventListener("close", () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    name.focus();
  }

  bereich.append(
    element("h2", { text: "Kontakte" }),
    element("p", { klasse: "leise", text: "Ansprechpartner mit Telefon, E-Mail, Adresse und weiteren Punkten. Der Agent liest diese Seite nicht, sie kostet keine Tokens." }),
    element("div", { klasse: "zeile" }, [
      knopfMitIcon("Neuer Kontakt", SYMBOLE.plus, () => formular(null), "knopf knopf-aktion"),
      neuLadenKnopf(() => laden()),
    ]),
    element("label", { text: "Kontakte durchsuchen", attribute: { for: "kontakte-suche" } }),
    suchfeld,
    status,
    liste,
  );
  laden();
}

export function stoppen() {}
