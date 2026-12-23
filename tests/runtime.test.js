const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const root = path.resolve(__dirname, "..");
const { makeContext } = require("./client-harness");

const config = {
  familyLabel: "Testfamilie",
  people: [
    { key: "personA", naam: "Alex", entryKey: "bufferA", inlegKey: "inlegA", csvKey: "bufferA", avatarClass: "person-a" },
    { key: "personB", naam: "Sam", entryKey: "bufferB", inlegKey: "inlegB", csvKey: "bufferB", avatarClass: "person-b" },
  ],
  kids: [
    { key: "kidA", naam: "Kind A", geboortejaar: 2020, volwassen: 2038, volwassenMaand: 1, inlegKey: "inlegKidA", doelKey: "doelKidA", csvKey: "kidA" },
  ],
  settings: {
    rendement: 5, inlegA: 100, inlegB: 50, inlegBux: 20, inlegIng: 30,
    inlegKidA: 10, bufferDoel: 1000, pensioenJaar: 2060, autoPilot: false,
    autoDag: 6, opnameSim: false, opnameSpaarKeren: 0, opnameSpaarBedrag: 0,
    opnameBufferKeren: 0, opnameBufferBedrag: 0, vastlegUur: 17,
    kindDoel: 1000, doelKidA: 1000, kindRente: 1.5,
    hypoOrigineel: 200000, hypoRest: 100000, hypoMaandlast: 1000,
    hypoWoz: 300000, hypoWozPeildatum: "2025-01-01", hypoRente: 3,
    hypoStartJaar: 2020, hypoAuto: false, hypoMijlpaal: 0,
  },
  presentation: {
    milestoneAmounts: [1000, 5000], historyChartStep: 100,
    savingsNote: "Fictieve spaarnotitie", investmentBenchmark: "fictieve beleggingsbenchmark",
    wealthBenchmark: "fictieve vermogensbenchmark",
  },
  entries: [
    { id: "one", jaar: 2025, maand: 1, bufferA: 100, bufferB: 50, spaar: 200, bux: 300, ing: 400, kidA: 25, updatedAt: 1 },
    { id: "two", jaar: 2025, maand: 2, bufferA: 200, bufferB: 100, spaar: 300, bux: 400, ing: 500, kidA: 50, updatedAt: 2 },
  ],
  demo: null,
};

const context = makeContext(config);
assert.ok(context.elements.get("app").innerHTML.length > 1000, "render genereert HTML");
assert.ok(context.elements.get("app").innerHTML.includes("fictieve beleggingsbenchmark"));
assert.ok(context.elements.get("app").innerHTML.includes("fictieve vermogensbenchmark"));
context.toggleInfo("spaar");
assert.ok(context.elements.get("app").innerHTML.includes("Fictieve spaarnotitie"));
assert.strictEqual(context.api.entryTotal(config.entries[1]), 1550);
assert.strictEqual(context.api.bufferTotal(config.entries[1]), 300);
assert.strictEqual(context.api.kidsTotal(config.entries[1]), 50);
assert.strictEqual(context.api.totalInleg(config.settings), 210);
const next = context.api.expectedNext(config.entries[1], config.settings, 2025, 3);
assert.strictEqual(next.bufferA, 300);
assert.strictEqual(next.bufferB, 150);
assert.strictEqual(next.kidA, 60);
assert.strictEqual(next.bux, 420);
assert.strictEqual(next.ing, 530);
const projection = context.api.potVooruit(config.entries[1], config.settings);
assert.ok(projection.length > 12);
assert.ok(Number.isFinite(projection[0].forecast));
const csv = context.api.toCsv(config.entries);
assert.ok(csv.startsWith("jaar;maand;bufferA;bufferB;spaar;bux;ing;kidA"));
const parsed = context.api.parseCsv(csv);
assert.strictEqual(parsed.length, 2);
assert.strictEqual(parsed[1].bufferA, 200);
assert.strictEqual(parsed[1].bufferB, 100);
assert.strictEqual(parsed[1].kidA, 50);
assert.strictEqual(context.api.hypoLooptijdMaanden({ hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0 }), 12);
assert.strictEqual(context.api.hypoRestAutomatisch({ hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0, hypoStartJaar: 2020, hypoRest: 1200 }, 2020, 12), 100);
assert.strictEqual(context.api.hypoRestAutomatisch({ hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0, hypoStartJaar: 2020, hypoRest: 1200 }, 2021, 1), 0);

