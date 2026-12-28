const crypto = require("crypto");

const accounts = require("./public/accounts.js");
const POT_COLORS = ["#8B5CF6", "#F59E0B", "#EF4444", "#14B8A6", "#6366F1", "#84CC16", "#06B6D4", "#F43F5E", "#A855F7", "#A16207"];
const FIXED_POT_COLORS = ["#2A9AF0", "#38BDF8", "#3AA475", "#FA500F", "#EC4899"];
const isHexColor = value => /^#[0-9a-f]{6}$/i.test(String(value || ""));
const cleanId = value => String(value || "").replace(/[^A-Za-z0-9_]/g, "");
const potKeyForId = id => `pot_${cleanId(id)}`;
const kidKeyForId = id => `kid_${cleanId(id)}`;
const safeKey = (value, fallback) => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(String(value || "")) ? String(value) : fallback;
const boolValue = (value, fallback) => value === undefined ? fallback : value === true || value === "true";
const normHistorieMaanden = value => {
  const months = Number(value);
  return Number.isInteger(months) && months >= 1 && months <= 120 ? months : null;
};
const validYear = value => Number.isInteger(Number(value)) && Number(value) >= 1900 && Number(value) <= 9999;
const validMonth = value => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 12;
const potDoel = (settings, pot) => pot?.doelActief === false ? 0 : Math.max(0, Number(settings?.[pot.doelKey] ?? pot.doel) || 0);
const potInleg = (settings, pot) => Math.max(0, Number(settings?.[pot.inlegKey] ?? pot.inleg) || 0);
const kidDoel = (settings, kid) => kid?.doelActief === false ? 0 : Math.max(0, Number(settings?.[kid.doelKey] ?? kid.doel ?? settings?.kindDoel) || 0);
const kidInleg = (settings, kid) => Math.max(0, Number(settings?.[kid.inlegKey] ?? kid.inleg) || 0);
const potRente = (settings, pot) => Math.max(0, Number(pot?.rente ?? 0) || 0);
const kidRente = (settings, kid) => Math.max(0, Number(kid?.rente ?? settings?.kindRente ?? 0) || 0);

function endYear(input) {
  const value = input?.eindJaar ?? input?.volwassen ?? (input?.geboortejaar ? Number(input.geboortejaar) + 18 : null);
  return validYear(value) ? Number(value) : null;
}
function endMonth(input) {
  const value = input?.eindMaand ?? input?.volwassenMaand ?? (input?.geboortejaar || input?.volwassen ? 12 : null);
  return validMonth(value) ? Number(value) : null;
}
function endFields(input) {
  const eindJaar = endYear(input), eindMaand = endMonth(input);
  const fallback = Boolean(eindJaar && eindMaand);
  return {eindJaar, eindMaand, einddatumActief:boolValue(input?.einddatumActief, fallback)};
}
function savingsEndIndex(item) {
  return item?.einddatumActief === true && validYear(item?.eindJaar) && validMonth(item?.eindMaand)
    ? Number(item.eindJaar) * 12 + Number(item.eindMaand) - 1 : null;
}
function renteValue(input) {
  if (input?.rente === undefined || input?.rente === null || input?.rente === "") return undefined;
  const value = Number(input.rente);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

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
  const rente = renteValue(input);
  if (!Number.isFinite(doel) || doel < 0 || !Number.isFinite(inleg) || inleg < 0 || rente === null) return null;
  if (input.kleur !== undefined && input.kleur !== null && input.kleur !== "" && !isHexColor(input.kleur)) return null;
  const key = potKeyForId(id);
  const timestamp = Number(input.updatedAt) || 0;
  return {
    id, key, entryKey:key, inlegKey:`inleg_${key}`, doelKey:`doel_${key}`, csvKey:key,
    naam, kleur:isHexColor(input.kleur) ? input.kleur : freeColor(options.existing || []),
    doel, inleg, rente:rente ?? 0, doelActief:boolValue(input.doelActief, true),
    doelActie:accounts.normalizeDoelActie(input.doelActie, options.generateId ? "markeer" : "opname"),
    doelBestemming:accounts.normalizeDoelBestemming(input.doelBestemming),
    legacyDoelActie:boolValue(input.legacyDoelActie, input.doelActie === undefined && !options.generateId), ...endFields(input),
    liquide:boolValue(input.liquide, true),
    historieVoorAanmaak:boolValue(input.historieVoorAanmaak, false),
    historieMaanden:normHistorieMaanden(input.historieMaanden),
    createdAt:input.createdAt === undefined || input.createdAt === null ? timestamp : Number(input.createdAt) || 0,
    updatedAt:timestamp,
    archivedAt:Number(input.archivedAt) || null,
    archive:input.archive && typeof input.archive === "object" ? input.archive : null,
  };
}

