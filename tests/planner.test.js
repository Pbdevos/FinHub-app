const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");

const root = path.resolve(__dirname, "..");
const {MAANDEN, eur, entryTotal, expectedNext, hypoLooptijdMaanden, hypoRestAutomatisch, mijlpalenVoorMaand, hypoMijlpaal, HYPO_TEKSTEN} = require("../mijlpalen.js");
const createPlanner = require("../planner.js");
const {request, withServer} = require("./server-harness");

const b64u = value => Buffer.from(value).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hkdf = (ikm, salt, info, length) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, length));

function makeSubscription(endpoint) {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const publicKey = ecdh.getPublicKey();
  const privateKey = ecdh.getPrivateKey();
  const auth = crypto.randomBytes(16);
  return {
    publicKey, privateKey, auth,
    subscription: {endpoint, keys: {p256dh: b64u(publicKey), auth: b64u(auth)}},
  };
}

function decryptPayload(request, identity) {
  const body = request.body;
  const salt = body.subarray(0, 16);
  const idLength = body[20];
  const headerLength = 21 + idLength;
  const asPublic = body.subarray(21, headerLength);
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(identity.privateKey);
  const sharedSecret = ecdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info"), Buffer.from([0]), identity.publicKey, asPublic]);
  const ikm = hkdf(sharedSecret, identity.auth, keyInfo, 32);
  const cekInfo = Buffer.concat([Buffer.from("Content-Encoding: aes128gcm"), Buffer.from([0])]);
  const nonceInfo = Buffer.concat([Buffer.from("Content-Encoding: nonce"), Buffer.from([0])]);
  const cek = hkdf(ikm, salt, cekInfo, 16);
  const nonce = hkdf(ikm, salt, nonceInfo, 12);
  const decipher = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(body.subarray(body.length - 16));
  const plaintext = Buffer.concat([decipher.update(body.subarray(headerLength, body.length - 16)), decipher.final()]);
  assert.strictEqual(plaintext[plaintext.length - 1], 2);
  return JSON.parse(plaintext.subarray(0, -1).toString("utf8"));
}

/* ---------- Fixtures (spiegelen de client-tests in runtime.test.js) ---------- */
const kidFixture = {
  id: "kid_test1234", key: "kidA", entryKey: "kidA", type: "kid", naam: "Kind A",
  inlegKey: "inlegKidA", doelKey: "doelKidA", csvKey: "kidA", doel: 1000, inleg: 10,
  doelActief: true, eindJaar: 2038, eindMaand: 1, einddatumActief: true, liquide: false,
  createdAt: 0, updatedAt: 0,
};
const config = {
  people: [
    {key: "personA", naam: "Alex", entryKey: "bufferA", inlegKey: "inlegA", csvKey: "bufferA"},
    {key: "personB", naam: "Sam", entryKey: "bufferB", inlegKey: "inlegB", csvKey: "bufferB"},
  ],
  kids: [kidFixture],
  pots: [],
  settings: {
    rendement: 5, inlegA: 100, inlegB: 50, inlegBux: 20, inlegIng: 30, inlegKidA: 10,
    bufferDoel: 1000, autoPilot: true, autoDag: 6, vastlegUur: 17,
    kindDoel: 1000, doelKidA: 1000, kindRente: 1.5,
    hypoOrigineel: 200000, hypoRest: 100000, hypoMaandlast: 1000, hypoRente: 3,
    hypoStartJaar: 2020, hypoAuto: false, hypoMijlpaal: 0,
  },
  presentation: {milestoneAmounts: [1200, 5000]},
};
const family = {people: config.people, kids: config.kids, pots: config.pots};
const jan = {id: "one", jaar: 2025, maand: 1, bufferA: 100, bufferB: 50, spaar: 200, bux: 300, ing: 400, kidA: 25, updatedAt: 1};
const feb = {id: "two", jaar: 2025, maand: 2, bufferA: 200, bufferB: 100, spaar: 300, bux: 400, ing: 500, kidA: 50, updatedAt: 2};

function nieuwState(entries = [jan, feb]) {
  return {
    entries: entries.map(e => ({...e})),
    settings: {...config.settings},
    settingsUpdatedAt: 2,
    vooruit: null,
    verwijderd: {},
    releases: [],
    releasesUpdatedAt: 0,
  };
}

