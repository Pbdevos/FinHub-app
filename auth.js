const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SESSIE_DUUR = 12 * 3600 * 1000;
const MAX_POGINGEN = 5;
const BLOKKADE_DUUR = 15 * 60 * 1000;

function hashCode(code, salt) {
  return crypto.scryptSync(String(code), salt, 32).toString("hex");
}

function safeEqual(a, b) {
  try {
    const bufA = Buffer.from(String(a), "hex");
    const bufB = Buffer.from(String(b), "hex");
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

module.exports = function createAuth(dataDir) {
  const FILE = path.join(dataDir, "auth.json");
  const sessies = new Map();
  const pogingen = new Map();

  function load() {
    try {
      const value = JSON.parse(fs.readFileSync(FILE, "utf8"));
      return value && typeof value === "object" ? value : null;
    } catch {
      return null;
    }
  }

  function save(value) {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, FILE);
  }

  function status() {
    const a = load();
    return { vereist: Boolean(a && a.pinHash), admin: Boolean(a && a.adminHash) };
  }

  function wachtTijd(ip) {
    const p = pogingen.get(ip);
    if (!p || !p.tot) return 0;
    const rest = p.tot - Date.now();
    if (rest <= 0) { pogingen.delete(ip); return 0; }
    return rest;
  }

  function registreerMislukking(ip) {
    const p = pogingen.get(ip) || { aantal: 0, tot: 0 };
    p.aantal += 1;
    if (p.aantal >= MAX_POGINGEN) {
      p.tot = Date.now() + BLOKKADE_DUUR;
      p.aantal = 0;
    }
    pogingen.set(ip, p);
  }

  function maakSessie(admin) {
    const token = crypto.randomBytes(32).toString("hex");
    sessies.set(token, { admin: Boolean(admin), verloopt: Date.now() + SESSIE_DUUR });
    return token;
  }

  function leesSessie(req) {
    const cookie = String(req.headers.cookie || "");
    const match = cookie.match(/(?:^|;\s*)finhub_sessie=([a-f0-9]{64})(?:;|$)/);
    if (!match) return null;
    const sessie = sessies.get(match[1]);
    if (!sessie) return null;
    if (sessie.verloopt < Date.now()) {
      sessies.delete(match[1]);
      return null;
    }
    return { token: match[1], admin: sessie.admin };
  }

  function verwijderSessie(req) {
    const sessie = leesSessie(req);
    if (sessie) sessies.delete(sessie.token);
  }

  function authOk(req) {
    return status().vereist ? Boolean(leesSessie(req)) : true;
  }

  function unlock(req, pin) {
    const ip = req.socket.remoteAddress || "?";
    const wacht = wachtTijd(ip);
    if (wacht > 0) {
      return { ok: false, status: 429, error: `Te veel pogingen. Probeer over ${Math.ceil(wacht / 1000)} seconden opnieuw.` };
    }
    const a = load();
    if (!a || !a.pinHash) return { ok: false, status: 400, error: "Er is geen code ingesteld." };
    if (!safeEqual(hashCode(pin, a.pinSalt), a.pinHash)) {
      registreerMislukking(ip);
      return { ok: false, status: 401, error: "Onjuiste code." };
    }
    pogingen.delete(ip);
    return { ok: true, token: maakSessie(false) };
  }

  function unlockAdmin(req, code) {
    const ip = req.socket.remoteAddress || "?";
    const wacht = wachtTijd(ip);
    if (wacht > 0) {
      return { ok: false, status: 429, error: `Te veel pogingen. Probeer over ${Math.ceil(wacht / 1000)} seconden opnieuw.` };
    }
    const a = load();
    if (!a || !a.adminHash) return { ok: false, status: 400, error: "Er is geen admin-code ingesteld." };
    if (!safeEqual(hashCode(code, a.adminSalt), a.adminHash)) {
      registreerMislukking(ip);
      return { ok: false, status: 401, error: "Onjuiste admin-code." };
    }
    pogingen.delete(ip);
    return { ok: true, token: maakSessie(true) };
  }

  function setPin(req, body) {
    const a = load();
    const sessie = leesSessie(req);
    if (a && a.pinHash && !(sessie && sessie.admin)) {
      if (!body.huidigePin || !safeEqual(hashCode(body.huidigePin, a.pinSalt), a.pinHash)) {
        return { ok: false, status: 401, error: "De huidige code is onjuist." };
      }
    }
    const pin = String(body.pin || "");
    if (!/^\d{6}$/.test(pin)) {
      return { ok: false, status: 400, error: "De code moet uit precies 6 cijfers bestaan." };
    }
    const adminCode = String(body.adminCode || "");
    if (adminCode.length < 6 || adminCode.length > 128) {
      return { ok: false, status: 400, error: "De admin-code moet tussen 6 en 128 tekens bevatten." };
    }
    const next = {
      pinSalt: crypto.randomBytes(16).toString("hex"),
      adminSalt: crypto.randomBytes(16).toString("hex"),
    };
    next.pinHash = hashCode(pin, next.pinSalt);
    next.adminHash = hashCode(adminCode, next.adminSalt);
    save(next);
    return { ok: true, token: maakSessie(true) };
  }

  function disable(req, body) {
    const a = load();
    if (!a || !a.pinHash) return { ok: true };
    const sessie = leesSessie(req);
    const isAdmin = Boolean(sessie && sessie.admin);
    const pinOk = body.huidigePin && safeEqual(hashCode(body.huidigePin, a.pinSalt), a.pinHash);
    if (!isAdmin && !pinOk) {
      return { ok: false, status: 401, error: "De huidige code is onjuist." };
    }
    try { fs.unlinkSync(FILE); } catch {}
    sessies.clear();
    return { ok: true };
  }

  return { status, authOk, leesSessie, verwijderSessie, unlock, unlockAdmin, setPin, disable };
};
