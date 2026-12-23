const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(path.join(__dirname, "../public/sw.js"), "utf8");
const listeners = {};
let cacheMatch = async () => null;
const context = {
  URL,
  Promise,
  Response,
  console,
  self: {
    addEventListener: (name, handler) => { listeners[name] = handler; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  },
  caches: {
    open: async () => ({ addAll: async () => {}, put: async () => {} }),
    match: (...args) => cacheMatch(...args),
    keys: async () => [],
    delete: async () => true,
  },
  fetch: async () => { throw new Error("offline"); },
  clients: {},
};
vm.createContext(context);
vm.runInContext(source, context);

async function dispatchFetch(route, mode = "same-origin") {
  let responsePromise;
  listeners.fetch({
    request: { url: `http://127.0.0.1${route}`, mode, method: "GET" },
    respondWith: (value) => { responsePromise = value; },
  });
  assert.ok(responsePromise, `fetch-handler voor ${route}`);
  return responsePromise;
}

async function main() {
  const missingConfig = await dispatchFetch("/runtime-config.js");
  assert.strictEqual(missingConfig.status, 200);
  assert.match(missingConfig.headers.get("content-type"), /text\/javascript/);
  assert.strictEqual(await missingConfig.text(), "window.FINHUB_CONFIG = null;");

  cacheMatch = async (request) => {
    const url = typeof request === "string" ? request : request.url;
    if (url.endsWith("runtime-config.js")) {
      return new Response("window.FINHUB_CONFIG = {familyLabel:\"Cache\"};", {
        headers: { "Content-Type": "text/javascript" },
      });
    }
    return null;
  };
  const cachedConfig = await dispatchFetch("/runtime-config.js");
  assert.strictEqual(await cachedConfig.text(), "window.FINHUB_CONFIG = {familyLabel:\"Cache\"};");

  cacheMatch = async (request) => {
    const url = typeof request === "string" ? request : request.url;
    return url.endsWith("index.html") ? new Response("<html>offline</html>") : null;
  };
  const offlinePage = await dispatchFetch("/", "navigate");
  assert.strictEqual(await offlinePage.text(), "<html>offline</html>");

  const missingIcon = await dispatchFetch("/icon-missing.png");
  assert.strictEqual(missingIcon.status, 404);
  assert.strictEqual(await missingIcon.text(), "niet gevonden");
  console.log("Service-worker-tests: OK");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
