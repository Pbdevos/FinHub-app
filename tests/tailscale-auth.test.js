const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const {spawnSync} = require("child_process");
const {makeContext} = require("./client-harness");
const {request, withServer} = require("./server-harness");
const {isLoopbackAddress, isLoopbackHost, readAllowlist, createTailscaleAuth} = require("../tailscale-auth.js");

const root = path.resolve(__dirname, "..");
const defaultConfig = JSON.parse(fs.readFileSync(path.join(root, "config.default.json"), "utf8"));
const config = {
  ...defaultConfig,
  familyLabel:"Testfamilie",
  people:[
    {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA", avatarClass:"person-a"},
    {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegPersonB", csvKey:"bufferB", avatarClass:"person-b"},
  ],
  settings:{...defaultConfig.settings, familyIcon:"🦊", personKleur_personB:"#123456"},
  entries:[], investments:[], kids:[], pots:[], demo:null,
};

function testClientIdentity() {
  const context = makeContext({...config, access:{mode:"tailscale", email:"sam@example.invalid", personKey:"personB"}}, {"financiele-hub-identity":"personA"});
  assert.strictEqual(context.huidigeGebruikerKey(), "personB");
  assert.strictEqual(context.huidigeGebruikerNaam(context.api.getState().settings), "Sam");
  assert.ok(!context.elements.get("app").innerHTML.includes("Wie ben jij?"), "Tailscale slaat de handmatige welkomskeuze over");
  context.wisselProfiel();
  assert.strictEqual(context.huidigeGebruikerKey(), "personB", "de servergekoppelde identiteit kan niet handmatig worden gewisseld");
  context.setTab("instellingen");
  const html = context.elements.get("app").innerHTML;
  assert.ok(html.includes("Tailscale: sam@example.invalid"), "het herkende Tailscale-account wordt getoond");
  assert.ok(html.includes('class="avatar" style="background:#123456;width:1.8rem;height:1.8rem;font-size:.75rem;margin-bottom:.1rem"'), "de bestaande profielkleur blijft behouden");
  assert.ok(html.includes("🦊"), "het bestaande familieicoon blijft behouden");
  assert.ok(html.includes('for="profiel-naam"'), "de bestaande profielnaam blijft behouden");
  assert.ok(!html.includes("Dit ben jij niet?"), "de handmatige profielwissel verdwijnt alleen in Tailscale-modus");

  const manual = makeContext(config, {"financiele-hub-identity":"personA"});
  assert.strictEqual(manual.huidigeGebruikerKey(), "personA");
  manual.setTab("instellingen");
  const manualHtml = manual.elements.get("app").innerHTML;
  assert.ok(manualHtml.includes("Dit ben jij niet?"), "de bestaande handmatige profielwissel blijft buiten Tailscale-modus");
  assert.ok(!manualHtml.includes("Tailscale:"), "de handmatige modus krijgt geen Tailscale-accountregel");
}

async function testServiceWorkerWithoutOfflineAccess() {
  const source = fs.readFileSync(path.join(root, "public/sw.js"), "utf8")
    .replace("const TAILSCALE_AUTH = false;", "const TAILSCALE_AUTH = true;");
  const listeners = {};
  const deleted = [];
  let cacheOpens = 0;
  let skipWaiting = 0;
  let respondWithCalled = false;
  const context = {
    URL, Promise, Response, console,
    self:{
      addEventListener:(name, handler) => { listeners[name] = handler; },
      skipWaiting:async () => { skipWaiting++; },
      clients:{claim:async () => {}},
      registration:{showNotification:async () => {}},
    },
    caches:{
      open:async () => { cacheOpens++; return {addAll:async () => {}, put:async () => {}}; },
      match:async () => null,
      keys:async () => ["finhub-v66", "finhub-v67"],
      delete:async key => { deleted.push(key); return true; },
    },
    fetch:async () => { throw new Error("offline"); },
    clients:{},
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  let work;
  listeners.install({waitUntil:value => { work = value; }});
  await work;
  assert.strictEqual(skipWaiting, 1);
  assert.strictEqual(cacheOpens, 0, "Tailscale-modus maakt geen offline app-cache");
  listeners.activate({waitUntil:value => { work = value; }});
  await work;
  assert.deepStrictEqual(deleted.sort(), ["finhub-v66", "finhub-v67"], "Tailscale-modus verwijdert ook oudere offline caches");
  listeners.fetch({
    request:{url:"http://127.0.0.1/", mode:"navigate", method:"GET"},
    respondWith:() => { respondWithCalled = true; },
  });
  assert.strictEqual(respondWithCalled, false, "Tailscale-modus gebruikt de normale netwerkrequest zonder cache-fallback");
}

async function testServerAccess(authDir) {
  const allowlistFile = path.join(authDir, "users.json");
  const alex = {"Tailscale-User-Login":"ALEX@example.invalid"};
  const sam = {"Tailscale-User-Login":"sam@example.invalid"};
  const writeUsers = users => fs.writeFileSync(allowlistFile, JSON.stringify({users}));
  writeUsers([
    {email:"alex@example.invalid", profile:"personA"},
    {email:"sam@example.invalid", profile:"personB"},
  ]);
  assert.strictEqual(isLoopbackAddress("127.0.0.1"), true);
  assert.strictEqual(isLoopbackAddress("::1"), true);
  assert.strictEqual(isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.strictEqual(isLoopbackAddress("192.168.1.20"), false);
  assert.strictEqual(isLoopbackHost("localhost"), true);
  assert.strictEqual(isLoopbackHost("0.0.0.0"), false);
  assert.throws(() => readAllowlist(path.join(authDir, "ontbreekt.json")));

  const direct = createTailscaleAuth(allowlistFile);
  let peopleReads = 0;
  const spoofed = direct.authenticate({socket:{remoteAddress:"192.168.1.20"}, headers:{"tailscale-user-login":"alex@example.invalid"}}, () => { peopleReads++; return config.people; });
  assert.strictEqual(spoofed.ok, false);
  assert.strictEqual(spoofed.status, 403);
  assert.strictEqual(peopleReads, 0, "een direct verzoek buiten loopback wordt vóór profielopzoeking geweigerd");

  const port = 18430;
  await withServer({prefix:"/tmp/finhub-tailscale-test-", port, env:{TAILSCALE_ALLOWLIST_FILE:allowlistFile}, setup:dataDir => {
    fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify(config));
  }}, async ({dataDir}) => {
    const health = await request(port, "/api/health");
    assert.strictEqual(health.status, 200, "health blijft beschikbaar zonder financiële gegevens");
    assert.strictEqual((await request(port, "/")).status, 403);
    assert.strictEqual((await request(port, "/api/state", "GET", undefined, {"Tailscale-User-Login":"nobody@example.invalid"})).status, 403);
    assert.strictEqual((await request(port, "/", "GET", undefined, alex)).status, 200);
    assert.strictEqual((await request(port, "/api/state", "GET", undefined, alex)).status, 200);
    assert.strictEqual((await request(port, "/api/state", "POST", {}, alex)).status, 200);

    const runtime = await request(port, "/runtime-config.js", "GET", undefined, alex);
    assert.strictEqual(runtime.status, 200);
    assert.ok(runtime.body.includes('"access":{"mode":"tailscale","email":"alex@example.invalid","personKey":"personA"}'));
    assert.ok(!runtime.body.includes("sam@example.invalid"), "alleen de identiteit van de requester wordt meegegeven");
    const worker = await request(port, "/sw.js", "GET", undefined, alex);
    assert.strictEqual(worker.status, 200);
    assert.ok(worker.body.includes("const TAILSCALE_AUTH = true;"));

    const subscription = {endpoint:"https://push.example.invalid/alex", keys:{p256dh:"test", auth:"test"}};
    const subscribed = await request(port, "/api/push-subscribe", "POST", {subscription}, alex);
    assert.strictEqual(subscribed.status, 200);
    const storedPush = JSON.parse(fs.readFileSync(path.join(dataDir, "push.json"), "utf8"));
    assert.strictEqual(storedPush.subs[0].email, "alex@example.invalid", "een pushabonnement krijgt de geverifieerde accountkoppeling");
    assert.strictEqual((await request(port, "/api/push-subscribe", "POST", {subscription:{...subscription, endpoint:"https://push.example.invalid/nobody"}}, {"Tailscale-User-Login":"nobody@example.invalid"})).status, 403);

    writeUsers([{email:"sam@example.invalid", profile:"personB"}]);
    assert.strictEqual((await request(port, "/api/state", "GET", undefined, alex)).status, 403, "intrekken werkt zonder herstart");
    const samRuntime = await request(port, "/runtime-config.js", "GET", undefined, sam);
    assert.strictEqual(samRuntime.status, 200);
    assert.ok(samRuntime.body.includes('"personKey":"personB"'));

    writeUsers([{email:"alex@example.invalid", profile:"ontbreekt"}]);
    assert.strictEqual((await request(port, "/api/state", "GET", undefined, alex)).status, 403, "een onbekende profielkoppeling wordt geweigerd");
    fs.writeFileSync(allowlistFile, "{");
    assert.strictEqual((await request(port, "/api/state", "GET", undefined, alex)).status, 503, "een onleesbare allowlist faalt gesloten");

    writeUsers([{email:"alex@example.invalid", profile:"personA"}]);
    const invalidBind = spawnSync(process.execPath, [path.join(root, "server.js")], {
      env:{...process.env, HOST:"0.0.0.0", PORT:"18431", DATA_DIR:path.join(dataDir, "invalid-bind"), TAILSCALE_ALLOWLIST_FILE:allowlistFile},
      encoding:"utf8",
      timeout:5000,
    });
    assert.notStrictEqual(invalidBind.status, 0);
    assert.match(invalidBind.stderr, /loopback/);
  });
}

async function main() {
  testClientIdentity();
  await testServiceWorkerWithoutOfflineAccess();
  const authDir = fs.mkdtempSync("/tmp/finhub-tailscale-allowlist-");
  try {
    await testServerAccess(authDir);
  } finally {
    fs.rmSync(authDir, {recursive:true, force:true});
  }
  console.log("Tailscale-authenticatietests: OK");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
