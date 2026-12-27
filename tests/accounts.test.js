const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const {spawn} = require("child_process");
const accounts = require("../public/accounts.js");
const {entryTotal} = require("../mijlpalen.js");
const {makeContext} = require("./client-harness");

const root = path.resolve(__dirname, "..");
const defaultConfig = JSON.parse(fs.readFileSync(path.join(root, "config.default.json"), "utf8"));

function testMigration() {
  const fresh = accounts.migrateCollections({}, defaultConfig, {});
  assert.deepStrictEqual(fresh.state.investments, [], "nieuwe installaties krijgen geen BUX/ING");
  const legacyConfig = {
    people:defaultConfig.people,
    settings:{inlegBux:20, inlegIng:30},
    entries:[{jaar:2025, maand:1, bux:100, ing:200}],
  };
  const first = accounts.migrateCollections({}, defaultConfig, legacyConfig);
  assert.deepStrictEqual(first.state.investments.map(item => item.id), ["legacy_bux", "legacy_ing"]);
  assert.strictEqual(first.state.investments[0].inleg, 20);
  assert.strictEqual(first.state.investments[1].entryKey, "ing");
  const second = accounts.migrateCollections(first.state, defaultConfig, legacyConfig);
  assert.strictEqual(second.changed, false, "migratie is idempotent");
  const explicitEmpty = accounts.migrateCollections({}, defaultConfig, {...legacyConfig, schemaVersion:2, investments:[]});
  assert.deepStrictEqual(explicitEmpty.state.investments, [], "expliciet lege collectie wint van legacy-velden");
}