function validateNewPot(input, existing = []) {
  if (existing.length >= 50) throw new Error("Het maximum van 50 spaarpotjes (eigen en kinderpotjes samen) is bereikt.");
  const doelActief = boolValue(input?.doelActief, true);
  const doel = Number(input?.doel ?? 0), inleg = Number(input?.inleg ?? 0), rente = Number(input?.rente ?? 0);
  if (doelActief ? !Number.isFinite(doel) || doel <= 0 : !Number.isFinite(doel) || doel < 0) throw new Error("Het geld-einddoel moet positief zijn wanneer die optie aan staat.");
  if (!Number.isFinite(inleg) || inleg < 0) throw new Error("De maandelijkse inleg moet nul of hoger zijn.");
  if (!Number.isFinite(rente) || rente < 0) throw new Error("De rente moet nul of hoger zijn.");
  const ends = endFields(input);
  if (ends.einddatumActief && (!ends.eindJaar || !ends.eindMaand)) throw new Error("Kies een geldige eindmaand en eindjaar.");
  if (input?.automatisch === true || !input?.kleur) input = {...input, kleur:freeColor(existing)};
  const timestamp = Date.now();
  const pot = normalizePot({...input, doel, inleg, rente, doelActief, ...ends, createdAt:input.createdAt || timestamp, updatedAt:input.updatedAt || timestamp}, {generateId:true, existing});
  if (!pot) throw new Error("Vul een geldige naam van maximaal 60 tekens en geldige potinstellingen in.");
  return pot;
}

function mergeDeletions(local = {}, remote = {}) {
  const result = {...(local || {})};
  for (const [key, value] of Object.entries(remote || {})) result[key] = Math.max(Number(result[key]) || 0, Number(value) || 0);
  return result;
}
function isDeleted(item, deleted = {}) {
  const timestamp = Number(deleted?.[item.id]) || 0;
  return timestamp > 0 && timestamp >= (Number(item.updatedAt) || 0);
}

function mergePots(localList, remoteList, deleted = {}) {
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
  return [...map.values()].filter(pot => !isDeleted(pot, deleted));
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
    pots:pots.map(pot => {
      const hasDoel = pot.doel !== undefined || settings?.[pot.doelKey] !== undefined;
      return {...pot,
        doel:pot.doelActief === false ? pot.doel : (pot.type === "kid" && !hasDoel ? undefined : (pot.type === "kid" ? kidDoel(settings, pot) : potDoel(settings, pot))),
        inleg:pot.type === "kid" ? kidInleg(settings, pot) : potInleg(settings, pot),
      };
    }),
  };
}

