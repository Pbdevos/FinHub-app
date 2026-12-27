const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const {spawn} = require("child_process");
const accounts = require("../public/accounts.js");
const {entryTotal, expectedNext} = require("../mijlpalen.js");
const {makeContext} = require("./client-harness");

const root = path.resolve(__dirname, "..");

function testCorrectionModel() {
  const base = {jaar:2025, maand:2, spaar:300, pot_pot_test1234:100};
  const corrected = accounts.applyCorrections(base, {
    spaar:{waarde:500, updatedAt:10},
    pot_pot_test1234:{waarde:175.25, updatedAt:11},
  });
  assert.strictEqual(corrected.spaar, 500);
  assert.strictEqual(corrected.pot_pot_test1234, 175.25);
  assert.strictEqual(base.spaar, 300);
  assert.strictEqual(base.pot_pot_test1234, 100);
  const local = {
    spaar:{waarde:500, updatedAt:10},
    pot_pot_test1234:{waarde:175.25, updatedAt:11},
  };
  const combined = accounts.mergeCorrections(local, {
    spaar:{waarde:999, updatedAt:9},
    pot_pot_test1234:{waarde:null, updatedAt:12},
  });
  assert.strictEqual(combined.spaar.waarde, 500);
  assert.strictEqual(combined.pot_pot_test1234.waarde, null);
  const restored = accounts.applyCorrections(base, combined);
  assert.strictEqual(restored.spaar, 500);
  assert.strictEqual(restored.pot_pot_test1234, 100);
  const cleared = accounts.clearCorrections(combined, 20);
  assert.strictEqual(cleared.spaar.waarde, null);
  assert.strictEqual(cleared.pot_pot_test1234.waarde, null);
  assert.strictEqual(accounts.correctionsUpdatedAt(cleared), 20);
  assert.deepStrictEqual(accounts.applyCorrections(base, cleared), base);
  const source = accounts.normalizeInvestment({id:"inv_test1234", key:"invTest", entryKey:"invTest", inlegKey:"inleg_invTest", csvKey:"invTest", naam:"Index", inleg:20, createdAt:0});
  const projection = accounts.archiveProjection({
    entries:[{jaar:2025, maand:2, invTest:100, spaar:300}],
    correcties:{invTest:{waarde:175.25, updatedAt:3}},
  }, {people:[], investments:[source], kids:[], pots:[]}, {inleg_invTest:20}, source, "investment", 2025, 3, expectedNext);
  assert.strictEqual(projection.amount, 175.25, "archiveren gebruikt het gecorrigeerde actuele saldo");
}

