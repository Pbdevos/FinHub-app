const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { makeContext } = require("./client-harness");

const root = path.resolve(__dirname, "..");
const migrator = path.join(root, "scripts/migrate-config.js");
const temporary = fs.mkdtempSync("/tmp/finhub-migrate-test-");
const dataDir = path.join(temporary, "data");
const legacyFile = path.join(temporary, "legacy-index.html");
fs.mkdirSync(dataDir, { recursive: true });

const legacyHtml = String.raw`<!doctype html>
<span>🦊 Testfamilie</span>
<script>
const KIDS = [{key:"kidA",naam:"Kind A",geboortejaar:2020,volwassen:2038,volwassenMaand:1}];
const HYPOTHEEK = {origineel:1000,resterend:800,maandlast:50,woz:1500,wozPeildatum:"2024-01-01"};
const DEFAULT_SETTINGS = {inlegA:10,inlegB:20,inlegBux:30,inlegIng:40,inlegKidA:50,bufferDoel:1000,autoPilot:false,autoDag:6,hypoAuto:false,hypoOrigineel:1000,hypoRest:800,hypoMaandlast:50,hypoRente:0,hypoStartJaar:2020,hypoWozPeildatum:"2024-01-01"};
const DEFAULT_ENTRIES = [{id:"default",jaar:2024,maand:1,bufferA:1,bufferB:2,spaar:3,bux:4,ing:5,kidA:6}];
/* ==================== Lokale opslag
const FAM = demoMode ? {man:"Demo A",vrouw:"Demo B",kids:[{key:"kidA",naam:"Demo kind",geboortejaar:2020,volwassen:2038,volwassenMaand:1}]} : {man:"Alex",vrouw:"Sam",kids:KIDS};
const HYP = demoMode ? {origineel:2000,resterend:1000,maandlast:75,woz:2500,wozPeildatum:"2024-01-01"} : HYPOTHEEK;
function demoState(){ return {settings:{...DEFAULT_SETTINGS,bufferDoel:2000},entries:[{id:"demo",jaar:2024,maand:1,bufferA:10,bufferB:20,spaar:30,bux:40,ing:50,kidA:60}],settingsUpdatedAt:0}; }
const DEMO_MELDING = "Demo";
const head = "jaar;maand;bufferA;bufferB;spaar;bux;ing;kidA";
const mGrenzen = [1000,5000];
const chartOptions = { height:480, step:250, id:"hist" };
const note = infonote("spaar","Fictieve spaarnotitie");
const benchmark = "BUX + ING · fictieve beleggingsbenchmark</div>";
const wealth = "incl. overwaarde · fictieve vermogensbenchmark</div>";
</script>`;

const state = {
  entries: [{ id: "state", jaar: 2025, maand: 2, bufferA: 100, bufferB: 200, spaar: 300, bux: 400, ing: 500, kidA: 600, updatedAt: 123 }],
  settings: { inlegA: 11, inlegB: 22, inlegBux: 33, inlegIng: 44, inlegKidA: 55, bufferDoel: 1200, autoPilot: false, autoDag: 6, hypoAuto: false, hypoOrigineel: 1000, hypoRest: 800, hypoMaandlast: 50, hypoRente: 0, hypoStartJaar: 2020, hypoWozPeildatum: "2025-01-01" },
  settingsUpdatedAt: 7,
  vooruit: null,
  verwijderd: {},
};
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const runMigrator = (...extra) => spawnSync(process.execPath, [migrator, legacyFile, dataDir, ...extra], { encoding: "utf8" });

