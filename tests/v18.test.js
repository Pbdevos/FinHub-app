const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const {spawn} = require("child_process");
const accounts = require("../public/accounts.js");
const {expectedNext: serverExpectedNext} = require("../mijlpalen.js");
const {normalizePot, validateNewPot} = require("../pots.js");
const {makeContext} = require("./client-harness");

const root = path.resolve(__dirname, "..");
const person = {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA"};
const investment = {id:"inv_test1234", key:"inv_test1234", entryKey:"inv_test1234", inlegKey:"inleg_inv_test1234", doelKey:"doel_inv_test1234", csvKey:"inv_test1234", naam:"Indexfonds", inleg:25, createdAt:0, updatedAt:0};
const pot = {id:"pot_test1234", key:"pot_pot_test1234", entryKey:"pot_pot_test1234", inlegKey:"inleg_pot_pot_test1234", doelKey:"doel_pot_pot_test1234", csvKey:"pot_pot_test1234", naam:"Vakantie", doel:1000, inleg:50, createdAt:0, updatedAt:0};
const kid = {id:"kid_k1", key:"k1", entryKey:"k1", inlegKey:"inlegK1", doelKey:"doelK1", csvKey:"k1", naam:"Kind", doel:1000, inleg:10, createdAt:0, updatedAt:0};
const entries = [
  {id:"one", jaar:2025, maand:1, bufferA:100, spaar:200, inv_test1234:300, pot_pot_test1234:100, k1:50, updatedAt:1},
  {id:"two", jaar:2025, maand:2, bufferA:200, spaar:300, inv_test1234:300, pot_pot_test1234:120, k1:100, updatedAt:2},
];
function config(overrides = {}) {
  return {
    familyLabel:"Testfamilie", people:[person], investments:[investment], pots:[pot], kids:[kid],
    settings:{inlegPersonA:100, inleg_inv_test1234:25, inleg_pot_pot_test1234:50, doel_pot_pot_test1234:1000, inlegK1:10, doelK1:1000, bufferDoel:1000, spaarInleg:0, pensioenJaar:2060, autoDag:6, rendement:0},
    entries, presentation:{milestoneAmounts:[]}, demo:null, ...overrides,
  };
}
function demoConfig() {
  const base = config();
  return {...base, demo:{family:{people:base.people, investments:base.investments, pots:base.pots, kids:base.kids}, settings:{...base.settings}, entries:base.entries, hypotheek:{}}};
}

function testGoalBoundaries() {
  const migrated = accounts.migrateCollections({settings:{spaarInleg:25, spaarOpname:5}}, {}, {});
  assert.strictEqual(migrated.state.settings.spaarOpname, undefined);
  assert.strictEqual(migrated.changed, true);
  assert.strictEqual(accounts.migrateCollections(migrated.state, {}, {}).changed, false, "settingsmigratie is idempotent");
  assert.strictEqual(accounts.applyGoal(150, 200, 100, "stop"), 150, "stop verlaagt een reeds hoger saldo niet");
  assert.strictEqual(accounts.applyGoal(90, 120, 100, "stop"), 100, "stop begrenst de eerste doeloverschrijding");
  assert.strictEqual(accounts.applyGoal(90, 120, 100, "markeer"), 120, "markeren laat het saldo doorlopen");
  assert.strictEqual(accounts.applyGoal(90, 120, 100, "opname"), 0, "opname boekt het doelbereik eenmalig af");
  assert.strictEqual(validateNewPot({naam:"Nieuw", doel:100, inleg:10, doelActief:true}, []).doelActie, "markeer", "nieuwe potjes markeren standaard");
  assert.strictEqual(normalizePot({...pot, doelActie:undefined}).doelActie, "opname", "legacy potjes behouden hun oude actie");
  assert.strictEqual(normalizePot({...pot, doelActie:undefined}).legacyDoelActie, true);
  const newOpname = makeContext(config({pots:[{...pot, doel:100, doelActief:true, doelActie:"opname", legacyDoelActie:false}], settings:{...config().settings, [pot.doelKey]:100}}));
  assert.strictEqual(newOpname.api.expectedNext(entries[1], newOpname.api.getState().settings, 2025, 3)[pot.entryKey], 0, "nieuwe opname boekt ook in de komende maand af");
  const legacyOpname = makeContext(config({pots:[{...pot, doel:100, doelActief:true, doelActie:undefined}], settings:{...config().settings, [pot.doelKey]:100}}));
  assert.strictEqual(legacyOpname.api.expectedNext(entries[1], legacyOpname.api.getState().settings, 2025, 3)[pot.entryKey], 120, "legacy komende inleg blijft behouden");
  const rawLegacySettings = {...config().settings, [pot.doelKey]:100};
  const rawLegacyNext = serverExpectedNext(entries[1], rawLegacySettings, 2025, 3, {people:[], investments:[], pots:[{...pot, doel:100, doelActief:true, doelActie:undefined}], kids:[]});
  assert.strictEqual(rawLegacyNext[pot.entryKey], 120, "ook een ruwe serverlegacy pot behoudt zijn oude actie");
}

function testSharedInlegAndInvestmentManagement() {
  const context = makeContext(config());
  context.setTab("inleg");
  context.setEditInleg(true);
  const html = context.elements.get("app").innerHTML;
  assert.ok(html.includes("saveInleg('investment'"));
  assert.ok(html.includes("verwijderRekening('custom'"));
  context.saveInleg("investment", investment.id, "40");
  assert.strictEqual(context.api.getState().settings[investment.inlegKey], 40);
  assert.strictEqual(context.api.getInvestments()[0].inleg, 40);
  context.saveInleg("savings", "spaar", "15");
  assert.strictEqual(context.api.getState().settings.spaarInleg, 15);

  context.toonBeheer("investment", investment.id);
  assert.strictEqual(context.api.getBeheerPot().type, "investment");
  const manageHtml = context.elements.get("app").innerHTML;
  assert.ok(manageHtml.includes("beheer-inleg-investment-inv_test1234"));
  context.setBeheerVeld("naam", "Indexfonds aangepast");
  context.setBeheerVeld("doelActief", true);
  assert.ok(context.elements.get("app").innerHTML.includes("doel-actie-investment-inv_test1234"));
  context.setBeheerVeld("doel", "1000");
  context.setBeheerVeld("doelActie", "stop");
  context.setBeheerVeld("inleg", "45");
  context.pasBeheerToe();
  const updated = context.api.getInvestments()[0];
  assert.strictEqual(updated.naam, "Indexfonds aangepast");
  assert.strictEqual(updated.doel, 1000);
  assert.strictEqual(updated.doelActie, "stop");
  assert.strictEqual(updated.inleg, 45);
  assert.strictEqual(context.api.getState().settings[updated.doelKey], 1000);

  const resetContext = makeContext(config());
  resetContext.saveInleg("person", person.key, "75");
  resetContext.saveInleg("investment", investment.id, "45");
  resetContext.setSavingsOption("investment", investment.id, "doelActief", true);
  resetContext.setSavingsAmount("investment", investment.id, "doel", 1000);
  resetContext.setSavingsOption("investment", investment.id, "doelActief", false);
  resetContext.confirm = () => true;
  resetContext.reset();
  assert.strictEqual(resetContext.api.getState().settings[person.inlegKey], 75, "reset behoudt persoonsinleg");
  assert.strictEqual(resetContext.api.getState().settings[investment.inlegKey], 45, "reset behoudt beleggingsinleg");
  assert.strictEqual(resetContext.api.getState().settings[investment.doelKey], 1000, "reset behoudt beleggingsdoelen");
  assert.strictEqual(resetContext.api.getInvestments()[0].inleg, 45);

  const demo = makeContext(demoConfig());
  demo.toggleDemo();
  const realBefore = JSON.stringify(demo.api.getState());
  demo.saveInleg("investment", investment.id, "55");
  const demoState = demo.api.getDemoState();
  assert.strictEqual(demoState.settings[investment.inlegKey], 55);
  assert.strictEqual(demoState.family.investments[0].inleg, 55);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(demoState.settings, "settingsUpdatedAt"), false);
  assert.strictEqual(JSON.stringify(demo.api.getState()), realBefore, "demo-inleg wijzigt de echte state niet");
}