function normalizeKid(input, options = {}) {
  if (!input || typeof input !== "object") return null;
  const naam = typeof input.naam === "string" ? input.naam.trim() : "";
  if (!naam || naam.length > 60) return null;
  const legacyKey = cleanId(input.key);
  let id = cleanId(input.id);
  if (options.generateId) {
    if (!id || id.length < 8 || id.length > 64 || (options.existing || []).some(kid => kid.id === id)) {
      do { id = crypto.randomBytes(12).toString("hex"); } while ((options.existing || []).some(kid => kid.id === id));
    }
  } else {
    if (!id && legacyKey) id = `kid_${legacyKey}`;
    if (!id || id.length > 64) return null;
  }
  const key = options.generateId ? kidKeyForId(id) : (legacyKey || kidKeyForId(id));
  const doel = input.doel === undefined ? undefined : Number(input.doel);
  const inleg = input.inleg === undefined ? undefined : Number(input.inleg);
  const rente = renteValue(input);
  if ((doel !== undefined && (!Number.isFinite(doel) || doel < 0)) || (inleg !== undefined && (!Number.isFinite(inleg) || inleg < 0)) || rente === null) return null;
  if (input.kleur !== undefined && input.kleur !== null && input.kleur !== "" && !isHexColor(input.kleur)) return null;
  const timestamp = Number(input.updatedAt) || 0;
  return {
    id, key, entryKey:key, type:"kid", naam,
    kleur:isHexColor(input.kleur) ? input.kleur : (options.generateId ? freeColor(options.existing || []) : "#EC4899"),
    inlegKey:safeKey(input.inlegKey, `inleg_${key}`), doelKey:safeKey(input.doelKey, `doel_${key}`), csvKey:safeKey(input.csvKey, key),
    doel, inleg, rente, doelActief:boolValue(input.doelActief, true),
    doelActie:accounts.normalizeDoelActie(input.doelActie, "markeer"),
    doelBestemming:accounts.normalizeDoelBestemming(input.doelBestemming), ...endFields(input),
    liquide:boolValue(input.liquide, false),
    historieVoorAanmaak:boolValue(input.historieVoorAanmaak, false),
    historieMaanden:normHistorieMaanden(input.historieMaanden),
    createdAt:input.createdAt === undefined || input.createdAt === null ? timestamp : Number(input.createdAt) || 0, updatedAt:timestamp,
    archivedAt:Number(input.archivedAt) || null,
    archive:input.archive && typeof input.archive === "object" ? input.archive : null,
  };
}

function validateNewKid(input, existing = []) {
  if (existing.length >= 50) throw new Error("Het maximum van 50 spaarpotjes (eigen en kinderpotjes samen) is bereikt.");
  const doelActief = boolValue(input?.doelActief, true);
  const doel = Number(input?.doel ?? 0), inleg = Number(input?.inleg ?? 0), rente = Number(input?.rente ?? 0);
  if (doelActief ? !Number.isFinite(doel) || doel <= 0 : !Number.isFinite(doel) || doel < 0) throw new Error("Het geld-einddoel moet positief zijn wanneer die optie aan staat.");
  if (!Number.isFinite(inleg) || inleg < 0) throw new Error("De maandelijkse inleg moet nul of hoger zijn.");
  if (!Number.isFinite(rente) || rente < 0) throw new Error("De rente moet nul of hoger zijn.");
  if (input?.geboortejaar !== undefined) {
    const geboortejaar = Number(input.geboortejaar);
    if (!Number.isInteger(geboortejaar) || geboortejaar < 1900 || geboortejaar > new Date().getFullYear()) throw new Error("Vul een geldig geboortejaar in.");
  }
  const ends = endFields(input);
  if (ends.einddatumActief && (!ends.eindJaar || !ends.eindMaand)) throw new Error("Kies een geldige eindmaand en eindjaar.");
  if (input?.automatisch === true || !input?.kleur) input = {...input, kleur:freeColor(existing)};
  const timestamp = Date.now();
  const kid = normalizeKid({...input, doel, inleg, rente:input?.rente === undefined ? undefined : rente, doelActief, ...ends, createdAt:input.createdAt || timestamp, updatedAt:input.updatedAt || timestamp}, {generateId:true, existing});
  if (!kid) throw new Error("Vul een geldige naam van maximaal 60 tekens en geldige potinstellingen in.");
  return kid;
}

function mergeKids(localList, remoteList, deleted = {}) {
  const map = new Map();
  for (const raw of Array.isArray(localList) ? localList : []) {
    const kid = normalizeKid(raw);
    if (kid) map.set(kid.id, kid);
  }
  for (const raw of Array.isArray(remoteList) ? remoteList : []) {
    const kid = normalizeKid(raw);
    if (!kid) continue;
    const current = map.get(kid.id);
    if (!current || kid.updatedAt >= current.updatedAt) map.set(kid.id, kid);
  }
  return [...map.values()].filter(kid => !isDeleted(kid, deleted));
}

module.exports = {POT_COLORS, FIXED_POT_COLORS, isHexColor, cleanId, potKeyForId, kidKeyForId, safeKey, boolValue, normHistorieMaanden, validYear, validMonth, potDoel, potInleg, kidDoel, kidInleg, potRente, kidRente, savingsEndIndex, freeColor, normalizePot, validateNewPot, mergePots, normalizeKid, validateNewKid, mergeKids, mergeDeletions, isDeleted, mergeSettings};
