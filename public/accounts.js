(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FinHubAccounts = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const num = (object, key) => Number(object?.[key]) || 0;
  const cleanId = value => String(value || "").replace(/[^A-Za-z0-9_]/g, "");
  const safeKey = (value, fallback) => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(String(value || "")) ? String(value) : fallback;
  const isHexColor = value => /^#[0-9a-f]{6}$/i.test(String(value || ""));
  const monthIndex = (jaar, maand) => Number(jaar) * 12 + Number(maand) - 1;
  const validMonth = (jaar, maand) => Number.isInteger(Number(jaar)) && Number(jaar) >= 1900 && Number(jaar) <= 9999 && Number.isInteger(Number(maand)) && Number(maand) >= 1 && Number(maand) <= 12;
  const timestampMonth = value => {
    const date = new Date(Number(value));
    return Number.isNaN(date.getTime()) ? null : monthIndex(date.getFullYear(), date.getMonth() + 1);
  };
  const randomId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const normalizeSettings = settings => {
    const result = {...(settings || {})};
    delete result.spaarOpname;
    return result;
  };
  const DOEL_ACTIES = ["markeer", "stop", "opname"];
  const normalizeDoelActie = (value, fallback = "markeer") => DOEL_ACTIES.includes(value) ? value : fallback;
  const DOEL_BESTEMMING_TYPES = ["savings", "person", "investment", "pot", "kid"];
  const parseDoelBestemming = value => {
    const raw = typeof value === "string" ? value : value && typeof value === "object" ? `${value.type || ""}:${value.id || ""}` : "";
    const separator = raw.indexOf(":");
    if (separator <= 0) return null;
    const rawType = raw.slice(0, separator);
    const type = rawType === "custom" ? "pot" : rawType;
    const id = cleanId(raw.slice(separator + 1));
    if (!DOEL_BESTEMMING_TYPES.includes(type) || !id || id.length > 64 || (type === "savings" && id !== "spaar")) return null;
    return {type, id};
  };
  const normalizeDoelBestemming = value => {
    const destination = parseDoelBestemming(value);
    return destination ? `${destination.type}:${destination.id}` : "";
  };
  const accountDoel = (settings, item) => {
    if (!item) return 0;
    const active = item.type === "savings" ? settings?.spaarDoelActief === true : item.doelActief !== false;
    if (!active) return 0;
    const fallback = item.type === "kid" ? settings?.kindDoel : 0;
    return Math.max(0, Number(settings?.[item.doelKey] ?? item.doel ?? fallback) || 0);
  };
  const accountDoelActie = (item, settings) => normalizeDoelActie(
    item?.type === "savings" ? settings?.spaarDoelActie : item?.doelActie,
    !item || ["kid", "investment", "savings"].includes(item.type) ? "markeer" : "opname",
  );
  const accountDoelBestemming = (item, settings) => normalizeDoelBestemming(
    item?.type === "savings" ? settings?.spaarDoelBestemming : item?.doelBestemming,
  );
  const applyGoal = (current, next, goal, action) => {
    const value = Math.max(0, Number(next) || 0);
    const target = Math.max(0, Number(goal) || 0);
    if (target <= 0 || action === "markeer") return value;
    if (action === "stop" && current >= target) return Math.max(0, Number(current) || 0);
    if (action === "opname" && (current >= target || value >= target)) return 0;
    return Math.min(target, value);
  };
  const spaarGoal = settings => {
    const item = {type:"savings", doelKey:"spaarDoel", doel:num(settings, "spaarDoel"), doelActief:settings?.spaarDoelActief === true, doelActie:settings?.spaarDoelActie};
    return {doel:accountDoel(settings, item), actie:accountDoelActie(item, settings)};
  };

  function normalizePerson(input, options = {}) {
    if (!input || typeof input !== "object") return null;
    const naam = typeof input.naam === "string" ? input.naam.trim() : "";
    if (!naam || naam.length > 60) return null;
    let id = cleanId(input.id || input.key);
    if (!id && options.generateId) id = `person_${(options.randomId || randomId)()}`;
    if (!id || id.length > 64) return null;
    const key = safeKey(input.key, id);
    const entryKey = safeKey(input.entryKey, key.startsWith("person_") ? `buffer_${id}` : `buffer_${key}`);
    const inlegKey = safeKey(input.inlegKey, `inleg_${key}`);
    const csvKey = safeKey(input.csvKey, entryKey);
    const inleg = Number(input.inleg ?? 0);
    if (!Number.isFinite(inleg) || inleg < 0) return null;
    if (input.kleur !== undefined && input.kleur !== null && input.kleur !== "" && !isHexColor(input.kleur)) return null;
    const timestamp = Number(input.updatedAt) || 0;
    return {
      ...input,
      id, key, naam, entryKey, inlegKey, csvKey,
      avatarClass:String(input.avatarClass || "person-custom"),
      kleur:isHexColor(input.kleur) ? input.kleur : "",
      inleg,
      createdAt:input.createdAt === undefined || input.createdAt === null ? timestamp : Number(input.createdAt) || 0,
      updatedAt:timestamp,
      archivedAt:Number(input.archivedAt) || null,
      archive:input.archive && typeof input.archive === "object" ? input.archive : null,
    };
  }

  function normalizeInvestment(input, options = {}) {
    if (!input || typeof input !== "object") return null;
    const naam = typeof input.naam === "string" ? input.naam.trim() : "";
    if (!naam || naam.length > 60) return null;
    let id = cleanId(input.id || input.key);
    if (!id && options.generateId) id = `investment_${(options.randomId || randomId)()}`;
    if (!id || id.length > 64) return null;
    const key = safeKey(input.key, id);
    const entryKey = safeKey(input.entryKey, key);
    const inlegKey = safeKey(input.inlegKey, `inleg_${key}`);
    const csvKey = safeKey(input.csvKey, entryKey);
    const doelKey = safeKey(input.doelKey, `doel_${key}`);
    const inleg = Number(input.inleg ?? 0);
    const doel = Number(input.doel ?? 0);
    if (!Number.isFinite(inleg) || inleg < 0 || !Number.isFinite(doel) || doel < 0) return null;
    if (input.kleur !== undefined && input.kleur !== null && input.kleur !== "" && !isHexColor(input.kleur)) return null;
    const timestamp = Number(input.updatedAt) || 0;
    return {
      ...input,
      id, key, entryKey, inlegKey, doelKey, csvKey, naam,
      type:"investment",
      kleur:isHexColor(input.kleur) ? input.kleur : "#FA500F",
      liquide:false,
      inleg,
      doel,
      doelActief:input.doelActief === undefined ? doel > 0 : input.doelActief === true || input.doelActief === "true",
      doelActie:normalizeDoelActie(input.doelActie, "markeer"),
      doelBestemming:normalizeDoelBestemming(input.doelBestemming),
      createdAt:input.createdAt === undefined || input.createdAt === null ? timestamp : Number(input.createdAt) || 0,
      updatedAt:timestamp,
      archivedAt:Number(input.archivedAt) || null,
      archive:input.archive && typeof input.archive === "object" ? input.archive : null,
    };
  }

  function mergeRecords(localList, remoteList, normalize) {
    const map = new Map();
    for (const raw of Array.isArray(localList) ? localList : []) {
      const record = normalize(raw);
      if (record) map.set(record.id, record);
    }
    for (const raw of Array.isArray(remoteList) ? remoteList : []) {
      const record = normalize(raw);
      if (!record) continue;
      const current = map.get(record.id);
      if (!current || record.updatedAt >= current.updatedAt) map.set(record.id, record);
    }
    return [...map.values()];
  }

  const mergePeople = (localList, remoteList) => mergeRecords(localList, remoteList, normalizePerson);
  const mergeInvestments = (localList, remoteList) => mergeRecords(localList, remoteList, normalizeInvestment);
  const activePeople = list => (Array.isArray(list) ? list : []).map(item => normalizePerson(item)).filter(person => person && !person.archivedAt);
  const activeInvestments = list => (Array.isArray(list) ? list : []).map(item => normalizeInvestment(item)).filter(investment => investment && !investment.archivedAt);

  function archiveMonth(record) {
    if (record?.archive && validMonth(record.archive.jaar, record.archive.maand)) return monthIndex(record.archive.jaar, record.archive.maand);
    return record?.archivedAt ? timestampMonth(record.archivedAt) : null;
  }

  function activeForMonth(record, index) {
    if (!record) return false;
    if (index === undefined || index === null) return !record.archivedAt;
    const created = record.createdAt ? timestampMonth(record.createdAt) : null;
    if (created !== null && index < created) return false;
    const archived = archiveMonth(record);
    return archived === null || index < archived;
  }

  const peopleForMonth = (list, index) => (Array.isArray(list) ? list : []).map(item => normalizePerson(item)).filter(person => person && activeForMonth(person, index));
  const investmentsForMonth = (list, index) => (Array.isArray(list) ? list : []).map(item => normalizeInvestment(item)).filter(investment => investment && activeForMonth(investment, index));
  const personValue = (person, entry) => person && activeForMonth(person, entry ? monthIndex(entry.jaar, entry.maand) : undefined) ? num(entry, person.entryKey) : 0;
  const investmentValue = (investment, entry) => investment && activeForMonth(investment, entry ? monthIndex(entry.jaar, entry.maand) : undefined) ? num(entry, investment.entryKey) : 0;
  const personInleg = (settings, person) => Math.max(0, Number(settings?.[person?.inlegKey] ?? person?.inleg) || 0);
  const investmentInleg = (settings, investment) => Math.max(0, Number(settings?.[investment?.inlegKey] ?? investment?.inleg) || 0);

  const legacyInvestmentDefaults = [
    {id:"legacy_bux", key:"bux", entryKey:"bux", inlegKey:"inlegBux", csvKey:"bux", naam:"BUX", kleur:"#FA500F"},
    {id:"legacy_ing", key:"ing", entryKey:"ing", inlegKey:"inlegIng", csvKey:"ing", naam:"ING", kleur:"#FA500F"},
  ];

  function legacyInvestments(base = {}, custom = {}, state = {}) {
    if (Array.isArray(custom.investments)) return custom.investments.map(item => normalizeInvestment(item)).filter(Boolean);
    if (Array.isArray(state.investments)) return mergeInvestments([], state.investments);
    const settings = {...(base.settings || {}), ...(custom.settings || {}), ...(state.settings || {})};
    const entries = [...(base.entries || []), ...(custom.entries || []), ...(state.entries || [])];
    const hasCustom = Object.keys(custom || {}).length > 0 && Number(custom.schemaVersion || 0) < 2;
    const indicated = legacyInvestmentDefaults.some(account => Object.prototype.hasOwnProperty.call(settings, account.inlegKey) || entries.some(entry => Object.prototype.hasOwnProperty.call(entry, account.entryKey)));
    if (hasCustom || indicated) return legacyInvestmentDefaults.map(account => normalizeInvestment({
      ...account,
      inleg:num(settings, account.inlegKey),
      createdAt:0,
      updatedAt:0,
    }));
    if (Array.isArray(base.investments)) return base.investments.map(item => normalizeInvestment(item)).filter(Boolean);
    return [];
  }

  function migrateCollections(state = {}, base = {}, custom = {}) {
    const source = state && typeof state === "object" ? state : {};
    const configuredPeople = Array.isArray(custom.people) ? custom.people : (Array.isArray(base.people) ? base.people : []);
    const people = mergePeople(configuredPeople, Array.isArray(source.people) ? source.people : []);
    const investments = mergeInvestments(legacyInvestments(base, custom, source), Array.isArray(source.investments) ? source.investments : []);
    const next = {
      ...source,
      ...(source.settings ? {settings:normalizeSettings(source.settings)} : {}),
      schemaVersion:2,
      people,
      peopleUpdatedAt:Math.max(Number(source.peopleUpdatedAt) || 0, ...people.map(person => person.updatedAt || 0)),
      investments,
      investmentsUpdatedAt:Math.max(Number(source.investmentsUpdatedAt) || 0, ...investments.map(investment => investment.updatedAt || 0)),
    };
    const changed = !Array.isArray(source.people) || !Array.isArray(source.investments) || source.schemaVersion !== 2 || source.peopleUpdatedAt !== next.peopleUpdatedAt || source.investmentsUpdatedAt !== next.investmentsUpdatedAt || JSON.stringify(source.people) !== JSON.stringify(people) || JSON.stringify(source.investments) !== JSON.stringify(investments) || JSON.stringify(source.settings) !== JSON.stringify(next.settings);
    return {state:next, changed};
  }

  function mergeAccountSettings(local, remote, localList, remoteList, mergedList, settings) {
    const result = {...settings};
    for (const account of mergedList) {
      const localAccount = localList.find(candidate => candidate.id === account.id);
      const remoteAccount = remoteList.find(candidate => candidate.id === account.id);
      const localSide = {account:localAccount, settings:local.settings};
      const remoteSide = {account:remoteAccount, settings:remote.settings};
      const source = !localAccount ? remoteSide : !remoteAccount ? localSide : (remoteAccount.updatedAt >= localAccount.updatedAt ? remoteSide : localSide);
      const other = source === localSide ? remoteSide : localSide;
      const differs = !localAccount || !remoteAccount || localAccount.updatedAt !== remoteAccount.updatedAt;
      for (const key of [account.inlegKey, account.doelKey].filter(Boolean)) {
        const field = key === account.doelKey ? "doel" : "inleg";
        const primary = source.settings?.[key] ?? source.account?.[field];
        const secondary = other.settings?.[key] ?? other.account?.[field];
        if (differs ? primary !== undefined : result[key] === undefined) {
          const value = primary ?? secondary;
          if (value !== undefined) result[key] = Math.max(0, Number(value) || 0);
        }
      }
    }
    return result;
  }

  function transferDestinations(family = {}, sourceType = "", sourceId = "") {
    const destinations = [{type:"savings", id:"spaar", entryKey:"spaar", naam:"Gezamenlijk spaargeld"}];
    for (const person of activePeople(family.people)) destinations.push({type:"person", id:person.id, entryKey:person.entryKey, naam:person.naam});
    for (const investment of activeInvestments(family.investments)) destinations.push({type:"investment", id:investment.id, entryKey:investment.entryKey, naam:investment.naam});
    for (const pot of family.pots || []) if (!pot.archivedAt) destinations.push({type:"pot", id:pot.id, entryKey:pot.entryKey || pot.key, naam:pot.naam});
    for (const kid of family.kids || []) if (!kid.archivedAt) destinations.push({type:"kid", id:kid.id, entryKey:kid.entryKey || kid.key, naam:kid.naam});
    const normalizedSource = sourceType === "custom" ? "pot" : sourceType;
    return destinations.filter(destination => !(destination.type === normalizedSource && destination.id === sourceId));
  }

  function findTransferDestination(family, destination, sourceType, sourceId) {
    if (!destination || destination.type === "withdrawn") return null;
    return transferDestinations(family, sourceType, sourceId).find(candidate => candidate.type === destination.type && candidate.id === destination.id) || undefined;
  }

  function goalTransferDestination(family, item, settings, sourceType, sourceId, jaar, maand) {
    const reference = parseDoelBestemming(accountDoelBestemming(item, settings));
    if (!reference) return null;
    const normalizedSource = sourceType === "custom" ? "pot" : sourceType;
    if (reference.type === normalizedSource && reference.id === sourceId) return null;
    if (reference.type === "savings") return {type:"savings", id:"spaar", entryKey:"spaar", naam:"Gezamenlijk spaargeld"};
    const collectionKey = {person:"people", investment:"investments", pot:"pots", kid:"kids"}[reference.type];
    const record = (family?.[collectionKey] || []).find(candidate => candidate.id === reference.id);
    if (!record || !activeForMonth(record, monthIndex(jaar, maand))) return null;
    return {type:reference.type, id:reference.id, entryKey:record.entryKey || record.key, naam:record.naam};
  }

  function applyGoalTransfers(result, previous, family, settings, candidates, jaar, maand) {
    if (!candidates.length) return result;
    const markers = {...(previous?.goalTransfers || {})};
    const credits = [];
    for (const candidate of candidates) {
      const key = candidate.entryKey;
      const current = Math.max(0, Number(candidate.current) || 0);
      const next = Math.max(0, Number(candidate.next) || 0);
      const goal = Math.max(0, Number(candidate.goal) || 0);
      const carry = Math.max(0, Number(candidate.carry) || 0);
      if (markers[key]) {
        result[key] = current + carry;
        continue;
      }
      const destination = goalTransferDestination(family, candidate.item, settings, candidate.type, candidate.id, jaar, maand);
      if (!destination) {
        result[key] = current >= goal && goal > 0 ? current + carry : applyGoal(current, next, goal, "stop");
        continue;
      }
      if (goal > 0 && (current >= goal || next >= goal)) {
        const amount = current >= goal ? current + carry : next;
        result[key] = 0;
        markers[key] = {jaar:Number(jaar), maand:Number(maand), amount, destination:{type:destination.type, id:destination.id, entryKey:destination.entryKey, naam:destination.naam}};
        credits.push({destination, amount});
      } else result[key] = applyGoal(current, next, goal, "stop");
    }
    for (const {destination, amount} of credits) result[destination.entryKey] = num(result, destination.entryKey) + amount;
    if (Object.keys(markers).length) result.goalTransfers = markers;
    return result;
  }

  function normalizeCorrections(input) {
    const result = {};
    if (!input || typeof input !== "object" || Array.isArray(input)) return result;
    for (const [key, raw] of Object.entries(input)) {
      if (!safeKey(key, "") || !raw || typeof raw !== "object") continue;
      const waarde = raw.waarde === null ? null : Number(raw.waarde);
      const updatedAt = Number(raw.updatedAt) || 0;
      if (waarde !== null && (!Number.isFinite(waarde) || waarde < 0)) continue;
      result[key] = {waarde, updatedAt};
    }
    return result;
  }

  function hasActiveCorrections(corrections) {
    return Object.values(normalizeCorrections(corrections)).some(correction => correction.waarde !== null);
  }

  function mergeCorrections(local, remote) {
    const result = normalizeCorrections(local);
    for (const [key, correction] of Object.entries(normalizeCorrections(remote))) {
      if (!result[key] || correction.updatedAt >= result[key].updatedAt) result[key] = correction;
    }
    return result;
  }

  function applyCorrections(entry, corrections) {
    if (!entry) return entry;
    const next = {...entry};
    for (const [key, correction] of Object.entries(normalizeCorrections(corrections))) {
      if (correction.waarde !== null) next[key] = correction.waarde;
    }
    return next;
  }

  function clearCorrections(corrections, timestamp) {
    const result = normalizeCorrections(corrections);
    for (const [key, correction] of Object.entries(result)) {
      if (correction.waarde !== null) result[key] = {waarde:null, updatedAt:Math.max(Number(timestamp) || 0, correction.updatedAt + 1)};
    }
    return result;
  }

  function correctionsUpdatedAt(corrections) {
    return Math.max(0, ...Object.values(normalizeCorrections(corrections)).map(correction => correction.updatedAt));
  }

  function applyArchiveToEntry(entry, source, destination, amount) {
    const next = {...entry, [source.entryKey]:0};
    if (destination) next[destination.entryKey] = num(entry, destination.entryKey) + Math.max(0, Number(amount) || 0);
    return next;
  }

  function archiveProjection(current, family, settings, source, sourceType, jaar, maand, forecast) {
    const sorted = (current.entries || []).slice().sort((a, b) => monthIndex(a.jaar, a.maand) - monthIndex(b.jaar, b.maand));
    const targetIndex = monthIndex(jaar, maand);
    const existing = sorted.find(entry => monthIndex(entry.jaar, entry.maand) === targetIndex);
    if (existing) return {entry:existing, amount:Math.max(0, num(existing, source.entryKey)), location:"entries", isNew:false};
    const upcoming = current.vooruit && monthIndex(current.vooruit.jaar, current.vooruit.maand) === targetIndex ? current.vooruit : null;
    const latestRaw = sorted[sorted.length - 1];
    const latest = latestRaw ? applyCorrections(latestRaw, current.correcties) : hasActiveCorrections(current.correcties) ? applyCorrections({spaar:0}, current.correcties) : latestRaw;
    const latestIndex = latestRaw ? monthIndex(latestRaw.jaar, latestRaw.maand) : -1;
    const scheduledIndex = current.vooruit ? monthIndex(current.vooruit.jaar, current.vooruit.maand) : -1;
    const records = [...(family.people || []), ...(family.investments || []), ...(family.pots || []), ...(family.kids || [])];
    const eventsAfter = index => records.filter(record => {
      if (record.id === source.id || !record.archive) return false;
      const eventIndex = archiveMonth(record);
      return eventIndex !== null && eventIndex > index && eventIndex <= targetIndex;
    }).sort((a, b) => (Number(a.archivedAt) || 0) - (Number(b.archivedAt) || 0));
    const applyEvents = (entry, events) => events.reduce((result, record) => applyArchiveToEntry(result, record, record.archive.destination, record.archive.amount), {...entry});
    const baseline = latest ? applyEvents(latest, eventsAfter(latestIndex)) : {spaar:0};
    const amount = Math.max(0, num(baseline, source.entryKey));
    if (!latest) {
      const entry = upcoming ? {...upcoming} : {spaar:0, door:null, comments:[], deletedComments:[]};
      entry.jaar = Number(jaar); entry.maand = Number(maand);
      return {entry, amount, location:upcoming || targetIndex > latestIndex ? "vooruit" : "entries", isNew:!upcoming};
    }
    const base = current.vooruit && !upcoming && targetIndex > scheduledIndex ? current.vooruit : latest;
    const baseIndex = base === current.vooruit ? scheduledIndex : latestIndex;
    const collectionKey = {investment:"investments", person:"people", pot:"pots", custom:"pots", kid:"kids"}[sourceType] || "people";
    const withoutFamily = {...family, [collectionKey]:(family[collectionKey] || []).filter(record => record.id !== source.id)};
    const events = eventsAfter(baseIndex);
    const withSource = applyEvents(forecast(base, settings, Number(jaar), Number(maand), family, current.correcties), events);
    const withoutSource = applyEvents(forecast(base, settings, Number(jaar), Number(maand), withoutFamily, current.correcties), events);
    let entry;
    if (upcoming) {
      entry = {...upcoming};
      const keys = new Set([...Object.keys(withSource), ...Object.keys(withoutSource)]);
      for (const key of keys) {
        const difference = num(withSource, key) - num(withoutSource, key);
        if (difference) entry[key] = num(entry, key) - difference;
      }
    } else entry = withoutSource;
    entry.jaar = Number(jaar); entry.maand = Number(maand);
    const location = upcoming || targetIndex > Math.max(latestIndex, scheduledIndex) ? "vooruit" : "entries";
    return {entry, amount, location, isNew:!upcoming};
  }

  function archiveRecord(record, details) {
    const destination = details.destination || null;
    return {
      ...record,
      archivedAt:details.timestamp,
      updatedAt:details.timestamp,
      archive:{
        jaar:Number(details.jaar),
        maand:Number(details.maand),
        amount:Math.max(0, Number(details.amount) || 0),
        disposition:destination ? "transfer" : "withdrawn",
        destination:destination ? {type:destination.type, id:destination.id, entryKey:destination.entryKey, naam:destination.naam} : null,
      },
    };
  }

  function repairCreatedAt(records, entries) {
    const list = Array.isArray(records) ? records : [];
    const maanden = Array.isArray(entries) ? entries : [];
    let changed = false;
    const repaired = list.map(record => {
      if (!record || typeof record !== "object") return record;
      const createdAt = Number(record.createdAt) || 0;
      const updatedAt = Number(record.updatedAt) || 0;
      if (createdAt <= 1e9 || createdAt !== updatedAt || record.historieVoorAanmaak === true) return record;
      const createdMonth = timestampMonth(createdAt);
      const key = record.entryKey || record.key;
      if (createdMonth === null || !key) return record;
      const heeftOudereHistorie = maanden.some(entry => entry && monthIndex(entry.jaar, entry.maand) < createdMonth && num(entry, key) !== 0);
      const heeftNieuwereHistorie = maanden.some(entry => entry && monthIndex(entry.jaar, entry.maand) > createdMonth && num(entry, key) !== 0);
      if (!heeftOudereHistorie || heeftNieuwereHistorie) return record;
      changed = true;
      return {...record, createdAt:0};
    });
    return {records:repaired, changed};
  }

  return {
    num, cleanId, safeKey, isHexColor, monthIndex, validMonth, normalizeSettings, DOEL_ACTIES, normalizeDoelActie, parseDoelBestemming, normalizeDoelBestemming, accountDoel, accountDoelActie, accountDoelBestemming, applyGoal, spaarGoal,
    normalizePerson, normalizeInvestment, mergePeople, mergeInvestments, activePeople, activeInvestments, activeForMonth, archiveMonth,
    peopleForMonth, investmentsForMonth, personValue, investmentValue, personInleg, investmentInleg,
    legacyInvestments, migrateCollections, mergeAccountSettings, transferDestinations, findTransferDestination, goalTransferDestination, applyGoalTransfers,
    normalizeCorrections, hasActiveCorrections, mergeCorrections, applyCorrections, clearCorrections, correctionsUpdatedAt,
    applyArchiveToEntry, archiveProjection, archiveRecord, repairCreatedAt,
  };
});