function testGoalCalculationsAndHistory() {
  const stopInvestment = {...investment, doel:310, doelActief:true, doelActie:"stop"};
  const stopConfig = config({investments:[stopInvestment], settings:{...config().settings, [stopInvestment.doelKey]:310}});
  const stop = makeContext(stopConfig);
  const stopEntry = {...entries[1], inv_test1234:400};
  assert.strictEqual(stop.api.expectedNext(stopEntry, stop.api.getState().settings, 2025, 3).inv_test1234, 400, "beleggingsstop behoudt een hoger saldo");
  const mark = makeContext(config({investments:[{...stopInvestment, doelActie:"markeer"}]}));
  assert.strictEqual(mark.api.expectedNext(stopEntry, mark.api.getState().settings, 2025, 3).inv_test1234, 425, "beleggingsmarkering laat inleg doorlopen");

  const goalSettings = {...config().settings, spaarDoel:320, spaarDoelActief:true, spaarDoelActie:"stop", spaarInleg:25};
  const goalContext = makeContext(config({settings:goalSettings}));
  const clientNext = goalContext.api.expectedNext(entries[1], goalSettings, 2025, 3);
  const serverNext = serverExpectedNext(entries[1], goalSettings, 2025, 3, {people:[person], investments:[investment], pots:[pot], kids:[kid]});
  assert.strictEqual(clientNext.spaar, serverNext.spaar, "client en server gebruiken dezelfde spaardoellogica");
  assert.strictEqual(clientNext.spaar, 320, "het spaardoel begrenst de komende storting");

  const archivedPot = {...pot, archivedAt:new Date(2025, 2, 1).getTime(), archive:{jaar:2025, maand:3, amount:120, disposition:"withdrawn", destination:null}};
  const history = makeContext(config({pots:[archivedPot], entries:[...entries, {id:"three", jaar:2025, maand:3, bufferA:300, spaar:300, inv_test1234:300, pot_pot_test1234:120, k1:100, updatedAt:3}]}));
  assert.strictEqual(history.api.customPotTotal(history.api.getState().entries[0]), 100, "oude historie blijft zichtbaar");
  assert.strictEqual(history.api.customPotTotal(history.api.getState().entries[1]), 120);
  assert.strictEqual(history.api.customPotTotal(history.api.getState().entries[2]), 0, "vanaf de archiveermaand telt de pot niet meer");
  assert.strictEqual(history.api.getActivePots().length, 0);
}

