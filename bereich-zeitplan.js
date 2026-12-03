// Bereich „Zeitplan“: automatischen Lauf (agent.yml) an- und ausschalten (#28) und den Zeitplan
// (cron in agent.yml) selbst bestimmen. Der Zeitplan wird als Commit auf main gespeichert; dafür braucht
// der Token die Berechtigung „Workflows: Read and write“.
import { ApiFehler } from "./api.js?v=__VERSION__";
import { WORKFLOWS } from "./config.js?v=__VERSION__";
import { SYMBOLE, bestaetigen, dateiLesen, dateiSchreiben, element, knopf, knopfMitIcon, letzteLaeufe, tokenWarnung } from "./aktionen.js?v=__VERSION__";
import {
  TAKTE, cronAusYaml, cronBauen, cronInYaml, cronParsen, laeufeProMonat, laufStatusText, naechsterGeplanterLauf,
  stundenAusFenster, stundenFenster, stundenZuLokal, stundenZuUtc, zeitDeutsch,
} from "./hilfen.js?v=__VERSION__";

const AGENT_DATEI = ".github/workflows/agent.yml";
const STANDARD = { takt: 20, von: 6, bis: 22, tage: [0, 1, 2, 3, 4, 5, 6] };
const WOCHENTAGE = [[1, "Mo"], [2, "Di"], [3, "Mi"], [4, "Do"], [5, "Fr"], [6, "Sa"], [0, "So"]];
const FREI_MINUTEN = 2000;
const zweistellig = (n) => String(n).padStart(2, "0");

// Abstand der Geräte-Zeitzone zu UTC in ganzen Stunden (Deutschland: 1 bzw. 2).
function versatz() {
  return Math.round(-new Date().getTimezoneOffset() / 60);
}

function plaeneGleich(a, b) {
  return a.takt === b.takt && a.von === b.von && a.bis === b.bis && a.tage.join() === b.tage.join();
}

function planText(p) {
  const tage = p.tage.length === 7 ? "täglich" : WOCHENTAGE.filter(([n]) => p.tage.includes(n)).map(([, k]) => k).join(", ");
  const takt = p.takt === 60 ? "stündlich" : `alle ${p.takt} Minuten`;
  const letzteMinute = p.takt === 60 ? "00" : zweistellig(60 - p.takt);
  return `${takt}, ${tage}, von ${zweistellig(p.von)}:00 bis ${zweistellig(p.bis)}:${letzteMinute} Uhr`;
}

// Plan (lokale Stunden) → Zeitplan in UTC für Cron und Vorschau.
function nachUtc(p) {
  return { takt: p.takt, stunden: stundenZuUtc(stundenAusFenster(p.von, p.bis), versatz()), tage: p.tage };
}