try {
  fs.writeFileSync(legacyFile, legacyHtml);
  fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify(state, null, 2));
  const stateFile = path.join(dataDir, "state.json");
  const originalHash = hash(fs.readFileSync(stateFile));

  const first = runMigrator();
  assert.strictEqual(first.status, 0, first.stderr);
  assert.strictEqual(hash(fs.readFileSync(stateFile)), originalHash, "state.json blijft ongewijzigd");

  const config = JSON.parse(fs.readFileSync(path.join(dataDir, "config.json"), "utf8"));
  const demo = JSON.parse(fs.readFileSync(path.join(dataDir, "demo.json"), "utf8"));
  assert.strictEqual(config.schemaVersion, 2);
  assert.deepStrictEqual(config.investments.map(investment => investment.id), ["legacy_bux", "legacy_ing"]);
  assert.strictEqual(config.people.length, 2);
  assert.deepStrictEqual(config.people.map((person) => person.naam), ["Alex", "Sam"]);
  assert.deepStrictEqual(config.people.map((person) => person.entryKey), ["bufferA", "bufferB"]);
  assert.deepStrictEqual(config.people.map((person) => person.inlegKey), ["inlegA", "inlegB"]);
  assert.strictEqual(config.kids[0].inlegKey, "inlegKidA");
  assert.strictEqual(config.kids[0].doelKey, "kindDoelKidA");
  assert.strictEqual(config.kids[0].csvKey, "kidA");
  assert.strictEqual(config.kids[0].eindJaar, 2038);
  assert.strictEqual(config.kids[0].eindMaand, 1);
  assert.strictEqual(config.kids[0].volwassen, undefined);
  assert.strictEqual(config.settings.inlegA, 11);
  assert.strictEqual(config.entries[0].id, "state");
  assert.deepStrictEqual(config.presentation.milestoneAmounts, [1000, 5000]);
  assert.strictEqual(config.presentation.historyChartStep, 250);
  assert.strictEqual(config.presentation.savingsNote, "Fictieve spaarnotitie");
  assert.strictEqual(config.presentation.investmentBenchmark, "fictieve beleggingsbenchmark");
  assert.strictEqual(config.presentation.wealthBenchmark, "fictieve vermogensbenchmark");
  assert.strictEqual(demo.family.people[0].naam, "Demo A");
  assert.strictEqual(demo.family.kids[0].inlegKey, "inlegKidA");
  assert.strictEqual(demo.settings.bufferDoel, 2000);
  assert.strictEqual(fs.statSync(path.join(dataDir, "config.json")).mode & 0o777, 0o600);
  assert.strictEqual(fs.statSync(path.join(dataDir, "demo.json")).mode & 0o777, 0o600);

  const backups = fs.readdirSync(path.join(dataDir, "backups"));
  assert.strictEqual(backups.length, 1);
  assert.ok(backups[0].startsWith("state.json."));
  assert.strictEqual(hash(fs.readFileSync(path.join(dataDir, "backups", backups[0]))), originalHash);

  const localState = {
    entries: state.entries,
    settings: state.settings,
    settingsUpdatedAt: state.settingsUpdatedAt,
    vooruit: null,
    verwijderd: {},
  };
  const context = makeContext({ ...config, demo }, { "financiele-hub-v7": JSON.stringify(localState) });
  assert.strictEqual(context.api.getState().entries[0].bufferA, 100);
  assert.strictEqual(context.api.getState().entries[0].bufferB, 200);
  assert.strictEqual(context.api.getState().entries[0].kidA, 600);
  assert.strictEqual(context.api.getState().settingsUpdatedAt, 7);
  assert.strictEqual(context.api.entryTotal(context.api.getState().entries[0]), 2100);
  assert.strictEqual(context.api.csvHeader(), "jaar;maand;bufferA;bufferB;spaar;bux;ing;kidA");
  assert.ok(context.elements.get("app").innerHTML.includes("Alex"));
  assert.ok(context.elements.get("app").innerHTML.includes("Sam"));
  assert.ok(!context.elements.get("app").innerHTML.includes("18e"));
  assert.ok(!/NaN|Infinity|undefined/.test(context.elements.get("app").innerHTML));
  context.toggleDemo();
  assert.ok(context.elements.get("app").innerHTML.includes("Demo-modus"));
  assert.ok(context.elements.get("app").innerHTML.includes("Demo A"));

  const refused = runMigrator();
  assert.notStrictEqual(refused.status, 0);
  assert.strictEqual(hash(fs.readFileSync(stateFile)), originalHash);
  const forced = runMigrator("--force");
  assert.strictEqual(forced.status, 0, forced.stderr);
  assert.strictEqual(hash(fs.readFileSync(stateFile)), originalHash);
  assert.ok(fs.readdirSync(path.join(dataDir, "backups")).length >= 4);
  console.log("Migratietests: OK");
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
