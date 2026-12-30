const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const initPush = require("../push.js");

const b64u = value => Buffer.from(value).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hkdf = (ikm, salt, info, length) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, length));

function makeSubscription(endpoint) {
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  const publicKey = ecdh.getPublicKey();
  const privateKey = ecdh.getPrivateKey();
  const auth = crypto.randomBytes(16);
  return {
    publicKey,
    privateKey,
    auth,
    subscription: {
      endpoint,
      keys: {p256dh: b64u(publicKey), auth: b64u(auth)},
    },
  };
}

function decryptPayload(request, identity) {
  const body = request.body;
  assert.strictEqual(body.length > 86 + 17, true);
  const salt = body.subarray(0, 16);
  assert.strictEqual(body.readUInt32BE(16), 4096);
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
  const plaintext = Buffer.concat([
    decipher.update(body.subarray(headerLength, body.length - 16)),
    decipher.final(),
  ]);
  assert.strictEqual(plaintext[plaintext.length - 1], 2);
  return JSON.parse(plaintext.subarray(0, -1).toString("utf8"));
}

async function startServer(statusForRequest) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", chunk => chunks.push(chunk));
    req.on("end", () => {
      requests.push({url: req.url, headers: req.headers, body: Buffer.concat(chunks)});
      res.writeHead(statusForRequest(requests.length, req.url));
      res.end();
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {server, requests, port: server.address().port};
}

async function stopServer(server) {
  await new Promise(resolve => server.close(resolve));
}

async function testEncryptionDeduplicationAndPriority() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-push-encryption-test-");
  const running = await startServer(() => 201);
  try {
    const base = `http://127.0.0.1:${running.port}`;
    const push = initPush(dataDir, "mailto:test@example.com", {retryIntervalMs: 0, retryDelays: [0]});
    const first = makeSubscription(base + "/first");
    const second = makeSubscription(base + "/second");
    push.addSubscription(first.subscription);
    push.addSubscription(second.subscription);
    const payload = {
      id: "release:v1.7",
      titel: "Release v1.7",
      body: "Een versleutelde release-melding",
      tag: "release-v1.7",
    };
    let result = await push.sendToAll(payload);
    assert.strictEqual(result.verzonden, 2);
    assert.strictEqual(result.mislukt, 0);
    assert.strictEqual(running.requests.length, 2);
    for (const request of running.requests) {
      assert.strictEqual(request.headers["content-encoding"], "aes128gcm");
      assert.strictEqual(request.headers["content-type"], "application/octet-stream");
      assert.strictEqual(request.headers.urgency, "high");
      assert.strictEqual(request.headers.ttl, "300");
      assert.strictEqual(Number(request.headers["content-length"]), request.body.length);
    }
    const firstPayload = decryptPayload(running.requests[0], first);
    const secondPayload = decryptPayload(running.requests[1], second);
    assert.strictEqual(firstPayload.titel, payload.titel);
    assert.strictEqual(firstPayload.body, payload.body);
    assert.strictEqual(secondPayload.id, payload.id);

    const third = makeSubscription(base + "/third");
    push.addSubscription(third.subscription);
    result = await push.sendToAll(payload);
    assert.strictEqual(result.verzonden, 1);
    assert.strictEqual(result.overgeslagen, 2);
    assert.strictEqual(running.requests.length, 3);
    assert.strictEqual(running.requests[2].url, "/third");
    assert.strictEqual(decryptPayload(running.requests[2], third).body, payload.body);
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, "push.json"), "utf8"));
    assert.ok(stored.recent[first.subscription.endpoint][payload.id]);
    assert.ok(stored.recent[second.subscription.endpoint][payload.id]);
    assert.ok(stored.recent[third.subscription.endpoint][payload.id]);
  } finally {
    await stopServer(running.server);
    fs.rmSync(dataDir, {recursive: true, force: true});
  }
}

