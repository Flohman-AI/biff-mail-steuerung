// Kostenanzeige im Reiter „Agent“: Restguthaben, Kosten im Monat und Verbrauch je Lauftyp.
// Liest kosten.json aus dem Daten-Branch (nur Zahlen). Eine Schätzung; maßgeblich ist die Abrechnung bei Anthropic.
import { WORKFLOWS } from "./config.js?v=__VERSION__";
import { aufLaufWarten, cacheJsonLesen, element, knopf, knopfMitIcon, neuLadenKnopf, SYMBOLE, workflowPruefen, workflowStarten } from "./aktionen.js?v=__VERSION__";
import { dollarText, guthabenEinlesen, kostenRechnen } from "./hilfen.js?v=__VERSION__";

function heuteIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Dialog: Datum und Betrag. Ergebnis { datum, guthaben } oder null bei Abbruch.
function guthabenFragen() {
  return new Promise((fertig) => {
    const dialog = document.createElement("dialog");
    dialog.className = "token-dialog";
    dialog.setAttribute("aria-labelledby", "guthaben-titel");
    const datum = element("input", { attribute: { id: "guthaben-datum", type: "date", value: heuteIso() } });
    const betrag = element("input", { attribute: { id: "guthaben-betrag", type: "text", inputmode: "decimal", placeholder: "z. B. 5,22", autocomplete: "off" } });
    const fehler = element("p", { klasse: "status", attribute: { role: "alert" } });
    let antwort = null;
    dialog.append(
      element("h2", { text: "Guthaben eintragen", attribute: { id: "guthaben-titel" } }),
      element("p", { text: "Trage den Stand bei Anthropic ein (in US-Dollar). Die Anzeige rechnet ab diesem Datum neu; bisher gezählter Verbrauch wird auf null gesetzt." }),
      element("label", { text: "Stand vom", attribute: { for: "guthaben-datum" } }),
      datum,
      element("label", { text: "Guthaben in US-Dollar", attribute: { for: "guthaben-betrag" } }),
      betrag,
      fehler,
      element("div", { klasse: "token-dialog-knoepfe" }, [
        knopf("Abbrechen", () => dialog.close(), "knopf knopf-zweitrangig"),
        knopf("Speichern", () => {
          const zahl = guthabenEinlesen(betrag.value);
          if (zahl === null || !/^\d{4}-\d{2}-\d{2}$/.test(datum.value)) { fehler.textContent = "Bitte Datum und einen Betrag wie 5,22 eingeben."; return; }
          antwort = { datum: datum.value, guthaben: zahl };
          dialog.close();
        }),
      ]),
    );
    dialog.addEventListener("close", () => { dialog.remove(); fertig(antwort); });
    document.body.append(dialog);
    dialog.showModal();
    betrag.focus();
  });
}

export function kostenKarte(api) {
  const inhalt = element("div", { klasse: "kosten-inhalt" });
  const status = element("p", { klasse: "status", attribute: { role: "status", "aria-live": "polite" } });
  const hinweis = element("p", { klasse: "hinweis", attribute: { hidden: "" } });

  function balken(anteil, warnung) {
    const fuell = element("span", { klasse: `kosten-fuellung${warnung ? " kosten-warnung" : ""}` });
    fuell.style.width = `${Math.round(anteil * 100)}%`;
    return element("div", { klasse: "kosten-balken", attribute: { "aria-hidden": "true" } }, [fuell]);
  }

  function zeigen(r) {
    if (r.art === "fehlt") {
      inhalt.replaceChildren(element("p", { klasse: "leise", text: "Noch keine Daten. Sie erscheinen, sobald ein Lauf mit Claude-Aufruf fertig ist oder du ein Guthaben einträgst." }));
      return;
    }
    const teile = [];
    if (r.art === "ok") {
      teile.push(
        element("div", { klasse: "kosten-gross" }, [
          element("strong", { text: dollarText(Math.max(0, r.rest)), klasse: r.warnung ? "kosten-warnung-text" : "" }),
          element("span", { text: " übrig", klasse: "leise" }),
        ]),
        balken(r.anteil, r.warnung),
        element("p", { klasse: "leise", text: `Von ${dollarText(r.start.guthaben)} (Stand ${r.start.datum.split("-").reverse().join(".")}) sind ${dollarText(r.verbraucht)} verbraucht.` }),
      );
      if (r.warnung) teile.push(element("p", { klasse: "kosten-warnung-text", text: "Das Guthaben wird knapp. Bei Anthropic ggf. aufladen und hier den neuen Stand eintragen." }));
    } else {
      teile.push(element("p", { klasse: "leise", text: `Noch kein Startguthaben eingetragen. Bisher gezählt: ${dollarText(r.verbraucht)}.` }));
    }
    teile.push(element("p", { text: `Dieser Monat: ${dollarText(r.monat)}`, klasse: "kosten-monat" }));
    if (r.jeArt.length) {
      teile.push(element("ul", { klasse: "liste kosten-liste" }, r.jeArt.map((a) => element("li", { klasse: "eintrag kosten-zeile" }, [
        element("span", { text: a.name }),
        element("span", { text: `${dollarText(a.kosten)} · ${a.aufrufe} ${a.aufrufe === 1 ? "Aufruf" : "Aufrufe"}`, klasse: "leise" }),
      ]))));
    }
    teile.push(element("p", {
      klasse: "leise kosten-fuss",
      text: `Schätzung nach Listenpreisen für ${"Sonnet 5.5"}; maßgeblich ist die Abrechnung bei Anthropic.${r.modellHinweis ? ` Zuletzt wurde das Modell ${r.modellHinweis} genutzt, dessen Preis weicht evtl. ab.` : ""}`,
    }));
    inhalt.replaceChildren(...teile);
  }

  async function laden() {
    try {
      zeigen(kostenRechnen(await cacheJsonLesen(api, "kosten.json")));
      status.textContent = "";
    } catch (fehler) {
      status.textContent = fehler.message;
    }
  }

  async function guthabenSetzen() {
    const eingabe = await guthabenFragen();
    if (!eingabe) return;
    status.textContent = "Guthaben wird eingetragen … (ca. 20 Sekunden)";
    try {
      const pruefung = await workflowPruefen(api, WORKFLOWS.guthabenSetzen, "Guthaben setzen", hinweis);
      if (!pruefung.kannStarten) { status.textContent = ""; return; }
      const start = await workflowStarten(api, WORKFLOWS.guthabenSetzen, { datum: eingabe.datum, guthaben: String(eingabe.guthaben) });
      const lauf = await aufLaufWarten(api, WORKFLOWS.guthabenSetzen, start, {});
      status.textContent = lauf.conclusion === "success" ? "Guthaben eingetragen." : "Fehlgeschlagen. Details im Log des Workflows „Guthaben setzen“.";
      await laden();
    } catch (fehler) {
      status.textContent = fehler.message;
    }
  }

  const karte = element("section", { klasse: "kosten-karte" }, [
    element("div", { klasse: "zeile" }, [
      element("h3", { text: "Kosten" }),
      neuLadenKnopf(() => laden(), "Aktualisieren"),
    ]),
    inhalt,
    element("div", { klasse: "zeile aktionen" }, [knopfMitIcon("Guthaben eintragen", SYMBOLE.plus, guthabenSetzen, "knopf knopf-aktion")]),
    hinweis,
    status,
  ]);
  laden();
  return karte;
}
