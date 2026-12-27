const assert = require("assert");
const fs = require("fs");
const path = require("path");
const accounts = require("../public/accounts.js");
const {makeContext} = require("./client-harness");

const root = path.resolve(__dirname, "..");
const people = [
  {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA"},
  {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegPersonB", csvKey:"bufferB"},
];
const investment = {id:"inv_test1234", key:"inv_test1234", entryKey:"inv_test1234", inlegKey:"inleg_inv_test1234", doelKey:"doel_inv_test1234", csvKey:"inv_test1234", naam:"Indexfonds", inleg:25, createdAt:0, updatedAt:0};
const entries = [
  {id:"one", jaar:2025, maand:1, bufferA:100, bufferB:50, spaar:200, inv_test1234:300, updatedAt:1},
  {id:"two", jaar:2025, maand:2, bufferA:200, bufferB:100, spaar:300, inv_test1234:300, updatedAt:2},
];
const settings = {
  inlegPersonA:100, inlegPersonB:50, inleg_inv_test1234:25,
  personNaam_personA:"Alexweergave", bufferDoel:1000, spaarInleg:0,
  pensioenJaar:2060, autoDag:6, rendement:0,
};
function config(overrides = {}) {
  return {familyLabel:"Testfamilie", people, investments:[investment], pots:[], kids:[], settings, entries, presentation:{milestoneAmounts:[]}, demo:null, ...overrides};
}
function demoConfig() {
  const base = config();
  return {...base, demo:{family:{people:base.people, investments:base.investments, pots:[], kids:[]}, settings:{...base.settings}, entries:base.entries, hypotheek:{}}};
}

function testRowsAndAlignment() {
  const context = makeContext(config());
  const html = context.elements.get("app").innerHTML;
  assert.ok(html.includes("toonBeheer('person','personA')"), "elke noodbufferrekening heeft een beheerknop");
  assert.ok(!html.includes("openArchive('person','personA')"), "noodbufferrekeningen hebben geen direct verwijderkruisje meer");
  assert.ok(!html.includes("openTransfer('person','personA')"), "de overboekenknop staat niet op de noodbufferentry");
  assert.ok(html.includes("toonBeheer('investment','inv_test1234')"), "beleggingen behouden hun beheerknop");
  assert.ok(!html.includes("openArchive('investment','inv_test1234')"), "beleggingen hebben geen direct verwijderkruisje meer");
  assert.ok(html.includes('class="vaste-pot-acties"'), "vaste potacties hebben een gezamenlijke rechts uitgelijnde container");
  const source = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.ok(source.includes(".vaste-pot-acties{display:flex;align-items:center;gap:.35rem;margin-left:auto;flex:none}"));
  assert.ok(source.includes('.vaste-pot h3{flex-wrap:wrap}'));
}

function testPersonManagement() {
  const context = makeContext(config());
  const historicalBefore = JSON.stringify(context.api.getState().entries);
  context.toonBeheer("person", "personA");
  assert.strictEqual(context.api.getBeheerPot().type, "person");
  assert.strictEqual(context.api.getBeheerDraft().naam, "Alexweergave");
  assert.strictEqual(context.api.getBeheerDraft().huidig, 200, "beheer gebruikt het actuele saldo en niet de volgende inleg");
  let html = context.elements.get("app").innerHTML;
  assert.ok(html.includes('id="naam-person-personA"'));
  assert.ok(html.includes('id="beheer-actueel-person-personA"'));
  assert.ok(html.includes('id="beheer-inleg-person-personA"'));
  assert.ok(html.includes("verwijderRekening('person','personA')"), "weghalen blijft via de gedeelde archive-flow beschikbaar");
  assert.ok(html.includes("openTransfer('person','personA')"), "het beheerpaneel heeft een overboekenknop");
  assert.ok(!html.includes('id="doel-person-personA"'), "een persoonsrekening heeft geen potdoel");
  assert.ok(!html.includes('id="rente-person-personA"'), "een persoonsrekening heeft geen potrente");
  assert.ok(!html.includes("Kies kleur"), "een persoonsrekening heeft geen kleurkeuze");

  context.setBeheerVeld("naam", "Alex aangepast");
  context.setBeheerVeld("huidig", "125");
  context.setBeheerVeld("inleg", "75");
  context.pasBeheerToe();
  const person = context.api.getPeople().find(item => item.id === "personA");
  assert.strictEqual(person.naam, "Alex aangepast");
  assert.strictEqual(person.inleg, 75);
  assert.strictEqual(context.api.getState().settings.personNaam_personA, "Alex aangepast");
  assert.strictEqual(context.api.getState().settings.inlegPersonA, 75);
  assert.strictEqual(context.api.getState().correcties.bufferA.waarde, 125);
  assert.strictEqual(JSON.stringify(context.api.getState().entries), historicalBefore, "beheer wijzigt geen historische maanden");
  assert.strictEqual(context.api.getState().vooruit.bufferA, 200, "komende inleg gebruikt de correctie en de nieuwe inleg");
  assert.ok(context.elements.get("app").innerHTML.includes("Noodbuffer bijgewerkt; de historie is niet gewijzigd."));

  context.toonBeheer("investment", investment.id);
  html = context.elements.get("app").innerHTML;
  assert.ok(html.includes("verwijderRekening('investment','inv_test1234')"), "beleggingen weghalen blijft in beheer beschikbaar");
}

function testDemoPersonManagement() {
  const context = makeContext(demoConfig());
  context.toggleDemo();
  const realBefore = JSON.stringify(context.api.getState());
  const historicalBefore = JSON.stringify(context.api.getDemoState().entries);
  context.toonBeheer("person", "personA");
  context.setBeheerVeld("naam", "Demo Alex");
  context.setBeheerVeld("huidig", "150");
  context.setBeheerVeld("inleg", "60");
  context.pasBeheerToe();
  const demo = context.api.getDemoState();
  assert.strictEqual(demo.family.people.find(item => item.id === "personA").naam, "Demo Alex");
  assert.strictEqual(demo.settings.personNaam_personA, "Demo Alex");
  assert.strictEqual(demo.settings.inlegPersonA, 60);
  assert.strictEqual(demo.correcties.bufferA.waarde, 150);
  assert.strictEqual(JSON.stringify(demo.entries), historicalBefore);
  assert.strictEqual(JSON.stringify(context.api.getState()), realBefore, "demo-beheer wijzigt de echte gegevens niet");
}

function testLegacyCreationDates() {
  const person = accounts.normalizePerson({...people[0], createdAt:0, updatedAt:1234});
  const legacyInvestment = accounts.normalizeInvestment({...investment, createdAt:0, updatedAt:1234});
  assert.strictEqual(person.createdAt, 0, "een legacy-persoonsrekening blijft zonder aanmaakgrens");
  assert.strictEqual(legacyInvestment.createdAt, 0, "een legacy-beleggingsrekening blijft zonder aanmaakgrens");
  assert.strictEqual(accounts.personValue(person, entries[1]), 200);
  assert.strictEqual(accounts.investmentValue(legacyInvestment, entries[1]), 300);
}

function testPatchRelease() {
  const context = makeContext(config());
  assert.strictEqual(context.api.groteVersie("v1.8.2"), "v1.8");
  assert.strictEqual(context.api.isGroteRelease("v1.8.2"), false, "een patch is geen grote release");
  assert.deepStrictEqual(Array.from(context.api.getReleases(), release => release.versie), ["v1.8.2"]);
  context.meerUpdates();
  assert.ok(!context.elements.get("app").innerHTML.includes("v1.8.2 uitgebracht"), "een patch verschijnt niet als grote update in de feed");
  const source = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.ok(source.includes('const APP_VERSION = "v1.8.2"'));
  assert.ok(source.includes('const BUILD = "b63"'));
}

testRowsAndAlignment();
testPersonManagement();
testDemoPersonManagement();
testLegacyCreationDates();
testPatchRelease();
console.log("v1.8.2-tests: OK");