/* ---------- Unittests rekenkern ---------- */
function testRekenkern() {
  assert.strictEqual(entryTotal(feb, family), 1550);
  const next = expectedNext(feb, config.settings, 2025, 3, family);
  assert.strictEqual(next.bufferA, 300);
  assert.strictEqual(next.bufferB, 150);
  assert.strictEqual(next.kidA, 60);
  assert.strictEqual(next.bux, 420);
  assert.strictEqual(next.ing, 530);
  assert.strictEqual(next.spaar, 300);
  assert.strictEqual(hypoLooptijdMaanden({hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0}), 12);
  assert.strictEqual(hypoRestAutomatisch({hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0, hypoStartJaar: 2020, hypoRest: 1200}, 2020, 12), 100);
  assert.strictEqual(hypoRestAutomatisch({hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0, hypoStartJaar: 2020, hypoRest: 1200}, 2021, 1), 0);
  assert.strictEqual(hypoMijlpaal(config.settings), 0.5);
  assert.strictEqual(hypoMijlpaal({...config.settings, hypoRest: 0}), 1);

  const items = mijlpalenVoorMaand([jan, feb], family, config.settings, config.presentation);
  assert.deepStrictEqual(items, [
    "Noodbuffer voor een kwart gevuld.",
    "Totaal vermogen door de €1.2.000.",
  ]);
  assert.deepStrictEqual(mijlpalenVoorMaand([jan], family, config.settings, config.presentation), [], "eerste maand heeft geen mijlpalen");
  const recordFamily = {people:[], kids:[], pots:[]};
  const recordSettings = {bufferDoel:0};
  const recordPresentation = {milestoneAmounts:[]};
  const recordEntries = [
    {jaar:2025, maand:1, spaar:0},
    {jaar:2025, maand:2, spaar:50},
    {jaar:2025, maand:3, spaar:200},
    {jaar:2025, maand:4, spaar:600},
  ];
  const oldRecordItems = mijlpalenVoorMaand(recordEntries.slice(0, 3), recordFamily, recordSettings, recordPresentation);
  const newRecordItems = mijlpalenVoorMaand(recordEntries, recordFamily, recordSettings, recordPresentation);
  assert.ok(oldRecordItems.some(item => item.includes("🥇") && item.includes(eur(150))));
  assert.ok(newRecordItems.some(item => item.includes("🥇") && item.includes(eur(400))));
  assert.ok(!newRecordItems.some(item => item.includes("🥈") && item.includes(eur(150))), "een oude gouden mijlpaal wordt niet opnieuw als zilver gemeld");
}

/* ---------- Planner met nep-klok en nep-push ---------- */
function makeHarness({state, settings, now, plannerFile}) {
  const dataDir = fs.mkdtempSync("/tmp/finhub-planner-test-");
  if (plannerFile) fs.writeFileSync(path.join(dataDir, "planner.json"), JSON.stringify(plannerFile));
  let stored = {...state, settings: {...(state.settings || {}), ...(settings || {})}};
  const sent = [];
  const push = {sendToAll: async payload => { sent.push(payload); return {verzonden: 1, mislukt: 0, overgeslagen: 0, details: []}; }};
  const planner = createPlanner({
    dataDir,
    loadState: () => stored,
    saveState: value => { stored = value; },
    dagSnapshot: () => {},
    loadRuntimeConfig: () => ({...config, settings: {...config.settings, ...(settings || {})}}),
    push,
    now: typeof now === "function" ? now : () => now,
    vastlegUur: 17,
  });
  return {planner, sent, getState: () => stored, dataDir, plannerFile: path.join(dataDir, "planner.json")};
}

