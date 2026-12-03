// Beleg-Suche: „Wann habe ich was geschrieben?“ Sucht ein Stichwort in den Mail-Ordnern (nur lesend, keine Tokens).
// Das Ergebnis (belege.json) liegt nur kurz im Daten-Branch und läuft nach 24 Stunden von selbst ab.
import { WORKFLOWS } from "./config.js?v=__VERSION__";
import { aufLaufWarten, cacheJsonLesen, element, knopf, workflowPruefen, workflowStarten } from "./aktionen.js?v=__VERSION__";
import { belegAnzeige, belegStichwort } from "./hilfen.js?v=__VERSION__";

export function belegBereich(api) {
  const status = element("p", { klasse: "status", attribute: { role: "status", "aria-live": "polite" } });
  const hinweis = element("p", { klasse: "hinweis", attribute: { hidden: "" } });
  const liste = element("ul", { klasse: "liste belege" });
  const feld = element("input", {
    attribute: { id: "beleg-stichwort", type: "search", placeholder: "Stichwort, z. B. Februar", "aria-label": "Stichwort für die Beleg-Suche", autocomplete: "off", maxlength: "60" },
  });
  let laeuft = false;
  const suchKnopf = knopf("Im Postfach suchen", () => suchen());
  feld.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); suchen(); } });

  function zeigen(ergebnis) {
    if (ergebnis.art !== "liste") { liste.replaceChildren(); return; }
    liste.replaceChildren(...ergebnis.treffer.map((t) => element("li", { klasse: "eintrag beleg" }, [
      element("div", { klasse: "beleg-kopf" }, [
        element("strong", { text: t.zeit || "ohne Datum" }),
        element("span", { text: t.richtung, klasse: `chip beleg-${t.richtung === "Michael" ? "eigen" : "andere"}` }),
        element("span", { text: t.ordner, klasse: "leise" }),
      ]),
      element("div", { text: t.betreff || "(ohne Betreff)", klasse: "beleg-betreff" }),
      t.auszug ? element("div", { text: t.auszug, klasse: "leise beleg-auszug" }) : null,
    ].filter(Boolean))));
  }

  async function suchen() {
    const stichwort = belegStichwort(feld.value);
    if (!stichwort) { status.textContent = "Bitte ein Stichwort mit 2 bis 60 Zeichen eingeben."; return; }
    if (laeuft) return;
    laeuft = true;
    suchKnopf.disabled = true;
    liste.replaceChildren();
    status.textContent = "Suche läuft … (ca. 30–60 Sekunden)";
    try {
      const pruefung = await workflowPruefen(api, WORKFLOWS.belegSuche, "Beleg-Suche", hinweis);
      if (!pruefung.kannStarten) { status.textContent = ""; return; }
      const start = await workflowStarten(api, WORKFLOWS.belegSuche, { stichwort });
      const lauf = await aufLaufWarten(api, WORKFLOWS.belegSuche, start, {
        beiStatus: (l, s) => { status.textContent = `Suche läuft … ${s} s`; },
      });
      if (lauf.conclusion !== "success") {
        status.textContent = "Fehlgeschlagen. Details im Log des Workflows „Beleg-Suche“ (ohne Inhalte).";
        return;
      }
      const ergebnis = belegAnzeige(await cacheJsonLesen(api, "belege.json"), stichwort);
      if (ergebnis.art === "fehlt") status.textContent = "Das Ergebnis konnte nicht gelesen werden. Bitte noch einmal versuchen.";
      else if (ergebnis.art === "leer") status.textContent = "Keine Treffer im Postfach.";
      else {
        status.textContent = `${ergebnis.treffer.length} ${ergebnis.treffer.length === 1 ? "Treffer" : "Treffer"}, neueste zuerst. Die Liste verschwindet nach 24 Stunden.`;
        zeigen(ergebnis);
      }
    } catch (fehler) {
      status.textContent = fehler.message;
    } finally {
      laeuft = false;
      suchKnopf.disabled = false;
    }
  }

  return element("details", { klasse: "beleg-suche" }, [
    element("summary", { text: "Belege im Postfach suchen" }),
    element("p", { klasse: "leise", text: "Wann habe ich was geschrieben? Sucht in gesendeten und empfangenen Mails, ohne Tokens, ohne etwas zu verändern." }),
    element("label", { text: "Stichwort", attribute: { for: "beleg-stichwort" } }),
    feld,
    suchKnopf,
    hinweis,
    status,
    liste,
  ]);
}
