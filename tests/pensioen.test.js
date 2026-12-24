const assert = require("assert");
const {makeContext} = require("./client-harness");

const people = [
  {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegA", csvKey:"bufferA", avatarClass:"person-a"},
  {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegB", csvKey:"bufferB", avatarClass:"person-b"},
];
const settings = {
  rendement:0, inlegA:0, inlegB:0, inlegBux:0, inlegIng:0,
  bufferDoel:0, pensioenJaar:2030, autoPilot:false, autoDag:6,
  pensioenJaarkosten:12000,
  pensioenGeboortejaar_personA:1990,
  pensioenGeboortejaar_personB:1992,
  opnameSim:false, opnameSpaarKeren:0, opnameSpaarBedrag:0, opnameBufferKeren:0, opnameBufferBedrag:0,
  stortingSim:false, stortingSpaarKeren:0, stortingSpaarBedrag:0,
};
const entries = [
  {id:"one", jaar:2025, maand:1, bufferA:100000, bufferB:50000, spaar:50000, bux:50000, ing:50000, updatedAt:1},
];
const config = {
  familyLabel:"Testfamilie", people, kids:[], pots:[], settings, entries,
  presentation:{milestoneAmounts:[], historyChartStep:100}, demo:null,
};

const context = makeContext(config);
const family = {people, kids:[], pots:[]};
const projection = [
  {label:"jan 2025", jaar:2025, maand:1, forecast:200000},
  {label:"jan 2026", jaar:2026, maand:1, forecast:299999},
  {label:"jan 2027", jaar:2027, maand:1, forecast:300000},
  {label:"jan 2028", jaar:2028, maand:1, forecast:400000},
];
const result = context.api.pensioenLeeftijden(projection, settings, family);
assert.strictEqual(result.kapitaalDoel, 300000, "de 4%-regel vraagt 25 keer de gezamenlijke jaarkosten");
assert.strictEqual(result.personen.length, 2, "beide personen krijgen een eigen voorspelling");
assert.strictEqual(result.personen[0].leeftijd, 37);
assert.strictEqual(result.personen[1].leeftijd, 35);
assert.strictEqual(result.personen[0].jaar, 2027);
assert.strictEqual(result.personen[0].maand, 1);

const current = context.api.pensioenLeeftijden(context.api.potVooruit(entries[0], settings), settings, family);
assert.strictEqual(current.personen[0].leeftijd, 35, "een reeds gehaald vermogen geeft de huidige leeftijd voor persoon A");
assert.strictEqual(current.personen[1].leeftijd, 33, "ook persoon B krijgt zijn eigen huidige leeftijd");

const unreachable = context.api.pensioenLeeftijden(projection, {...settings, pensioenJaarkosten:20000}, family);
assert.strictEqual(unreachable.kapitaalDoel, 500000);
assert.strictEqual(unreachable.personen[0].leeftijd, null);
assert.strictEqual(unreachable.personen[0].laterThan, 38, "een onhaalbaar doel geeft een expliciete ondergrens");
assert.strictEqual(unreachable.personen[1].laterThan, 36);

const {pensioenJaarkosten, pensioenGeboortejaar_personA, pensioenGeboortejaar_personB, ...withoutPensioenSettings} = settings;
const defaultContext = makeContext({...config, settings:withoutPensioenSettings});
assert.strictEqual(defaultContext.api.getState().settings.pensioenJaarkosten, 40000, "de standaard aanname is 40.000 euro gezamenlijke jaarkosten");
assert.strictEqual(defaultContext.api.getState().settings.pensioenGeboortejaar_personA, new Date().getFullYear() - 40);
assert.strictEqual(defaultContext.api.getState().settings.pensioenGeboortejaar_personB, new Date().getFullYear() - 40);

context.setTab("projectie");
let html = context.elements.get("app").innerHTML;
const bigAge = (source, key) => source.match(new RegExp(`data-pensioen-leeftijd="${key}"[^>]*>([^<]+)`))?.[1];
assert.ok(html.includes("Vervroegd pensioen"));
assert.strictEqual(bigAge(html, "personA"), "35 jaar", "het grote getal voor persoon A is zichtbaar");
assert.strictEqual(bigAge(html, "personB"), "33 jaar", "het grote getal voor persoon B is afzonderlijk zichtbaar");
assert.ok(html.includes("Gezamenlijke jaarkosten"));
assert.ok(html.includes("25×"));
assert.ok(html.includes('onclick="setPensioenEdit(true)"'));
assert.ok(!html.includes('id="pensioen-jaarkosten"'), "de aannames zijn standaard ingeklapt");

context.setPensioenEdit(true);
html = context.elements.get("app").innerHTML;
assert.ok(html.includes('id="pensioen-jaarkosten"'));
assert.ok(html.includes('id="pensioen-geboortejaar-personA"'));
assert.ok(html.includes('id="pensioen-geboortejaar-personB"'));
assert.ok(html.includes('onclick="setPensioenEdit(false)"'));
context.setPensioenGeboortejaar("pensioenGeboortejaar_personA", 2000);
assert.strictEqual(context.api.getState().settings.pensioenGeboortejaar_personA, 2000);
assert.strictEqual(bigAge(context.elements.get("app").innerHTML, "personA"), "25 jaar", "een gewijzigd geboortejaar werkt direct de grote leeftijd bij");
context.setSettings({pensioenJaarkosten:20000});
assert.strictEqual(context.api.getState().settings.pensioenJaarkosten, 20000);
html = context.elements.get("app").innerHTML;
assert.strictEqual(bigAge(html, "personA"), "&gt; 30 jaar", "hogere jaarkosten kunnen de voorspelling buiten de horizon schuiven");
assert.strictEqual(bigAge(html, "personB"), "&gt; 38 jaar");
context.setPensioenEdit(false);
assert.ok(!context.elements.get("app").innerHTML.includes('id="pensioen-jaarkosten"'));

console.log("Pensioentests: OK");
