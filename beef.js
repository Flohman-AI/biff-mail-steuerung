// Beef-Modus (Dampf ablassen): Fantasie-Antwort zu einer Mail. Sie wird nie gesendet, nie abgelegt und nie
// ins Gedächtnis übernommen. Der Text liegt nur kurz im Daten-Branch, wird hier angezeigt und danach gelöscht.
import { WORKFLOWS } from "./config.js?v=__VERSION__";
import { aufLaufWarten, cacheJsonLesen, element, knopf, knopfMitIcon, SYMBOLE, tokenWarnung, workflowPruefen, workflowStarten } from "./aktionen.js?v=__VERSION__";
import { beefAnzeige } from "./hilfen.js?v=__VERSION__";

const MAX_STICHWORTE = 600;

// Dialog mit Stichwort-Feld. Ergebnis: Text (auch leer) oder null bei Abbruch.
function stichworteFragen() {
  return new Promise((fertig) => {
    const dialog = document.createElement("dialog");
    dialog.className = "token-dialog beef-dialog";
    dialog.setAttribute("aria-labelledby", "beef-titel");
    const feld = element("textarea", {
      attribute: { id: "beef-stichworte", rows: "3", maxlength: String(MAX_STICHWORTE), placeholder: "Optional: Was möchtest du wirklich sagen?" },
    });
    let antwort = null;
    dialog.append(
      element("h2", { text: "Beef-Modus", attribute: { id: "beef-titel" } }),
      element("p", { text: "Claude schreibt dir eine ungefilterte Fantasie-Antwort zu dieser Mail. Sie wird nie gesendet, nicht als Entwurf abgelegt und nicht gemerkt. Nach dem Schließen ist sie gelöscht." }),
      element("label", { text: "Stichworte (optional)", attribute: { for: "beef-stichworte" } }),
      feld,
      element("div", { klasse: "token-dialog-knoepfe" }, [
        knopf("Abbrechen", () => dialog.close(), "knopf knopf-zweitrangig"),
        knopf("Erstellen", () => { antwort = feld.value.trim(); dialog.close(); }),
      ]),
    );
    dialog.addEventListener("close", () => { dialog.remove(); fertig(antwort); });
    document.body.append(dialog);
    dialog.showModal();
    feld.focus();
  });
}

// Zeigt die Simulation; beim Schließen wird der Text im Daten-Branch gelöscht (best effort).
function ergebnisZeigen(api, text) {
  const dialog = document.createElement("dialog");
  dialog.className = "token-dialog beef-dialog beef-ergebnis";
  dialog.setAttribute("aria-labelledby", "beef-ergebnis-titel");
  dialog.append(
    element("h2", { text: "Simulation – niemals senden", attribute: { id: "beef-ergebnis-titel" } }),
    element("div", { text, klasse: "beef-text" }),
    element("div", { klasse: "token-dialog-knoepfe" }, [knopf("Schließen und löschen", () => dialog.close())]),
  );
  dialog.addEventListener("close", () => {
    dialog.remove();
    workflowStarten(api, WORKFLOWS.beef, { aktion: "leeren", mail_id: "", stichworte: "" }).catch(() => {});
  });
  document.body.append(dialog);
  dialog.showModal();
}

export function beefKnopf(api, mailId, status, hinweis, sperren) {
  async function starten() {
    if (!(await tokenWarnung("Der Beef-Modus schreibt mit Claude eine Fantasie-Antwort zu dieser Mail: ein API-Aufruf. Die Antwort wird nie gesendet und nicht gespeichert."))) return;
    const stichworte = await stichworteFragen();
    if (stichworte === null) return;
    sperren(true);
    status.textContent = "Beef-Modus läuft … (ca. 30–60 Sekunden)";
    try {
      const pruefung = await workflowPruefen(api, WORKFLOWS.beef, "Beef-Modus", hinweis);
      if (!pruefung.kannStarten) { status.textContent = ""; return; }
      const start = await workflowStarten(api, WORKFLOWS.beef, { aktion: "erstellen", mail_id: mailId, stichworte });
      const lauf = await aufLaufWarten(api, WORKFLOWS.beef, start, {
        beiStatus: (l, s) => { status.textContent = `Beef-Modus läuft … ${s} s`; },
      });
      if (lauf.conclusion !== "success") {
        status.textContent = "Fehlgeschlagen. Details im Log des Workflows „Beef-Modus“ (ohne Inhalte).";
        return;
      }
      const ergebnis = beefAnzeige(await cacheJsonLesen(api, "beef.json"), mailId);
      if (ergebnis.art === "text") {
        status.textContent = "";
        ergebnisZeigen(api, ergebnis.text);
      } else {
        status.textContent = ergebnis.art === "nicht-gefunden"
          ? "Die Mail wurde im Postfach nicht gefunden."
          : "Das Ergebnis konnte nicht gelesen werden. Bitte noch einmal versuchen.";
      }
    } catch (fehler) {
      status.textContent = fehler.message;
    } finally {
      sperren(false);
    }
  }
  return knopfMitIcon("Beef-Modus", SYMBOLE.flamme, starten, "knopf knopf-aktion");
}