const demoConfig = {
  ...config,
  demo: {
    family: {
      man: "Demo A", vrouw: "Demo B",
      people: config.people.map((person, index) => ({ ...person, naam: index === 0 ? "Demo A" : "Demo B" })),
      kids: config.kids.map((kid) => ({ ...kid, naam: "Demo kind" })),
    },
    hypotheek: { origineel: 1000, resterend: 500, maandlast: 50, woz: 2000, wozPeildatum: "2025-01-01" },
    settings: config.settings,
    entries: config.entries,
    settingsUpdatedAt: 0,
  },
};
const demoContext = makeContext(demoConfig);
demoContext.toggleDemo();
assert.ok(demoContext.elements.get("app").innerHTML.includes("Demo-modus"));

const defaultConfig = JSON.parse(fs.readFileSync(path.join(root, "config.default.json"), "utf8"));
const emptyContext = makeContext(defaultConfig);
assert.ok(emptyContext.elements.get("app").innerHTML.length > 100);
assert.ok(!/NaN|Infinity|undefined/.test(emptyContext.elements.get("app").innerHTML), "lege configuratie zonder ongeldige waarden");
assert.ok(emptyContext.elements.get("app").innerHTML.includes("Doel instellen"));
const savedEmpty = {
  entries: [],
  settings: { ...emptyContext.api.getState().settings, bufferDoel: 123 },
  settingsUpdatedAt: 7,
  vooruit: null,
  verwijderd: {},
};
const restoredEmpty = makeContext(defaultConfig, { "financiele-hub-v7": JSON.stringify(savedEmpty) });
assert.strictEqual(restoredEmpty.api.getState().entries.length, 0);
assert.strictEqual(restoredEmpty.api.getState().settings.bufferDoel, 123);
assert.strictEqual(restoredEmpty.api.getState().settingsUpdatedAt, 7);

function request(port, route) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: route, method: "GET" }, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function testServer() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-server-test-");
  fs.copyFileSync(path.join(root, "config.default.json"), path.join(dataDir, "config.json"));
  const port = 18422;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), DATA_DIR: dataDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try {
        const health = await request(port, "/api/health");
        if (health.status === 200) { ready = true; break; }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, "server start op loopback");
    const runtime = await request(port, "/runtime-config.js");
    assert.strictEqual(runtime.status, 200);
    assert.ok(runtime.body.includes("window.FINHUB_CONFIG"));
    assert.ok(runtime.body.includes("Testfamilie") === false);
    const index = await request(port, "/");
    assert.strictEqual(index.status, 200);
    assert.ok(index.body.includes("/runtime-config.js"));
    const state = await request(port, "/api/state");
    assert.strictEqual(state.status, 200);
    fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify({ ...config, familyLabel: "Testfamilie</script>\u2028" }));
    fs.writeFileSync(path.join(dataDir, "demo.json"), JSON.stringify(demoConfig.demo));
    const customRuntime = await request(port, "/runtime-config.js");
    assert.strictEqual(customRuntime.status, 200);
    assert.ok(customRuntime.body.includes("Testfamilie"));
    assert.ok(customRuntime.body.includes("Demo A"));
    assert.ok(customRuntime.body.includes("fictieve beleggingsbenchmark"));
    assert.ok(customRuntime.body.includes("Testfamilie\\u003c/script>\\u2028"));
    assert.ok(!customRuntime.body.includes("</script>"));
    assert.ok(!customRuntime.body.includes("\u2028"));
  } finally {
    child.kill("SIGTERM");
  }
}

testServer().then(() => console.log("Runtime- en servertests: OK")).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
