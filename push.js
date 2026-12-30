#!/usr/bin/env node
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");

const b64u = buf => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uBuf = value => {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized + "=".repeat((4 - normalized.length % 4) % 4), "base64");
};
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, len));
const isSuccess = status => status >= 200 && status < 300;
const isGone = status => status === 404 || status === 410;
const RECENT_TTL = 30 * 24 * 3600 * 1000;

function loadOrCreateVapid(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (value && value.publicKey && value.privateKey) return value;
  } catch {}
  const privateKey = crypto.randomBytes(32);
  const ec = crypto.createECDH("prime256v1");
  ec.setPrivateKey(privateKey);
  const raw = ec.getPublicKey();
  const jwk = {
    kty: "EC", crv: "P-256",
    x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33, 65)), d: b64u(privateKey),
  };
  const key = crypto.createPrivateKey({key: jwk, format: "jwk"});
  const publicDer = crypto.createPublicKey(key).export({type: "spki", format: "der"});
  const value = {publicKey: b64u(publicDer.subarray(-65)), privateKey: privateKey.toString("base64")};
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, JSON.stringify(value));
  return value;
}

function vapidSign(keys, audience, sub) {
  const header = {typ: "JWT", alg: "ES256"};
  const payload = {aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub};
  const signingInput = b64u(Buffer.from(JSON.stringify(header))) + "." + b64u(Buffer.from(JSON.stringify(payload)));
  const privateKey = crypto.createPrivateKey({key: {
    kty: "EC", crv: "P-256",
    x: b64u(b64uBuf(keys.publicKey).subarray(1, 33)),
    y: b64u(b64uBuf(keys.publicKey).subarray(33, 65)),
    d: b64u(Buffer.from(keys.privateKey, "base64")),
  }, format: "jwk"});
  const signature = crypto.sign("sha256", Buffer.from(signingInput), {key: privateKey, dsaEncoding: "ieee-p1363"});
  return signingInput + "." + b64u(signature);
}

function encryptPayload(plaintext, p256dhB64u, authB64u) {
  const uaPublic = b64uBuf(p256dhB64u);
  const authSecret = b64uBuf(authB64u);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("Ongeldige p256dh-sleutel");
  if (authSecret.length !== 16) throw new Error("Ongeldig auth-geheim");
  const data = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(String(plaintext), "utf8");
  if (data.length > 3993) throw new Error("Pushbericht is te groot");
  const as = crypto.createECDH("prime256v1");
  as.generateKeys();
  const asPublic = as.getPublicKey();
  const sharedSecret = as.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info"), Buffer.from([0]), uaPublic, asPublic]);
  const ikm = hkdf(sharedSecret, authSecret, keyInfo, 32);
  const salt = crypto.randomBytes(16);
  const cekInfo = Buffer.concat([Buffer.from("Content-Encoding: aes128gcm"), Buffer.from([0])]);
  const nonceInfo = Buffer.concat([Buffer.from("Content-Encoding: nonce"), Buffer.from([0])]);
  const cek = hkdf(ikm, salt, cekInfo, 16);
  const nonce = hkdf(ikm, salt, nonceInfo, 12);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic]);
  const gcm = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([
    gcm.update(Buffer.concat([data, Buffer.from([2])])),
    gcm.final(),
  ]);
  return Buffer.concat([header, encrypted, gcm.getAuthTag()]);
}

function emptyStore() {
  return {subs: [], recent: {}, pending: {}, laatste: null};
}

function store(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const value = parsed && typeof parsed === "object" ? parsed : {};
    return {
      ...value,
      subs: Array.isArray(value.subs) ? value.subs : [],
      recent: value.recent && typeof value.recent === "object" && !Array.isArray(value.recent) ? value.recent : {},
      pending: value.pending && typeof value.pending === "object" && !Array.isArray(value.pending) ? value.pending : {},
    };
  } catch {
    return emptyStore();
  }
}

function saveStore(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const temporary = file + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(value), {mode: 0o600});
  fs.renameSync(temporary, file);
}