async function testPlanner() {
  // Vóór de vastlegdag gebeurt er niets.
  {
    const h = makeHarness({state: nieuwState(), now: new Date(2025, 2, 5, 18, 0)});
    await h.planner.tick();
    assert.strictEqual(h.getState().entries.length, 2, "vóór de vastlegdag geen vastlegging");
    assert.strictEqual(h.sent.length, 0);
    fs.rmSync(h.dataDir, {recursive: true, force: true});
  }
  // Op de vastlegdag vóór het meldtijdstip: wel vastleggen, nog geen push.
  {
    const h = makeHarness({state: nieuwState(), now: new Date(2025, 2, 6, 16, 0)});
    await h.planner.tick();
    assert.strictEqual(h.getState().entries.length, 3, "autoPilot legt de maand zelf vast");
    const maart = h.getState().entries[2];
    assert.strictEqual(maart.jaar, 2025);
    assert.strictEqual(maart.maand, 3);
    assert.strictEqual(maart.bufferA, 300);
    assert.strictEqual(maart.kidA, 60);
    assert.ok(maart.id && maart.updatedAt > 0);
    assert.strictEqual(h.sent.length, 0, "vóór het meldtijdstip nog geen push");
    // Om 18:00 volgt de push anyway.
    const h2 = makeHarness({state: h.getState(), now: new Date(2025, 2, 6, 18, 0)});
    await h2.planner.tick();
    assert.strictEqual(h2.sent.length, 2, "vastleg- en mijlpaalpush op het meldtijdstip");
    fs.rmSync(h.dataDir, {recursive: true, force: true});
    fs.rmSync(h2.dataDir, {recursive: true, force: true});
  }
  // Op de vastlegdag na het meldtijdstip: vastleggen + pushes, maar slechts één keer per maand.
  {
    const h = makeHarness({state: nieuwState(), now: new Date(2025, 2, 6, 18, 0)});
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 2);
    const [vastleg, mijlpaal] = h.sent;
    assert.strictEqual(vastleg.id, "vastleg:2025-03");
    assert.strictEqual(vastleg.tag, "finhub-vastleg");
    assert.ok(vastleg.body.includes("maart 2025"), "vastleg-body noemt de maand");
    assert.ok(vastleg.body.includes("1.760"), "vastleg-body noemt het totaal");
    assert.strictEqual(mijlpaal.id, "mijlpaal:2025-03");
    assert.strictEqual(mijlpaal.titel, `🎉 Mijlpaal · ${MAANDEN[2]} 2025`);
    assert.ok(mijlpaal.body.includes("Op één na grootste maandverhoging ooit (+" + eur(210) + ")."), "record zit in de mijlpaalpush");
    assert.ok(mijlpaal.body.includes("🏠 " + HYPO_TEKSTEN[0.5]), "hypotheekmijlpaal zit in de push");
    assert.strictEqual(h.getState().settings.hypoMijlpaal, 0.5, "hypotheekmijlpaal wordt gemarkeerd");
    const planner = JSON.parse(fs.readFileSync(h.plannerFile, "utf8"));
    assert.strictEqual(planner.vastlegPush, "2025-03");
    assert.strictEqual(planner.mijlpaalPush, "2025-03");
    assert.strictEqual(planner.hypoMijlpaal, 0.5);

    // Zelfde maand, latere tick: geen nieuwe pushes.
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 2, "binnen dezelfde maand geen herhaling");
    // De Volgende dag ook niet (oude planner stuurde elke dag opnieuw).
    const h3 = makeHarness({state: h.getState(), now: new Date(2025, 2, 7, 18, 0), plannerFile: planner});
    await h3.planner.tick();
    assert.strictEqual(h3.sent.length, 0, "de dag erna geen nieuwe vastlegpush");
    // Historie corrigeren trigger nooit een push.
    const gecorrigeerd = h.getState();
    gecorrigeerd.entries[2] = {...gecorrigeerd.entries[2], spaar: 9999, updatedAt: Date.now()};
    const h4 = makeHarness({state: gecorrigeerd, now: new Date(2025, 2, 8, 18, 0), plannerFile: planner});
    await h4.planner.tick();
    assert.strictEqual(h4.sent.length, 0, "historie-correctie trigger geen push");
    // Volgende maand wél weer een vastlegmoment.
    const h5 = makeHarness({state: h4.getState(), now: new Date(2025, 3, 6, 18, 0), plannerFile: planner});
    await h5.planner.tick();
    assert.strictEqual(h5.getState().entries.length, 4, "april wordt vastgelegd");
    assert.ok(h5.sent.some(p => p.id === "vastleg:2025-04"), "april heeft een eigen vastlegpush");
    fs.rmSync(h.dataDir, {recursive: true, force: true});
    fs.rmSync(h3.dataDir, {recursive: true, force: true});
    fs.rmSync(h4.dataDir, {recursive: true, force: true});
    fs.rmSync(h5.dataDir, {recursive: true, force: true});
  }
  {
    const state = {...nieuwState(), correcties:{spaar:{waarde:500, updatedAt:3}, kidA:{waarde:80, updatedAt:3}}, correctiesUpdatedAt:3};
    const h = makeHarness({state, settings:{spaarInleg:25, spaarSettingsUpdatedAt:4}, now:new Date(2025, 2, 6, 16, 0)});
    await h.planner.tick();
    const maart = h.getState().entries.find(entry => entry.jaar === 2025 && entry.maand === 3);
    assert.strictEqual(maart.spaar, 525, "de planner verwerkt spaarcorrectie en maandbedragen");
    assert.strictEqual(maart.kidA, 90, "de planner verwerkt een kinderpotcorrectie");
    assert.strictEqual(h.getState().entries[1].spaar, 300);
    assert.strictEqual(h.getState().entries[1].kidA, 50);
    assert.strictEqual(h.getState().correcties.spaar.waarde, null);
    assert.strictEqual(h.getState().correcties.kidA.waarde, null);
    fs.rmSync(h.dataDir, {recursive:true, force:true});
  }
  {
    const state = {...nieuwState([]), correcties:{spaar:{waarde:500, updatedAt:3}, kidA:{waarde:80, updatedAt:3}}, correctiesUpdatedAt:3};
    const h = makeHarness({state, settings:{spaarInleg:25, spaarSettingsUpdatedAt:4}, now:new Date(2025, 2, 6, 16, 0)});
    await h.planner.tick();
    assert.strictEqual(h.getState().entries.length, 1, "ook zonder historie legt de planner een gecorrigeerde startstand vast");
    assert.strictEqual(h.getState().entries[0].spaar, 525);
    assert.strictEqual(h.getState().entries[0].kidA, 90);
    fs.rmSync(h.dataDir, {recursive:true, force:true});
  }
  // Zonder autoPilot wordt niet vastgelegd, maar een bestaande maand krijgt wél een push.
  {
    const maart = {id: "three", jaar: 2025, maand: 3, bufferA: 300, bufferB: 150, spaar: 300, bux: 420, ing: 530, kidA: 60, updatedAt: 3};
    const h = makeHarness({state: nieuwState([jan, feb, maart]), settings: {autoPilot: false}, now: new Date(2025, 2, 6, 18, 0)});
    await h.planner.tick();
    assert.strictEqual(h.getState().entries.length, 3, "zonder autoPilot geen vastlegging");
    assert.strictEqual(h.sent.length, 2, "bestaande maand krijgt toch de maandpush");
    fs.rmSync(h.dataDir, {recursive: true, force: true});
  }
  {
    const maart = {id: "three", jaar: 2025, maand: 3, bufferA: 300, bufferB: 150, spaar: 300, bux: 420, ing: 530, kidA: 60, updatedAt: 3};
    const april = {...maart, id: "four", maand: 4, spaar: 100000, updatedAt: 4};
    const h = makeHarness({state: nieuwState([jan, feb, maart, april]), settings: {autoPilot: false}, now: new Date(2025, 2, 6, 18, 0)});
    await h.planner.tick();
    const mijlpaal = h.sent.find(payload => payload.id === "mijlpaal:2025-03");
    assert.ok(mijlpaal, "de huidige maand krijgt een mijlpaalpush");
    assert.ok(!mijlpaal.body.includes(eur(99700)), "een latere maand verandert de push van de huidige maand niet");
    fs.rmSync(h.dataDir, {recursive: true, force: true});
  }
  // Migratie van de oude dag-markering: geen dubbele push na de update.
  {
    const maart = {id: "three", jaar: 2025, maand: 3, bufferA: 300, bufferB: 150, spaar: 300, bux: 420, ing: 530, kidA: 60, updatedAt: 3};
    const h = makeHarness({state: nieuwState([jan, feb, maart]), now: new Date(2025, 2, 6, 18, 0), plannerFile: {vastlegPush: "2025-03-06"}});
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 0, "oude dag-markering voorkomt een dubbele push");
    const planner = JSON.parse(fs.readFileSync(h.plannerFile, "utf8"));
    assert.strictEqual(planner.vastlegPush, "2025-03");
    assert.strictEqual(planner.mijlpaalPush, "2025-03");
    fs.rmSync(h.dataDir, {recursive: true, force: true});
  }
  // hypoAuto werkt de restschuld bij op de vastlegdag.
  {
    const h = makeHarness({state: nieuwState(), settings: {hypoAuto: true}, now: new Date(2025, 2, 6, 18, 0)});
    await h.planner.tick();
    const verwacht = Math.max(0, Math.round(hypoRestAutomatisch({...config.settings, hypoAuto: true}, 2025, 3)));
    assert.notStrictEqual(verwacht, 100000);
    assert.strictEqual(h.getState().settings.hypoRest, verwacht, "hypoRest wordt automatisch bijgewerkt");
    fs.rmSync(h.dataDir, {recursive: true, force: true});
  }
}

