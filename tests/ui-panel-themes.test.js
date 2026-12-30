const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {makeContext} = require("./client-harness");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
const defaultConfig = JSON.parse(fs.readFileSync(path.join(root, "config.default.json"), "utf8"));

function ruleWith(selector, marker) {
  let offset = 0;
  while (offset < source.length) {
    const start = source.indexOf(selector, offset);
    if (start < 0) break;
    const end = source.indexOf("}", start);
    assert.ok(end >= 0, `Gesloten CSS-regel ontbreekt voor ${selector}`);
    const rule = source.slice(start, end + 1);
    if (rule.includes(marker)) return rule;
    offset = end + 1;
  }
  assert.fail(`CSS-regel ${selector} met ${marker} ontbreekt`);
}

const tabsRow = ruleWith(".tabs-row{", "width:100%");
assert.match(tabsRow, /min-width:0/);
const tabs = ruleWith(".tabs{", "width:auto");
assert.match(tabs, /flex:1 1 0/);
assert.ok(!tabs.includes("width:100%"), "de tabs mogen niet naast de settings-knop overlopen");
const settingsPanel = ruleWith(".settings-panel{", "width:100%");
assert.match(settingsPanel, /margin-top:0/);
assert.match(settingsPanel, /min-width:0/);
assert.ok(source.includes(".settings-stack,.settings-section,.settings-box,.settings-row{width:100%;min-width:0}"));
assert.ok(source.includes(".settings-field{flex:1 1 10rem;min-width:0}"));
assert.ok(source.includes(".settings-theme-row,.settings-demo-row{align-items:center;justify-content:space-between;flex-wrap:nowrap;gap:.5rem}"));

const sharedGradient = ruleWith("body .wrap .card{", "radial-gradient(ellipse 120% 85% at 50% 0%");
assert.ok(sharedGradient.includes("var(--panel-glow) 0%,transparent 72%"));
assert.ok(sharedGradient.includes("linear-gradient(145deg,var(--panel-fade),transparent 72%)"));
const dark = ruleWith("body.dark{", "--panel-base:#1b2a41");
assert.ok(dark.includes("--panel-glow:rgba(96,165,250,.1)"));
assert.ok(dark.includes("background:#0d1626"));
assert.ok(ruleWith("body.kerst .card{", "radial-gradient(ellipse 120% 85% at 50% 0%").includes("rgba(226,194,122,.055)"));
assert.ok(ruleWith("body.thema-disco .card{", "radial-gradient(ellipse 120% 85% at 50% 0%").includes("rgba(240,171,252,.055)"));

const config = {
  ...defaultConfig,
  familyLabel:"Testfamilie",
  people:[
    {key:"personA", naam:"Peter", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA", avatarClass:"person-a"},
    {key:"personB", naam:"Cristine", entryKey:"bufferB", inlegKey:"inlegPersonB", csvKey:"bufferB", avatarClass:"person-b"},
  ],
  settings:{...defaultConfig.settings, familyIcon:"🦊", personKleur_personA:"#123456"},
  entries:[], investments:[], kids:[], pots:[], demo:null,
};
const context = makeContext(config);
context.setTab("instellingen");
const html = context.elements.get("app").innerHTML;
for (const marker of [
  'class="tabs-row"',
  'class="card settings-panel"',
  'class="space settings-stack"',
  'class="settings-box"',
  'class="flexrow settings-row"',
  'class="settings-field"',
  'class="flexrow settings-row settings-theme-row"',
  'class="flexrow settings-row settings-demo-row"',
]) assert.ok(html.includes(marker), `Ontbrekende markup: ${marker}`);
assert.ok(html.includes('class="avatar" style="background:#123456;width:1.8rem;height:1.8rem;font-size:.75rem;margin-bottom:.1rem"'), "de profielkleur blijft ongewijzigd");
assert.ok(html.includes("🦊"), "het familieicoon blijft behouden");
assert.ok(html.indexOf('id="gezin-icoon"') < html.indexOf('id="gezin-naam"'), "het familieicoon blijft links van de familienaam");
assert.ok(html.includes('for="profiel-naam"'), "het profielveld behoudt zijn zichtbare titel");

console.log("UI-panel- en thematests: OK");
