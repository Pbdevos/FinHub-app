const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const root = path.resolve(__dirname, "..");

function request(port, route, method = "GET", payload, cookie) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (payload) headers["Content-Type"] = "application/json";
    if (cookie) headers["Cookie"] = cookie;
    const req = http.request({ host: "127.0.0.1", port, path: route, method, headers }, res => {
      let body = "";
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on("error", reject);
    if (payload) req.write(JSON.stringify(payload));
    req.end();
  });
}

function sessieCookie(response) {
  const raw = response.headers["set-cookie"] || [];
  const found = raw.find(value => String(value).startsWith("finhub_sessie="));
  assert.ok(found, "server zet een sessie-cookie");
  return String(found).split(";")[0];
}

async function main() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-auth-test-");
  const port = 18425;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), DATA_DIR: dataDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try { if ((await request(port, "/api/health")).status === 200) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "server start op loopback");

    let response = await request(port, "/api/auth/status");
    assert.deepStrictEqual(JSON.parse(response.body), { vereist: false, admin: false });
    response = await request(port, "/api/state");
    assert.strictEqual(response.status, 200, "zonder code is de api open");

    response = await request(port, "/api/auth/set", "POST", { pin: "123", adminCode: "geheim123" });
    assert.strictEqual(response.status, 400, "te korte pin wordt geweigerd");
    response = await request(port, "/api/auth/set", "POST", { pin: "123456", adminCode: "kort" });
    assert.strictEqual(response.status, 400, "te korte admin-code wordt geweigerd");

    response = await request(port, "/api/auth/set", "POST", { pin: "123456", adminCode: "geheim123" });
    assert.strictEqual(response.status, 200, response.body);
    const ownerCookie = sessieCookie(response);
    assert.ok(fs.existsSync(path.join(dataDir, "auth.json")), "auth.json is aangemaakt");
    const opgeslagen = fs.readFileSync(path.join(dataDir, "auth.json"), "utf8");
    assert.ok(!opgeslagen.includes("123456") && !opgeslagen.includes("geheim123"), "codes worden gehasht opgeslagen");

    response = await request(port, "/api/auth/status");
    assert.deepStrictEqual(JSON.parse(response.body), { vereist: true, admin: true });
    response = await request(port, "/api/state");
    assert.strictEqual(response.status, 401, "state is afgeschermd zonder sessie");
    response = await request(port, "/api/pots");
    assert.strictEqual(response.status, 401, "pots is afgeschermd zonder sessie");
    response = await request(port, "/api/state", "GET", null, ownerCookie);
    assert.strictEqual(response.status, 200, "met sessie is state weer bereikbaar");

    response = await request(port, "/api/auth/unlock", "POST", { pin: "000000" });
    assert.strictEqual(response.status, 401, "verkeerde pin wordt geweigerd");
    response = await request(port, "/api/auth/unlock", "POST", { pin: "123456" });
    assert.strictEqual(response.status, 200, response.body);
    const userCookie = sessieCookie(response);
    response = await request(port, "/api/state", "GET", null, userCookie);
    assert.strictEqual(response.status, 200);

    response = await request(port, "/api/auth/set", "POST", { pin: "654321", adminCode: "nieuwgeheim", huidigePin: "000000" }, userCookie);
    assert.strictEqual(response.status, 401, "wijzigen zonder juiste huidige pin mislukt");
    response = await request(port, "/api/auth/set", "POST", { pin: "654321", adminCode: "nieuwgeheim", huidigePin: "123456" }, userCookie);
    assert.strictEqual(response.status, 200, "wijzigen met huidige pin lukt");

    response = await request(port, "/api/auth/admin", "POST", { code: "fout" });
    assert.strictEqual(response.status, 401, "verkeerde admin-code wordt geweigerd");
    response = await request(port, "/api/auth/admin", "POST", { code: "nieuwgeheim" });
    assert.strictEqual(response.status, 200, response.body);
    const adminCookie = sessieCookie(response);
    response = await request(port, "/api/auth/set", "POST", { pin: "111222", adminCode: "nieuwergeheim" }, adminCookie);
    assert.strictEqual(response.status, 200, "admin reset de pin zonder huidige pin");
    response = await request(port, "/api/auth/unlock", "POST", { pin: "111222" });
    assert.strictEqual(response.status, 200, "nieuwe pin werkt na admin-reset");

    response = await request(port, "/api/auth/disable", "POST", { huidigePin: "000000" }, userCookie);
    assert.strictEqual(response.status, 401, "uitschakelen zonder juiste pin mislukt");
    response = await request(port, "/api/auth/disable", "POST", {}, adminCookie);
    assert.strictEqual(response.status, 200, "admin schakelt de beveiliging uit");
    assert.ok(!fs.existsSync(path.join(dataDir, "auth.json")), "auth.json is verwijderd");
    response = await request(port, "/api/state");
    assert.strictEqual(response.status, 200, "na uitschakelen is de api weer open");

    await request(port, "/api/auth/set", "POST", { pin: "123456", adminCode: "geheim123" });
    for (let i = 0; i < 5; i++) {
      response = await request(port, "/api/auth/unlock", "POST", { pin: "000000" });
      assert.strictEqual(response.status, 401);
    }
    response = await request(port, "/api/auth/unlock", "POST", { pin: "123456" });
    assert.strictEqual(response.status, 429, "na vijf mislukte pogingen volgt een blokkade");
    response = await request(port, "/api/auth/admin", "POST", { code: "geheim123" });
    assert.strictEqual(response.status, 429, "de blokkade geldt ook voor de admin-code");

    fs.writeFileSync(path.join(dataDir, "demo.json"), JSON.stringify({ eigen: true }));
    response = await request(port, "/api/demo/reset", "POST", {});
    assert.strictEqual(response.status, 401, "demo reset is afgeschermd");
    response = await request(port, "/api/auth/admin", "POST", { code: "geheim123" });
    assert.strictEqual(response.status, 429, "nog steeds geblokkeerd");
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  const dataDir2 = fs.mkdtempSync("/tmp/finhub-auth-demo-test-");
  const port2 = 18426;
  const child2 = spawn(process.execPath, [path.join(root, "server.js")], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port2), DATA_DIR: dataDir2 },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    let ready = false;
    for (let i = 0; i < 50; i++) {
      try { if ((await request(port2, "/api/health")).status === 200) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "tweede server start op loopback");
    fs.writeFileSync(path.join(dataDir2, "demo.json"), JSON.stringify({ eigen: true }));
    let response = await request(port2, "/api/demo/reset", "POST", {});
    assert.strictEqual(response.status, 200, response.body);
    assert.ok(!fs.existsSync(path.join(dataDir2, "demo.json")), "eigen demo-data is verwijderd");
    const demo = JSON.parse(response.body).demo;
    assert.ok(demo && demo.family && demo.entries.length > 0, "reset geeft de standaard demo-data terug");
    response = await request(port2, "/runtime-config.js");
    assert.ok(response.body.includes("Vakantie"), "na reset serveert de server weer de standaard demo");
  } finally {
    child2.kill("SIGTERM");
    fs.rmSync(dataDir2, { recursive: true, force: true });
  }

  console.log("Auth- en demo-tests: OK");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
