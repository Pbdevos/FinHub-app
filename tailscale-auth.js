const fs = require("fs");
const net = require("net");

function normalizeEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function isLoopbackAddress(value) {
  const address = String(value || "").split("%")[0];
  if (address === "::1") return true;
  const mapped = address.startsWith("::ffff:") ? address.slice(7) : address;
  return net.isIPv4(mapped) && Number(mapped.split(".")[0]) === 127;
}

function isLoopbackHost(value) {
  const host = String(value || "").trim().toLowerCase();
  return host === "localhost" || isLoopbackAddress(host);
}

function readAllowlist(file) {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  const users = Array.isArray(parsed) ? parsed : parsed?.users;
  if (!Array.isArray(users)) throw new Error("De allowlist moet een users-array bevatten.");
  const result = new Map();
  for (const entry of users) {
    const email = normalizeEmail(entry?.email);
    const profile = String(entry?.profile || "").trim();
    if (!email || !/^[A-Za-z0-9_]{1,64}$/.test(profile)) throw new Error("Elke allowlist-regel vereist een geldig e-mailadres en profiel.");
    if (result.has(email)) throw new Error("Een e-mailadres staat meer dan één keer in de allowlist.");
    result.set(email, profile);
  }
  return result;
}

function createTailscaleAuth(file) {
  const allowlistFile = String(file || "").trim();
  const denied = () => ({ok:false, status:403, error:"Geen toegang voor dit Tailscale-account."});
  const unavailable = () => ({ok:false, status:503, error:"De toegangsconfiguratie is ongeldig of onleesbaar."});
  function authorize(email, getPeople) {
    const normalized = normalizeEmail(email);
    if (!normalized) return null;
    const profile = readAllowlist(allowlistFile).get(normalized);
    if (!profile) return null;
    const people = typeof getPeople === "function" ? getPeople() : getPeople;
    const person = (Array.isArray(people) ? people : []).find(item => !item?.archivedAt && (item.key === profile || item.id === profile));
    return person ? {email:normalized, personKey:person.key} : null;
  }
  function authorizeEmail(email, getPeople) {
    if (!allowlistFile) return {ok:true, identity:null};
    try {
      const identity = authorize(email, getPeople);
      return identity ? {ok:true, identity} : denied();
    } catch {
      return unavailable();
    }
  }
  return {
    enabled:Boolean(allowlistFile),
    authorizeEmail,
    authenticate(req, getPeople) {
      if (!allowlistFile) return {ok:true, identity:null};
      if (!isLoopbackAddress(req.socket?.remoteAddress)) return denied();
      const header = req.headers?.["tailscale-user-login"];
      if (typeof header !== "string") return denied();
      return authorizeEmail(header, getPeople);
    },
  };
}

module.exports = {normalizeEmail, isLoopbackAddress, isLoopbackHost, readAllowlist, createTailscaleAuth};