module.exports = function init(dataDir, contact, options = {}) {
  const VAPID_FILE = path.join(dataDir, "vapid.json");
  const SUBS_FILE = path.join(dataDir, "push.json");
  fs.mkdirSync(dataDir, {recursive: true});
  const keys = loadOrCreateVapid(VAPID_FILE);
  const contactStr = contact || "mailto:finhub@example.com";
  const retryDelays = Array.isArray(options.retryDelays) && options.retryDelays.length
    ? options.retryDelays.map(Number).filter(value => Number.isFinite(value) && value >= 0)
    : [1000, 5000];
  const delays = retryDelays.length ? retryDelays : [1000, 5000];
  const retryIntervalMs = options.retryIntervalMs === undefined ? 60000 : Number(options.retryIntervalMs);
  const sleep = options.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const now = options.now || Date.now;
  const db = () => store(SUBS_FILE);
  const subscriptionAllowed = options.isSubscriptionAllowed || (() => true);
  let queue = Promise.resolve();
  let retryRunning = false;

  async function isAllowed(sub) {
    try { return await subscriptionAllowed(sub); } catch { return false; }
  }

  function enqueue(operation) {
    const result = queue.then(operation, operation);
    queue = result.catch(() => {});
    return result;
  }

  function recentFor(value, endpoint) {
    const recent = value.recent?.[endpoint];
    return recent && typeof recent === "object" && !Array.isArray(recent) ? recent : {};
  }

  function pendingFor(value, endpoint) {
    const pending = value.pending?.[endpoint];
    return pending && typeof pending === "object" && !Array.isArray(pending) ? pending : {};
  }

  function normalizePayload(input) {
    const source = input && typeof input === "object" ? input : {};
    const release = source.release === true || source.type === "release" ||
      /^release(?::|-|$)/.test(String(source.tag || "")) || /^release:/.test(String(source.id || ""));
    const priority = release || source.priority === "high" || source.urgency === "high" ? "high" : "normal";
    const requestedTtl = Number(source.ttl);
    const payload = {
      id: source.id === undefined || source.id === null ? "" : String(source.id),
      titel: String(source.titel || "Financiële Hub"),
      body: String(source.body || ""),
      tag: String(source.tag || "finhub"),
      url: String(source.url || "./"),
      priority,
      ttl: Number.isFinite(requestedTtl) && requestedTtl >= 0
        ? Math.min(172800, requestedTtl)
        : priority === "high" ? 300 : 172800,
    };
    payload.id = payload.id || crypto.createHash("sha256")
      .update(JSON.stringify([payload.titel, payload.body, payload.tag, payload.url]))
      .digest("hex");
    return payload;
  }

  function removeEndpoint(endpoint) {
    const value = db();
    value.subs = value.subs.filter(sub => sub.endpoint !== endpoint);
    delete value.recent[endpoint];
    delete value.pending[endpoint];
    saveStore(SUBS_FILE, value);
  }

  function addSubscription(sub, identity) {
    if (!sub || typeof sub.endpoint !== "string" || !sub.endpoint || !sub.keys) throw new Error("Ongeldig pushabonnement");
    const value = db();
    const existing = value.subs.find(candidate => candidate.endpoint === sub.endpoint);
    if (existing) {
      existing.keys = sub.keys;
      if (identity?.email) existing.email = identity.email;
    } else value.subs.push({endpoint: sub.endpoint, keys: sub.keys, sinds: now(), email:identity?.email || ""});
    saveStore(SUBS_FILE, value);
    return value.subs.length;
  }

  function removeSubscription(endpoint) {
    removeEndpoint(endpoint);
  }

  function markSuccess(endpoint, id) {
    const value = db();
    const timestamp = now();
    const recent = {...recentFor(value, endpoint), [id]: timestamp};
    for (const [key, time] of Object.entries(recent)) {
      if (timestamp - (Number(time) || 0) > RECENT_TTL) delete recent[key];
    }
    const keysRecent = Object.keys(recent).sort((a, b) => recent[a] - recent[b]);
    while (keysRecent.length > 200) delete recent[keysRecent.shift()];
    value.recent[endpoint] = recent;
    if (value.pending[endpoint]) {
      const pending = {...pendingFor(value, endpoint)};
      delete pending[id];
      if (Object.keys(pending).length) value.pending[endpoint] = pending;
      else delete value.pending[endpoint];
    }
    saveStore(SUBS_FILE, value);
  }

  function schedulePending(endpoint, payload, result, attempts) {
    const value = db();
    const pending = {...pendingFor(value, endpoint)};
    const previous = pending[payload.id];
    const attemptCount = Math.max(Number(previous?.attempts) || 0, Number(attempts) || 0);
    const delay = delays[Math.min(Math.max(attemptCount - 1, 0), delays.length - 1)];
    pending[payload.id] = {
      payload,
      attempts: attemptCount,
      nextAttemptAt: now() + delay,
      lastError: result.error || `HTTP ${result.status || 0}`,
    };
    value.pending[endpoint] = pending;
    saveStore(SUBS_FILE, value);
  }

  function sendToOne(sub, payload) {
    return new Promise(resolve => {
      let endpoint;
      let body;
      let jwt;
      try {
        endpoint = new URL(sub.endpoint);
        if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") throw new Error("ongeldig endpoint");
        const wire = JSON.stringify({
          id: payload.id,
          titel: payload.titel,
          body: payload.body,
          tag: payload.tag,
          url: payload.url,
        });
        body = encryptPayload(wire, sub.keys?.p256dh, sub.keys?.auth);
        jwt = vapidSign(keys, endpoint.origin, contactStr);
      } catch (error) {
        resolve({status: 0, error: error.message});
        return;
      }
      const library = endpoint.protocol === "http:" ? http : https;
      const request = library.request({
        hostname: endpoint.hostname,
        port: endpoint.port || (endpoint.protocol === "http:" ? 80 : 443),
        path: endpoint.pathname + endpoint.search,
        method: "POST",
        headers: {
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          "Content-Length": body.length,
          "TTL": String(payload.ttl),
          "Urgency": payload.priority,
          "Authorization": "vapid t=" + jwt + ", k=" + keys.publicKey,
          "Crypto-Key": "p256ecdsa=" + keys.publicKey,
        },
        timeout: 15000,
      }, response => {
        response.resume();
        resolve({status: response.statusCode});
      });
      request.on("timeout", () => request.destroy(new Error("timeout")));
      request.on("error", error => resolve({status: 0, error: error.message}));
      request.end(body);
    });
  }

  async function deliverWithRetry(sub, payload) {
    const attempts = delays.length + 1;
    let result = {status: 0, error: "onbekend"};
    for (let attempt = 1; attempt <= attempts; attempt++) {
      result = await sendToOne(sub, payload);
      if (isSuccess(result.status)) {
        markSuccess(sub.endpoint, payload.id);
        return result;
      }
      if (isGone(result.status)) {
        removeEndpoint(sub.endpoint);
        return result;
      }
      if (attempt < attempts) await sleep(delays[attempt - 1]);
    }
    schedulePending(sub.endpoint, payload, result, attempts);
    return result;
  }

  function detailFor(sub, result) {
    let host = "onbekend";
    try { host = new URL(sub.endpoint).host; } catch {}
    return host + " → " + (result.status || ("fout: " + (result.error || "onbekend")));
  }

  async function sendToAllUnlocked(input, force) {
    const payload = normalizePayload(input);
    const subscriptions = db().subs.slice();
    let verzonden = 0, mislukt = 0, overgeslagen = 0;
    const details = [];
    for (const sub of subscriptions) {
      if (!await isAllowed(sub)) {
        overgeslagen++;
        continue;
      }
      const recent = recentFor(db(), sub.endpoint);
      const previous = Number(recent[payload.id]) || 0;
      if (!force && previous && now() - previous < RECENT_TTL) {
        overgeslagen++;
        continue;
      }
      const result = await deliverWithRetry(sub, payload);
      const detail = detailFor(sub, result);
      details.push(detail);
      console.log("[push] " + detail + (isSuccess(result.status) ? " (bezorgd aan pushdienst)" : " (MISLUKT)"));
      if (isSuccess(result.status)) verzonden++;
      else mislukt++;
    }
    return {verzonden, mislukt, overgeslagen, details};
  }

  async function retryPendingUnlocked() {
    if (retryRunning) return {verzonden: 0, mislukt: 0, overgeslagen: 0, details: []};
    retryRunning = true;
    try {
      const value = db();
      const due = [];
      for (const [endpoint, device] of Object.entries(value.pending)) {
        for (const [id, record] of Object.entries(pendingFor(value, endpoint))) {
          if ((Number(record.nextAttemptAt) || 0) <= now()) due.push({endpoint, id, record});
        }
      }
      let verzonden = 0, mislukt = 0;
      const details = [];
      for (const item of due) {
        const current = db();
        const sub = current.subs.find(candidate => candidate.endpoint === item.endpoint);
        if (!sub) {
          removeEndpoint(item.endpoint);
          continue;
        }
        if (!await isAllowed(sub)) continue;
        const payload = normalizePayload({...item.record.payload, id: item.id});
        const result = await sendToOne(sub, payload);
        const detail = detailFor(sub, result);
        details.push(detail);
        if (isSuccess(result.status)) {
          markSuccess(item.endpoint, item.id);
          verzonden++;
        } else if (isGone(result.status)) {
          removeEndpoint(item.endpoint);
          mislukt++;
        } else {
          schedulePending(item.endpoint, payload, result, (Number(item.record.attempts) || 0) + 1);
          mislukt++;
        }
      }
      return {verzonden, mislukt, overgeslagen: 0, details};
    } finally {
      retryRunning = false;
    }
  }

  function sendToAll(payload, force) {
    return enqueue(() => sendToAllUnlocked(payload, force === true));
  }

  function retryPending() {
    return enqueue(() => retryPendingUnlocked());
  }

  if (Number.isFinite(retryIntervalMs) && retryIntervalMs > 0) {
    const timer = setInterval(() => {
      retryPending().catch(error => console.log("[push] retry mislukt: " + error.message));
    }, retryIntervalMs);
    timer.unref?.();
  }

  return {
    publicKey: keys.publicKey,
    addSubscription,
    removeSubscription,
    sendToAll,
    retryPending,
    aantalAbonnees: () => db().subs.length,
    openstaandeRetries: () => Object.values(db().pending).reduce((total, device) => total + (device && typeof device === "object" ? Object.keys(device).length : 0), 0),
    laatsteMelding: () => db().laatste || null,
  };
};
