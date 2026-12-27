const assert = require("assert");
const {controleerReleaseBijStart, mergeReleases} = require("../releases.js");

const indexSource = version => `const APP_VERSION = "${version}";\nconst BUILD = "b1";`;

function makeHarness(version, releases = []) {
  const state = {entries:[{id:"behoud"}], releases, releasesUpdatedAt:7};
  const events = [];
  const sent = [];
  let saved = null;
  return {
    state,
    events,
    sent,
    get saved() { return saved; },
    saveState(value) {
      events.push("save");
      saved = value;
    },
    push: {
      sendToAll: async payload => {
        events.push("push");
        sent.push(payload);
        return {verzonden:1, mislukt:0, overgeslagen:0, details:[]};
      },
    },
    indexSource:indexSource(version),
  };
}

async function main() {
  const firstHarness = makeHarness("v1.9");
  const first = await controleerReleaseBijStart({
    indexSource:firstHarness.indexSource,
    state:firstHarness.state,
    saveState:firstHarness.saveState,
    push:firstHarness.push,
    time:123,
  });
  assert.strictEqual(first.release.versie, "v1.9");
  assert.strictEqual(first.result.verzonden, 1);
  assert.strictEqual(first.state, firstHarness.saved);
  assert.strictEqual(firstHarness.saved.entries, firstHarness.state.entries, "bestaande state blijft behouden");
  assert.deepStrictEqual(firstHarness.saved.releases.map(release => release.versie), ["v1.9"]);
  assert.strictEqual(firstHarness.saved.releasesUpdatedAt, 123);
  assert.deepStrictEqual(firstHarness.events, ["save", "push"], "de release wordt vóór het pushen opgeslagen");
  assert.strictEqual(firstHarness.sent.length, 1);
  assert.deepStrictEqual(firstHarness.sent[0], {
    id:"release:v1.9",
    titel:"🚀 Financiële Hub v1.9 uitgebracht",
    body:"🚀 Financiële Hub v1.9 uitgebracht",
    tag:"release-v1.9",
    priority:"high",
    urgency:"high",
    ttl:172800,
  });

  const second = await controleerReleaseBijStart({
    indexSource:firstHarness.indexSource,
    state:firstHarness.saved,
    saveState:firstHarness.saveState,
    push:firstHarness.push,
    time:456,
  });
  assert.strictEqual(second, null, "een herstart met dezelfde grote release doet niets");
  assert.strictEqual(firstHarness.sent.length, 1, "een herstart pusht niet opnieuw");
  assert.strictEqual(firstHarness.events.length, 2, "een herstart slaat ook niet opnieuw op");
  const syncedReleases = mergeReleases(firstHarness.saved.releases, firstHarness.saved.releases);
  assert.strictEqual(syncedReleases.length, 1, "een latere client-sync houdt één release over");

  const patchHarness = makeHarness("v1.9.1");
  const patch = await controleerReleaseBijStart({
    indexSource:patchHarness.indexSource,
    state:patchHarness.state,
    saveState:patchHarness.saveState,
    push:patchHarness.push,
  });
  assert.strictEqual(patch, null, "een patch geeft geen startup-push");
  assert.strictEqual(patchHarness.saved, null);
  assert.strictEqual(patchHarness.sent.length, 0);

  const existingHarness = makeHarness("v1.9", [{versie:"v1.9", tijd:1, tekst:"Bestaande release"}]);
  const existing = await controleerReleaseBijStart({
    indexSource:existingHarness.indexSource,
    state:existingHarness.state,
    saveState:existingHarness.saveState,
    push:existingHarness.push,
  });
  assert.strictEqual(existing, null, "een al geregistreerde grote release pusht niet opnieuw");
  assert.strictEqual(existingHarness.sent.length, 0);

  const invalidHarness = makeHarness("v1.9");
  const invalid = await controleerReleaseBijStart({
    indexSource:"geen versieregel",
    state:invalidHarness.state,
    saveState:invalidHarness.saveState,
    push:invalidHarness.push,
  });
  assert.strictEqual(invalid, null, "een ontbrekende APP_VERSION veroorzaakt geen push");
  assert.strictEqual(invalidHarness.sent.length, 0);

  const nextHarness = makeHarness("v1.10", [{versie:"v1.9", tijd:1, tekst:"Vorige release"}]);
  const next = await controleerReleaseBijStart({
    indexSource:nextHarness.indexSource,
    state:nextHarness.state,
    saveState:nextHarness.saveState,
    push:nextHarness.push,
    time:789,
  });
  assert.strictEqual(next.release.versie, "v1.10", "een volgende grote release pusht weer");
  assert.deepStrictEqual(nextHarness.saved.releases.map(release => release.versie), ["v1.9", "v1.10"]);
  assert.strictEqual(nextHarness.sent.length, 1);

  const merged = mergeReleases(
    [{versie:"v1.9", tijd:1, tekst:"Oud"}],
    [{versie:"v1.9", tijd:2, tekst:"Nieuw"}, {versie:"v1.9.1", tijd:3, tekst:"Patch"}],
  );
  assert.deepStrictEqual(merged.map(release => [release.versie, release.tekst]), [["v1.9", "Nieuw"], ["v1.9.1", "Patch"]]);

  console.log("Releasetests: OK");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