async function testDebugPush() {
  let current = new Date(2025, 2, 5, 12, 0, 0);
  const h = makeHarness({
    state:nieuwState(),
    settings:{autoPilot:false, debugPush:true},
    now:() => current,
  });
  try {
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 1, "inschakelen stuurt direct een debug-push, ook vóór de vastlegdag");
    const expectedTime = current.toLocaleString("nl-NL", {day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", second:"2-digit"});
    assert.deepStrictEqual(h.sent[0], {
      id:`debug:${current.getTime()}`,
      titel:"🛠️ Debug testmelding",
      body:`De debug-push werkt. Tijd: ${expectedTime}.`,
      tag:"finhub-debug",
      priority:"normal",
      ttl:300,
    });
    assert.strictEqual(JSON.parse(fs.readFileSync(h.plannerFile, "utf8")).debugPushAt, current.getTime());

    current = new Date(2025, 2, 5, 12, 4, 59);
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 1, "binnen vijf minuten komt geen dubbele debug-push");

    current = new Date(2025, 2, 5, 12, 5, 0);
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 2, "na vijf minuten volgt de volgende debug-push");
    assert.strictEqual(h.sent[1].id, `debug:${current.getTime()}`);

    h.getState().settings.debugPush = false;
    current = new Date(2025, 2, 5, 12, 10, 0);
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 2, "uitschakelen stopt de debug-pushes");
    assert.strictEqual(JSON.parse(fs.readFileSync(h.plannerFile, "utf8")).debugPushAt, undefined);

    current = new Date(2025, 2, 5, 12, 11, 0);
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 2, "uitgeschakelde debug blijft stil");

    h.getState().settings.debugPush = true;
    await h.planner.tick();
    assert.strictEqual(h.sent.length, 3, "opnieuw inschakelen stuurt direct weer een test");
    assert.strictEqual(h.sent[2].id, `debug:${current.getTime()}`);
    assert.strictEqual(h.getState().entries.length, 2, "debug-pushes wijzigen de financiële state niet");
  } finally {
    fs.rmSync(h.dataDir, {recursive:true, force:true});
  }
}

