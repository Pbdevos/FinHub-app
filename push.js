#!/usr/bin/env node
/*
 * Financiële Hub · Web Push zonder dependencies
 * - VAPID-sleutels (ES256, RFC 8292), eenmalig aangemaakt in data/vapid.json
 * - Berichten versleuteld volgens RFC 8291 (aes128gcm)
 * - Abonnementen in data/push.json, met server-side de-duplicatie van berichten
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");

const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uBuf = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
const hkdf = (ikm, salt, info, len) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, len));

/* ---------- VAPID-sleutels ---------- */
function loadOrCreateVapid(file){
  try{
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    if(v && v.publicKey && v.privateKey) return v;
  }catch(e){}
  const d = crypto.randomBytes(32);
  const ec = crypto.createECDH("prime256v1");
  ec.setPrivateKey(d);
  const raw = ec.getPublicKey(); // 65 bytes, ongecomprimeerd
  const jwk = {
    kty: "EC", crv: "P-256",
    x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33, 65)), d: b64u(d),
  };
  // Controleer dat de sleutel geldig is door de publieke helft op te vragen
  const key = crypto.createPrivateKey({ key: jwk, format: "jwk" });
  const keyPub = crypto.createPublicKey(key);
  const pubDer = keyPub.export({ type: "spki", format: "der" });
  const pubRaw = pubDer.subarray(-65);
  const v = { publicKey: b64u(pubRaw), privateKey: d.toString("base64") };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(v));
  return v;
}

function vapidSign(keys, audience, sub){
  const header = { typ: "JWT", alg: "ES256" };
  const payload = { aud: audience, exp: Math.floor(Date.now()/1000) + 12*3600, sub: sub };
  const si = b64u(Buffer.from(JSON.stringify(header))) + "." + b64u(Buffer.from(JSON.stringify(payload)));
  const priv = crypto.createPrivateKey({ key: {
    kty: "EC", crv: "P-256",
    x: b64u(b64uBuf(keys.publicKey).subarray(1, 33)),
    y: b64u(b64uBuf(keys.publicKey).subarray(33, 65)),
    d: b64u(Buffer.from(keys.privateKey, "base64")),
  }, format: "jwk" });
  const sig = crypto.sign("sha256", Buffer.from(si), { key: priv, dsaEncoding: "ieee-p1363" });
  return si + "." + b64u(sig);
}

/* ---------- Versleuteling (RFC 8291, aes128gcm) ----------
 * Vanwege een compatibiliteitsproblem met de browser-ontsleuteling bestaat er
 * een diagnose-modus met zes varianten (A t/m F). De officiële variant is A;
 * als bij de diagnose een andere letter op de telefoon verschijnt, is dat de
 * voor de telefoon werkende variant en die wordt dan vastgezet.
 * A: AAD=header, info "WebPush: info\0" + client||server   (RFC-standaard)
 * B: zelfde, maar zonder AAD
 * C: AAD=header, info zonder nulbyte
 * D: zonder AAD, info zonder nulbyte
 * E: AAD=header, info met sleutels in omgekeerde volgorde
 * F: zonder AAD, info met sleutels in omgekeerde volgorde
 */
const PUSH_VARIANTEN = {
  A: { aad: true,  sep: true,  om: false, ceksep: true  },
  B: { aad: false, sep: true,  om: false, ceksep: true  },
  C: { aad: true,  sep: false, om: false, ceksep: true  },
  D: { aad: false, sep: false, om: false, ceksep: true  },
  E: { aad: true,  sep: true,  om: true,  ceksep: true  },
  F: { aad: false, sep: true,  om: true,  ceksep: true  },
  G: { aad: true,  sep: false, om: true,  ceksep: true  },
  H: { aad: false, sep: false, om: true,  ceksep: true  },
  I: { aad: true,  sep: true,  om: false, ceksep: false },
  J: { aad: false, sep: true,  om: false, ceksep: false },
  K: { aad: true,  sep: false, om: false, ceksep: false },
  L: { aad: false, sep: false, om: false, ceksep: false },
  M: { aad: true,  sep: true,  om: true,  ceksep: false },
  N: { aad: false, sep: true,  om: true,  ceksep: false },
  O: { aad: true,  sep: false, om: true,  ceksep: false },
  P: { aad: false, sep: false, om: true,  ceksep: false },
};
function encryptPayload(plaintext, p256dhB64u, authB64u, variant){
  const V = PUSH_VARIANTEN[variant || "A"] || PUSH_VARIANTEN.A;
  const uaPub = b64uBuf(p256dhB64u);
  const as = crypto.createECDH("prime256v1");
  as.generateKeys();
  const asPub = as.getPublicKey(); // 65 bytes, ongecomprimeerd
  const ikm = as.computeSecret(uaPub);
  const info = V.sep
    ? Buffer.concat([Buffer.from("WebPush: info\x00"), V.om ? asPub : uaPub, V.om ? uaPub : asPub])
    : Buffer.concat([Buffer.from("WebPush: info"), V.om ? asPub : uaPub, V.om ? uaPub : asPub]);
  const prk = hkdf(ikm, b64uBuf(authB64u), info, 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(prk, salt, Buffer.concat([Buffer.from(V.ceksep ? "Content-Encoding: aes128gcm\x00" : "Content-Encoding: aes128gcm")]), 16);
  const nonce = hkdf(prk, salt, Buffer.concat([Buffer.from(V.ceksep ? "Content-Encoding: nonce\x00" : "Content-Encoding: nonce")]), 12);
  const rs = Buffer.from([0x00, 0x00, 0x10, 0x00]); // 4096
  const header = Buffer.concat([salt, rs, Buffer.from([0x41]), asPub]);
  if(plaintext.length > 4000) plaintext = plaintext.slice(0, 4000);
  const gcm = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  if(V.aad) gcm.setAAD(header);
  // Eén record = volledige tekst + slotdelimiter 0x01 (laatste, dus enige, record;
  // 0x02 is alleen voor tussenliggende records — RFC 8188 §2.1)
  const ct = Buffer.concat([gcm.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([0x01])])), gcm.final()]);
  return Buffer.concat([header, ct, gcm.getAuthTag()]);
}