async function testSubscriptionAllowlist() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-push-allowlist-test-");
  let allowedEmail = "allowed@example.invalid";
  let failuresRemaining = 0;
  const running = await startServer((count, url) => {
    if (url === "/retry" && failuresRemaining > 0) {
      failuresRemaining--;
      return 500;
    }
    return 201;
  });
  try {
    const push = initPush(dataDir, "mailto:test@example.com", {
      retryIntervalMs:0,
      retryDelays:[0],
      sleep:async () => {},
      isSubscriptionAllowed:sub => sub.email === allowedEmail,
    });
    const base = `http://127.0.0.1:${running.port}`;
    const allowed = makeSubscription(base + "/allowed");
    const denied = makeSubscription(base + "/denied");
    push.addSubscription(allowed.subscription, {email:"allowed@example.invalid"});
    push.addSubscription(denied.subscription, {email:"denied@example.invalid"});
    let result = await push.sendToAll({id:"allowed-only", titel:"Alleen toegestaan", body:"Test"});
    assert.strictEqual(result.verzonden, 1);
    assert.strictEqual(result.overgeslagen, 1);
    assert.strictEqual(running.requests.length, 1);
    assert.strictEqual(running.requests[0].url, "/allowed");

    allowedEmail = "nobody@example.invalid";
    result = await push.sendToAll({id:"none-allowed", titel:"Niemand", body:"Test"}, true);
    assert.strictEqual(result.verzonden, 0);
    assert.strictEqual(result.overgeslagen, 2);
    assert.strictEqual(running.requests.length, 1);

    const retry = makeSubscription(base + "/retry");
    push.addSubscription(retry.subscription, {email:"retry@example.invalid"});
    allowedEmail = "retry@example.invalid";
    failuresRemaining = 2;
    result = await push.sendToAll({id:"retry-filter", titel:"Retry filter", body:"Test"});
    assert.strictEqual(result.mislukt, 1);
    assert.strictEqual(push.openstaandeRetries(), 1);
    const beforeDeniedRetry = running.requests.length;
    allowedEmail = "nobody@example.invalid";
    await push.retryPending();
    assert.strictEqual(running.requests.length, beforeDeniedRetry, "een ingetrokken abonnement wordt ook bij retries overgeslagen");
    assert.strictEqual(push.openstaandeRetries(), 1);
    allowedEmail = "retry@example.invalid";
    result = await push.retryPending();
    assert.strictEqual(result.verzonden, 1);
    assert.strictEqual(running.requests.length, beforeDeniedRetry + 1);
    assert.strictEqual(push.openstaandeRetries(), 0);
  } finally {
    await stopServer(running.server);
    fs.rmSync(dataDir, {recursive:true, force:true});
  }
}

async function testRetries() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-push-retry-test-");
  let failuresRemaining = 2;
  const running = await startServer(() => {
    if (failuresRemaining > 0) {
      failuresRemaining--;
      return 500;
    }
    return 201;
  });
  try {
    let clock = 1000000;
    const push = initPush(dataDir, "mailto:test@example.com", {
      retryIntervalMs: 0,
      retryDelays: [0, 0],
      sleep: async () => {},
      now: () => clock,
    });
    const identity = makeSubscription(`http://127.0.0.1:${running.port}/retry`);
    push.addSubscription(identity.subscription);
    let result = await push.sendToAll({id: "retry-now", titel: "Retry", body: "Nu"});
    assert.strictEqual(result.verzonden, 1);
    assert.strictEqual(running.requests.length, 3);
    assert.strictEqual(push.openstaandeRetries(), 0);

    failuresRemaining = 100;
    result = await push.sendToAll({id: "retry-later", titel: "Retry", body: "Later"});
    assert.strictEqual(result.mislukt, 1);
    assert.strictEqual(running.requests.length, 6);
    assert.strictEqual(push.openstaandeRetries(), 1);

    failuresRemaining = 0;
    clock += 10;
    result = await push.retryPending();
    assert.strictEqual(result.verzonden, 1);
    assert.strictEqual(running.requests.length, 7);
    assert.strictEqual(push.openstaandeRetries(), 0);
  } finally {
    await stopServer(running.server);
    fs.rmSync(dataDir, {recursive: true, force: true});
  }
}

testEncryptionDeduplicationAndPriority()
  .then(testSubscriptionAllowlist)
  .then(testRetries)
  .then(() => console.log("Push-tests: OK"))
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