async function testDemoArchive() {
  const context = makeContext(demoConfig());
  context.toggleDemo();
  const realBefore = JSON.stringify(context.api.getState());
  context.openArchive("pot", pot.id);
  const preview = context.api.archivePreview();
  assert.strictEqual(preview.amount, 120, "de volgende potinleg zit niet in het archiveerbedrag");
  const oldSavings = preview.entry.spaar || 0;
  context.api.setArchiveChoice("transfer");
  context.api.setArchiveDestination("savings:spaar");
  await context.api.confirmArchive();
  const demoState = context.api.getDemoState();
  const archived = demoState.family.pots.find(item => item.id === pot.id);
  assert.strictEqual(archived.archive.amount, 120);
  assert.strictEqual(archived.archive.destination.type, "savings");
  const target = demoState.vooruit && demoState.vooruit.jaar === preview.jaar && demoState.vooruit.maand === preview.maand ? demoState.vooruit : demoState.entries.find(entry => entry.jaar === preview.jaar && entry.maand === preview.maand);
  assert.strictEqual(target[pot.entryKey], 0);
  assert.strictEqual(target.spaar, oldSavings + 120);
  assert.strictEqual(context.api.getActivePots().length, 0);
  assert.strictEqual(JSON.stringify(context.api.getState()), realBefore);
}

function request(port, route, method = "GET", body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({host:"127.0.0.1", port, path:route, method, headers:payload ? {"Content-Type":"application/json", "Content-Length":Buffer.byteLength(payload)} : {}}, res => {
      let text = "";
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => resolve({status:res.statusCode, body:text}));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function testServerArchive() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-v18-test-");
  const base = config();
  fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify(base));
  fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify({entries:base.entries, settings:base.settings, settingsUpdatedAt:2, people:base.people, investments:base.investments, pots:base.pots, kids:base.kids, verwijderdePots:{}, verwijderdeKids:{}, verwijderd:{}, releases:[]}));
  const port = 18428;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {env:{...process.env, HOST:"127.0.0.1", PORT:String(port), DATA_DIR:dataDir}, stdio:["ignore", "pipe", "pipe"]});
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try { if ((await request(port, "/api/health")).status === 200){ ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "v1.8-server start op loopback");
    let response = await request(port, "/api/pots/archive", "POST", {id:pot.id, jaar:2025, maand:3, expectedAmount:120, destination:{type:"savings", id:"spaar"}});
    assert.strictEqual(response.status, 200, response.body);
    let state = JSON.parse(response.body).state;
    assert.strictEqual(state.pots.find(item => item.id === pot.id).archive.amount, 120);
    assert.strictEqual(state.vooruit[pot.entryKey], 0);
    assert.strictEqual(state.vooruit.spaar, 420);
    response = await request(port, "/api/kids/archive", "POST", {id:kid.id, jaar:2025, maand:3, expectedAmount:100, destination:{type:"withdrawn"}});
    assert.strictEqual(response.status, 200, response.body);
    state = JSON.parse(response.body).state;
    assert.strictEqual(state.kids.find(item => item.id === kid.id).archive.amount, 100);
    assert.strictEqual(state.vooruit[kid.entryKey || kid.key], 0);
    response = await request(port, "/api/state", "POST", {entries:[], settings:{}, settingsUpdatedAt:0, pots:[pot], potsUpdatedAt:0, kids:[kid], kidsUpdatedAt:0, verwijderd:[]});
    assert.strictEqual(response.status, 200, response.body);
    state = JSON.parse(response.body);
    assert.ok(state.pots.find(item => item.id === pot.id).archivedAt, "stale sync heractiveert de pot niet");
    assert.ok(state.kids.find(item => item.id === kid.id).archivedAt, "stale sync heractiveert het kinderpotje niet");
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(dataDir, {recursive:true, force:true});
  }
}

async function main() {
  testGoalBoundaries();
  testSharedInlegAndInvestmentManagement();
  testGoalCalculationsAndHistory();
  await testDemoArchive();
  await testServerArchive();
  console.log("v1.8-tests: OK");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
