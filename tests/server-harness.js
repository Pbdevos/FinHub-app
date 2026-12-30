const fs = require("fs");
const http = require("http");
const path = require("path");
const {spawn} = require("child_process");

const root = path.resolve(__dirname, "..");

function request(port, route, method = "GET", body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host:"127.0.0.1",
      port,
      path:route,
      method,
      headers:{...headers, ...(payload ? {"Content-Type":"application/json", "Content-Length":Buffer.byteLength(payload)} : {})},
    }, res => {
      let text = "";
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => resolve({status:res.statusCode, body:text, headers:res.headers}));
    });
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function withServer({prefix, port, setup, env = {}, appDir = root}, run) {
  const dataDir = fs.mkdtempSync(prefix);
  let child;
  try {
    if (setup) await setup(dataDir);
    child = spawn(process.execPath, [path.join(appDir, "server.js")], {
      env:{...process.env, ...env, HOST:"127.0.0.1", PORT:String(port), DATA_DIR:dataDir},
      stdio:["ignore", "pipe", "pipe"],
    });
    let logs = "";
    const capture = chunk => { logs = (logs + chunk.toString()).slice(-4000); };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    let ready = false;
    for (let i = 0; i < 50 && !ready; i++) {
      if (child.exitCode !== null) break;
      try {
        const health = await request(port, "/api/health");
        ready = health.status === 200;
      } catch {}
      if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!ready) throw new Error(`De server startte niet op loopback-poort ${port}.\n${logs}`);
    return await run({dataDir, port, child});
  } finally {
    if (child) child.kill("SIGTERM");
    fs.rmSync(dataDir, {recursive:true, force:true});
  }
}

module.exports = {request, withServer};
