const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const {spawn} = require("child_process");
const {makeContext} = require("./client-harness");
const {expectedNext: serverExpectedNext} = require("../mijlpalen.js");

const root = path.resolve(__dirname, "..");
const potA = {id:"pot_a12345", key:"pot_pot_a12345", entryKey:"pot_pot_a12345", inlegKey:"inleg_pot_pot_a12345", doelKey:"doel_pot_pot_a12345", csvKey:"pot_pot_a12345", naam:"Pot A", doel:100, inleg:20, doelActief:true, doelActie:"opname", doelBestemming:"pot:pot_b12345", legacyDoelActie:false, createdAt:0, updatedAt:0};
const potB = {id:"pot_b12345", key:"pot_pot_b12345", entryKey:"pot_pot_b12345", inlegKey:"inleg_pot_pot_b12345", doelKey:"doel_pot_pot_b12345", csvKey:"pot_pot_b12345", naam:"Pot B", doel:0, inleg:0, doelActief:false, doelActie:"markeer", createdAt:0, updatedAt:0};
const person = {id:"personA", key:"personA", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA", naam:"Alex", inleg:0, createdAt:0, updatedAt:0};
const investment = {id:"inv_test1234", key:"inv_test1234", entryKey:"inv_test1234", inlegKey:"inleg_inv_test1234", doelKey:"doel_inv_test1234", csvKey:"inv_test1234", naam:"Indexfonds", inleg:0, doel:0, doelActief:false, createdAt:0, updatedAt:0};
const entries = [{id:"one", jaar:2025, maand:2, bufferA:200, spaar:0, inv_test1234:300, pot_pot_a12345:90, pot_pot_b12345:50, updatedAt:1}];

function config(overrides = {}) {
  const settings = {
    inlegPersonA:0, inleg_inv_test1234:0, bufferDoel:1000, spaarInleg:0, pensioenJaar:2060,
    autoPilot:false, autoDag:6, rendement:0, opnameSim:false, stortingSim:false,
    [potA.inlegKey]:20, [potA.doelKey]:100, [potB.inlegKey]:0, [potB.doelKey]:0,
    ...(overrides.settings || {}),
  };
  return {
    familyLabel:"Testfamilie", people:[person], investments:[investment], pots:[potA, potB], kids:[],
    settings, entries, presentation:{milestoneAmounts:[]}, demo:null, ...overrides, settings,
  };
}

function familyFor(context) {
  return {people:context.api.getPeople(), investments:context.api.getInvestments(), pots:context.api.getPots(), kids:context.api.getKids()};
}

async function testInterfaceAndManualTransfer() {
  const context = makeContext(config());
  let html = context.elements.get("app").innerHTML;
  assert.ok(!html.includes("openArchive('person','personA')"), "de noodbuffer heeft geen direct verwijderkruisje");
  assert.ok(!html.includes("openTransfer("), "rekeningentries hebben geen overboekenknop");
  context.setPotjesCompact(true);
  assert.ok(!context.elements.get("app").innerHTML.includes("openTransfer("), "compacte rijen hebben geen overboekenknop");
  context.setPotjesCompact(false);
  context.setTab("inleg");
  context.setEditInleg(true);
  html = context.elements.get("app").innerHTML;
  assert.ok(!html.includes("verwijderRekening('person'"), "ook de inlegtab heeft geen noodbufferkruisje");
  context.setTab("overzicht");
  context.toonBeheer("person", "personA");
  html = context.elements.get("app").innerHTML;
  assert.ok(html.includes("verwijderRekening('person','personA')"), "weghalen blijft via beheer beschikbaar");
  assert.ok(html.includes("openTransfer('person','personA')"), "het noodbufferbeheer heeft een overboekenknop");
  context.sluitBeheer();
  context.toonBeheer("investment", "inv_test1234");
  assert.ok(context.elements.get("app").innerHTML.includes("openTransfer('investment','inv_test1234')"), "het beleggingsbeheer heeft een overboekenknop");
  context.sluitBeheer();
  context.toonBeheer("custom", potA.id);
  assert.ok(context.elements.get("app").innerHTML.includes("openTransfer('custom','pot_a12345')"), "het potjesbeheer heeft een overboekenknop");
  context.sluitBeheer();
  context.toonSpaarBeheer();
  assert.ok(context.elements.get("app").innerHTML.includes("openTransfer('savings','spaar')"), "het beheer van gezamenlijk spaargeld heeft een overboekenknop");
  context.sluitSpaarBeheer();

  context.togglePotForm();
  html = context.elements.get("app").innerHTML;
  assert.ok(html.includes("Actie bij behalen doel"));
  assert.ok(html.includes("Doorsparen"));
  assert.ok(html.includes("Inleg stoppen"));
  assert.ok(html.includes("Geld in een ander potje storten"));
  context.setPotFormVeld("naam", "Nieuw potje");
  context.setPotFormOptie("doelActie", "opname");
  assert.ok(context.elements.get("app").innerHTML.includes('id="nieuw-pot-doel-bestemming"'));
  await context.voegPotToe();
  assert.strictEqual(context.api.getPots().length, 2, "een doeloverboeking zonder bestemming wordt niet aangemaakt");
  assert.ok(context.elements.get("app").innerHTML.includes("Kies een geldige bestemming"));
  context.setPotFormVeld("doelBestemming", "pot:pot_b12345");
  await context.voegPotToe();
  assert.strictEqual(context.api.getPots().length, 3);
  assert.strictEqual(context.api.getPots().find(pot => pot.naam === "Nieuw potje").doelBestemming, "pot:pot_b12345");

  const manual = makeContext(config());
  const historicalBefore = JSON.stringify(manual.api.getState().entries);
  manual.api.openTransfer("custom", potA.id);
  assert.strictEqual(manual.api.getTransferAmount(), "90");
  assert.ok(manual.elements.get("app").innerHTML.includes('aria-label="Geld in ander potje storten"'));
  manual.api.setTransferDestination("pot:pot_b12345");
  manual.api.setTransferAmount("40");
  manual.api.confirmTransfer();
  const state = manual.api.getState();
  assert.strictEqual(state.correcties[potA.entryKey].waarde, 50);
  assert.strictEqual(state.correcties[potB.entryKey].waarde, 90);
  assert.strictEqual(JSON.stringify(state.entries), historicalBefore, "handmatig overboeken wijzigt geen historie");
  assert.strictEqual(manual.api.getTransferTarget(), null);
  assert.ok(manual.elements.get("app").innerHTML.includes("de historie is niet gewijzigd"));

  const demoBase = config();
  const demo = makeContext({...demoBase, demo:{family:{people:demoBase.people, investments:demoBase.investments, pots:demoBase.pots, kids:[]}, settings:{...demoBase.settings}, entries:demoBase.entries, hypotheek:{}}});
  demo.toggleDemo();
  const realBefore = JSON.stringify(demo.api.getState());
  demo.api.openTransfer("custom", potA.id);
  demo.api.setTransferDestination("pot:pot_b12345");
  demo.api.setTransferAmount("40");
  demo.api.confirmTransfer();
  assert.strictEqual(demo.api.getDemoState().correcties[potA.entryKey].waarde, 50);
  assert.strictEqual(demo.api.getDemoState().correcties[potB.entryKey].waarde, 90);
  assert.strictEqual(JSON.stringify(demo.api.getState()), realBefore, "demo-overboekingen wijzigen de echte gegevens niet");

  const invalid = makeContext(config());
  invalid.api.openTransfer("custom", potA.id);
  invalid.api.setTransferDestination("pot:pot_b12345");
  invalid.api.setTransferAmount("100");
  invalid.api.confirmTransfer();
  assert.strictEqual(invalid.api.getState().correcties[potA.entryKey], undefined);
  assert.ok(invalid.elements.get("app").innerHTML.includes("hoger dan het beschikbare saldo"));
}

function testGoalTransfers() {
  const context = makeContext(config());
  const settings = context.api.getState().settings;
  const family = familyFor(context);
  const next = context.api.expectedNext(entries[0], settings, 2025, 3, family);
  const server = serverExpectedNext(entries[0], settings, 2025, 3, family);
  assert.strictEqual(next[potA.entryKey], 0);
  assert.strictEqual(next[potB.entryKey], 160);
  assert.strictEqual(next.goalTransfers[potA.entryKey].amount, 110);
  assert.strictEqual(next.goalTransfers[potA.entryKey].destination.id, potB.id);
  assert.strictEqual(server[potA.entryKey], next[potA.entryKey]);
  assert.strictEqual(server[potB.entryKey], next[potB.entryKey]);
  assert.strictEqual(server.goalTransfers[potA.entryKey].amount, 110);

  const following = context.api.expectedNext(next, settings, 2025, 4, family);
  const serverFollowing = serverExpectedNext(next, settings, 2025, 4, family);
  assert.strictEqual(following[potA.entryKey], 0, "de bron blijft na de eenmalige overboeking leeg");
  assert.strictEqual(following[potB.entryKey], 160, "de bestemming wordt niet opnieuw verhoogd");
  assert.strictEqual(following.goalTransfers[potA.entryKey].amount, 110);
  assert.strictEqual(serverFollowing[potB.entryKey], 160);

  const pots = context.api.getPots();
  const keyA = context.api.potForecastKey(pots.find(pot => pot.id === potA.id));
  const keyB = context.api.potForecastKey(pots.find(pot => pot.id === potB.id));
  const projection = context.api.potVooruit(entries[0], settings, family);
  assert.strictEqual(projection[1][keyA], 0);
  assert.strictEqual(projection[1][keyB], 160);
  assert.strictEqual(projection[2][keyA], 0);
  assert.strictEqual(projection[2][keyB], 160);
  const recordedProjection = context.api.potVooruit(next, settings, family);
  assert.strictEqual(recordedProjection[1][keyA], 0, "ook een vastgelegde markering voorkomt een nieuwe overboeking");
  assert.strictEqual(recordedProjection[1][keyB], 160);

  const atGoal = makeContext(config({entries:[{...entries[0], [potA.entryKey]:120}]}));
  const atGoalNext = atGoal.api.expectedNext(atGoal.api.getState().entries[0], atGoal.api.getState().settings, 2025, 3, familyFor(atGoal));
  assert.strictEqual(atGoalNext.goalTransfers[potA.entryKey].amount, 120, "een reeds gehaald doel boekt geen extra maandinleg over");
  assert.strictEqual(atGoalNext[potB.entryKey], 170);
}

function testSharedSavingsTransferAndBufferCarry() {
  const base = config({
    pots:[{...potA, doelActief:false, doelActie:"markeer", doelBestemming:"", inleg:0}, potB],
    settings:{
      [potA.inlegKey]:0, inlegPersonA:10, bufferDoel:100,
      spaarDoel:100, spaarDoelActief:true, spaarDoelActie:"opname", spaarDoelBestemming:"pot:pot_b12345", spaarInleg:20,
    },
    entries:[{...entries[0], [potA.entryKey]:0, spaar:90}],
  });
  const context = makeContext(base);
  const settings = context.api.getState().settings;
  const family = familyFor(context);
  const firstEntry = context.api.getState().entries[0];
  const next = context.api.expectedNext(firstEntry, settings, 2025, 3, family);
  const server = serverExpectedNext(firstEntry, settings, 2025, 3, family);
  assert.strictEqual(next.spaar, 0);
  assert.strictEqual(next[potB.entryKey], 170, "het spaardoel boekt saldo, bufferinleg en eigen inleg eenmalig over");
  assert.strictEqual(next.goalTransfers.spaar.amount, 120);
  assert.strictEqual(server[potB.entryKey], 170);
  const following = context.api.expectedNext(next, settings, 2025, 4, family);
  const serverFollowing = serverExpectedNext(next, settings, 2025, 4, family);
  assert.strictEqual(following.spaar, 10, "na de doeloverboeking stopt alleen de eigen inleg; bufferinleg blijft behouden");
  assert.strictEqual(following[potB.entryKey], 170);
  assert.strictEqual(serverFollowing.spaar, 10);
  const projection = context.api.potVooruit(firstEntry, settings, family);
  assert.strictEqual(projection[1].spaarFc, 0);
  assert.strictEqual(projection[2].spaarFc, 10);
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

async function testServerDestinationValidation() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-transfers-test-");
  const base = config();
  fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify(base));
  fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify({schemaVersion:2, entries:base.entries, settings:base.settings, settingsUpdatedAt:1, people:base.people, investments:base.investments, pots:base.pots, kids:[], verwijderdePots:{}, verwijderdeKids:{}, verwijderd:{}, releases:[]}));
  const port = 18429;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {env:{...process.env, HOST:"127.0.0.1", PORT:String(port), DATA_DIR:dataDir}, stdio:["ignore", "pipe", "pipe"]});
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try { if ((await request(port, "/api/health")).status === 200){ ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "de testserver start op loopback");
    const invalid = await request(port, "/api/pots", "POST", {id:"pot_invalid1", naam:"Ongeldig", doel:100, inleg:10, doelActief:true, doelActie:"opname", doelBestemming:"pot:missing"});
    assert.strictEqual(invalid.status, 400);
    assert.ok(invalid.body.includes("geldige bestaande bestemming"));
    const valid = await request(port, "/api/pots", "POST", {id:"pot_valid123", naam:"Geldig", doel:100, inleg:10, doelActief:true, doelActie:"opname", doelBestemming:"pot:pot_b12345"});
    assert.strictEqual(valid.status, 201, valid.body);
    assert.strictEqual(JSON.parse(valid.body).pot.doelBestemming, "pot:pot_b12345");
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(dataDir, {recursive:true, force:true});
  }
}

async function main() {
  await testInterfaceAndManualTransfer();
  testGoalTransfers();
  testSharedSavingsTransferAndBufferCarry();
  await testServerDestinationValidation();
  console.log("Overboekingstests: OK");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
