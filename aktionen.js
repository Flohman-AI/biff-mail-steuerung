// Bausteine für die Bereiche: Workflows starten und abwarten, Dateien lesen/schreiben.
import { ApiFehler } from "./api.js?v=__VERSION__";
import { CACHE_BRANCH, HAUPT_BRANCH, REPO } from "./config.js?v=__VERSION__";
import { base64ZuText, textZuBase64, workflowHinweis, workflowSeitenLink } from "./hilfen.js?v=__VERSION__";

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

// Startet einen Workflow (workflow_dispatch) und gibt den Startzeitpunkt zurück.
export async function workflowStarten(api, datei, inputs = {}, ref = HAUPT_BRANCH) {
  const start = new Date();
  try {
    await api.anfrage(api.repoPfad(`/actions/workflows/${encodeURIComponent(datei)}/dispatches`), {
      method: "POST",
      body: { ref, inputs },
    });
  } catch (fehler) {
    // 422 beim Start: meist ist der Workflow ausgeschaltet (oder die Eingaben passen nicht).
    if (fehler instanceof ApiFehler && fehler.status === 422) {
      throw new ApiFehler(
        "Der Workflow lässt sich gerade nicht starten. Vielleicht ist er ausgeschaltet: bei GitHub unter Actions prüfen.",
        422,
      );
    }
    throw fehler;
  }
  return start;
}

// Zustand eines Workflows („active“, „disabled_manually“ …). Bei Fehlern null: dann nicht blockieren.
export async function workflowZustand(api, datei) {
  try {
    const daten = await api.anfrage(api.repoPfad(`/actions/workflows/${encodeURIComponent(datei)}`));
    return (daten && daten.state) || null;
  } catch {
    return null;
  }
}

// Zeigt in `ziel` einen Hinweis mit Link, wenn der Workflow nicht aktiv ist, und gibt zurück, ob er
// gestartet werden kann ({ kannStarten, zustand }). Die Seite schaltet nichts selbst ein oder aus (das tut der Bereich Zeitplan).
export async function workflowPruefen(api, datei, name, ziel) {
  const zustand = await workflowZustand(api, datei);
  const text = workflowHinweis(zustand, name);
  ziel.hidden = !text;
  if (!text) {
    ziel.replaceChildren();
    return { kannStarten: true, zustand };
  }
  const link = element("a", {
    text: "Bei GitHub öffnen",
    attribute: { href: workflowSeitenLink(REPO.besitzer, REPO.name, datei), target: "_blank", rel: "noopener noreferrer" },
  });
  ziel.replaceChildren(`${text} Zum Einschalten: Reiter „Zeitplan“ oder bei GitHub unter Actions. `, link);
  return { kannStarten: false, zustand };
}

export async function letzteLaeufe(api, datei, anzahl = 10, ereignis = "") {
  const filter = ereignis ? `&event=${encodeURIComponent(ereignis)}` : "";
  const daten = await api.anfrage(
    api.repoPfad(`/actions/workflows/${encodeURIComponent(datei)}/runs?per_page=${anzahl}${filter}`),
  );
  return (daten && daten.workflow_runs) || [];
}

// Wartet auf den Lauf, der nach `start` per Hand gestartet wurde, bis er fertig ist.
// beiStatus(lauf | null, sekunden) wird bei jeder Abfrage aufgerufen.
export async function aufLaufWarten(api, datei, start, { beiStatus = () => {}, takt = 4000, maxMs = 15 * 60000, warteFn = warte } = {}) {
  const grenze = start.getTime() - 10000; // Uhren können leicht abweichen
  const begonnen = Date.now();
  let lauf = null;
  while (Date.now() - begonnen < maxMs) {
    await warteFn(takt);
    const laeufe = await letzteLaeufe(api, datei, 5, "workflow_dispatch");
    const kandidat = lauf
      ? laeufe.find((l) => l.id === lauf.id)
      : laeufe.find((l) => new Date(l.created_at).getTime() >= grenze);
    if (kandidat) lauf = kandidat;
    beiStatus(lauf, Math.round((Date.now() - begonnen) / 1000));
    if (lauf && lauf.status === "completed") return lauf;
  }
  throw new ApiFehler("Der Lauf dauert ungewöhnlich lange. Bitte später neu laden.");
}

// Datei aus dem privaten Repo lesen: { text, sha } oder null, wenn es sie (noch) nicht gibt.
export async function dateiLesen(api, pfad, ref = HAUPT_BRANCH) {
  try {
    const daten = await api.anfrage(
      api.repoPfad(`/contents/${pfad.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`),
    );
    return { text: base64ZuText(daten.content), sha: daten.sha };
  } catch (fehler) {
    if (fehler instanceof ApiFehler && fehler.status === 404) return null;
    throw fehler;
  }
}

export async function cacheJsonLesen(api, name) {
  const datei = await dateiLesen(api, name, CACHE_BRANCH);
  if (!datei) return null;
  try {
    return JSON.parse(datei.text);
  } catch {
    return null;
  }
}

// Datei schreiben (Commit). sha = Stand beim Laden; hat sich die Datei inzwischen geändert,
// lehnt GitHub ab (409) – dann wird nichts überschrieben.
export async function dateiSchreiben(api, pfad, text, sha, nachricht, branch = HAUPT_BRANCH) {
  return api.anfrage(api.repoPfad(`/contents/${pfad.split("/").map(encodeURIComponent).join("/")}`), {
    method: "PUT",
    body: { message: nachricht, content: textZuBase64(text), sha, branch },
  });
}