/* ---------- Integratie: release-pushes via de server ---------- */
async function testReleasePushViaServer() {
  const ontvangen = [];
  const pushServer = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      ontvangen.push({url: req.url, headers: req.headers, body: Buffer.concat(chunks)});
      res.writeHead(201);
      res.end();
    });
  });
  await new Promise(resolve => pushServer.listen(0, "127.0.0.1", resolve));
  const pushPort = pushServer.address().port;
  const port = 18423;
  try {
    return await withServer({prefix:"/tmp/finhub-release-test-", port, setup:dataDir => {
      fs.copyFileSync(path.join(root, "config.default.json"), path.join(dataDir, "config.json"));
    }}, async () => {
      const identity = makeSubscription(`http://127.0.0.1:${pushPort}/push`);
      const sub = await request(port, "/api/push-subscribe", "POST", {subscription: identity.subscription});
      assert.strictEqual(sub.status, 200);

      const verstuurState = async (releases, entries = [], pots = []) => {
        const res = await request(port, "/api/state", "POST", {entries, pots, releases, releasesUpdatedAt: Date.now()});
        assert.strictEqual(res.status, 200);
      };
      const wachtOpPushes = async aantal => {
        for (let i = 0; i < 40 && ontvangen.length < aantal; i++) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };

      // Grote versie (v1.9): wél een push.
      await verstuurState([{versie: "v1.9", tijd: 1, tekst: "🚀 Financiële Hub v1.9 uitgebracht"}]);
      await wachtOpPushes(1);
      assert.strictEqual(ontvangen.length, 1, "grote release geeft een push");
      assert.strictEqual(ontvangen[0].headers.urgency, "high");
      assert.strictEqual(ontvangen[0].headers.ttl, "172800");
      const payload = decryptPayload(ontvangen[0], identity);
      assert.strictEqual(payload.id, "release:v1.9");
      assert.strictEqual(payload.titel, "🚀 Financiële Hub v1.9 uitgebracht");

      // Dezelfde sync opnieuw: geen dubbele push.
      await verstuurState([{versie: "v1.9", tijd: 1, tekst: "🚀 Financiële Hub v1.9 uitgebracht"}]);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.strictEqual(ontvangen.length, 1, "bekende release pusht niet opnieuw");

      // Kleine versie (v1.9.1): géén push.
      await verstuurState([
        {versie: "v1.9", tijd: 1, tekst: "🚀 Financiële Hub v1.9 uitgebracht"},
        {versie: "v1.9.1", tijd: 2, tekst: "🚀 Financiële Hub v1.9.1 uitgebracht"},
      ]);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.strictEqual(ontvangen.length, 1, "kleine release geeft geen push");

      // Volgende grote versie (v1.10): weer wél een push.
      await verstuurState([
        {versie: "v1.9", tijd: 1, tekst: "🚀 Financiële Hub v1.9 uitgebracht"},
        {versie: "v1.9.1", tijd: 2, tekst: "🚀 Financiële Hub v1.9.1 uitgebracht"},
        {versie: "v1.10", tijd: 3, tekst: "🚀 Financiële Hub v1.10 uitgebracht"},
      ]);
      await wachtOpPushes(2);
      assert.strictEqual(ontvangen.length, 2, "volgende grote release pusht weer");
      assert.strictEqual(decryptPayload(ontvangen[1], identity).id, "release:v1.10");

      const bekendeReleases = [
        {versie: "v1.9", tijd: 1, tekst: "🚀 Financiële Hub v1.9 uitgebracht"},
        {versie: "v1.9.1", tijd: 2, tekst: "🚀 Financiële Hub v1.9.1 uitgebracht"},
        {versie: "v1.10", tijd: 3, tekst: "🚀 Financiële Hub v1.10 uitgebracht"},
      ];
      const comment = {id:"comment-event-1", door:"Alex", tekst:"Dit is een directe testopmerking", tijd:Date.now()};
      const commentEntry = {...feb, id:"event-feb", comments:[comment], updatedAt:Date.now()};
      await verstuurState(bekendeReleases, [jan, commentEntry]);
      await wachtOpPushes(3);
      assert.strictEqual(ontvangen.length, 3, "een nieuwe comment geeft direct een push");
      const commentPayload = decryptPayload(ontvangen[2], identity);
      assert.strictEqual(commentPayload.id, "comment:comment-event-1");
      assert.ok(commentPayload.titel.includes("feb 2025"));
      assert.ok(commentPayload.body.includes(comment.tekst));
      assert.strictEqual(ontvangen[2].headers.urgency, "high");

      await verstuurState(bekendeReleases, [jan, commentEntry]);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.strictEqual(ontvangen.length, 3, "dezelfde comment synct niet opnieuw");
      await verstuurState(bekendeReleases, [jan, {...commentEntry, comments:[{...comment, tekst:"Alleen gewijzigd"}], updatedAt:Date.now() + 1}]);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.strictEqual(ontvangen.length, 3, "het wijzigen van een bestaande comment geeft geen nieuwe push");
      await verstuurState(bekendeReleases, [jan, {...commentEntry, spaar:99999, updatedAt:Date.now() + 2}]);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.strictEqual(ontvangen.length, 3, "een historie- of mijlpaalwijziging geeft geen event-push");

      const potResponse = await request(port, "/api/pots", "POST", {id:"eventpot1", naam:"Eventpot", doel:500, inleg:25, automatisch:true});
      assert.strictEqual(potResponse.status, 201, potResponse.body);
      await wachtOpPushes(4);
      assert.strictEqual(ontvangen.length, 4, "een nieuw potje geeft direct een push");
      const potPayload = decryptPayload(ontvangen[3], identity);
      assert.strictEqual(potPayload.id, "pot:eventpot1");
      assert.ok(potPayload.body.includes("Eventpot"));
      assert.strictEqual(ontvangen[3].headers.urgency, "high");
      const retryResponse = await request(port, "/api/pots", "POST", {id:"eventpot1", naam:"Retry", doel:500, inleg:25});
      assert.strictEqual(retryResponse.status, 200);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.strictEqual(ontvangen.length, 4, "een pot-retry geeft geen dubbele push");

      const offlinePot = {id:"offlineevent1", naam:"Offline eventpot", doel:400, inleg:20, updatedAt:Date.now()};
      await verstuurState(bekendeReleases, [jan, commentEntry], [offlinePot]);
      await wachtOpPushes(5);
      assert.strictEqual(ontvangen.length, 5, "een offline potje pusht bij synchronisatie");
      assert.strictEqual(decryptPayload(ontvangen[4], identity).id, "pot:offlineevent1");

      const kidResponse = await request(port, "/api/kids", "POST", {id:"eventkid1", naam:"Eventkind", doel:500, inleg:25, automatisch:true});
      assert.strictEqual(kidResponse.status, 201, kidResponse.body);
      await wachtOpPushes(6);
      assert.strictEqual(ontvangen.length, 6, "een nieuw kinderpotje geeft direct een push");
      assert.strictEqual(decryptPayload(ontvangen[5], identity).id, "kid:eventkid1");
    });
  } finally {
    await new Promise(resolve => pushServer.close(resolve));
  }
}

