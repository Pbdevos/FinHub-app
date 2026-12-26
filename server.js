#!/usr/bin/env node
/*
 * Financiële Hub · thuisserver (pure Node.js, geen dependencies)
 * Serveert de PWA uit ./public en bewaart de cijfers in ./data/state.json.
 * API: GET/POST /api/state (merge: nieuwste wijziging wint; opmerkingen
 * worden samengevoegd en verwijderingen blijven via "grafen" definitief),
 * GET /api/health.
 * Gebruik: PORT=8322 node server.js
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const {cleanId, validateNewPot, validateNewKid, mergePots, mergeKids, mergeDeletions, mergeSettings} = require("./pots.js");
const {MAANDEN} = require("./mijlpalen.js");

const PORT = Number(process.env.PORT || 8322);
const BUILD = "b58"; // build-nummer, zichtbaar via /api/health
const HOST = process.env.HOST || "0.0.0.0";
const PUB = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const DEFAULT_CONFIG_FILE = path.join(__dirname, "config.default.json");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const DEMO_FILE = path.join(DATA_DIR, "demo.json");
const DEMO_DEFAULT_FILE = path.join(__dirname, "demo.default.json");

const push = require("./push.js")(DATA_DIR, process.env.PUSH_CONTACT);
const auth = require("./auth.js")(DATA_DIR);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function configuredKids() {
  const base = readJson(DEFAULT_CONFIG_FILE, {});
  const custom = readJson(CONFIG_FILE, {});
  return Array.isArray(custom.kids) ? custom.kids : (base.kids || []);
}

function loadRuntimeConfig() {
  const base = readJson(DEFAULT_CONFIG_FILE, {});
  const custom = readJson(CONFIG_FILE, {});
  const stored = loadState();
  const configuredPots = Array.isArray(custom.pots) ? custom.pots : (base.pots || []);
  const deletedPots = stored?.verwijderdePots || {};
  const deletedKids = stored?.verwijderdeKids || {};
  return {
    ...base,
    ...custom,
    people: Array.isArray(custom.people) ? custom.people : (base.people || []),
    kids: mergeKids(Array.isArray(stored?.kids) ? stored.kids : configuredKids(), [], deletedKids),
    pots: mergePots(Array.isArray(stored?.pots) ? stored.pots : configuredPots, [], deletedPots),
    settings: { ...(base.settings || {}), ...(custom.settings || {}) },
    presentation: { ...(base.presentation || {}), ...(custom.presentation || {}) },
    entries: Array.isArray(custom.entries) ? custom.entries : (base.entries || []),
    demo: readJson(DEMO_FILE, null) || readJson(DEMO_DEFAULT_FILE, null),
  };
}

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8",
};

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return null;
  }
}

function newState() {
  return {entries:[], settings:{}, settingsUpdatedAt:0, pots:[], potsUpdatedAt:0, verwijderdePots:{}, kids:[], kidsUpdatedAt:0, verwijderdeKids:{}, vooruit:null, verwijderd:{}, releases:[], releasesUpdatedAt:0};
}

function saveState(s) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = STATE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, STATE_FILE);
}

const BACKUP_DIR = path.join(DATA_DIR, "backups");
function dagSnapshot() {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const d = new Date();
    const naam = "state-" + d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0") + ".json";
    const bestand = path.join(BACKUP_DIR, naam);
    if (fs.existsSync(bestand)) return; // vandaag al een snapshot
    const s = loadState();
    if (!s || !(s.entries || []).length) return; // alleen als er data is
    fs.writeFileSync(bestand, JSON.stringify(s));
    const lijst = fs.readdirSync(BACKUP_DIR)
      .filter((f) => /^state-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    while (lijst.length > 30) fs.unlinkSync(path.join(BACKUP_DIR, lijst.shift()));
  } catch (e) { console.log("[backup] " + e.message); }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = "";
    req.on("data", (c) => { buf += c; if (buf.length > 5e6) req.destroy(); });
    req.on("end", () => { try { resolve(JSON.parse(buf || "{}")); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}

const eKey = (e) => `${e.jaar}-${e.maand}`;

function mergeComments(a, b, delA, delB) {
  const del = new Set([...(delA || []), ...(delB || [])]);
  const map = {};
  for (const c of a || []) map[c.id] = c;
  for (const c of b || []) if (!map[c.id] || (c.tijd || 0) > (map[c.id].tijd || 0)) map[c.id] = c;
  return Object.values(map).filter((c) => !del.has(c.id)).sort((x, y) => (x.tijd || 0) - (y.tijd || 0));
}
function mergeDeleted(a, b) {
  return [...new Set([...(a || []), ...(b || [])])];
}

function commentItems(entries, vooruit) {
  return [...(entries || []), ...(vooruit ? [vooruit] : [])].flatMap(entry =>
    (Array.isArray(entry.comments) ? entry.comments : [])
      .filter(comment => comment && comment.id)
      .map(comment => ({entry, comment})));
}

function sendEventPush(payload) {
  return Promise.resolve()
    .then(() => push.sendToAll(payload))
    .then(result => console.log("[push] " + payload.id + ": " + result.verzonden + " verstuurd, " + result.mislukt + " mislukt"))
    .catch(error => console.log("[push] " + payload.id + " mislukt: " + error.message));
}

function eventPushForComment(entry, comment) {
  const maand = MAANDEN[Number(entry.maand) - 1] || String(entry.maand);
  const tekst = String(comment.tekst || "").trim().slice(0, 500);
  return {
    id:`comment:${comment.id}`,
    titel:`💬 Nieuwe opmerking · ${maand} ${entry.jaar}`,
    body:`${comment.door || "Iemand"} plaatste een opmerking: ${tekst}`,
    tag:`comment-${comment.id}`,
    priority:"high", urgency:"high", ttl:300,
  };
}

function eventPushForSavings(item, type) {
  const isKid = type === "kid";
  const label = isKid ? "kinderpotje" : "spaarpotje";
  return {
    id:`${type}:${item.id}`,
    titel:`${isKid ? "🧒" : "💰"} Nieuw ${label}`,
    body:`${item.naam} is aangemaakt.`,
    tag:`${type}-${item.id}`,
    priority:"high", urgency:"high", ttl:300,
  };
}

const isReleaseMilestone = version => /^v\d+\.\d+(\.\d+)?$/.test(String(version || ""));
// Alleen grote versies (v1.7, v1.8) geven een push; kleine (v1.7.1) niet.
const isGroteRelease = version => /^v\d+\.\d+$/.test(String(version || ""));
function normReleases(list) {
  const map = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== "object" || !isReleaseMilestone(raw.versie)) continue;
    const release = { versie:String(raw.versie), tijd:Number(raw.tijd) || 0, tekst:String(raw.tekst || `🚀 Financiële Hub ${raw.versie} uitgebracht`) };
    const current = map.get(release.versie);
    if (!current || release.tijd >= current.tijd) map.set(release.versie, release);
  }
  return [...map.values()].sort((a, b) => a.tijd - b.tijd);
}
function mergeReleases(localList, remoteList) {
  const map = new Map();
  for (const release of normReleases(localList)) map.set(release.versie, release);
  for (const release of normReleases(remoteList)) {
    const current = map.get(release.versie);
    if (!current || release.tijd >= current.tijd) map.set(release.versie, release);
  }
  return [...map.values()].sort((a, b) => a.tijd - b.tijd);
}

function merge(incoming) {
  const cur = loadState() || { entries: [], settings: null, settingsUpdatedAt: 0 };
  const previousRuntime = loadRuntimeConfig();
  const previousCommentIds = new Set(commentItems([...(previousRuntime.entries || []), ...(cur.entries || [])], cur.vooruit)
    .map(({comment}) => comment.id));
  const previousPotIds = new Set((previousRuntime.pots || []).map(pot => pot.id));
  const previousKidIds = new Set((previousRuntime.kids || []).map(kid => kid.id));
  const ver = cur.verwijderd || {};
  for (const v of incoming.verwijderd || []) ver[v.key] = Math.max(ver[v.key] || 0, v.tijd || 0);
  const map = {};
  for (const e of cur.entries || []) if (!((ver[eKey(e)] || 0) > (e.updatedAt || 0))) map[eKey(e)] = e;
  for (const e of incoming.entries || []) {
    if ((ver[eKey(e)] || 0) > (e.updatedAt || 0)) continue; // verwijderde maand: niet terugplaatsen
    const k = eKey(e);
    if (!map[k]) { map[k] = e; continue; }
    const winnaar = (e.updatedAt || 0) > (map[k].updatedAt || 0) ? e : map[k];
    map[k] = {
      ...winnaar,
      deletedComments: mergeDeleted(map[k].deletedComments, e.deletedComments),
      comments: mergeComments(map[k].comments, e.comments, map[k].deletedComments, e.deletedComments),
    };
  }
  cur.entries = Object.values(map).sort((a, b) => a.jaar * 12 + a.maand - (b.jaar * 12 + b.maand));
  cur.verwijderd = ver;
  const deletedPots = mergeDeletions(cur.verwijderdePots, incoming.verwijderdePots);
  const deletedKids = mergeDeletions(cur.verwijderdeKids, incoming.verwijderdeKids);
  const currentPots = mergePots(cur.pots, [], deletedPots);
  const incomingPots = mergePots([], incoming.pots, deletedPots);
  const pots = mergePots(currentPots, incomingPots, deletedPots);
  const currentKids = mergeKids(Array.isArray(cur.kids) ? cur.kids : configuredKids(), [], deletedKids);
  const incomingKids = mergeKids([], incoming.kids, deletedKids);
  const kids = mergeKids(currentKids, incomingKids, deletedKids);
  const savings = mergeSettings(cur, incoming, [...currentKids, ...currentPots], [...incomingKids, ...incomingPots], [...kids, ...pots]);
  cur.settings = savings.settings;
  cur.settingsUpdatedAt = savings.settingsUpdatedAt;
  cur.kids = savings.pots.filter(item => item.type === "kid");
  cur.pots = savings.pots.filter(item => item.type !== "kid");
  cur.verwijderdePots = deletedPots;
  cur.verwijderdeKids = deletedKids;
  cur.potsUpdatedAt = Math.max(Number(cur.potsUpdatedAt) || 0, Number(incoming.potsUpdatedAt) || 0, ...pots.map(pot => pot.updatedAt || 0));
  cur.kidsUpdatedAt = Math.max(Number(cur.kidsUpdatedAt) || 0, Number(incoming.kidsUpdatedAt) || 0, ...kids.map(kid => kid.updatedAt || 0));
  const oudeReleaseVersies = new Set((cur.releases || []).map(release => release.versie));
  cur.releases = mergeReleases(cur.releases, incoming.releases);
  cur.releasesUpdatedAt = Math.max(Number(cur.releasesUpdatedAt) || 0, Number(incoming.releasesUpdatedAt) || 0, ...cur.releases.map(r => r.tijd || 0));
  for (const release of cur.releases) {
    if (oudeReleaseVersies.has(release.versie) || !isGroteRelease(release.versie)) continue;
    Promise.resolve(push.sendToAll({id:`release:${release.versie}`,
      titel:`🚀 Financiële Hub ${release.versie} uitgebracht`, body:release.tekst,
      tag:`release-${release.versie}`, priority:"high", urgency:"high", ttl:300}))
      .then((r) => console.log("[push] release " + release.versie + ": " + r.verzonden + " verstuurd, " + r.mislukt + " mislukt"))
      .catch((e) => console.log("[push] release " + release.versie + " mislukt: " + e.message));
  }
  const iv = incoming.vooruit;
  if (iv && iv.jaar && iv.maand) {
    if (!cur.vooruit || cur.vooruit.jaar !== iv.jaar || cur.vooruit.maand !== iv.maand
        || (iv.updatedAt || 0) >= (cur.vooruit.updatedAt || 0)) cur.vooruit = iv;
  }
  const newComments = commentItems(cur.entries, cur.vooruit).filter(({entry, comment}) =>
    !previousCommentIds.has(comment.id) && !(Array.isArray(entry.deletedComments) && entry.deletedComments.includes(comment.id)));
  const newPots = pots.filter(pot => !previousPotIds.has(pot.id));
  const newKids = kids.filter(kid => !previousKidIds.has(kid.id));
  saveState(cur);
  dagSnapshot(); // dagelijkse backup van state.json (nieuwste 30 blijven staan)
  for (const {entry, comment} of newComments) sendEventPush(eventPushForComment(entry, comment));
  for (const pot of newPots) sendEventPush(eventPushForSavings(pot, "pot"));
  for (const kid of newKids) sendEventPush(eventPushForSavings(kid, "kid"));
  return cur;
}

/* ---------- Planner: legt zelf vast en pusht op de vastlegdag ---------- */
// De planner (planner.js) legt op de vastlegdag zelf de maand vast als autoPilot
// aan staat en verstuurt daarna één keer per maand de vastleg- en mijlpaalpush.
// Zo werken notificaties ook als er geen app open is; historie-correcties
// triggeren nooit een nieuwe push.
const planner = require("./planner.js")({
  dataDir: DATA_DIR,
  loadState,
  saveState,
  dagSnapshot,
  loadRuntimeConfig,
  push,
  vastlegUur: Number(process.env.VASTLEG_UUR || 17),
});
setInterval(() => planner.tick(), 60 * 1000).unref?.();