// Kleine DOM-Helfer (nur textContent, nie innerHTML).
export function element(tag, { text, klasse, attribute } = {}, kinder = []) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (klasse) el.className = klasse;
  for (const [k, v] of Object.entries(attribute || {})) el.setAttribute(k, v);
  for (const kind of kinder) if (kind) el.append(kind);
  return el;
}

export function knopf(text, beiKlick, klasse = "knopf") {
  const b = element("button", { text, klasse, attribute: { type: "button" } });
  b.addEventListener("click", beiKlick);
  return b;
}

// Kleines Strich-Icon (24er-Raster) als SVG.
export function symbol(pfadDaten, groesse = 18) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(groesse));
  svg.setAttribute("height", String(groesse));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const pfad = document.createElementNS("http://www.w3.org/2000/svg", "path");
  pfad.setAttribute("d", pfadDaten);
  svg.append(pfad);
  return svg;
}

export const SYMBOLE = Object.freeze({
  start: "M7 4.5v15l12-7.5z",
  testlauf: "M9 3h6M10 3v6l-5 9.2A2 2 0 0 0 6.8 21h10.4a2 2 0 0 0 1.8-2.8L14 9V3",
  haken: "m5 12.5 4.5 4.5L19 7.5",
  zurueck: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  neuLaden: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  mail: "M4 6h16v12H4zM4.5 7l7.5 6 7.5-6",
  flamme: "M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  kommentar: "M5 5h14v10h-8.5L6 19v-4H5z",
  stift: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  papierkorb: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10 11v6M14 11v6",
  schliessen: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
});

// Knopf mit Icon vor dem Text; Klassen wie bei `knopf`.
export function knopfMitIcon(text, symbolDaten, beiKlick, klasse = "knopf") {
  const b = element("button", { klasse: `${klasse} knopf-icon${symbolDaten === SYMBOLE.start ? " icon-voll" : ""}`, attribute: { type: "button" } }, [symbol(symbolDaten), element("span", { text })]);
  b.addEventListener("click", beiKlick);
  return b;
}

// „Neu laden“: runder Pfeil-Knopf, der sich beim Laden dreht. `beiKlick` darf ein Promise liefern.
export function neuLadenKnopf(beiKlick, beschriftung = "Neu laden") {
  const svg = symbol(SYMBOLE.neuLaden);
  const b = element("button", { klasse: "neu-laden-knopf", attribute: { type: "button" } }, [svg, element("span", { text: beschriftung })]);
  b.addEventListener("click", async () => {
    if (b.classList.contains("dreht")) return;
    b.classList.add("dreht");
    const start = Date.now();
    try {
      await beiKlick();
    } finally {
      setTimeout(() => b.classList.remove("dreht"), Math.max(0, 600 - (Date.now() - start)));
    }
  });
  return b;
}

// --- Hinweis auf API-Kosten --------------------------------------------------------------

// Aktionen, die die Claude API aufrufen (Tokens = Kosten), brauchen eine ausdrückliche Bestätigung
// in einem Pop-up. Abbrechen, Escape und Tippen neben das Fenster lehnen ab.
export function tokenWarnungText(beschreibung) {
  return `Diese Aktion ruft die Claude API auf und verbraucht Tokens (kostet Geld).\n\n${beschreibung}`;
}

// Allgemeines Bestätigungs-Pop-up: Promise<boolean>. Abbrechen ist vorausgewählt.
export function bestaetigen(titel, absaetze, jaText = "Fortfahren") {
  return new Promise((fertig) => {
    const dialog = document.createElement("dialog");
    dialog.className = "token-dialog";
    dialog.setAttribute("aria-labelledby", "token-dialog-titel");
    let antwort = false;
    const abbrechen = knopf("Abbrechen", () => dialog.close(), "knopf knopf-zweitrangig");
    const weiter = knopf(jaText, () => { antwort = true; dialog.close(); });
    dialog.append(
      element("h2", { text: titel, attribute: { id: "token-dialog-titel" } }),
      ...absaetze.map((absatz) => element("p", { text: absatz })),
      element("div", { klasse: "token-dialog-knoepfe" }, [abbrechen, weiter]),
    );
    dialog.addEventListener("click", (ereignis) => { if (ereignis.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => { dialog.remove(); fertig(antwort); });
    document.body.append(dialog);
    dialog.showModal();
    abbrechen.focus();
  });
}

export function tokenDialogAnzeigen(beschreibung) {
  return bestaetigen("Das kostet Tokens", tokenWarnungText(beschreibung).split("\n\n"), "Trotzdem ausführen");
}

// `abfrage` ist austauschbar (Tests); Standard ist das Pop-up. Ergebnis: Promise<boolean>.
export function tokenWarnung(beschreibung, abfrage = tokenDialogAnzeigen) {
  return abfrage(beschreibung);
}

// Dauerhafter Hinweis über den Knöpfen, die Tokens kosten.
export function kostenHinweis(text) {
  return element("p", { klasse: "hinweis-box", text: `Kostet Tokens: ${text}` });
}
