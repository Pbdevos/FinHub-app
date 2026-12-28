const assert = require("assert");
const fs = require("fs");
const path = require("path");
const accounts = require("../public/accounts.js");
const {entryTotal} = require("../mijlpalen.js");
const {makeContext} = require("./client-harness");
const {request, withServer} = require("./server-harness");

const root = path.resolve(__dirname, "..");
const defaultConfig = JSON.parse(fs.readFileSync(path.join(root, "config.default.json"), "utf8"));

function testMigration() {
  const fresh = accounts.migrateCollections({}, defaultConfig, {});
  assert.deepStrictEqual(fresh.state.investments, [], "nieuwe installaties krijgen geen BUX/ING");
  const legacyConfig = {
    people:defaultConfig.people,
    settings:{inlegBux:20, inlegIng:30},
    entries:[{jaar:2025, maand:1, bux:100, ing:200}],
  };
  const first = accounts.migrateCollections({}, defaultConfig, legacyConfig);
  assert.deepStrictEqual(first.state.investments.map(item => item.id), ["legacy_bux", "legacy_ing"]);
  assert.strictEqual(first.state.investments[0].inleg, 20);
  assert.strictEqual(first.state.investments[1].entryKey, "ing");
  const second = accounts.migrateCollections(first.state, defaultConfig, legacyConfig);
  assert.strictEqual(second.changed, false, "migratie is idempotent");
  const explicitEmpty = accounts.migrateCollections({}, defaultConfig, {...legacyConfig, schemaVersion:2, investments:[]});
  assert.deepStrictEqual(explicitEmpty.state.investments, [], "expliciet lege collectie wint van legacy-velden");
  const person = accounts.normalizePerson({key:"personA", naam:"Alex", entryKey:"bufferA", createdAt:0, updatedAt:1234});
  const investment = accounts.normalizeInvestment({id:"inv_legacy", entryKey:"inv_legacy", naam:"Legacy", createdAt:0, updatedAt:1234});
  assert.strictEqual(person.createdAt, 0, "een legacy-persoonsrekening blijft zonder aanmaakgrens");
  assert.strictEqual(investment.createdAt, 0, "een legacy-beleggingsrekening blijft zonder aanmaakgrens");
  assert.strictEqual(accounts.personValue(person, {bufferA:200}), 200);
  assert.strictEqual(accounts.investmentValue(investment, {inv_legacy:300}), 300);
}

