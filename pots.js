const crypto = require("crypto");

const POT_COLORS = ["#8B5CF6", "#F59E0B", "#EF4444", "#14B8A6", "#6366F1", "#84CC16", "#06B6D4", "#F43F5E", "#A855F7", "#A16207"];
const FIXED_POT_COLORS = ["#2A9AF0", "#38BDF8", "#3AA475", "#FA500F", "#EC4899"];
const isHexColor = value => /^#[0-9a-f]{6}$/i.test(String(value || ""));
const cleanId = value => String(value || "").replace(/[^A-Za-z0-9_]/g, "");
const potKeyForId = id => `pot_${cleanId(id)}`;
const potDoel = (settings, pot) => Math.max(0, Number(settings?.[pot.doelKey] ?? pot.doel) || 0);
const potInleg = (settings, pot) => Math.max(0, Number(settings?.[pot.inlegKey] ?? pot.inleg) || 0);

function freeColor(existing = []) {
  const used = new Set([...FIXED_POT_COLORS, ...existing.map(pot => pot.kleur)].filter(Boolean).map(kleur => String(kleur).toLowerCase()));
  const available = POT_COLORS.filter(kleur => !used.has(kleur.toLowerCase()));
  if (available.length) return available[crypto.randomInt(available.length)];
  let kleur;
  do { kleur = `#${crypto.randomBytes(3).toString("hex")}`; } while (used.has(kleur));
  return kleur;
}

function normalizePot(input, options = {}) {
  if (!input || typeof input !== "object") return null;
  const naam = typeof input.naam === "string" ? input.naam.trim() : "";
  if (!naam || naam.length > 60) return null;
  let id = cleanId(input.id);
  if (!id || id.length < 8 || id.length > 64 || (options.generateId && (options.existing || []).some(pot => pot.id === id))) {
    if (!options.generateId) return null;
    do { id = crypto.randomBytes(12).toString("hex"); } while ((options.existing || []).some(pot => pot.id === id));
  }
  const doel = input.doel === undefined ? 0 : Number(input.doel);
  const inleg = input.inleg === undefined ? 0 : Number(input.inleg);
  if (!Number.isFinite(doel) || doel < 0 || !Number.isFinite(inleg) || inleg < 0) return null;
  if (input.kleur !== undefined && input.kleur !== null && input.kleur !== "" && !isHexColor(input.kleur)) return null;
  const key = potKeyForId(id);
  const timestamp = Number(input.updatedAt) || 0;
  return {
    id, key, entryKey:key, inlegKey:`inleg_${key}`, doelKey:`doel_${key}`, csvKey:key,
    naam, kleur:isHexColor(input.kleur) ? input.kleur : freeColor(options.existing || []),
    doel, inleg,
    createdAt:Number(input.createdAt) || timestamp,
    updatedAt:timestamp,
  };
}

function validateNewPot(input, existing = []) {
  if (existing.length >= 50) throw new Error("Het maximum van 50 spaarpotten is bereikt.");
  const doel = Number(input?.doel), inleg = Number(input?.inleg);
  if (!Number.isFinite(doel) || doel <= 0) throw new Error("Het spaardoel moet een positief bedrag zijn.");
  if (!Number.isFinite(inleg) || inleg < 0) throw new Error("De maandelijkse inleg moet nul of hoger zijn.");
  if (input?.automatisch === true || !input?.kleur) input = {...input, kleur:freeColor(existing)};
  const pot = normalizePot({...input, doel, inleg, createdAt:Date.now(), updatedAt:Date.now()}, {generateId:true, existing});
  if (!pot) throw new Error("Vul een geldige naam van maximaal 60 tekens en een geldige kleur in.");
  return pot;
}

function mergePots(localList, remoteList) {
  const map = new Map();
  for (const raw of Array.isArray(localList) ? localList : []) {
    const pot = normalizePot(raw);
    if (pot) map.set(pot.id, pot);
  }
  for (const raw of Array.isArray(remoteList) ? remoteList : []) {
    const pot = normalizePot(raw);
    if (!pot) continue;
    const current = map.get(pot.id);
    if (!current || pot.updatedAt >= current.updatedAt) map.set(pot.id, pot);
  }
  return [...map.values()];
}

function mergeSettings(local, remote, localPots, remotePots, pots) {
  const lTs = Number(local.settingsUpdatedAt) || 0, rTs = Number(remote.settingsUpdatedAt) || 0;
  const settings = {...((rTs > lTs ? remote.settings : local.settings) || {})};
  const readValue = (side, pot, key) => {
    if (!side) return undefined;
    const fromSettings = side.settings?.[key];
    if (fromSettings !== undefined) return fromSettings;
    return key === pot.doelKey ? side.pot?.doel : side.pot?.inleg;
  };
  for (const pot of pots) {
    const localPot = localPots.find(candidate => candidate.id === pot.id);
    const remotePot = remotePots.find(candidate => candidate.id === pot.id);
    const localSide = {pot:localPot, settings:local.settings};
    const remoteSide = {pot:remotePot, settings:remote.settings};
    const source = !localPot ? remoteSide : !remotePot ? localSide : (remotePot.updatedAt >= localPot.updatedAt ? remoteSide : localSide);
    const other = source === localSide ? remoteSide : localSide;
    const differs = !localPot || !remotePot || localPot.updatedAt !== remotePot.updatedAt;
    for (const key of [pot.doelKey, pot.inlegKey]) {
      const primary = readValue(source, pot, key), secondary = readValue(other, pot, key);
      if (differs ? primary !== undefined : settings[key] === undefined) {
        const value = primary ?? secondary;
        if (value !== undefined) settings[key] = Math.max(0, Number(value) || 0);
      }
    }
  }
  return {
    settings,
    settingsUpdatedAt:Math.max(lTs, rTs),
    pots:pots.map(pot => ({...pot, doel:potDoel(settings, pot), inleg:potInleg(settings, pot)})),
  };
}

module.exports = {POT_COLORS, FIXED_POT_COLORS, isHexColor, cleanId, potKeyForId, potDoel, potInleg, freeColor, normalizePot, validateNewPot, mergePots, mergeSettings};
