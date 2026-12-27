#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const args = process.argv.slice(2);
const force = args.includes("--force");
const files = args.filter((arg) => arg !== "--force");
if (files.length !== 2) {
  console.error("Gebruik: node scripts/migrate-config.js <legacy-index.html> <data-dir> [--force]");
  process.exit(2);
}

const legacyFile = path.resolve(files[0]);
const dataDir = path.resolve(files[1]);
const configFile = path.join(dataDir, "config.json");
const demoFile = path.join(dataDir, "demo.json");
const stateFile = path.join(dataDir, "state.json");

if (!fs.existsSync(legacyFile)) throw new Error(`Legacy-bestand niet gevonden: ${legacyFile}`);
if ((fs.existsSync(configFile) || fs.existsSync(demoFile)) && !force) {
  throw new Error("Configuratie bestaat al. Gebruik --force alleen als je een back-up hebt gemaakt.");
}

const html = fs.readFileSync(legacyFile, "utf8");
const backupDir = path.join(dataDir, "backups");
const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
fs.mkdirSync(backupDir, { recursive: true });
for (const file of [stateFile, configFile, demoFile]) {
  if (fs.existsSync(file)) {
    fs.copyFileSync(file, path.join(backupDir, `${path.basename(file)}.${timestamp}.bak`));
  }
}

function extractBalanced(source, start, open = "{", close = "}") {
  const startIndex = source.indexOf(open, start);
  if (startIndex < 0) throw new Error(`Ontbrekend begin ${open} nabij ${start}`);
  let depth = 0;
  let quote = null;
  let escaped = false;
  for (let i = startIndex; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === open) depth++;
    if (char === close) {
      depth--;
      if (depth === 0) return source.slice(startIndex, i + 1);
    }
  }
  throw new Error(`Niet-afgesloten expressie nabij ${start}`);
}

function evaluate(expression, context = {}) {
  return vm.runInNewContext(`(${expression})`, context, { timeout: 1000 });
}

const constantsStart = html.indexOf("const KIDS =");
const constantsEnd = html.indexOf("/* ==================== Lokale opslag", constantsStart);
if (constantsStart < 0 || constantsEnd < 0) throw new Error("Legacy-constanten niet gevonden");
const constantsSource = html.slice(constantsStart, constantsEnd);
const constantsContext = {};
vm.createContext(constantsContext);
vm.runInContext(`${constantsSource}\n;globalThis.result = { KIDS, HYPOTHEEK, DEFAULT_SETTINGS, DEFAULT_ENTRIES };`, constantsContext, { timeout: 1000 });
const legacy = constantsContext.result;

const familyMarker = html.indexOf("const FAM = demoMode");
if (familyMarker < 0) throw new Error("Legacy-familieconfiguratie niet gevonden");
const demoFamilyStart = html.indexOf("?", familyMarker);
const demoFamilySource = extractBalanced(html, demoFamilyStart);
const realFamilyStart = html.indexOf(":", demoFamilyStart + demoFamilySource.length);
const demoFamily = evaluate(demoFamilySource);
const realFamily = evaluate(extractBalanced(html, realFamilyStart), { KIDS: legacy.KIDS });

const familyLabelMatch = html.match(/🦊[^<]+/);
const familyLabel = familyLabelMatch ? familyLabelMatch[0].trim() : "Mijn familie";

const hypMarker = html.indexOf("const HYP = demoMode");
if (hypMarker < 0) throw new Error("Legacy-hypotheekconfiguratie niet gevonden");
const demoHypStart = html.indexOf("?", hypMarker);
const demoHypotheek = evaluate(extractBalanced(html, demoHypStart));

const demoFunctionStart = html.indexOf("function demoState(){");
const demoFunctionEnd = html.indexOf("const DEMO_MELDING", demoFunctionStart);
if (demoFunctionStart < 0 || demoFunctionEnd < 0) throw new Error("Legacy-demo niet gevonden");
const demoSource = html.slice(demoFunctionStart, demoFunctionEnd);
const demoContext = { DEFAULT_SETTINGS: legacy.DEFAULT_SETTINGS };
vm.createContext(demoContext);
vm.runInContext(`${demoSource}\n;globalThis.result = demoState();`, demoContext, { timeout: 1000 });
const demoState = demoContext.result;

const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : null;
const settings = { ...(state && state.settings ? state.settings : legacy.DEFAULT_SETTINGS) };
if (!settings.hypoWozPeildatum) settings.hypoWozPeildatum = legacy.HYPOTHEEK.wozPeildatum || "";
const entries = state && Array.isArray(state.entries) ? state.entries : legacy.DEFAULT_ENTRIES;

const cap = (value) => value.charAt(0).toUpperCase() + value.slice(1);
const kidInlegKeys = new Set(legacy.KIDS.map((kid) => `inleg${cap(kid.key)}`));
const peopleInlegKeys = Object.keys(legacy.DEFAULT_SETTINGS).filter((key) =>
  key.startsWith("inleg") && key !== "inlegBux" && key !== "inlegIng" && !kidInlegKeys.has(key)
);
const sampleEntry = entries[0] || {};
const genericEntryKeys = new Set(["id", "jaar", "maand", "spaar", "bux", "ing", "updatedAt", "door", "comments", "deletedComments"]);
const kidKeys = new Set(legacy.KIDS.map((kid) => kid.key));
const peopleEntryKeys = Object.keys(sampleEntry).filter((key) => !genericEntryKeys.has(key) && !kidKeys.has(key));