/* ---------- Opslag van abonnementen ---------- */
function store(file){
  try{ return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch(e){ return { subs: [], recent: {} }; }
}
function saveStore(file, s){
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, file);
}

/* ---------- Initialisatie ---------- */
module.exports = function init(dataDir, contact){
  const VAPID_FILE = path.join(dataDir, "vapid.json");
  const SUBS_FILE = path.join(dataDir, "push.json");
  fs.mkdirSync(dataDir, { recursive: true });
  const keys = loadOrCreateVapid(VAPID_FILE);
  const contactStr = contact || "mailto:finhub@example.com";

  const db = () => store(SUBS_FILE);

  function addSubscription(sub){
    const s = db();
    if(!s.subs.some(x => x.endpoint === sub.endpoint)){
      s.subs.push({ endpoint: sub.endpoint, keys: sub.keys, sinds: Date.now() });
      saveStore(SUBS_FILE, s);
    }
    return db().subs.length;
  }
  function removeSubscription(endpoint){
    const s = db();
    s.subs = s.subs.filter(x => x.endpoint !== endpoint);
    saveStore(SUBS_FILE, s);
  }

  function sendToOne(sub){
    return new Promise((resolve) => {
      let ep;
      try{ ep = new URL(sub.endpoint); }catch(e){ return resolve({ status: 0, error: "ongeldig endpoint" }); }
      const jwt = vapidSign(keys, ep.origin, contactStr);
      const lib = ep.protocol === "http:" ? http : https;
      const req = lib.request({
        hostname: ep.hostname,
        port: ep.port || (ep.protocol === "http:" ? 80 : 443),
        path: ep.pathname + ep.search,
        method: "POST",
        headers: {
          "TTL": "172800",
          "Urgency": "normal",
          "Authorization": "vapid t=" + jwt + ", k=" + keys.publicKey,
          "Crypto-Key": "p256ecdsa=" + keys.publicKey,
        },
        timeout: 15000,
      }, (res) => { res.resume(); resolve({ status: res.statusCode }); });
      req.on("timeout", () => { req.destroy(new Error("timeout")); });
      req.on("error", (e) => resolve({ status: 0, error: e.message }));
      req.end();
    });
  }

  async function sendToAll(payload, force){
    const tekst = (payload.titel || "") + "|" + (payload.body || "");
    const s = db();
    const nu = Date.now();
    // De-duplicatie: zelfde bericht binnen 30 dagen maar één keer versturen
    if(!force && s.recent[tekst] && nu - s.recent[tekst] < 30*24*3600*1000){
      return { verzonden: 0, mislukt: 0, overgeslagen: 1, details: [] };
    }
    // Inhoud opslaan zodat de service worker die kan ophalen
    s.laatste = { titel: payload.titel || "", body: payload.body || "", tag: payload.tag || "finhub", tijd: nu };
    saveStore(SUBS_FILE, s);
    let verzonden = 0, mislukt = 0;
    const details = [];
    const weg = [];
    for(const sub of s.subs){
      const r = await sendToOne(sub);
      let host = "onbekend";
      try{ host = new URL(sub.endpoint).host; }catch(e){}
      const regel = host + " → " + (r.status || ("fout: " + (r.error || "onbekend")));
      details.push(regel);
      console.log("[push] " + regel + (r.status >= 200 && r.status < 300 ? " (bezorgd aan pushdienst)" : " (MISLUKT)"));
      if(r.status === 404 || r.status === 410) weg.push(sub.endpoint);
      if(r.status >= 200 && r.status < 300) verzonden++; else mislukt++;
    }
    if(weg.length){
      const s2 = db();
      s2.subs = s2.subs.filter(x => !weg.includes(x.endpoint));
      saveStore(SUBS_FILE, s2);
    }
    const s3 = db();
    s3.recent[tekst] = nu;
    const keysRecent = Object.keys(s3.recent);
    if(keysRecent.length > 200) for(const k of keysRecent.sort((a,b)=>s3.recent[a]-s3.recent[b]).slice(0, keysRecent.length-200)) delete s3.recent[k];
    saveStore(SUBS_FILE, s3);
    return { verzonden, mislukt, overgeslagen: 0, details };
  }

  return {
    publicKey: keys.publicKey,
    addSubscription,
    removeSubscription,
    sendToAll,
    aantalAbonnees: () => db().subs.length,
    laatsteMelding: () => db().laatste || null,
  };
};
