const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const {spawn} = require("child_process");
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
  await testDemoArchive();
  await testServerArchive();
  console.log("Archive-tests: OK");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