const headerMatch = html.match(/const head = "([^"]+)"/);
const header = headerMatch ? headerMatch[1].split(";") : [];
const people = [realFamily.man, realFamily.vrouw].map((naam, index) => ({
  key: `person${String.fromCharCode(65 + index)}`,
  naam,
  entryKey: peopleEntryKeys[index],
  inlegKey: peopleInlegKeys[index],
  csvKey: header[2 + index] || `buffer${cap(naam)}`,
  avatarClass: index === 0 ? "person-a" : "person-b",
}));
if (people.some((person) => !person.entryKey || !person.inlegKey)) {
  throw new Error("Kon de legacy-persoonsvelden niet eenduidig afleiden");
}

function migrateKid(kid) {
  const {geboortejaar, volwassen, volwassenMaand, ...rest} = kid;
  const eindJaar = kid.eindJaar ?? volwassen ?? (geboortejaar ? Number(geboortejaar) + 18 : null);
  const eindMaand = kid.eindMaand ?? volwassenMaand ?? (geboortejaar || volwassen ? 12 : null);
  return {
    ...rest,
    eindJaar,
    eindMaand,
    einddatumActief: kid.einddatumActief ?? Boolean(eindJaar && eindMaand),
    doelActief: kid.doelActief ?? true,
    rente: kid.rente ?? legacy.DEFAULT_SETTINGS.kindRente ?? 0,
  };
}

const kids = legacy.KIDS.map((kid, index) => migrateKid({
  ...kid,
  inlegKey: `inleg${cap(kid.key)}`,
  doelKey: `kindDoel${cap(kid.key)}`,
  csvKey: header[2 + people.length + 3 + index] || kid.key,
}));

const milestoneMatch = html.match(/const mGrenzen = \[([^\]]*)\]/);
let milestoneAmounts = [];
if (milestoneMatch) {
  try {
    milestoneAmounts = JSON.parse(`[${milestoneMatch[1]}]`);
  } catch {
    milestoneAmounts = milestoneMatch[1].split(",").map(Number).filter(Number.isFinite);
  }
}
const chartStepMatch = html.match(/height:\s*480,\s*step:\s*(\d+),\s*id:"hist"/);
const savingsNoteMatch = html.match(/infonote\("spaar","([^"]*)"\)/);
const investmentBenchmarkMatch = html.match(/BUX \+ ING · ([^<]+)/);
const wealthBenchmarkMatch = html.match(/incl\. overwaarde · ([^<]+)/);
const presentation = {
  milestoneAmounts,
  historyChartStep: chartStepMatch ? Number(chartStepMatch[1]) : 0,
  savingsNote: savingsNoteMatch ? savingsNoteMatch[1] : "Groot &amp; gewenst.",
  investmentBenchmark: investmentBenchmarkMatch ? investmentBenchmarkMatch[1].trim() : "",
  wealthBenchmark: wealthBenchmarkMatch ? wealthBenchmarkMatch[1].trim() : "",
};

const config = {
  schemaVersion:2,
  familyLabel,
  people,
  investments:[],
  kids,
  presentation,
  settings,
  entries,
  hypotheek: legacy.HYPOTHEEK,
};
config.investments = [
  {id:"legacy_bux", key:"bux", entryKey:"bux", inlegKey:"inlegBux", csvKey:"bux", naam:"BUX", kleur:"#FA500F", inleg:Number(settings.inlegBux) || 0, createdAt:0, updatedAt:0},
  {id:"legacy_ing", key:"ing", entryKey:"ing", inlegKey:"inlegIng", csvKey:"ing", naam:"ING", kleur:"#FA500F", inleg:Number(settings.inlegIng) || 0, createdAt:0, updatedAt:0},
];

const demoPeople = people.map((person, index) => ({
  ...person,
  naam: index === 0 ? demoFamily.man : demoFamily.vrouw,
}));
const demoKids = demoFamily.kids.map((kid, index) => {
  const base = kids[index] || kids.find((candidate) => candidate.key === kid.key) || {};
  return migrateKid({
    ...base,
    ...kid,
    inlegKey: base.inlegKey,
    doelKey: base.doelKey,
    csvKey: base.csvKey,
  });
});
const demo = {
  family: {
    man: demoFamily.man,
    vrouw: demoFamily.vrouw,
    people: demoPeople,
    kids: demoKids,
  },
  hypotheek: demoHypotheek,
  settings: demoState.settings,
  entries: demoState.entries,
  settingsUpdatedAt: demoState.settingsUpdatedAt || 0,
};

function writePrivate(file, value) {
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

writePrivate(configFile, config);
writePrivate(demoFile, demo);
console.log(`Configuratie gemigreerd naar ${dataDir}`);
console.log(`Back-ups staan in ${backupDir}`);