async function testClientInvestments() {
  const config = {
    ...defaultConfig,
    people:[{key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA", avatarClass:"person-a"}],
    investments:[{id:"inv_meesman", key:"inv_meesman", entryKey:"inv_meesman", inlegKey:"inleg_inv_meesman", csvKey:"inv_meesman", naam:"Meesman", kleur:"#FA500F", inleg:25, createdAt:0, updatedAt:0}],
    settings:{...defaultConfig.settings, inlegPersonA:100, inleg_inv_meesman:25, bufferDoel:1000, pensioenJaar:2060},
    entries:[{id:"one", jaar:2025, maand:1, bufferA:100, spaar:200, inv_meesman:300, updatedAt:1}],
    kids:[], pots:[], demo:null,
  };
  const context = makeContext(config);
  assert.strictEqual(context.api.getInvestments().length, 1);
  assert.strictEqual(context.api.entryTotal(context.api.getState().entries[0]), 600);
  assert.strictEqual(context.api.csvHeader(), "jaar;maand;bufferA;spaar;inv_meesman");
  assert.ok(!context.elements.get("app").innerHTML.includes("BUX"));
  assert.ok(!context.elements.get("app").innerHTML.includes("ING (belegd)"));
  assert.ok(context.elements.get("app").innerHTML.includes("+ Beleggingsrekening toevoegen"));
  context.api.setInvestmentFormVeld("naam", "Indexfonds");
  context.api.setInvestmentFormVeld("inleg", "40");
  await context.api.addInvestment();
  assert.strictEqual(context.api.getInvestments().length, 2);
  const added = context.api.getInvestments().find(item => item.naam === "Indexfonds");
  assert.ok(added);
  assert.strictEqual(context.api.getState().settings[added.inlegKey], 40);
  assert.ok(context.elements.get("app").innerHTML.includes("Indexfonds"));

  const source = accounts.normalizeInvestment({id:"inv_source", key:"inv_source", entryKey:"inv_source", inlegKey:"inleg_inv_source", csvKey:"inv_source", naam:"Bron", createdAt:0});
  const february = {jaar:2025, maand:2, inv_source:100, spaar:50};
  const march = {jaar:2025, maand:3, inv_source:100, spaar:50};
  const destination = {type:"savings", id:"spaar", entryKey:"spaar", naam:"Gezamenlijk spaargeld"};
  const archived = accounts.archiveRecord(source, {jaar:2025, maand:3, amount:100, destination, timestamp:1000});
  assert.strictEqual(accounts.investmentValue(source, february), 100);
  assert.strictEqual(accounts.investmentValue(archived, february), 100);
  assert.strictEqual(accounts.investmentValue(archived, march), 0);
  const transferred = accounts.applyArchiveToEntry(march, source, destination, 100);
  assert.strictEqual(transferred.inv_source, 0);
  assert.strictEqual(transferred.spaar, 150);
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
  const dataDir = fs.mkdtempSync("/tmp/finhub-accounts-test-");
  const config = {
    schemaVersion:1,
    familyLabel:"Testfamilie",
    people:[
      {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA"},
      {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegPersonB", csvKey:"bufferB"},
    ],
    settings:{inlegPersonA:100, inlegPersonB:50, inlegBux:20, inlegIng:30, bufferDoel:0, autoPilot:false, hypoAuto:false, pensioenJaar:2060},
    entries:[
      {id:"one", jaar:2025, maand:1, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, updatedAt:1},
      {id:"two", jaar:2025, maand:2, bufferA:200, bufferB:100, spaar:300, bux:400, ing:500, updatedAt:2},
    ],
    pots:[], kids:[], presentation:{},
  };
  fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify(config));
  fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify({entries:config.entries, settings:config.settings, settingsUpdatedAt:2, pots:[], kids:[], verwijderd:{}, releases:[]}));
  const port = 18423;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {env:{...process.env, HOST:"127.0.0.1", PORT:String(port), DATA_DIR:dataDir}, stdio:["ignore", "pipe", "pipe"]});
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try {
        if ((await request(port, "/api/health")).status === 200) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "server start op loopback");
    const initial = await request(port, "/api/state");
    assert.strictEqual(initial.status, 200);
    assert.ok(fs.existsSync(path.join(dataDir, "state.json.pre-dynamic-accounts.bak")), "migratie maakt een back-up");
    const transfer = await request(port, "/api/investments/archive", "POST", {id:"legacy_bux", jaar:2025, maand:3, expectedAmount:420, destination:{type:"savings", id:"spaar"}});
    assert.strictEqual(transfer.status, 200, transfer.body);
    let state = JSON.parse(transfer.body).state;
    assert.strictEqual(state.vooruit.bux, 0);
    assert.strictEqual(state.vooruit.spaar, 870);
    assert.strictEqual(state.vooruit.ing, 530);
    assert.strictEqual(state.investments.find(item => item.id === "legacy_bux").archive.amount, 420);
    assert.strictEqual(state.investments.find(item => item.id === "legacy_bux").archive.destination.type, "savings");
    let family = {people:state.people, investments:state.investments, kids:[], pots:[]};
    assert.strictEqual(entryTotal(state.vooruit, family), 1700, "overboeken behoudt het totaal");
    assert.ok(fs.existsSync(path.join(dataDir, "state.json.pre-archive-" + state.investmentsUpdatedAt + ".bak")));

    const conflict = await request(port, "/api/investments/archive", "POST", {id:"legacy_ing", jaar:2025, maand:3, expectedAmount:1, destination:{type:"withdrawn"}});
    assert.strictEqual(conflict.status, 409);
    const withdrawn = await request(port, "/api/investments/archive", "POST", {id:"legacy_ing", jaar:2025, maand:3, expectedAmount:530, destination:{type:"withdrawn"}});
    assert.strictEqual(withdrawn.status, 200, withdrawn.body);
    state = JSON.parse(withdrawn.body).state;
    assert.strictEqual(state.vooruit.ing, 0);
    assert.strictEqual(state.vooruit.spaar, 870);
    family = {people:state.people, investments:state.investments, kids:[], pots:[]};
    assert.strictEqual(entryTotal(state.vooruit, family), 1170, "opnemen verlaagt het totaal bewust");

    const added = await request(port, "/api/investments", "POST", {id:"investment_meesman", naam:"Meesman", inleg:25, kleur:"#FA500F"});
    assert.strictEqual(added.status, 201, added.body);
    const addedBody = JSON.parse(added.body);
    assert.strictEqual(addedBody.investment.naam, "Meesman");
    assert.strictEqual(addedBody.state.settings[addedBody.investment.inlegKey], 25);
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(dataDir, {recursive:true, force:true});
  }
}

testMigration();
testClientInvestments().then(testServerArchive).then(() => console.log("Account-tests: OK")).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