const AUTH_PUBLIEK = ["/api/auth/status", "/api/auth/unlock", "/api/auth/admin", "/api/auth/set", "/api/auth/disable"];
const COOKIE_NAAM = "finhub_sessie";

function zetSessieCookie(res, token) {
  res.setHeader("Set-Cookie", `${COOKIE_NAAM}=${token}; HttpOnly; SameSite=Strict; Path=/`);
}

function wisSessieCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE_NAAM}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  res.setHeader("Cache-Control", "no-store");

  if (url.pathname === "/api/auth/status" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(auth.status()));
  }

  if (url.pathname === "/api/auth/unlock" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = auth.unlock(req, body.pin);
      if (!result.ok) {
        res.writeHead(result.status, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: result.error }));
      }
      zetSessieCookie(res, result.token);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true }));
    } catch (e) {
      res.writeHead(400); return res.end("bad request");
    }
  }

  if (url.pathname === "/api/auth/admin" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = auth.unlockAdmin(req, body.code);
      if (!result.ok) {
        res.writeHead(result.status, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: result.error }));
      }
      zetSessieCookie(res, result.token);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, admin: true }));
    } catch (e) {
      res.writeHead(400); return res.end("bad request");
    }
  }

  if (url.pathname === "/api/auth/set" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = auth.setPin(req, body);
      if (!result.ok) {
        res.writeHead(result.status, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: result.error }));
      }
      zetSessieCookie(res, result.token);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true }));
    } catch (e) {
      res.writeHead(400); return res.end("bad request");
    }
  }

  if (url.pathname === "/api/auth/disable" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const result = auth.disable(req, body);
      if (!result.ok) {
        res.writeHead(result.status, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: result.error }));
      }
      auth.verwijderSessie(req);
      wisSessieCookie(res);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true }));
    } catch (e) {
      res.writeHead(400); return res.end("bad request");
    }
  }

  if (url.pathname.startsWith("/api/") && url.pathname !== "/api/health"
      && !AUTH_PUBLIEK.includes(url.pathname) && !auth.authOk(req)) {
    res.writeHead(401, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Ontgrendelen vereist." }));
  }

  if (url.pathname === "/api/demo/reset" && req.method === "POST") {
    try { fs.unlinkSync(DEMO_FILE); } catch {}
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, demo: readJson(DEMO_DEFAULT_FILE, null) }));
  }

  if (url.pathname === "/api/state") {
    if (req.method === "GET") {
      const s = loadState();
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(s || {...newState(), settings:null}));
    }
    if (req.method === "POST") {
      try {
        const incoming = await readBody(req);
        const merged = merge(incoming);
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify(merged));
      } catch (e) {
        res.writeHead(400);
        return res.end("bad request");
      }
    }
    res.writeHead(405);
    return res.end();
  }

  if (url.pathname === "/api/pots" && req.method === "GET") {
    const state = loadState();
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({pots:mergePots(state?.pots, [], state?.verwijderdePots), potsUpdatedAt:Number(state?.potsUpdatedAt) || 0}));
  }

  if (url.pathname === "/api/pots" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const current = loadState() || newState();
      const currentPots = mergePots(current.pots, [], current.verwijderdePots);
      const currentKids = mergeKids(Array.isArray(current.kids) ? current.kids : configuredKids(), [], current.verwijderdeKids);
      const requestedId = cleanId(body.id);
      const existing = currentPots.find(pot => pot.id === requestedId);
      if (existing) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ok:true, pot:existing, state:{...current, pots:currentPots}}));
      }
      const pot = validateNewPot(body, [...currentKids, ...currentPots]);
      const timestamp = Date.now();
      const next = {
        ...current,
        entries:current.entries || [],
        settings:{...(current.settings || {}), [pot.doelKey]:pot.doel, [pot.inlegKey]:pot.inleg},
        settingsUpdatedAt:timestamp,
        pots:[...currentPots, pot],
        potsUpdatedAt:Math.max(timestamp, pot.updatedAt || 0),
        vooruit:current.vooruit || null,
        verwijderd:current.verwijderd || {},
      };
      saveState(next);
      dagSnapshot();
      sendEventPush(eventPushForSavings(pot, "pot"));
      res.writeHead(201, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ok:true, pot, state:next}));
    } catch (error) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({error:error.message || "De spaarpot kon niet worden toegevoegd."}));
    }
  }

  if (url.pathname === "/api/pots/delete" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const id = cleanId(body.id);
      if (id.length < 8 || id.length > 64) throw new Error("Ongeldig spaarpotje.");
      const current = loadState() || newState();
      const timestamp = Date.now();
      const deleted = mergeDeletions(current.verwijderdePots, {[id]:timestamp});
      const next = {
        ...current,
        pots:mergePots(current.pots, [], deleted),
        potsUpdatedAt:Math.max(timestamp, Number(current.potsUpdatedAt) || 0),
        verwijderdePots:deleted,
      };
      saveState(next);
      dagSnapshot();
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ok:true, state:next}));
    } catch (error) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({error:error.message || "De spaarpot kon niet worden verwijderd."}));
    }
  }

  if (url.pathname === "/api/kids" && req.method === "GET") {
    const state = loadState();
    const kids = mergeKids(Array.isArray(state?.kids) ? state.kids : configuredKids(), [], state?.verwijderdeKids);
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({kids, kidsUpdatedAt:Number(state?.kidsUpdatedAt) || 0}));
  }

  if (url.pathname === "/api/kids" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const current = loadState() || newState();
      const currentKids = mergeKids(Array.isArray(current.kids) ? current.kids : configuredKids(), [], current.verwijderdeKids);
      const currentPots = mergePots(current.pots, [], current.verwijderdePots);
      const requestedId = cleanId(body.id);
      const existing = currentKids.find(kid => kid.id === requestedId);
      if (existing) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ok:true, kid:existing, state:{...current, kids:currentKids}}));
      }
      const kid = validateNewKid(body, [...currentKids, ...currentPots]);
      const timestamp = Date.now();
      const next = {
        ...current,
        entries:current.entries || [],
        settings:{...(current.settings || {}), [kid.doelKey]:kid.doel, [kid.inlegKey]:kid.inleg},
        settingsUpdatedAt:timestamp,
        kids:[...currentKids, kid],
        kidsUpdatedAt:Math.max(timestamp, kid.updatedAt || 0),
        vooruit:current.vooruit || null,
        verwijderd:current.verwijderd || {},
      };
      saveState(next);
      dagSnapshot();
      sendEventPush(eventPushForSavings(kid, "kid"));
      res.writeHead(201, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ok:true, kid, state:next}));
    } catch (error) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({error:error.message || "Het kinderpotje kon niet worden toegevoegd."}));
    }
  }

  if (url.pathname === "/api/kids/delete" && req.method === "POST") {
    try {
      const body = await readBody(req);
      const id = cleanId(body.id);
      if (!id || id.length > 64) throw new Error("Ongeldig kinderpotje.");
      const current = loadState() || newState();
      const timestamp = Date.now();
      const deleted = mergeDeletions(current.verwijderdeKids, {[id]:timestamp});
      const currentKids = Array.isArray(current.kids) ? current.kids : configuredKids();
      const next = {
        ...current,
        kids:mergeKids(currentKids, [], deleted),
        kidsUpdatedAt:Math.max(timestamp, Number(current.kidsUpdatedAt) || 0),
        verwijderdeKids:deleted,
      };
      saveState(next);
      dagSnapshot();
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ok:true, state:next}));
    } catch (error) {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({error:error.message || "Het kinderpotje kon niet worden verwijderd."}));
    }
  }

  if (url.pathname === "/api/vapid" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ publicKey: push.publicKey }));
  }

  if (url.pathname === "/api/push-subscribe" && req.method === "POST") {
    try {
      const body = await readBody(req);
      if (!body.subscription || !body.subscription.endpoint || !body.subscription.keys) {
        res.writeHead(400); return res.end("ongeldig abonnement");
      }
      const n = push.addSubscription(body.subscription);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, abonnees: n }));
    } catch (e) {
      res.writeHead(400); return res.end("bad request");
    }
  }

  if (url.pathname === "/api/push-unsubscribe" && req.method === "POST") {
    try {
      const body = await readBody(req);
      if (body.endpoint) push.removeSubscription(body.endpoint);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true }));
    } catch (e) {
      res.writeHead(400); return res.end("bad request");
    }
  }

  if (url.pathname === "/api/push" && req.method === "POST") {
    try {
      const body = await readBody(req);
      if (!body.titel) { res.writeHead(400); return res.end("titel verplicht"); }
      const result = await push.sendToAll({
        id: body.id,
        titel: body.titel,
        body: body.body || "",
        tag: body.tag || "finhub",
        url: body.url || "./",
        priority: body.priority,
        urgency: body.urgency,
        release: body.release,
        type: body.type,
        ttl: body.ttl,
      }, body.force === true);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(result));
    } catch (e) {
      res.writeHead(400); return res.end("bad request");
    }
  }

  if (url.pathname === "/api/laatste-melding" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(push.laatsteMelding() || { titel: "Financiële Hub", body: "Tik om de Financiële Hub te openen.", tag: "finhub" }));
  }

  if (url.pathname === "/api/push-status" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ abonnees: push.aantalAbonnees(), openstaandeRetries: push.openstaandeRetries() }));
  }

  if (url.pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, build: BUILD, time: new Date().toISOString() }));
  }

  if (url.pathname === "/runtime-config.js" && req.method === "GET") {
    const config = loadRuntimeConfig();
    const json = JSON.stringify(config)
      .replace(/</g, "\\u003c")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    return res.end(`window.FINHUB_CONFIG = ${json};`);
  }

  let p = decodeURIComponent(url.pathname);
  if (p === "/" || p === "") p = "/index.html";
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("niet gevonden"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Financiële Hub server draait op http://${HOST}:${PORT}`);
  console.log(`Data: ${STATE_FILE}`);
  console.log(`Push: ${push.aantalAbonnees()} abonnement(s) · VAPID-sleutel ${push.publicKey.slice(0,12)}…`);
});