function testClientCorrections() {
  const config = {
    familyLabel:"Testfamilie",
    people:[{key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA", avatarClass:"person-a"}],
    investments:[],
    pots:[{id:"pot_test1234", key:"pot_pot_test1234", entryKey:"pot_pot_test1234", inlegKey:"inleg_pot_pot_test1234", doelKey:"doel_pot_pot_test1234", csvKey:"pot_pot_test1234", naam:"Vakantie", doel:1000, inleg:50, rente:0, createdAt:0, updatedAt:0}],
    kids:[{id:"kid_test1234", key:"kid_kid_test1234", entryKey:"kid_kid_test1234", inlegKey:"inleg_kid_kid_test1234", doelKey:"doel_kid_kid_test1234", csvKey:"kid_kid_test1234", naam:"Kind", doel:1000, inleg:10, rente:0, einddatumActief:false, createdAt:0, updatedAt:0}],
    settings:{rendement:5, inlegPersonA:100, bufferDoel:0, autoPilot:false, autoDag:6, pensioenJaar:2060, hypoAuto:false, spaarInleg:0},
    entries:[
      {id:"one", jaar:2025, maand:1, bufferA:100, spaar:200, pot_pot_test1234:50, kid_kid_test1234:25, updatedAt:1},
      {id:"two", jaar:2025, maand:2, bufferA:200, spaar:300, pot_pot_test1234:100, kid_kid_test1234:50, updatedAt:2},
    ],
    presentation:{milestoneAmounts:[]},
    demo:null,
  };
  const context = makeContext(config);
  const RealDate = context.Date;
  context.Date = class extends RealDate {
    constructor(...args){ super(...(args.length ? args : ["2025-03-06T12:00:00"])); }
    static now(){ return new RealDate("2025-03-06T12:00:00").getTime(); }
  };
  context.render();
  let state = context.api.getState();
  const pot = state.pots[0];
  const kid = state.kids[0];
  context.api.corrigeerActueleWaarde(pot.entryKey, "175.25");
  state = context.api.getState();
  assert.strictEqual(state.entries[1][pot.entryKey], 100, "de historische potwaarde blijft ongemoeid");
  assert.strictEqual(state.correcties[pot.entryKey].waarde, 175.25);
  assert.strictEqual(state.vooruit[pot.entryKey], 225.25, "de komende inleg gebruikt de gecorrigeerde potwaarde");
  assert.strictEqual(context.api.getSavingsItems().find(item => item.id === pot.id).huidig, 175.25);
  assert.ok(context.elements.get("app").innerHTML.includes(`id="actueel-custom-${pot.id}"`));
  assert.ok(context.elements.get("app").innerHTML.includes("Correctie actief · historie ongewijzigd"));
  context.api.corrigeerActueleWaarde(kid.entryKey, "80");
  state = context.api.getState();
  assert.strictEqual(state.entries[1][kid.entryKey], 50);
  assert.strictEqual(state.vooruit[kid.entryKey], 90, "ook een kinderpotje wordt opnieuw berekend");
  assert.strictEqual(context.api.getSavingsItems().find(item => item.id === kid.id).huidig, 80);

  context.api.toonSpaarBeheer();
  assert.strictEqual(context.api.getSpaarBeheerDraft().huidig, 300);
  assert.ok(context.elements.get("app").innerHTML.includes('id="spaar-actueel"'));
  assert.ok(context.elements.get("app").innerHTML.includes('id="beheer-inleg-savings-spaar"'));
  assert.ok(!context.elements.get("app").innerHTML.includes('id="spaar-opname"'), "maandelijkse opname is verwijderd");
  context.api.setSpaarBeheerVeld("huidig", "500");
  context.api.setSpaarBeheerVeld("inleg", "25");
  context.api.pasSpaarBeheerToe();
  state = context.api.getState();
  assert.strictEqual(state.entries[1].spaar, 300, "de historische spaarwaarde blijft ongemoeid");
  assert.strictEqual(state.correcties.spaar.waarde, 500);
  assert.strictEqual(state.settings.spaarInleg, 25);
  assert.strictEqual(state.settings.spaarOpname, undefined, "de oude opname-instelling wordt gemigreerd");
  assert.strictEqual(state.vooruit.spaar, 625, "spaarcorrectie, bufferinleg en storting komen samen");
  const family = {people:state.people, investments:state.investments, pots:state.pots, kids:state.kids};
  const current = accounts.applyCorrections(state.entries[1], state.correcties);
  assert.strictEqual(entryTotal(current, family), 955.25, "het actuele totaal gebruikt alle correcties");
  const projection = context.api.potVooruit(current, state.settings, family);
  assert.strictEqual(projection[0].spaarFc, 500);
  assert.strictEqual(projection[1].spaarFc, 625, "de prognose gebruikt dezelfde correctie en maandbedragen");

  const older = context.api.mergeStates(state, {...state, correcties:{...state.correcties, [pot.entryKey]:{waarde:999, updatedAt:1}}});
  assert.strictEqual(older.correcties[pot.entryKey].waarde, 175.25, "een oudere correctie wint niet bij sync");
  const newerTimestamp = Date.now() + 10000;
  const newer = context.api.mergeStates(state, {...state, correcties:{...state.correcties, [pot.entryKey]:{waarde:200, updatedAt:newerTimestamp}}, correctiesUpdatedAt:newerTimestamp});
  assert.strictEqual(newer.correcties[pot.entryKey].waarde, 200, "een nieuwere correctie wint bij sync");
  context.api.herstelActueleWaarde(pot.entryKey);
  state = context.api.getState();
  assert.strictEqual(state.correcties[pot.entryKey].waarde, null);
  assert.strictEqual(state.vooruit[pot.entryKey], 150, "herstel gebruikt de historische waarde weer");
  const stale = context.api.mergeStates(state, {...state, correcties:{...state.correcties, [pot.entryKey]:{waarde:175.25, updatedAt:1}}});
  assert.strictEqual(stale.correcties[pot.entryKey].waarde, null, "een oude correctie komt niet na herstel terug");
  context.api.herstelActueleWaarde(kid.entryKey);
  context.api.herstelActueleWaarde("spaar");
  state = context.api.getState();
  assert.strictEqual(state.vooruit[kid.entryKey], 60, "herstel van een kinderpotje herberekent de komende inleg");
  assert.strictEqual(state.vooruit.spaar, 425, "herstel van spaargeld behoudt alleen de maandelijkse instellingen");

  context.api.corrigeerActueleWaarde(pot.entryKey, "175.25");
  context.api.corrigeerActueleWaarde(kid.entryKey, "80");
  context.api.corrigeerActueleWaarde("spaar", "500");
  context.setSettings({autoPilot:true});
  context.autoPilot();
  state = context.api.getState();
  assert.strictEqual(state.entries.length, 3);
  const march = state.entries.find(entry => entry.jaar === 2025 && entry.maand === 3);
  assert.strictEqual(march[pot.entryKey], 225.25);
  assert.strictEqual(march[kid.entryKey], 90);
  assert.strictEqual(march.spaar, 625);
  assert.strictEqual(state.entries[1][pot.entryKey], 100);
  assert.strictEqual(state.entries[1].spaar, 300);
  assert.strictEqual(state.correcties[pot.entryKey].waarde, null);
  assert.strictEqual(state.correcties[kid.entryKey].waarde, null);
  assert.strictEqual(state.correcties.spaar.waarde, null);
  assert.strictEqual(state.vooruit.jaar, 2025);
  assert.strictEqual(state.vooruit.maand, 4);
  assert.strictEqual(state.vooruit[pot.entryKey], 275.25, "de volgende maand bouwt op de vastgelegde correctie");
  assert.strictEqual(state.vooruit[kid.entryKey], 100);
  assert.strictEqual(state.vooruit.spaar, 750);

  context.confirm = () => true;
  context.reset();
  state = context.api.getState();
  assert.strictEqual(state.entries.length, 2);
  assert.strictEqual(state.correcties[pot.entryKey].waarde, null);
  assert.strictEqual(state.vooruit[pot.entryKey], 150);
  assert.strictEqual(state.vooruit[kid.entryKey], 60);
  assert.strictEqual(state.vooruit.spaar, 400);

  const empty = makeContext({...config, entries:[]});
  empty.api.corrigeerActueleWaarde(pot.entryKey, "250");
  empty.api.corrigeerActueleWaarde(kid.entryKey, "80");
  empty.api.corrigeerActueleWaarde("spaar", "500");
  const emptyState = empty.api.getState();
  assert.strictEqual(emptyState.entries.length, 0);
  assert.strictEqual(emptyState.vooruit[pot.entryKey], 300);
  assert.strictEqual(emptyState.vooruit[kid.entryKey], 90);
  assert.strictEqual(emptyState.vooruit.spaar, 600);
  assert.strictEqual(empty.api.getSavingsItems().find(item => item.id === pot.id).huidig, 250);
  assert.strictEqual(empty.api.getSavingsItems().find(item => item.id === kid.id).huidig, 80);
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
    if(payload) req.write(payload);
    req.end();
  });
}