export function starten(api, bereich) {
  bereich.replaceChildren();
  let aktiv = null;
  let gespeichert = { ...STANDARD }; // Plan laut agent.yml (lokale Stunden)
  let bearbeitet = { ...STANDARD };
  let cronText = "";
  let fremderCron = false;
  let letzter = null;
  let belegt = false;

  const zustand = element("p", { klasse: "status", attribute: { role: "status", "aria-live": "polite" } });
  const schalterBox = element("div", { klasse: "karte-innen" });
  const planBox = element("div", { klasse: "karte-innen zeitplan-form" });
  const infoBox = element("div", { klasse: "leise" });

  async function laden() {
    belegt = true;
    zeigen();
    try {
      const pfad = api.repoPfad(`/actions/workflows/${encodeURIComponent(WORKFLOWS.agent)}`);
      const [workflow, laeufe, datei] = await Promise.all([
        api.anfrage(pfad), letzteLaeufe(api, WORKFLOWS.agent, 1, "schedule"), dateiLesen(api, AGENT_DATEI),
      ]);
      aktiv = workflow.state === "active";
      letzter = laeufe[0] || null;
      cronText = datei ? cronAusYaml(datei.text) || "" : "";
      const geparst = cronParsen(cronText);
      const fenster = geparst ? stundenFenster(stundenZuLokal(geparst.stunden, versatz())) : null;
      fremderCron = !(geparst && fenster);
      gespeichert = fremderCron ? { ...STANDARD } : { takt: geparst.takt, von: fenster.von, bis: fenster.bis, tage: geparst.tage };
      bearbeitet = { ...gespeichert, tage: [...gespeichert.tage] };
      zustand.textContent = "";
    } catch (fehler) {
      aktiv = null;
      zustand.textContent = fehler instanceof ApiFehler && fehler.status === 404
        ? "Der Workflow „Agent“ ist noch nicht in main (Ticket #14)."
        : fehler.message;
    }
    belegt = false;
    zeigen();
  }

  // --- Anzeige ----------------------------------------------------------------------------

  function zeigen() {
    zeigenSchalter();
    zeigenPlan();
    zeigenInfo();
  }

  function zeigenSchalter() {
    const an = aktiv === true;
    const knopfSchalter = element("button", {
      klasse: "schalter-knopf",
      attribute: { type: "button", role: "switch", "aria-checked": String(an), "aria-label": "Automatischen Lauf", ...(aktiv === null || belegt ? { disabled: "" } : {}) },
    }, [element("span", { klasse: "schalter-daumen" })]);
    knopfSchalter.addEventListener("click", umschalten);
    schalterBox.replaceChildren(
      element("div", { klasse: "schalter" }, [
        element("div", {}, [
          element("div", { text: "Automatischer Lauf", klasse: "schalter-titel" }),
          element("div", {
            text: aktiv === null ? "Status wird geladen …" : an ? "Eingeschaltet" : "Ausgeschaltet",
            klasse: `schalter-status${an ? " schalter-an" : ""}`,
          }),
        ]),
        knopfSchalter,
      ]),
    );
  }

  function pruefen() {
    const p = bearbeitet;
    if (!p.tage.length) return "Wähle mindestens einen Wochentag.";
    const stunden = stundenAusFenster(p.von, p.bis);
    if (p.tage.length < 7 && stunden.some((h) => h < 3)) {
      return "Mit einzelnen Wochentagen muss das Zeitfenster zwischen 03:00 und 23:59 Uhr liegen, weil der Wochentag in GitHub nach UTC zählt.";
    }
    return "";
  }

  function chip(text, gesetzt, beiKlick) {
    const c = knopf(text, beiKlick, `chip${gesetzt ? " chip-aktiv" : ""}`);
    c.setAttribute("aria-pressed", String(gesetzt));
    return c;
  }

  function stundenAuswahl(id, wert, beschriftung, endeMinute) {
    const auswahl = element("select", { attribute: { id, "aria-label": beschriftung } },
      Array.from({ length: 24 }, (_, h) => element("option", { text: `${zweistellig(h)}:${endeMinute}`, attribute: { value: String(h), ...(h === wert ? { selected: "" } : {}) } })));
    return auswahl;
  }

  function zeigenPlan() {
    if (aktiv === null) { planBox.replaceChildren(); return; }
    const p = bearbeitet;
    const fehler = pruefen();
    const geaendert = !plaeneGleich(p, gespeichert) || fremderCron;
    const von = stundenAuswahl("zp-von", p.von, "Zeitfenster von", "00");
    const bis = stundenAuswahl("zp-bis", p.bis, "Zeitfenster bis", "59");
    von.addEventListener("change", () => { bearbeitet.von = Number(von.value); zeigenPlan(); });
    bis.addEventListener("change", () => { bearbeitet.bis = Number(bis.value); zeigenPlan(); });
    const utc = nachUtc(p);
    const monat = !fehler ? laeufeProMonat(utc) : 0;
    const speichern = knopfMitIcon("Zeitplan speichern", SYMBOLE.haken, () => speichern_(), "knopf");
    speichern.disabled = !!fehler || !geaendert || belegt;
    const zurueck = knopfMitIcon("Zurücksetzen", SYMBOLE.zurueck, () => { bearbeitet = { ...gespeichert, tage: [...gespeichert.tage] }; zeigenPlan(); }, "knopf knopf-leise");
    zurueck.hidden = !geaendert || fremderCron;
    planBox.replaceChildren(...[
      element("h3", { text: "Wann soll er laufen?" }),
      fremderCron ? element("p", { klasse: "hinweis-box", text: `Der Zeitplan in agent.yml (${cronText || "nicht gefunden"}) passt nicht zu diesem Formular. Mit „Zeitplan speichern“ ersetzt du ihn durch deine Auswahl.` }) : null,
      element("div", { klasse: "feld-gruppe" }, [
        element("span", { text: "Takt", klasse: "feld-titel" }),
        element("div", { klasse: "chips", attribute: { role: "group", "aria-label": "Takt" } },
          TAKTE.map((t) => chip(t === 60 ? "stündlich" : `${t} Min.`, p.takt === t, () => { bearbeitet.takt = t; zeigenPlan(); }))),
      ]),
      element("div", { klasse: "feld-gruppe" }, [
        element("span", { text: "Zeitfenster (deine Ortszeit)", klasse: "feld-titel" }),
        element("div", { klasse: "zeit-zeile" }, [
          element("label", { text: "von", attribute: { for: "zp-von" } }), von,
          element("label", { text: "bis", attribute: { for: "zp-bis" } }), bis,
        ]),
      ]),
      element("div", { klasse: "feld-gruppe" }, [
        element("span", { text: "Wochentage", klasse: "feld-titel" }),
        element("div", { klasse: "chips", attribute: { role: "group", "aria-label": "Wochentage" } },
          WOCHENTAGE.map(([nr, kurz]) => chip(kurz, p.tage.includes(nr), () => {
            bearbeitet.tage = p.tage.includes(nr) ? p.tage.filter((x) => x !== nr) : [...p.tage, nr].sort((a, b) => a - b);
            zeigenPlan();
          }))),
      ]),
      fehler
        ? element("p", { klasse: "meldung", text: fehler, attribute: { role: "alert" } })
        : element("div", { klasse: "plan-vorschau" }, [
          element("div", { text: planText(p), klasse: "plan-vorschau-text" }),
          element("div", {
            klasse: monat > FREI_MINUTEN ? "plan-kosten plan-kosten-hoch" : "plan-kosten",
            text: `Etwa ${monat.toLocaleString("de-DE")} Actions-Minuten im Monat${monat > FREI_MINUTEN ? ` – mehr als die ${FREI_MINUTEN.toLocaleString("de-DE")} kostenlosen Minuten privater Repos` : ` (kostenlos sind ${FREI_MINUTEN.toLocaleString("de-DE")})`}.`,
          }),
          element("div", { text: `Cron in UTC: ${cronBauen(utc)}`, klasse: "leise" }),
        ]),
      element("p", { klasse: "leise", text: "Der Zeitplan gilt in UTC. Bei der Zeitumstellung verschiebt sich der Lauf deshalb um eine Stunde." }),
      element("div", { klasse: "zeile" }, [speichern, zurueck]),
    ].filter(Boolean));
  }

  function zeigenInfo() {
    if (aktiv === null) { infoBox.replaceChildren(); return; }
    const geparst = cronParsen(cronText);
    const plan = geparst ? { minutenTakt: geparst.takt, stunden: geparst.stunden, tage: geparst.tage } : null;
    const naechster = aktiv && plan ? naechsterGeplanterLauf(new Date(), plan) : null;
    infoBox.replaceChildren(
      element("p", {
        text: !aktiv ? "Nächster Lauf: keiner, solange ausgeschaltet."
          : naechster ? `Nächster Lauf: ca. ${zeitDeutsch(naechster.toISOString())} (GitHub startet oft einige Minuten später).`
            : "Nächster Lauf: nicht berechenbar.",
      }),
      element("p", {
        text: letzter
          ? `Letzter geplanter Lauf: ${zeitDeutsch(letzter.created_at)} – ${laufStatusText(letzter)}.`
          : "Letzter geplanter Lauf: noch keiner.",
      }),
    );
  }

  // --- Aktionen ---------------------------------------------------------------------------

  async function umschalten() {
    if (aktiv === null || belegt) return;
    if (aktiv) {
      const ok = await bestaetigen("Automatischen Lauf ausschalten?", [
        "Neue Mails werden dann erst verarbeitet, wenn du ihn wieder einschaltest oder den Agent von Hand startest.",
      ], "Ausschalten");
      if (!ok) return;
    } else {
      const takt = fremderCron ? "regelmäßig" : planText(gespeichert);
      if (!(await tokenWarnung(`Der automatische Lauf startet ${takt} und ruft für jede neue Mail in ai_queue die API auf. Ohne neue Mails entstehen keine Tokens.`))) return;
    }
    belegt = true;
    zeigen();
    try {
      const aktion = aktiv ? "disable" : "enable";
      await api.anfrage(api.repoPfad(`/actions/workflows/${encodeURIComponent(WORKFLOWS.agent)}/${aktion}`), { method: "PUT" });
    } catch (fehler) {
      zustand.textContent = fehler.message;
    }
    await laden();
  }

  async function speichern_() {
    if (pruefen() || belegt) return;
    const utc = nachUtc(bearbeitet);
    const cron = cronBauen(utc);
    const ok = await bestaetigen("Zeitplan ändern?", [
      `Neuer Zeitplan: ${planText(bearbeitet)}.`,
      "Das ändert die Datei agent.yml direkt in main. GitHub nutzt den neuen Zeitplan nach wenigen Minuten.",
    ], "Speichern");
    if (!ok) return;
    belegt = true;
    zeigen();
    try {
      const datei = await dateiLesen(api, AGENT_DATEI);
      if (!datei) throw new Error("agent.yml gibt es in main nicht.");
      await dateiSchreiben(api, AGENT_DATEI, cronInYaml(datei.text, cron), datei.sha, "Zeitplan geändert (Steuerseite)");
      await laden();
      zustand.textContent = "Zeitplan gespeichert.";
      return;
    } catch (fehler) {
      zustand.textContent = fehler instanceof ApiFehler && (fehler.status === 403 || fehler.status === 404)
        ? "Nicht gespeichert: Dem Token fehlt vermutlich die Berechtigung „Workflows: Read and write“. Ergänze sie in den Token-Einstellungen bei GitHub."
        : fehler instanceof ApiFehler && fehler.status === 409
          ? "Nicht gespeichert: agent.yml wurde inzwischen geändert. Bitte neu laden."
          : fehler.message;
    }
    belegt = false;
    zeigen();
  }

  bereich.append(
    element("h2", { text: "Zeitplan" }), zustand,
    element("div", { klasse: "zeitplan-karten" }, [schalterBox, planBox]),
    infoBox,
  );
  laden();
}

export function stoppen() {}
