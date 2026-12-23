const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const updater = path.join(root, "scripts/update-from-git.sh");
const temporary = fs.mkdtempSync("/tmp/finhub-updater-test-");
const seed = path.join(temporary, "seed");
const app = path.join(temporary, "app");
const backups = path.join(temporary, "backups");
const data = path.join(app, "data");
const dockerLog = path.join(temporary, "docker.log");
const dockerFail = path.join(temporary, "docker.fail");
const fakeDocker = path.join(temporary, "fake-docker");
const git = process.env.FINHUB_TEST_GIT || "git";
fs.mkdirSync(seed, { recursive: true });
fs.mkdirSync(path.join(app, "public"), { recursive: true });
fs.mkdirSync(data, { recursive: true });

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", ...options });
  assert.strictEqual(result.status, 0, `${command} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  return result;
}

function commitSeed(message) {
  run(git, ["-C", seed, "add", "."]);
  run(git, ["-C", seed, "commit", "-m", message]);
  return run(git, ["-C", seed, "rev-parse", "HEAD"]).stdout.trim();
}

const env = {
  ...process.env,
  FINHUB_REPO: seed,
  FINHUB_APP_DIR: app,
  FINHUB_CONTAINER: "test-container",
  FINHUB_DATA_DIR: data,
  FINHUB_BACKUP_DIR: backups,
  FINHUB_GIT_BIN: git,
  FINHUB_DOCKER_BIN: fakeDocker,
  FINHUB_FLOCK_BIN: process.env.FINHUB_TEST_FLOCK || "flock",
  FAKE_DOCKER_LOG: dockerLog,
  FAKE_DOCKER_FAIL: dockerFail,
};

function update(expectedStatus = 0) {
  const result = spawnSync("bash", [updater], { env, encoding: "utf8" });
  assert.strictEqual(result.status, expectedStatus, `${result.stdout}\n${result.stderr}`);
  return result;
}

function restartCount() {
  if (!fs.existsSync(dockerLog)) return 0;
  return fs.readFileSync(dockerLog, "utf8").trim().split("\n").filter((line) => line.startsWith("restart ")).length;
}

try {
  run(git, ["init", "-b", "main", seed]);
  run(git, ["-C", seed, "config", "user.name", "FinHub Tests"]);
  run(git, ["-C", seed, "config", "user.email", "tests@example.invalid"]);
  fs.mkdirSync(path.join(seed, "public"), { recursive: true });
  fs.mkdirSync(path.join(seed, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(seed, ".gitignore"), "data/\n");
  fs.writeFileSync(path.join(seed, "public/index.html"), "versie een\n");
  fs.writeFileSync(path.join(seed, "scripts/migrate-config.js"), `const fs = require("fs");\nconst path = require("path");\nconst [legacy, dataDir] = process.argv.slice(2);\nif (!fs.readFileSync(legacy, "utf8").includes("const KIDS =")) throw new Error("legacy ontbreekt");\nfs.mkdirSync(dataDir, { recursive: true });\nfs.writeFileSync(path.join(dataDir, "config.json"), "{\\"people\\":[],\\"kids\\":[],\\"settings\\":{},\\"entries\\":[]}");\nfs.writeFileSync(path.join(dataDir, "migration-ran"), "ja");\n`);
  const firstCommit = commitSeed("versie een");

  fs.writeFileSync(fakeDocker, `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"$FAKE_DOCKER_LOG"
if [ -f "$FAKE_DOCKER_FAIL" ]; then exit 1; fi
if [ "$1" = "run" ]; then
  grep -q 'const KIDS =' "$FINHUB_APP_DIR/public/index.html" || exit 5
  printf '%s' '{"people":[],"kids":[],"settings":{},"entries":[]}' >"$FINHUB_DATA_DIR/config.json"
  printf 'ja' >"$FINHUB_DATA_DIR/migration-ran"
fi
`);
  fs.chmodSync(fakeDocker, 0o755);
  fs.writeFileSync(path.join(app, "public/index.html"), "const KIDS = [];\nlegacy\n");
  const originalState = "{\"entries\":[{\"id\":\"behoud\"}],\"settings\":{\"behoud\":true}}\n";
  fs.writeFileSync(path.join(data, "state.json"), originalState);

  update();
  assert.strictEqual(fs.readFileSync(path.join(data, "state.json"), "utf8"), originalState);
  assert.ok(fs.existsSync(path.join(data, "migration-ran")));
  const dockerCalls = fs.readFileSync(dockerLog, "utf8");
  assert.ok(dockerCalls.includes("run --rm --pull never --network none"));
  assert.ok(dockerCalls.includes(`--volume ${app}:/legacy:ro`));
  assert.ok(dockerCalls.includes(`--volume ${data}:/data`));
  assert.ok(dockerCalls.includes(":/migrate-config.js:ro"));
  assert.ok(dockerCalls.includes("node:22-alpine node /migrate-config.js /legacy/public/index.html /data"));
  assert.ok(fs.existsSync(path.join(app, ".git")));
  assert.strictEqual(fs.readFileSync(path.join(app, "public/index.html"), "utf8"), "versie een\n");
  assert.strictEqual(fs.readFileSync(path.join(data, ".last-deployed-commit"), "utf8").trim(), firstCommit);
  assert.strictEqual(restartCount(), 1);
  assert.strictEqual(fs.readdirSync(backups).length, 1);
  const firstBackup = path.join(backups, fs.readdirSync(backups)[0], "app/data/state.json");
  assert.strictEqual(fs.readFileSync(firstBackup, "utf8"), originalState);

  update();
  assert.strictEqual(restartCount(), 1, "geen herstart zonder nieuwe commit");

  fs.writeFileSync(path.join(seed, "public/index.html"), "versie twee\n");
  const secondCommit = commitSeed("versie twee");
  update();
  assert.strictEqual(restartCount(), 2);
  assert.strictEqual(fs.readFileSync(path.join(app, "public/index.html"), "utf8"), "versie twee\n");
  assert.strictEqual(fs.readFileSync(path.join(data, ".last-deployed-commit"), "utf8").trim(), secondCommit);
  assert.strictEqual(fs.readFileSync(path.join(data, "state.json"), "utf8"), originalState);
  assert.strictEqual(fs.readdirSync(backups).length, 2);

  update();
  assert.strictEqual(restartCount(), 2);

  fs.writeFileSync(path.join(seed, "public/index.html"), "versie drie\n");
  const thirdCommit = commitSeed("versie drie");
  fs.writeFileSync(dockerFail, "fail");
  update(1);
  assert.strictEqual(restartCount(), 3);
  assert.strictEqual(fs.readFileSync(path.join(app, "public/index.html"), "utf8"), "versie drie\n");
  assert.strictEqual(fs.readFileSync(path.join(data, ".last-deployed-commit"), "utf8").trim(), secondCommit);
  assert.strictEqual(fs.readdirSync(backups).length, 3);

  fs.unlinkSync(dockerFail);
  update();
  assert.strictEqual(restartCount(), 4, "mislukte herstart wordt opnieuw geprobeerd");
  assert.strictEqual(fs.readFileSync(path.join(data, ".last-deployed-commit"), "utf8").trim(), thirdCommit);
  assert.strictEqual(fs.readdirSync(backups).length, 3, "alleen een herstart zonder nieuwe back-up");

  update();
  assert.strictEqual(restartCount(), 4);
  assert.strictEqual(fs.readFileSync(path.join(data, "state.json"), "utf8"), originalState);
  console.log("Updater-tests: OK");
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