async function testReleasePushBijServerstart() {
  const ontvangen = [];
  const pushServer = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      ontvangen.push({url:req.url, headers:req.headers, body:Buffer.concat(chunks)});
      res.writeHead(201);
      res.end();
    });
  });
  await new Promise(resolve => pushServer.listen(0, "127.0.0.1", resolve));
  const pushPort = pushServer.address().port;
  const appDir = fs.mkdtempSync("/tmp/finhub-release-app-");
  const port = 18424;
  try {
    for (const file of ["server.js", "push.js", "pots.js", "planner.js", "mijlpalen.js", "releases.js", "tailscale-auth.js", "config.default.json"]) {
      fs.copyFileSync(path.join(root, file), path.join(appDir, file));
    }
    fs.mkdirSync(path.join(appDir, "public"));
    for (const file of ["accounts.js", "index.html"]) {
      fs.copyFileSync(path.join(root, "public", file), path.join(appDir, "public", file));
    }
    const indexFile = path.join(appDir, "public", "index.html");
    const html = fs.readFileSync(indexFile, "utf8");
    fs.writeFileSync(indexFile, html.replace(/const APP_VERSION = "[^"]+"/, 'const APP_VERSION = "v1.9"'));
    const identity = makeSubscription(`http://127.0.0.1:${pushPort}/startup`);

    await withServer({prefix:"/tmp/finhub-release-start-test-", port, appDir, setup:dataDir => {
      fs.copyFileSync(path.join(root, "config.default.json"), path.join(dataDir, "config.json"));
      fs.writeFileSync(path.join(dataDir, "push.json"), JSON.stringify({
        subs:[{endpoint:identity.subscription.endpoint, keys:identity.subscription.keys, sinds:1}],
        recent:{}, pending:{}, laatste:null,
      }));
      fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify(nieuwState([])));
    }}, async ({dataDir}) => {
      for (let i = 0; i < 50 && ontvangen.length < 1; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.strictEqual(ontvangen.length, 1, "de server pusht een nieuwe grote release direct bij het opstarten");
      assert.strictEqual(ontvangen[0].headers.urgency, "high");
      assert.strictEqual(ontvangen[0].headers.ttl, "172800");
      assert.strictEqual(decryptPayload(ontvangen[0], identity).id, "release:v1.9");
      const stored = JSON.parse(fs.readFileSync(path.join(dataDir, "state.json"), "utf8"));
      assert.ok(stored.releases.some(release => release.versie === "v1.9"), "de startup-release is vóór de push opgeslagen");

      const response = await request(port, "/api/state", "POST", {entries:[], pots:[], releases:stored.releases, releasesUpdatedAt:Date.now()});
      assert.strictEqual(response.status, 200);
      await new Promise(resolve => setTimeout(resolve, 400));
      assert.strictEqual(ontvangen.length, 1, "een client-sync na de startup-push veroorzaakt geen duplicaat");
    });
  } finally {
    await new Promise(resolve => pushServer.close(resolve));
    fs.rmSync(appDir, {recursive:true, force:true});
  }
}

testRekenkern();
testPlanner()
  .then(testDebugPush)
  .then(testReleasePushViaServer)
  .then(testReleasePushBijServerstart)
  .then(() => console.log("Planner- en mijlpaaltests: OK"))
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
