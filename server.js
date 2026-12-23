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

const PORT = Number(process.env.PORT || 8322);
const BUILD = "b43"; // build-nummer, zichtbaar via /api/health
const HOST = process.env.HOST || "0.0.0.0";
const PUB = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");
const DEFAULT_CONFIG_FILE = path.join(__dirname, "config.default.json");
const CONFIG_FILE = path.join(DATA_DIR, "config.json");
const DEMO_FILE = path.join(DATA_DIR, "demo.json");

const push = require("./push.js")(DATA_DIR, process.env.PUSH_CONTACT);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function loadRuntimeConfig() {
  const base = readJson(DEFAULT_CONFIG_FILE, {});
  const custom = readJson(CONFIG_FILE, {});
  return {
    ...base,
    ...custom,
    people: Array.isArray(custom.people) ? custom.people : (base.people || []),
    kids: Array.isArray(custom.kids) ? custom.kids : (base.kids || []),
    settings: { ...(base.settings || {}), ...(custom.settings || {}) },
    presentation: { ...(base.presentation || {}), ...(custom.presentation || {}) },
    entries: Array.isArray(custom.entries) ? custom.entries : (base.entries || []),
    demo: readJson(DEMO_FILE, null),
  };
}

function entryTotal(entry, config) {
  const people = config.people || [];
  const kids = config.kids || [];
  return [
    ...people.map((person) => Number(entry[person.entryKey]) || 0),
    ...kids.map((kid) => Number(entry[kid.key]) || 0),
    Number(entry.spaar) || 0,
    Number(entry.bux) || 0,
    Number(entry.ing) || 0,
  ].reduce((total, value) => total + value, 0);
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

function merge(incoming) {
  const cur = loadState() || { entries: [], settings: null, settingsUpdatedAt: 0 };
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
  if ((incoming.settingsUpdatedAt || 0) > (cur.settingsUpdatedAt || 0)) {
    cur.settings = incoming.settings;
    cur.settingsUpdatedAt = incoming.settingsUpdatedAt;
  }
  const iv = incoming.vooruit;
  if (iv && iv.jaar && iv.maand) {
    if (!cur.vooruit || cur.vooruit.jaar !== iv.jaar || cur.vooruit.maand !== iv.maand
        || (iv.updatedAt || 0) >= (cur.vooruit.updatedAt || 0)) cur.vooruit = iv;
  }
  saveState(cur);
  dagSnapshot(); // dagelijkse backup van state.json (nieuwste 30 blijven staan)
  return cur;
}

/* ---------- Planner: push op de vastlegdag om 17:00 lokale tijd ---------- */
const MAANDEN_NL = ["januari","februari","maart","april","mei","juni","juli","augustus","september","oktober","november","december"];
const PLANNER_FILE = path.join(DATA_DIR, "planner.json");
const VASTLEG_UUR = Number(process.env.VASTLEG_UUR || 17);

function plannerTick() {
  try {
    const st = loadState();
    if (!st) return;
    const set = st.settings || {};
    const autoDag = set.autoDag || 6;
    const meldUur = Number(set.vastlegUur) || VASTLEG_UUR; // tijdstip staat in de app-instellingen
    const nu = new Date();
    const j = nu.getFullYear(), m = nu.getMonth() + 1, d = nu.getDate();
    // dag 29-31: in kortere maanden geldt de laatste dag van de maand
    const effDag = Math.min(autoDag, new Date(j, m, 0).getDate());
    if (d < effDag || nu.getHours() < meldUur) return;
    const vandaag = j + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    let planner = {};
    try { planner = JSON.parse(fs.readFileSync(PLANNER_FILE, "utf8")); } catch (e) {}
    if (planner.vastlegPush === vandaag) return; // vandaag al gedaan
    // Alleen een melding als de maand daadwerkelijk is doorgevoerd; anders
    // afwachten (de app voert de maand automatisch door zodra iemand die dag
    // de app opent) — de melding volgt dan vanzelf bij de volgende controle.
    const entry = (st.entries || []).find((e) => e.jaar === j && e.maand === m);
    if (!entry) return;
    const naam = MAANDEN_NL[m - 1];
    const payload = { titel: "Financiële Hub",
      body: "✅ " + naam + " " + j + " is doorgevoerd — totaal " +
        "€" + Math.round(entryTotal(entry, loadRuntimeConfig()))
          .toLocaleString("nl-NL") + ".",
      tag: "finhub-vastleg" };
    Promise.resolve(push.sendToAll(payload))
      .then((r) => {
        console.log("[planner] vastleg-push: " + r.verzonden + " verstuurd, " + r.mislukt + " mislukt");
        fs.writeFileSync(PLANNER_FILE, JSON.stringify({ vastlegPush: vandaag }));
      })
      .catch((e) => console.log("[planner] vastleg-push mislukt: " + e.message));
  } catch (e) { /* plannerfouten mogen de server niet platleggen */ }
}
setInterval(plannerTick, 60 * 1000).unref?.();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  res.setHeader("Cache-Control", "no-store");

  if (url.pathname === "/api/state") {
    if (req.method === "GET") {
      const s = loadState();
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(s || { entries: [], settings: null, settingsUpdatedAt: 0, vooruit: null }));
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
      const result = await push.sendToAll({ titel: body.titel, body: body.body || "", tag: body.tag || "finhub" }, body.force === true);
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
    return res.end(JSON.stringify({ abonnees: push.aantalAbonnees() }));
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