async function testServerCorrections() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-corrections-test-");
  fs.copyFileSync(path.join(root, "config.default.json"), path.join(dataDir, "config.json"));
  const port = 18425;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {env:{...process.env, HOST:"127.0.0.1", PORT:String(port), DATA_DIR:dataDir}, stdio:["ignore", "pipe", "pipe"]});
  try {
    let ready = false;
    for(let i = 0; i < 50; i++){
      try {
        if((await request(port, "/api/health")).status === 200){ ready = true; break; }
      }catch{}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "server start op loopback");
    const first = await request(port, "/api/state", "POST", {correcties:{spaar:{waarde:500, updatedAt:10}, pot_pot_test1234:{waarde:175.25, updatedAt:11}}, correctiesUpdatedAt:11});
    assert.strictEqual(first.status, 200, first.body);
    let state = JSON.parse(first.body);
    assert.strictEqual(state.correcties.spaar.waarde, 500);
    assert.strictEqual(state.correcties.pot_pot_test1234.waarde, 175.25);
    const second = await request(port, "/api/state", "POST", {correcties:{spaar:{waarde:999, updatedAt:9}, pot_pot_test1234:{waarde:null, updatedAt:12}}, correctiesUpdatedAt:12});
    assert.strictEqual(second.status, 200, second.body);
    state = JSON.parse(second.body);
    assert.strictEqual(state.correcties.spaar.waarde, 500, "de server behoudt de nieuwere spaarcorrectie");
    assert.strictEqual(state.correcties.pot_pot_test1234.waarde, null, "de server synchroniseert herstelmarkeringen");
    const third = await request(port, "/api/state", "POST", {correcties:{spaar:{waarde:550, updatedAt:13}}, correctiesUpdatedAt:13});
    state = JSON.parse(third.body);
    assert.strictEqual(state.correcties.spaar.waarde, 550);
    const stored = await request(port, "/api/state");
    assert.strictEqual(JSON.parse(stored.body).correcties.spaar.waarde, 550, "correcties worden bewaard");
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(dataDir, {recursive:true, force:true});
  }
}

async function main() {
  testCorrectionModel();
  testClientCorrections();
  await testServerCorrections();
  console.log("Correctietests: OK");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
