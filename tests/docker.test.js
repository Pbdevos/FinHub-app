const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
const copyLines = dockerfile.split(/\r?\n/).filter(line => line.startsWith("COPY "));

for (const file of ["server.js", "push.js", "pots.js", "planner.js", "mijlpalen.js", "releases.js", "tailscale-auth.js", "config.default.json"]) {
  assert.ok(copyLines.some(line => line.split(/\s+/).includes(file)), `${file} ontbreekt in de Docker-image`);
}
assert.ok(copyLines.some(line => line.includes("public/")), "public/ ontbreekt in de Docker-image");

console.log("Docker-tests: OK");