async function testClientInvestments() {
  const config = {
    ...defaultConfig,
    people:[{key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA", avatarClass:"person-a"}],
    investments:[{id:"inv_meesman", key:"inv_meesman", entryKey:"inv_meesman", inlegKey:"inleg_inv_meesman", csvKey:"inv_meesman", naam:"Meesman", kleur:"#123456", inleg:25, createdAt:0, updatedAt:0}],
    settings:{...defaultConfig.settings, inlegPersonA:100, inleg_inv_meesman:25, bufferDoel:1000, pensioenJaar:2060},
    entries:[{id:"one", jaar:2025, maand:1, bufferA:100, spaar:200, inv_meesman:300, updatedAt:1}],
    kids:[], pots:[], demo:null,
  };
  const context = makeContext(config);
  assert.strictEqual(context.api.getInvestments().length, 1);
  assert.strictEqual(context.api.entryTotal(context.api.getState().entries[0]), 600);
  assert.strictEqual(context.api.csvHeader(), "jaar;maand;bufferA;spaar;inv_meesman");
  assert.ok(!context.elements.get("app").innerHTML.includes("BUX"));
  assert.ok(!context.elements.get("app").innerHTML.includes("ING (belegd)"));
  assert.ok(!context.elements.get("app").innerHTML.includes("#123456"), "een afwijkende oude rekeningkleur wordt niet meer getoond");
  assert.ok(context.elements.get("app").innerHTML.includes("+ Beleggingsrekening toevoegen"));
  context.api.toggleInvestmentForm();
  const investmentFormHtml = context.elements.get("app").innerHTML;
  assert.ok(investmentFormHtml.includes('aria-label="Beleggingsrekening toevoegen"'));
  assert.ok(!investmentFormHtml.includes('id="investment-kleur"'), "beleggingen hebben geen kleurkeuze");
  context.api.setInvestmentFormVeld("naam", "Indexfonds");
  context.api.setInvestmentFormVeld("inleg", "40");
  await context.api.addInvestment();
  assert.strictEqual(context.api.getInvestments().length, 2);
  const added = context.api.getInvestments().find(item => item.naam === "Indexfonds");
  assert.ok(added);
  assert.strictEqual(added.kleur, "#FA500F");
  assert.strictEqual(context.api.getState().settings[added.inlegKey], 40);
  assert.ok(context.elements.get("app").innerHTML.includes("Indexfonds"));

  context.api.openArchive("person", "personA");
  assert.strictEqual(context.api.archivePreview(), null, "het laatste profiel kan niet worden gearchiveerd");
  const inlegBeforePerson = context.api.totalInleg(context.api.getState().settings);
  context.api.togglePersonForm();
  const personFormHtml = context.elements.get("app").innerHTML;
  assert.ok(personFormHtml.includes('aria-label="Noodbuffer toevoegen"'));
  assert.ok(!personFormHtml.includes('id="person-kleur"'), "noodbuffers hebben geen kleurkeuze");
  assert.ok(!personFormHtml.includes('id="person-geboortejaar"'), "toevoegen vraagt geen geboortejaar");
  context.api.setPersonFormVeld("naam", "Sam");
  context.api.setPersonFormVeld("inleg", "50");
  await context.api.addPerson();
  assert.strictEqual(context.api.activePeople(context.api.getPeople()).length, 2);
  const addedPerson = context.api.getPeople().find(item => item.naam === "Sam");
  assert.ok(addedPerson);
  assert.strictEqual(addedPerson.kleur, "#2A9AF0");
  assert.strictEqual(context.api.getState().settings[addedPerson.inlegKey], 50);
  assert.strictEqual(context.api.getState().settings[`pensioenGeboortejaar_${addedPerson.key}`], null);
  assert.strictEqual(context.api.totalInleg(context.api.getState().settings) - inlegBeforePerson, 50);
  assert.ok(context.elements.get("app").innerHTML.includes("+ Noodbuffer toevoegen"));
  context.api.openArchive("person", addedPerson.id);
  assert.strictEqual(context.api.archivePreview().amount, 0, "een nieuwe noodbuffer heeft nog geen actueel saldo");
  assert.ok(context.elements.get("app").innerHTML.includes("Overgeboekt naar een bestaand potje"));
  assert.ok(context.elements.get("app").innerHTML.includes("Opgenomen of niet meer ondergebracht in een potje"));
  context.api.closeArchive();

  context.api.openArchive("investment", "inv_meesman");
  const preview = context.api.archivePreview();
  assert.strictEqual(preview.amount, 300, "de komende beleggingsinleg zit niet in het archiveerbedrag");
  assert.ok(context.elements.get("app").innerHTML.includes("De volgende inleg"));
  assert.ok(context.elements.get("app").innerHTML.includes("is hier niet bij inbegrepen en stopt"));
  const sourceRecord = context.api.getInvestments().find(item => item.id === "inv_meesman");
  const clientDestination = {type:"savings", id:"spaar", entryKey:"spaar", naam:"Gezamenlijk spaargeld"};
  const timestamp = Date.now() + 1000;
  const archivedRecord = accounts.archiveRecord(sourceRecord, {jaar:preview.jaar, maand:preview.maand, amount:preview.amount, destination:clientDestination, timestamp});
  const remoteEntry = accounts.applyArchiveToEntry({jaar:preview.jaar, maand:preview.maand, spaar:0, [sourceRecord.entryKey]:preview.amount}, sourceRecord, clientDestination, preview.amount);
  remoteEntry.updatedAt = timestamp;
  const remoteState = {...context.api.getState(), investments:context.api.getInvestments().map(item => item.id === sourceRecord.id ? archivedRecord : item), vooruit:remoteEntry};
  let archiveRequest;
  context.navigator.onLine = true;
  context.fetch = async (route, options) => {
    archiveRequest = {route, options};
    return {ok:true, json:async () => ({state:remoteState, archive:archivedRecord.archive})};
  };
  context.api.setArchiveChoice("transfer");
  context.api.setArchiveDestination("savings:spaar");
  await context.api.confirmArchive();
  assert.strictEqual(archiveRequest.route, "/api/investments/archive");
  const archiveBody = JSON.parse(archiveRequest.options.body);
  assert.strictEqual(archiveBody.expectedAmount, preview.amount);
  assert.deepStrictEqual(archiveBody.destination, {type:"savings", id:"spaar"});
  assert.strictEqual(context.api.getInvestments().find(item => item.id === sourceRecord.id).archive.destination.type, "savings");
  assert.ok(context.elements.get("app").innerHTML.includes("is overgeboekt naar Gezamenlijk spaargeld"));

  const source = accounts.normalizeInvestment({id:"inv_source", key:"inv_source", entryKey:"inv_source", inlegKey:"inleg_inv_source", csvKey:"inv_source", naam:"Bron", createdAt:0});
  const february = {jaar:2025, maand:2, inv_source:100, spaar:50};
  const march = {jaar:2025, maand:3, inv_source:100, spaar:50};
  const destination = {type:"savings", id:"spaar", entryKey:"spaar", naam:"Gezamenlijk spaargeld"};
  const archived = accounts.archiveRecord(source, {jaar:2025, maand:3, amount:100, destination, timestamp:1000});
  assert.strictEqual(accounts.investmentValue(source, february), 100);
  assert.strictEqual(accounts.investmentValue(archived, february), 100);
  assert.strictEqual(accounts.investmentValue(archived, march), 0);
  const transferred = accounts.applyArchiveToEntry(march, source, destination, 100);
  assert.strictEqual(transferred.inv_source, 0);
  assert.strictEqual(transferred.spaar, 150);
}

async function testServerArchive() {
  const config = {
    schemaVersion:1,
    familyLabel:"Testfamilie",
    people:[
      {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA"},
      {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegPersonB", csvKey:"bufferB"},
    ],
    settings:{inlegPersonA:100, inlegPersonB:50, inlegBux:20, inlegIng:30, bufferDoel:0, autoPilot:false, hypoAuto:false, pensioenJaar:2060},
    entries:[
      {id:"one", jaar:2025, maand:1, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, updatedAt:1},
      {id:"two", jaar:2025, maand:2, bufferA:200, bufferB:100, spaar:300, bux:400, ing:500, updatedAt:2},
    ],
    pots:[], kids:[], presentation:{},
  };
  const port = 18423;
  return withServer({prefix:"/tmp/finhub-accounts-test-", port, setup:dataDir => {
    fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify(config));
    fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify({entries:config.entries, settings:config.settings, settingsUpdatedAt:2, pots:[], kids:[], verwijderd:{}, releases:[]}));
  }}, async ({dataDir}) => {
    const initial = await request(port, "/api/state");
    assert.strictEqual(initial.status, 200);
    assert.ok(fs.existsSync(path.join(dataDir, "state.json.pre-dynamic-accounts.bak")), "migratie maakt een back-up");
    const transfer = await request(port, "/api/investments/archive", "POST", {id:"legacy_bux", jaar:2025, maand:3, expectedAmount:400, destination:{type:"savings", id:"spaar"}});
    assert.strictEqual(transfer.status, 200, transfer.body);
    let state = JSON.parse(transfer.body).state;
    assert.strictEqual(state.vooruit.bux, 0);
    assert.strictEqual(state.vooruit.spaar, 850);
    assert.strictEqual(state.vooruit.ing, 530);
    assert.strictEqual(state.investments.find(item => item.id === "legacy_bux").archive.amount, 400);
    assert.strictEqual(state.investments.find(item => item.id === "legacy_bux").archive.destination.type, "savings");
    let family = {people:state.people, investments:state.investments, kids:[], pots:[]};
    assert.strictEqual(entryTotal(state.vooruit, family), 1680, "alleen het actuele saldo wordt overgeboekt");
    assert.ok(fs.existsSync(path.join(dataDir, "state.json.pre-archive-" + state.investmentsUpdatedAt + ".bak")));

    const conflict = await request(port, "/api/investments/archive", "POST", {id:"legacy_ing", jaar:2025, maand:3, expectedAmount:1, destination:{type:"withdrawn"}});
    assert.strictEqual(conflict.status, 409);
    const withdrawn = await request(port, "/api/investments/archive", "POST", {id:"legacy_ing", jaar:2025, maand:3, expectedAmount:500, destination:{type:"withdrawn"}});
    assert.strictEqual(withdrawn.status, 200, withdrawn.body);
    state = JSON.parse(withdrawn.body).state;
    assert.strictEqual(state.vooruit.ing, 0);
    assert.strictEqual(state.vooruit.spaar, 850);
    family = {people:state.people, investments:state.investments, kids:[], pots:[]};
    assert.strictEqual(entryTotal(state.vooruit, family), 1150, "opnemen verlaagt het totaal met het actuele saldo");

    const added = await request(port, "/api/investments", "POST", {id:"investment_meesman", naam:"Meesman", inleg:25, kleur:"#FA500F"});
    assert.strictEqual(added.status, 201, added.body);
    const addedBody = JSON.parse(added.body);
    assert.strictEqual(addedBody.investment.naam, "Meesman");
    assert.strictEqual(addedBody.state.settings[addedBody.investment.inlegKey], 25);

    const personTransfer = await request(port, "/api/people/archive", "POST", {id:"personB", jaar:2025, maand:3, expectedAmount:100, destination:{type:"person", id:"personA"}});
    assert.strictEqual(personTransfer.status, 200, personTransfer.body);
    state = JSON.parse(personTransfer.body).state;
    assert.strictEqual(state.vooruit.bufferA, 300);
    assert.strictEqual(state.vooruit.bufferB, 0);
    assert.strictEqual(state.vooruit.spaar, 800, "de volgende bufferinleg wordt niet meer naar spaargeld doorberekend");
    family = {people:state.people, investments:state.investments, kids:[], pots:[]};
    assert.strictEqual(entryTotal(state.vooruit, family), 1100, "overboeken tussen bufferrekeningen behoudt het actuele totaal");
    const lastPerson = await request(port, "/api/people/archive", "POST", {id:"personA", jaar:2025, maand:3, expectedAmount:300, destination:{type:"withdrawn"}});
    assert.strictEqual(lastPerson.status, 400, "het laatste profiel blijft beschermd");

    const newPerson = await request(port, "/api/people", "POST", {id:"person_new", naam:"Nieuw", inleg:75, createdAt:1});
    assert.strictEqual(newPerson.status, 201, newPerson.body);
    const newPersonBody = JSON.parse(newPerson.body);
    assert.strictEqual(newPersonBody.state.settings[newPersonBody.person.inlegKey], 75);
    const secondPersonTransfer = await request(port, "/api/people/archive", "POST", {id:"personA", jaar:2025, maand:3, expectedAmount:300, destination:{type:"person", id:"person_new"}});
    assert.strictEqual(secondPersonTransfer.status, 200, secondPersonTransfer.body);
    state = JSON.parse(secondPersonTransfer.body).state;
    assert.strictEqual(state.vooruit.bufferA, 0);
    assert.strictEqual(state.vooruit[newPersonBody.person.entryKey], 300);
    assert.strictEqual(state.vooruit.spaar, 700, "ook de volgende inleg van de tweede noodbuffer stopt");
    family = {people:state.people, investments:state.investments, kids:[], pots:[]};
    assert.strictEqual(entryTotal(state.vooruit, family), 1000);
    const lastNewPerson = await request(port, "/api/people/archive", "POST", {id:"person_new", jaar:2025, maand:3, expectedAmount:300, destination:{type:"withdrawn"}});
    assert.strictEqual(lastNewPerson.status, 400);
  });
}

function testRepairCreatedAt() {
  const nu = Date.now();
  const kid = (extra = {}) => ({id:"kid_repair1", key:"repair1", entryKey:"repair1", naam:"Noor", createdAt:nu, updatedAt:nu, ...extra});
  const oud = [{id:"oud", jaar:2020, maand:1, repair1:25, updatedAt:1}];
  const nieuwer = [...oud, {id:"nieuwer", jaar:2099, maand:1, repair1:30, updatedAt:2}];

  const bug = accounts.repairCreatedAt([kid()], oud);
  assert.strictEqual(bug.changed, true);
  assert.strictEqual(bug.records[0].createdAt, 0, "een door sync overschreven aanmaakdatum wordt hersteld naar de legacy-markering");
  assert.strictEqual(bug.records[0].updatedAt, nu, "de wijzigingstijd blijft behouden");

  const bewusst = accounts.repairCreatedAt([kid()], nieuwer);
  assert.strictEqual(bewusst.changed, false, "een aanmaakgrens midden in de historie wordt niet gerepareerd");
  assert.strictEqual(bewusst.records[0].createdAt, nu);

  const gewijzigd = accounts.repairCreatedAt([kid({updatedAt:nu + 1000})], oud);
  assert.strictEqual(gewijzigd.changed, false, "een potje met een afwijkende wijzigingstijd is geen sync-slachtoffer");

  const metHistorie = accounts.repairCreatedAt([kid({historieVoorAanmaak:true})], oud);
  assert.strictEqual(metHistorie.changed, false, "de expliciete historie-optie wordt gerespecteerd");

  const legacy = accounts.repairCreatedAt([kid({createdAt:0, updatedAt:nu})], oud);
  assert.strictEqual(legacy.changed, false, "een legacy-potje zonder aanmaakdatum blijft ongemoeid");

  const zonderHistorie = accounts.repairCreatedAt([kid()], []);
  assert.strictEqual(zonderHistorie.changed, false, "een nieuw potje zonder oudere waarden wordt niet gerepareerd");

  const nulWaarden = accounts.repairCreatedAt([kid()], [{id:"nul", jaar:2020, maand:1, repair1:0, updatedAt:1}]);
  assert.strictEqual(nulWaarden.changed, false, "alleen €0-waarden vóór de aanmaakmaand zijn geen historie");
}

testMigration();
testRepairCreatedAt();
testClientInvestments().then(testServerArchive).then(() => console.log("Account-tests: OK")).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
