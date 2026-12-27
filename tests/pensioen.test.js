const assert = require("assert");
const {makeContext} = require("./client-harness");

const people = [
  {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegA", csvKey:"bufferA", avatarClass:"person-a"},
  {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegB", csvKey:"bufferB", avatarClass:"person-b"},
];
const settings = {
  rendement:0, inlegA:0, inlegB:0, inlegBux:0, inlegIng:0,
  bufferDoel:0, pensioenJaar:2055, autoPilot:false, autoDag:6,
  pensioenJaarkosten:40000,
  pensioenGeboortejaar_personA:1990,
  pensioenGeboortejaar_personB:1990,
  opnameSim:false, opnameSpaarKeren:0, opnameSpaarBedrag:0, opnameBufferKeren:0, opnameBufferBedrag:0,
  stortingSim:false, stortingSpaarKeren:0, stortingSpaarBedrag:0,
};
const entries = [
  {id:"one", jaar:2025, maand:1, bufferA:100000, bufferB:50000, spaar:50000, bux:120000, ing:80000, updatedAt:1},
];
const config = {
  familyLabel:"Testfamilie", people, kids:[], pots:[], settings, entries,
  presentation:{milestoneAmounts:[], historyChartStep:100}, demo:null,
};

const context = makeContext(config);
const family = {people, kids:[], pots:[]};
const projection = context.api.potVooruit(entries[0], settings);
const result = context.api.pensioenPrognose(projection, settings, family);
assert.strictEqual(result.pensioenPunt.jaar, 2055);
assert.strictEqual(result.pensioenPunt.maand, 12);
assert.strictEqual(result.belegd, 200000, "alleen BUX en ING tellen als beleggingen");
assert.strictEqual(result.jaarkosten, 40000);
assert.strictEqual(result.keerJaarkosten, 5, "200.000 euro beleggingen dekt 5 keer de jaarlijkse kosten");
assert.strictEqual(result.pensioenLeeftijd, 65);
assert.strictEqual(result.jarenEerder, 5);
assert.strictEqual(result.leeftijd, 60, "65 min 5 gedekte jaren geeft één gezamenlijke leeftijd van 60");
assert.strictEqual(result.nuAl, false);

const youngerPartner = context.api.pensioenPrognose(projection, {...settings, pensioenGeboortejaar_personB:1992}, family);
assert.strictEqual(youngerPartner.referentieGeboortejaar, 1992, "bij verschillende jaren is de jongste partner de referentie");
assert.strictEqual(youngerPartner.pensioenLeeftijd, 63);
assert.strictEqual(youngerPartner.leeftijd, 58);
assert.strictEqual(youngerPartner.verschillendeGeboortejaren, true);

const fractionalEntry = {...entries[0], bux:140000, ing:80000};
const fractionalContext = makeContext({...config, entries:[fractionalEntry]});
const fractionalSettings = fractionalContext.api.getState().settings;
const fractional = fractionalContext.api.pensioenPrognose(fractionalContext.api.potVooruit(fractionalEntry, fractionalSettings), fractionalSettings, family);
assert.strictEqual(fractional.keerJaarkosten, 5.5);
assert.strictEqual(fractional.leeftijd, 59.5);

const current = context.api.pensioenPrognose(projection, {...settings, pensioenJaarkosten:1000}, family);
assert.strictEqual(current.nuAl, true);
assert.strictEqual(current.leeftijd, 35, "een berekening in het verleden wordt begrensd tot de huidige leeftijd");

const missing = context.api.pensioenPrognose(projection.slice(0, 1), settings, family);
assert.strictEqual(missing.leeftijd, null);
assert.strictEqual(missing.belegd, null);
assert.strictEqual(missing.keerJaarkosten, null);
const noCosts = context.api.pensioenPrognose(projection, {...settings, pensioenJaarkosten:0}, family);
assert.strictEqual(noCosts.leeftijd, null);
assert.strictEqual(noCosts.keerJaarkosten, null);

const {pensioenJaarkosten, pensioenGeboortejaar_personA, pensioenGeboortejaar_personB, ...withoutPensioenSettings} = settings;
const defaultContext = makeContext({...config, settings:withoutPensioenSettings});
assert.strictEqual(defaultContext.api.getState().settings.pensioenJaarkosten, 40000);
assert.strictEqual(defaultContext.api.getState().settings.pensioenGeboortejaar_personA, null);
assert.strictEqual(defaultContext.api.getState().settings.pensioenGeboortejaar_personB, null);
const unknownAge = defaultContext.api.pensioenPrognose(projection, defaultContext.api.getState().settings, family);
assert.strictEqual(unknownAge.referentieGeboortejaar, null);
assert.strictEqual(unknownAge.leeftijd, null, "zonder geboortejaar wordt geen leeftijd verzonnen");

context.setTab("projectie");
let html = context.elements.get("app").innerHTML;
const bigAge = source => source.match(/data-pensioen-leeftijd="gezamenlijk"[^>]*>([^<]+)/)?.[1];
assert.ok(html.includes("Samen eerder met pensioen"));
assert.strictEqual(bigAge(html), "60 jaar", "er is één groot gezamenlijk leeftijdsgetal");
assert.strictEqual((html.match(/data-pensioen-leeftijd=/g) || []).length, 1, "er zijn geen afzonderlijke persoonsleeftijden meer");
assert.ok(html.includes("5×"));
assert.ok(html.includes("jaarkosten"));
assert.ok(html.includes("Beleggingen in"));
assert.ok(html.includes("2055"));
assert.ok(!html.includes("4%-regel"));
assert.ok(!html.includes("25×"));
assert.ok(html.includes('onclick="setPensioenEdit(true)"'));
assert.ok(!html.includes('id="pensioen-jaarkosten"'));

fractionalContext.setTab("projectie");
assert.strictEqual(bigAge(fractionalContext.elements.get("app").innerHTML), "59,5 jaar");
assert.ok(fractionalContext.elements.get("app").innerHTML.includes("5,5×"));

context.setPensioenEdit(true);
html = context.elements.get("app").innerHTML;
assert.ok(html.includes('id="pensioen-jaarkosten"'));
assert.ok(html.includes('onclick="setPensioenEdit(false)"'));
context.setSettings({pensioenJaarkosten:20000});
assert.strictEqual(context.api.getState().settings.pensioenJaarkosten, 20000);
assert.strictEqual(bigAge(context.elements.get("app").innerHTML), "55 jaar", "lagere jaarkosten geven meer gedekte jaren en een eerdere leeftijd");
context.setSettings({pensioenGeboortejaar_personA:2000});
assert.strictEqual(context.api.getState().settings.pensioenGeboortejaar_personA, 2000);
html = context.elements.get("app").innerHTML;
assert.strictEqual(bigAge(html), "45 jaar");
assert.ok(html.includes("leeftijd van de jongste partner"));
context.setPensioenEdit(false);
assert.ok(!context.elements.get("app").innerHTML.includes('id="pensioen-jaarkosten"'));

context.togglePensioen();
html = context.elements.get("app").innerHTML;
assert.ok(html.includes('aria-label="Eerdere pensioenleeftijd uitvouwen"'), "de pensioenkaart is inklapbaar");
assert.strictEqual(bigAge(html), undefined, "ingeklapt verdwijnt het grote leeftijdspaneel");
assert.ok(html.includes("45 jaar"), "de leeftijd blijft als kerncijfer in de kop staan");
assert.ok(!html.includes('onclick="setPensioenEdit'), "ingeklapt zijn de pensioenaannames verborgen");
assert.strictEqual(context.storage.get("finhub-ui-pensioen"), "0", "de inklapvoorkeur wordt bewaard");
context.togglePensioen();
assert.strictEqual(bigAge(context.elements.get("app").innerHTML), "45 jaar", "uitvouwen toont het leeftijdspaneel weer");
assert.strictEqual(context.storage.get("finhub-ui-pensioen"), "1");
const collapsedPensioenContext = makeContext(config, {"finhub-ui-pensioen":"0"});
collapsedPensioenContext.setTab("projectie");
assert.strictEqual(bigAge(collapsedPensioenContext.elements.get("app").innerHTML), undefined, "een opgeslagen inklapvoorkeur wordt bij het openen toegepast");

console.log("Pensioentests: OK");
