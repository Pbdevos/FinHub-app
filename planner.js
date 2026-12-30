/*
 * Planner: de server legt op de vastlegdag zelf de maand vast (als autoPilot
 * aan staat) en verstuurt de maandelijkse push met de stand en de mijlpalen.
 * Zo komen notificaties ook binnen als er geen app open is. Mijlpalen worden
 * alleen op dit vastlegmoment vastgesteld; het corrigeren van de historie
 * trigger nooit een nieuwe push. Release-pushes (app-updates) lopen via
 * server.js bij de serverstart, met sync als gededupliceerde fallback.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const {MAANDEN, entryTotal, expectedNext, hypoRestAutomatisch, mijlpalenVoorMaand, hypoMijlpaal, HYPO_TEKSTEN} = require("./mijlpalen.js");
const accounts = require("./public/accounts.js");

const MAANDEN_NL = ["januari","februari","maart","april","mei","juni","juli","augustus","september","oktober","november","december"];
const DEBUG_PUSH_INTERVAL = 5 * 60 * 1000;

module.exports = function createPlanner(deps) {
  const {dataDir, loadState, saveState, dagSnapshot, loadRuntimeConfig, push} = deps;
  const now = deps.now || (() => new Date());
  const vastlegUurDefault = Number(deps.vastlegUur) || 17;
  const PLANNER_FILE = path.join(dataDir, "planner.json");

  function leesPlanner() {
    try { return JSON.parse(fs.readFileSync(PLANNER_FILE, "utf8")) || {}; } catch { return {}; }
  }
  function schrijfPlanner(value) {
    fs.mkdirSync(path.dirname(PLANNER_FILE), {recursive: true});
    fs.writeFileSync(PLANNER_FILE, JSON.stringify(value));
  }

  async function tickDebugPush(settings, nu) {
    const planner = leesPlanner();
    if (settings.debugPush !== true) {
      if (planner.debugPushAt === undefined) return;
      delete planner.debugPushAt;
      schrijfPlanner(planner);
      return;
    }
    const previous = Number(planner.debugPushAt) || 0;
    if (previous && nu.getTime() - previous < DEBUG_PUSH_INTERVAL) return;
    const tijd = nu.toLocaleString("nl-NL", {day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit"});
    const payload = {
      id:`debug:${nu.getTime()}`,
      titel:"🛠️ Debug testmelding",
      body:`De debug-push werkt. Tijd: ${tijd}.`,
      tag:"finhub-debug",
      priority:"normal",
      ttl:300,
    };
    const result = await push.sendToAll(payload);
    planner.debugPushAt = nu.getTime();
    schrijfPlanner(planner);
    console.log("[planner] debug-push: " + result.verzonden + " verstuurd, " + result.mislukt + " mislukt");
  }

  async function tick() {
    try {
      let st = loadState();
      if (!st) return;
      const config = loadRuntimeConfig();
      const family = {people: config.people || [], kids: config.kids || [], pots: config.pots || []};
      if (Array.isArray(config.investments)) family.investments = config.investments;
      let settings = {...(config.settings || {}), ...(st.settings || {})};
      const nu = now();
      await tickDebugPush(settings, nu);
      const j = nu.getFullYear(), m = nu.getMonth() + 1, d = nu.getDate();
      const autoDag = Number(settings.autoDag) || 6;
      // dag 29-31: in kortere maanden geldt de laatste dag van de maand
      const effDag = Math.min(autoDag, new Date(j, m, 0).getDate());
      if (d < effDag) return;
      let gewijzigd = false;

      // Hypotheek: maandelijks automatisch bijwerken (spiegelt autoPilot in de app)
      if (settings.hypoAuto !== false) {
        const rest = Math.max(0, Math.round(hypoRestAutomatisch(settings, j, m)));
        if (rest !== Number(settings.hypoRest)) {
          settings = {...settings, hypoRest: rest};
          st = {...st, settings, settingsUpdatedAt: nu.getTime()};
          gewijzigd = true;
        }
      }
      // Auto-pilot: leg de maand zelf vast als die nog ontbreekt. Gebruik de
      // klaargezette vooruit-month als die er is (met eventuele eigen aanpassingen).
      if (settings.autoPilot) {
        const entries = st.entries || [];
        const laatste = entries.slice().sort((a, b) => a.jaar * 12 + a.maand - (b.jaar * 12 + b.maand)).pop() || (accounts.hasActiveCorrections(st.correcties) ? {spaar:0} : null);
        const laatsteIndex = laatste?.jaar && laatste?.maand ? laatste.jaar * 12 + laatste.maand : -Infinity;
        const bestaat = entries.some(e => e.jaar === j && e.maand === m);
        if (!bestaat && laatste && laatsteIndex < j * 12 + m) {
          const vooruitIsActueel = st.vooruit && st.vooruit.jaar === j && st.vooruit.maand === m
            && (Number(st.vooruit.potsUpdatedAt) || 0) >= Math.max(Number(st.correctiesUpdatedAt) || 0, Number(settings.spaarSettingsUpdatedAt) || 0, Number(st.potsUpdatedAt) || 0, Number(st.kidsUpdatedAt) || 0, Number(st.peopleUpdatedAt) || 0, Number(st.investmentsUpdatedAt) || 0);
          const klaar = vooruitIsActueel
            ? {...st.vooruit} : expectedNext(laatste, settings, j, m, family, st.correcties);
          klaar.id = crypto.randomBytes(6).toString("hex");
          klaar.updatedAt = nu.getTime();
          const correcties = accounts.clearCorrections(st.correcties, klaar.updatedAt);
          st = {...st, entries: [...entries, klaar], vooruit: null, correcties,
            correctiesUpdatedAt:Math.max(Number(st.correctiesUpdatedAt) || 0, accounts.correctionsUpdatedAt(correcties))};
          gewijzigd = true;
        }
      }
      if (gewijzigd) { saveState(st); dagSnapshot(); }

      // Maandelijkse push: één keer per maand, op/na de vastlegdag om het
      // ingestelde tijdstip (de "bevestigings-melding" in de app).
      const meldUur = Number(settings.vastlegUur) || vastlegUurDefault;
      if (nu.getHours() < meldUur) return;
      const entry = (st.entries || []).find(e => e.jaar === j && e.maand === m);
      if (!entry) return;
      const maandSleutel = j + "-" + String(m).padStart(2, "0");
      const planner = leesPlanner();
      let plannerGewijzigd = false;
      // Migratie: de oude planner markeerde de vastleg-push per dag (JJJJ-MM-DD).
      if (typeof planner.vastlegPush === "string" && /^\d{4}-\d{2}-\d{2}$/.test(planner.vastlegPush)) {
        const [pj, pm] = planner.vastlegPush.split("-").map(Number);
        planner.vastlegPush = pj + "-" + String(pm).padStart(2, "0");
        if (planner.mijlpaalPush === undefined) planner.mijlpaalPush = planner.vastlegPush;
        plannerGewijzigd = true;
      }
      if (planner.vastlegPush !== maandSleutel) {
        const payload = {id: `vastleg:${maandSleutel}`, titel: "Financiële Hub",
          body: "✅ " + MAANDEN_NL[m - 1] + " " + j + " is doorgevoerd — totaal €" +
            Math.round(entryTotal(entry, family)).toLocaleString("nl-NL") + ".",
          tag: "finhub-vastleg"};
        const r = await push.sendToAll(payload);
        console.log("[planner] vastleg-push: " + r.verzonden + " verstuurd, " + r.mislukt + " mislukt");
        planner.vastlegPush = maandSleutel;
        plannerGewijzigd = true;
      }
      if (planner.mijlpaalPush !== maandSleutel) {
        const sorted = (st.entries || []).slice().sort((a, b) => a.jaar * 12 + a.maand - (b.jaar * 12 + b.maand));
        const entryIndex = sorted.findIndex(e => e.jaar === j && e.maand === m);
        const items = mijlpalenVoorMaand(sorted.slice(0, entryIndex + 1), family, settings, config.presentation);
        const gehaald = hypoMijlpaal(settings);
        const hypoEerder = Math.max(Number(planner.hypoMijlpaal) || 0, Number(settings.hypoMijlpaal) || 0);
        const hypoNieuw = gehaald > hypoEerder;
        if (hypoNieuw) items.push("🏠 " + HYPO_TEKSTEN[gehaald]);
        if (items.length) {
          const getoond = items.slice(0, 3);
          const body = getoond.length === 1 ? getoond[0]
            : getoond.slice(0, 2).join(" · ") + (getoond.length > 2 ? ` (en nog ${getoond.length - 2})` : "");
          const r = await push.sendToAll({id: `mijlpaal:${maandSleutel}`,
            titel: `🎉 Mijlpaal · ${MAANDEN[m - 1]} ${j}`, body, tag: "mijlpaal", priority: "normal"});
          console.log("[planner] mijlpaal-push: " + r.verzonden + " verstuurd, " + r.mislukt + " mislukt");
        }
        if (hypoNieuw) {
          planner.hypoMijlpaal = gehaald;
          settings = {...settings, hypoMijlpaal: gehaald};
          st = {...st, settings, settingsUpdatedAt: nu.getTime()};
          saveState(st);
        }
        planner.mijlpaalPush = maandSleutel;
        plannerGewijzigd = true;
      }
      if (plannerGewijzigd) schrijfPlanner(planner);
    } catch (e) {
      console.log("[planner] " + e.message);
    }
  }

  return {tick};
};
