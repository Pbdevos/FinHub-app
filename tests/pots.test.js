const assert = require("assert");
const fs = require("fs");
const path = require("path");
const {makeContext} = require("./client-harness");
const {request, withServer} = require("./server-harness");
const {FIXED_POT_COLORS, validateNewPot, validateNewKid, normalizePot, normalizeKid} = require("../pots.js");
const {entryTotal: serverEntryTotal} = require("../mijlpalen.js");

const root = path.resolve(__dirname, "..");
const id = "testpot1";
const key = `pot_${id}`;
const inlegKey = `inleg_${key}`;
const doelKey = `doel_${key}`;
const customPot = {
  id, key, entryKey:key, inlegKey, doelKey, csvKey:key,
  naam:"Vakantie <b>", kleur:"#8B5CF6", doel:150, inleg:100, createdAt:1, updatedAt:1,
};
const settings = {
  rendement:5, inlegA:100, inlegB:50, inlegBux:20, inlegIng:30,
  bufferDoel:1000, pensioenJaar:2060, autoPilot:false, autoDag:6,
  opnameSim:false, opnameSpaarKeren:0, opnameSpaarBedrag:0, opnameBufferKeren:0, opnameBufferBedrag:0,
  stortingSim:false, stortingSpaarKeren:0, stortingSpaarBedrag:0,
  kindDoel:0, kindRente:0, hypoOrigineel:1000, hypoRest:500, hypoMaandlast:50,
  hypoWoz:2000, hypoWozPeildatum:"2025-01-01", hypoRente:3, hypoStartJaar:2020,
  hypoAuto:false, hypoMijlpaal:0, vastlegUur:17,
  [doelKey]:150, [inlegKey]:100,
};
const entries = [
  {id:"one", jaar:2025, maand:1, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, [key]:50, updatedAt:1},
  {id:"two", jaar:2025, maand:2, bufferA:200, bufferB:100, spaar:300, bux:400, ing:500, [key]:100, updatedAt:2},
];
const config = {
  familyLabel:"Testfamilie",
  people:[
    {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegA", csvKey:"bufferA", avatarClass:"person-a"},
    {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegB", csvKey:"bufferB", avatarClass:"person-b"},
  ],
  kids:[], pots:[customPot], settings, presentation:{milestoneAmounts:[], historyChartStep:100}, entries, demo:null,
};

function testValidation() {
  const pot = validateNewPot({id:"optional1", naam:"Opties", doel:0, inleg:10, doelActief:false, einddatumActief:true, eindJaar:2030, eindMaand:2, rente:1.25}, []);
  assert.strictEqual(pot.doelActief, false);
  assert.strictEqual(pot.einddatumActief, true);
  assert.strictEqual(pot.eindJaar, 2030);
  assert.strictEqual(pot.eindMaand, 2);
  assert.strictEqual(pot.rente, 1.25);
  assert.strictEqual(pot.liquide, true, "spaarpot is standaard liquide");
  assert.strictEqual(pot.historieVoorAanmaak, false, "nieuwe potten starten standaard in de aanmaakmaand");
  const potMetHistorie = validateNewPot({id:"historyopt", naam:"Historie", doel:100, inleg:10, historieVoorAanmaak:true}, []);
  assert.strictEqual(potMetHistorie.historieVoorAanmaak, true, "oudere historie kan expliciet worden toegevoegd");
  const potMetMaanden = validateNewPot({id:"historymonths", naam:"Historie maanden", doel:100, inleg:10, historieVoorAanmaak:true, historieMaanden:6}, []);
  assert.strictEqual(potMetMaanden.historieMaanden, 6, "de maandenlimiet wordt bewaard");
  const potMetOngeldigeMaanden = validateNewPot({id:"historyinvalid", naam:"Ongeldige maanden", doel:100, inleg:10, historieMaanden:121}, []);
  assert.strictEqual(potMetOngeldigeMaanden.historieMaanden, null, "de maandenlimiet is maximaal 120");
  const kid = validateNewKid({id:"kidoptie1", naam:"Kind", doel:1000, inleg:10, doelActief:true, einddatumActief:true, eindJaar:2040, eindMaand:3, rente:2}, []);
  assert.strictEqual(kid.eindJaar, 2040);
  assert.strictEqual(kid.eindMaand, 3);
  assert.strictEqual(kid.rente, 2);
  assert.strictEqual(kid.liquide, false, "kinderpot is standaard niet liquide");
  const kidMetMaanden = validateNewKid({id:"kidmonths", naam:"Kind maanden", doel:100, inleg:10, historieMaanden:3}, []);
  assert.strictEqual(kidMetMaanden.historieMaanden, 3, "ook kinderpotjes bewaren de maandenlimiet");
  const liquideKid = validateNewKid({id:"kidliq1", naam:"KindLiquide", doel:1000, inleg:10, liquide:true}, []);
  assert.strictEqual(liquideKid.liquide, true, "kinderpot kan op liquide gezet worden");
  const nietLiquidePot = validateNewPot({id:"potliq1", naam:"PotNietLiquide", doel:0, inleg:10, doelActief:false, liquide:false}, []);
  assert.strictEqual(nietLiquidePot.liquide, false, "spaarpot kan op niet-liquide gezet worden");
  assert.throws(() => validateNewPot({id:"badgoal2", naam:"Fout", doel:0, inleg:10, doelActief:true}, []), /positief/);
  assert.throws(() => validateNewKid({id:"baddate2", naam:"Fout", doel:1000, inleg:10, einddatumActief:true, eindJaar:2030, eindMaand:13}, []), /eindmaand/);
  const legacyPot = normalizePot({...customPot, createdAt:0, updatedAt:1234});
  assert.strictEqual(legacyPot.createdAt, 0, "normalisatie behoudt de expliciete legacy-markering createdAt: 0");
  const legacyKid = normalizeKid({key:"legacykid1", naam:"Legacy kind", createdAt:0, updatedAt:1234});
  assert.strictEqual(legacyKid.createdAt, 0, "ook kinderpotjes behouden createdAt: 0 bij normalisatie");
}

async function testClient() {
  const context = makeContext(config);
  assert.strictEqual(context.api.getPots().length, 1);
  assert.strictEqual(context.api.customPotTotal(entries[1]), 100);
  assert.strictEqual(context.api.entryTotal(entries[1]), 1600);
  assert.strictEqual(context.api.totalInleg(settings), 300);
  assert.strictEqual(context.api.getPots()[0].liquide, true, "bestaande pot is standaard liquide");
  assert.strictEqual(context.api.liquideSavingsTotal(entries[1]), 100, "liquide pot telt mee");
  assert.strictEqual(context.api.nietLiquideSavingsTotal(entries[1]), 0, "liquide pot telt niet als niet-liquide");
  assert.strictEqual(context.api.nietLiquideKidsTotal(entries[1]), 0, "geen kinderpotjes in deze config");
  const nietLiquideContext = makeContext({...config, pots:[{...customPot, liquide:false}]});
  assert.strictEqual(nietLiquideContext.api.liquideSavingsTotal(entries[1]), 0, "niet-liquide pot telt niet mee");
  assert.strictEqual(nietLiquideContext.api.nietLiquideSavingsTotal(entries[1]), 100, "niet-liquide pot telt wel bij niet-liquide tegoeden");
  assert.strictEqual(nietLiquideContext.api.customPotTotal(entries[1]), 100, "customPotTotal telt nog steeds alle potten");
  const totalCards = [...nietLiquideContext.elements.get("app").innerHTML.matchAll(/<div class="muted">Totaal vermogen inclusief overwaarde<\/div><div class="big"[^>]*>([^<]+)/g)];
  const expectedTotal = new Intl.NumberFormat("nl-NL", {style:"currency", currency:"EUR", maximumFractionDigits:0}).format(3100);
  assert.strictEqual(totalCards[totalCards.length-1][1], expectedTotal, "niet-liquide pot blijft ook in totaal vermogen meetellen");
  const excludingCard = nietLiquideContext.elements.get("app").innerHTML.match(/<div class="muted">Totaal vermogen exclusief overwaarde<\/div><div class="big">([^<]+)/);
  const expectedExcluding = new Intl.NumberFormat("nl-NL", {style:"currency", currency:"EUR", maximumFractionDigits:0}).format(1600);
  assert.strictEqual(excludingCard[1], expectedExcluding, "het blok exclusief overwaarde bevat alleen financiële tegoeden");
  const expectedOverwaarde = new Intl.NumberFormat("nl-NL", {style:"currency", currency:"EUR", maximumFractionDigits:0}).format(1500);
  assert.ok(nietLiquideContext.elements.get("app").innerHTML.includes(`Overwaarde: ${expectedOverwaarde}`), "de overwaarde staat ook als bedrag in het inclusieve blok");
  const vastePot = {...customPot, id:"testpot2", key:"pot_testpot2", entryKey:"pot_testpot2", inlegKey:"inleg_pot_testpot2", doelKey:"doel_pot_testpot2", csvKey:"pot_testpot2", naam:"Vaste pot", liquide:false};
  const mixedEntries = entries.map(entry => ({...entry, pot_testpot2:200}));
  const mixedContext = makeContext({...config, pots:[customPot, vastePot], entries:mixedEntries});
  const mixedEntry = mixedContext.api.getState().entries[1];
  assert.strictEqual(mixedContext.api.liquideSavingsTotal(mixedEntry), 100, "alleen het liquide potje telt in liquide spaargeld");
  assert.strictEqual(mixedContext.api.nietLiquideSavingsTotal(mixedEntry), 200, "alleen het niet-liquide potje telt in niet-liquide spaargeld");
  const mixedHtml = mixedContext.elements.get("app").innerHTML;
  const liquidCard = mixedHtml.match(/<div class="muted">Liquide<\/div>[\s\S]*?<div class="big">([^<]+)/);
  const expectedLiquid = new Intl.NumberFormat("nl-NL", {style:"currency", currency:"EUR", maximumFractionDigits:0}).format(700);
  assert.strictEqual(liquidCard[1], expectedLiquid, "het getoonde liquide bedrag bevat het liquide potje en niet het vaste potje");
  assert.ok(!mixedHtml.includes("noodbuffer + spaargeld + 1 spaarpotje"), "de liquiditeitsuitleg is verwijderd");
  const liquidPot = mixedContext.api.getPots().find(pot => pot.id === "testpot1");
  const fixedPot = mixedContext.api.getPots().find(pot => pot.id === "testpot2");
  assert.ok(mixedHtml.includes('aria-label="Liquide"') && mixedHtml.includes('aria-label="Niet liquide"'), "druppel- en slot-icoon zichtbaar op de kaarten");
  assert.ok(/<b class="flexrow savings-title"[^>]*><span class="dot"[^>]*><\/span><span class="slot-icoon"/.test(mixedHtml), "icoon staat vóór de potnaam");
  assert.ok(!mixedHtml.includes("🔓") && !mixedHtml.includes("🔒"), "geen emoji-sloten meer");
  assert.ok(/<h3><span class="dot" style="background:#FA500F"><\/span><span class="slot-icoon"/.test(mixedHtml), "ook de vaste potten tonen een liquiditeit-icoon en behouden hun vaste kleur");
  mixedContext.setPotjesCompact(true);
  const compactSlotsHtml = mixedContext.elements.get("app").innerHTML;
  assert.ok(compactSlotsHtml.includes('aria-label="Liquide"') && compactSlotsHtml.includes('aria-label="Niet liquide"'), "iconen ook op het compactste niveau zichtbaar");
  mixedContext.setPotjesCompact(false);
  mixedContext.toonBeheer("custom", liquidPot.id);
  let toggleHtml = mixedContext.elements.get("app").innerHTML;
  assert.ok(toggleHtml.includes(`onclick="setBeheerVeld('liquide',false)" aria-label="Meetellen als liquide geld aan/uit" aria-pressed="true"`), "liquide pot staat aan in de pop-up");
  mixedContext.setBeheerVeld("liquide", false);
  mixedContext.pasBeheerToe();
  assert.strictEqual(mixedContext.api.getPots().find(pot => pot.id === liquidPot.id).liquide, false, "toepassen wijzigt de pot definitief");
  mixedContext.toonBeheer("custom", fixedPot.id);
  toggleHtml = mixedContext.elements.get("app").innerHTML;
  assert.ok(toggleHtml.includes(`onclick="setBeheerVeld('liquide',true)" aria-label="Meetellen als liquide geld aan/uit" aria-pressed="false"`), "niet-liquide pot staat uit in de pop-up");
  mixedContext.setBeheerVeld("naam", "Tijdelijke naam");
  mixedContext.sluitBeheer();
  assert.strictEqual(mixedContext.api.getPots().find(pot => pot.id === fixedPot.id).naam, "Vaste pot", "annuleren wijzigt niets");
  const next = context.api.expectedNext(entries[1], settings, 2025, 3);
  assert.strictEqual(next[key], 150, "inleg stopt op het spaardoel");
  assert.strictEqual(context.api.expectedNext(next, settings, 2025, 4)[key], 150);
  assert.strictEqual(context.api.expectedNext({...entries[1], [key]:200}, settings, 2025, 3)[key], 200, "bestaand saldo boven het doel blijft behouden");
  const projection = context.api.potVooruit(entries[1], settings);
  const forecastKey = context.api.potForecastKey(customPot);
  assert.strictEqual(projection[0][forecastKey], 100, "de werkelijke startwaarde blijft zichtbaar");
  assert.strictEqual(projection[1][forecastKey], 0, "het volle potje wordt in de doelmaand opgenomen");
  assert.strictEqual(projection[2][forecastKey], 0, "na opname volgt geen nieuwe inleg");
  assert.strictEqual(projection[3][forecastKey], 0, "het potje blijft ook daarna leeg");
  assert.strictEqual(projection[1].potsFc, 0);
  const gradualProjection = context.api.potVooruit(entries[1], {...settings, [inlegKey]:25});
  assert.strictEqual(gradualProjection[1][forecastKey], 125, "voor de doelmaand loopt de prognose nog op");
  assert.strictEqual(gradualProjection[2][forecastKey], 0, "ook een later bereikt doel wordt direct opgenomen");
  assert.strictEqual(gradualProjection[3][forecastKey], 0);
  const fullProjection = context.api.potVooruit({...entries[1], [key]:200}, settings);
  assert.strictEqual(fullProjection[0][forecastKey], 200);
  assert.strictEqual(fullProjection[1][forecastKey], 0, "een bij de start vol potje wordt in de eerste prognose maand opgenomen");
  assert.strictEqual(fullProjection[2][forecastKey], 0);
  const noGoalProjection = context.api.potVooruit(entries[1], {...settings, [doelKey]:0});
  assert.strictEqual(noGoalProjection[1][forecastKey], 200, "zonder geld-doel blijft de inleg doorlopen");
  assert.strictEqual(noGoalProjection[2][forecastKey], 300);
  const datedNoGoalContext = makeContext({...config, pots:[{...customPot, doelActief:false, einddatumActief:true, eindJaar:2025, eindMaand:4, rente:0}]});
  const datedNoGoalProjection = datedNoGoalContext.api.potVooruit(entries[1], datedNoGoalContext.api.getState().settings);
  assert.strictEqual(datedNoGoalProjection[1][forecastKey], 200, "voor de einddatum loopt een pot zonder doel nog op");
  assert.strictEqual(datedNoGoalProjection[2][forecastKey], 0, "op de einddatum wordt een pot zonder doel opgenomen");
  assert.strictEqual(datedNoGoalProjection[3][forecastKey], 0, "na de einddatum blijft de pot leeg");
  assert.strictEqual(datedNoGoalProjection[2].potsFc, 0);
  const datedGoalContext = makeContext({...config,
    pots:[{...customPot, doel:1000, inleg:25, einddatumActief:true, eindJaar:2025, eindMaand:4, rente:0}],
    settings:{...settings, [doelKey]:1000, [inlegKey]:25},
  });
  const datedGoalProjection = datedGoalContext.api.potVooruit(entries[1], datedGoalContext.api.getState().settings);
  assert.strictEqual(datedGoalProjection[1][forecastKey], 125, "voor de einddatum loopt een pot met doel nog op");
  assert.strictEqual(datedGoalProjection[2][forecastKey], 0, "op de einddatum wordt ook een pot met een niet gehaald doel opgenomen");
  assert.strictEqual(datedGoalProjection[3][forecastKey], 0, "na opname op de einddatum volgt geen nieuwe inleg");
  assert.strictEqual(datedGoalProjection[4][forecastKey], 0, "het potje blijft ook later leeg");
  assert.strictEqual(datedGoalProjection[2].potsFc, 0);
  const csv = context.api.toCsv(entries);
  assert.ok(csv.startsWith(`jaar;maand;bufferA;bufferB;spaar;bux;ing;${key}`));
  const parsed = context.api.parseCsv(csv);
  assert.strictEqual(parsed[1][key], 100);
  const oldCsv = "jaar;maand;bufferA;bufferB;spaar;bux;ing\n2025;2;200;100;300;400;500";
  const oldParsed = context.api.parseCsv(oldCsv);
  assert.strictEqual(oldParsed[0].bufferA, 200);
  assert.strictEqual(oldParsed[0].bufferB, 100);
  assert.strictEqual(oldParsed[0][key], 0);
  const overview = context.elements.get("app").innerHTML;
  assert.ok(overview.includes("Vakantie &lt;b&gt;"));
  assert.ok(!overview.includes("Vakantie <b>"));
  assert.ok(overview.includes("+ voeg spaarpotje toe"));
  assert.ok(!overview.includes("+ voeg kinderpotje toe"));
  const formContext = makeContext(config);
  formContext.togglePotForm();
  const formPopupHtml = formContext.elements.get("app").innerHTML;
  assert.ok(formPopupHtml.includes('class="welcome-card pot-form-popup"'), "nieuw potje opent in een blur-popup");
  assert.ok(formPopupHtml.includes('role="dialog"') && formPopupHtml.includes('aria-label="Nieuwe spaarpot"'));
  assert.ok(formPopupHtml.includes("Annuleren"), "de popup kan zonder toevoegen worden gesloten");
  assert.ok(formPopupHtml.includes('id="nieuw-pot-type"'));
  assert.ok(formPopupHtml.includes("Vast geld-einddoel"));
  assert.ok(formPopupHtml.includes("Einddatum"));
  assert.ok(formPopupHtml.includes("Jaarrente (%) — per potje"));
  assert.ok(formPopupHtml.includes('id="nieuw-pot-rente" type="number" min="0" step="0.01"'), "nieuwe potjes accepteren rente op hundredsten");
  formContext.setPotFormOptie("doelActief", false);
  assert.ok(!formContext.elements.get("app").innerHTML.includes('id="nieuw-pot-doel"'));
  formContext.setPotFormOptie("einddatumActief", true);
  assert.ok(formContext.elements.get("app").innerHTML.includes('id="nieuw-pot-einddatum"'));
  formContext.setPotFormOptie("doelActief", true);
  assert.ok(formContext.elements.get("app").innerHTML.includes('id="nieuw-pot-doel"'));
  assert.ok(formContext.elements.get("app").innerHTML.includes('id="nieuw-pot-einddatum"'));
  await formContext.voegPotToe();
  assert.ok(formContext.elements.get("app").innerHTML.includes("Vul een naam"), "een validatiefout blijft zichtbaar in de popup");
  assert.ok(formContext.elements.get("app").innerHTML.includes("pot-form-popup"), "een ongeldig formulier blijft open");
  formContext.togglePotForm("custom");
  assert.ok(!formContext.elements.get("app").innerHTML.includes("pot-form-popup"), "annuleren sluit de popup");
  assert.strictEqual(formContext.api.getPots().length, config.pots.length, "annuleren voegt geen potje toe");
  formContext.togglePotForm("custom");
  formContext.setTab("projectie");
  assert.ok(!formContext.elements.get("app").innerHTML.includes("pot-form-popup"), "een tabwissel sluit de popup");

  const rentedContext = makeContext({...config, pots:[{...customPot, doelActief:false, einddatumActief:true, eindJaar:2025, eindMaand:4, rente:12}]});
  const rentedPot = rentedContext.api.getPots()[0];
  const rentedSettings = rentedContext.api.getState().settings;
  assert.strictEqual(rentedContext.api.potDoel(rentedSettings, rentedPot), 0);
  const rentedNext = rentedContext.api.nextSavingsAmount(100, rentedPot, rentedSettings, rentedContext.api.monthIndex(2025, 3), true);
  assert.strictEqual(rentedNext, 201);
  assert.strictEqual(rentedContext.api.nextSavingsAmount(rentedNext, rentedPot, rentedSettings, rentedContext.api.monthIndex(2025, 5), true), rentedNext);
  context.setTab("inleg");
  assert.ok(context.elements.get("app").innerHTML.includes("Vakantie &lt;b&gt;"));
  assert.ok(context.elements.get("app").innerHTML.includes("background:#8B5CF6"));
  context.setTab("projectie");
  const projectionHtml = context.elements.get("app").innerHTML;
  assert.ok(projectionHtml.includes("Vakantie &lt;b&gt;"));
  const projectionSvg = projectionHtml.match(/<svg[^>]*data-chart="proj"[\s\S]*?<\/svg>/)?.[0] || "";
  assert.strictEqual((projectionSvg.match(/fill-opacity="0.25"/g) || []).length, 5, "de projectie stapelt alle vermogenscomponenten zoals de historie");
  const freeColor = context.api.kiesVrijePotKleur(context.api.getPots());
  assert.ok(![...FIXED_POT_COLORS, customPot.kleur].map(value => value.toLowerCase()).includes(freeColor.toLowerCase()));

  const otherId = "otherpot1";
  const otherKey = `pot_${otherId}`;
  const otherPot = {...customPot, id:otherId, key:otherKey, entryKey:otherKey, csvKey:otherKey,
    inlegKey:`inleg_${otherKey}`, doelKey:`doel_${otherKey}`, naam:"Auto", kleur:"#F59E0B", doel:500, inleg:25, updatedAt:2};
  const local = {entries:[], settings:{...settings, settingsUpdatedAt:1}, settingsUpdatedAt:5, pots:[customPot], potsUpdatedAt:1, verwijderd:{}};
  const remote = {entries:[], settings:{[otherPot.doelKey]:500, [otherPot.inlegKey]:25}, settingsUpdatedAt:6, pots:[otherPot], potsUpdatedAt:2, verwijderd:{}};
  const merged = context.api.mergeStates(local, remote);
  assert.strictEqual(JSON.stringify(merged.pots.map(pot => pot.id).sort()), JSON.stringify([id, otherId].sort()));
  assert.strictEqual(merged.settings[doelKey], 150);
  assert.strictEqual(merged.settings[inlegKey], 100);
  assert.strictEqual(merged.settings[otherPot.doelKey], 500);
  assert.strictEqual(merged.settings[otherPot.inlegKey], 25);

  const offlineConfig = {...config, pots:[], settings:Object.fromEntries(Object.entries(settings).filter(([name]) => name !== doelKey && name !== inlegKey)), entries};
  const offline = makeContext(offlineConfig);
  offline.navigator.onLine = false;
  offline.togglePotForm();
  offline.setPotFormVeld("naam", "Offline <i>pot</i>");
  offline.setPotFormVeld("doel", "800");
  offline.setPotFormVeld("inleg", "40");
  await offline.voegPotToe();
  const offlineState = offline.api.getState();
  assert.strictEqual(offlineState.pots.length, 1);
  const offlinePot = offlineState.pots[0];
  assert.strictEqual(offlinePot.naam, "Offline <i>pot</i>");
  assert.strictEqual(offlinePot.doel, 800);
  assert.strictEqual(offlinePot.inleg, 40);
  assert.strictEqual(offlineState.settings[offlinePot.doelKey], 800);
  assert.strictEqual(offlineState.settings[offlinePot.inlegKey], 40);
  assert.strictEqual(JSON.parse(offline.storage.get("financiele-hub-v7")).pots.length, 1);
  assert.strictEqual(offline.api.getState().vooruit[offlinePot.entryKey], 40, "komende inleg bevat de nieuwe pot direct");
  assert.ok(offline.elements.get("app").innerHTML.includes("Offline &lt;i&gt;pot&lt;/i&gt;"));
  const retried = offline.api.mergeStates(offlineState, {entries:[], settings:offlineState.settings, settingsUpdatedAt:offlineState.settingsUpdatedAt, pots:[offlinePot], potsUpdatedAt:offlineState.potsUpdatedAt});
  assert.strictEqual(retried.pots.length, 1, "retry maakt geen dubbel potje");

  const online = makeContext(offlineConfig);
  online.navigator.onLine = true;
  let creationCalls = 0, creationBody = null;
  online.fetch = async (route, options = {}) => {
    if (route !== "/api/pots") return {ok:false, json:async () => ({})};
    creationCalls++;
    const body = JSON.parse(options.body);
    creationBody = body;
    const pot = online.api.normPot({...body, createdAt:Date.now(), updatedAt:Date.now()});
    return {ok:true, json:async () => ({state:{
      entries:[], settings:{[pot.doelKey]:body.doel, [pot.inlegKey]:body.inleg}, settingsUpdatedAt:pot.updatedAt,
      pots:[pot], potsUpdatedAt:pot.updatedAt,
    }})};
  };
  online.togglePotForm();
  online.setPotFormVeld("naam", "Online pot");
  online.setPotFormVeld("doel", "600");
  online.setPotFormVeld("inleg", "30");
  await online.voegPotToe();
  assert.strictEqual(creationCalls, 1);
  assert.ok(creationBody.createdAt > 0 && creationBody.updatedAt > 0, "online aanmaken stuurt de aanmaaktimestamps mee");
  assert.strictEqual(creationBody.historieVoorAanmaak, false);
  assert.strictEqual(online.api.getState().pots.length, 1);
  assert.strictEqual(online.api.getState().pots[0].naam, "Online pot");
  assert.strictEqual(online.api.getState().settings[online.api.getState().pots[0].inlegKey], 30);
}

async function testServer() {
  const port = 18423;
  return withServer({prefix:"/tmp/finhub-pots-server-test-", port, setup:dataDir => {
    fs.copyFileSync(path.join(root, "config.default.json"), path.join(dataDir, "config.json"));
  }}, async () => {
    let response = await request(port, "/api/pots", "POST", {naam:"", doel:100, inleg:10});
    assert.strictEqual(response.status, 400);
    response = await request(port, "/api/pots", "POST", {id:"serverpot1", naam:"Server <b>pot</b>", doel:1200, inleg:100, automatisch:true});
    assert.strictEqual(response.status, 201, response.body);
    const first = JSON.parse(response.body);
    assert.strictEqual(first.pot.id, "serverpot1");
    assert.strictEqual(first.pot.entryKey, "pot_serverpot1");
    assert.ok(first.pot.createdAt > 0 && first.pot.updatedAt > 0, "de server zet timestamps bij nieuwe potten");
    assert.strictEqual(first.pot.historieVoorAanmaak, false);
    assert.strictEqual(first.state.settings[first.pot.doelKey], 1200);
    assert.strictEqual(first.state.settings[first.pot.inlegKey], 100);
    assert.ok(!FIXED_POT_COLORS.includes(first.pot.kleur));
    response = await request(port, "/api/pots", "POST", {id:"serverpot2", naam:"Tweede pot", doel:800, inleg:20, automatisch:true});
    assert.strictEqual(response.status, 201, response.body);
    const second = JSON.parse(response.body);
    assert.notStrictEqual(second.pot.kleur.toLowerCase(), first.pot.kleur.toLowerCase(), "automatische kleuren zijn uniek");
    response = await request(port, "/api/pots", "POST", {id:"serverpot3", naam:"Handmatige kleur", doel:500, inleg:10, kleur:"#123ABC"});
    assert.strictEqual(response.status, 201, response.body);
    assert.strictEqual(JSON.parse(response.body).pot.kleur, "#123ABC");
    response = await request(port, "/api/pots", "POST", {id:"serverpot3", naam:"Retry mag niet dupliceren", doel:500, inleg:10, kleur:"#123ABC"});
    assert.strictEqual(response.status, 200);
    assert.strictEqual(JSON.parse(response.body).state.pots.length, 3);
    response = await request(port, "/api/pots", "POST", {id:"badcolor1", naam:"Foute kleur", doel:500, inleg:10, kleur:"red"});
    assert.strictEqual(response.status, 400);
    response = await request(port, "/api/pots", "POST", {id:"badgoal1", naam:"Fout doel", doel:0, inleg:10});
    assert.strictEqual(response.status, 400);
    response = await request(port, "/api/state");
    assert.strictEqual(JSON.parse(response.body).pots.length, 3);
    response = await request(port, "/runtime-config.js");
    assert.ok(response.body.includes("serverpot1"));
    assert.ok(!response.body.includes("Server <b>pot</b>"));
    const offlinePot = {...customPot, id:"offlinepot1", key:"pot_offlinepot1", entryKey:"pot_offlinepot1", csvKey:"pot_offlinepot1", inlegKey:"inleg_pot_offlinepot1", doelKey:"doel_pot_offlinepot1", naam:"Offline sync", updatedAt:99};
    response = await request(port, "/api/state", "POST", {entries:[], settings:{[offlinePot.doelKey]:150, [offlinePot.inlegKey]:100}, settingsUpdatedAt:100, pots:[offlinePot], potsUpdatedAt:99, verwijderd:[]});
    assert.strictEqual(response.status, 200, response.body);
    assert.ok(JSON.parse(response.body).pots.some(pot => pot.id === "offlinepot1"));
    const legacyKid = {id:"kid_legacy1", key:"legacy1", entryKey:"legacy1", inlegKey:"inleg_legacy1", doelKey:"doel_legacy1", csvKey:"legacy1", naam:"Legacy kind", doel:100, inleg:10, createdAt:0, updatedAt:Date.now()};
    response = await request(port, "/api/state", "POST", {entries:[], settings:{}, settingsUpdatedAt:1, kids:[legacyKid], kidsUpdatedAt:legacyKid.updatedAt});
    assert.strictEqual(response.status, 200, response.body);
    assert.strictEqual(JSON.parse(response.body).kids.find(kid => kid.id === "kid_legacy1").createdAt, 0, "sync behoudt de legacy-markering createdAt: 0");
  });
}

async function testServerCreatedAtRepair() {
  const port = 18424;
  return withServer({prefix:"/tmp/finhub-createdat-repair-test-", port, setup:dataDir => {
    fs.copyFileSync(path.join(root, "config.default.json"), path.join(dataDir, "config.json"));
    const nu = Date.now();
    fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify({
      schemaVersion:2,
      entries:[{id:"oud", jaar:2020, maand:1, bufferA:100, legacy1:25, updatedAt:1}],
      settings:{}, settingsUpdatedAt:1,
      kids:[{id:"kid_legacy1", key:"legacy1", entryKey:"legacy1", inlegKey:"inleg_legacy1", doelKey:"doel_legacy1", csvKey:"legacy1", naam:"Legacy kind", doel:100, inleg:10, createdAt:nu, updatedAt:nu}],
      kidsUpdatedAt:nu, pots:[], potsUpdatedAt:0,
    }));
  }}, async ({dataDir}) => {
    const response = await request(port, "/api/state");
    assert.strictEqual(response.status, 200, response.body);
    const kid = JSON.parse(response.body).kids.find(kandidaat => kandidaat.id === "kid_legacy1");
    assert.strictEqual(kid.createdAt, 0, "de server herstelt bij het laden een door sync overschreven aanmaakdatum");
    assert.strictEqual(kid.updatedAt > 0, true, "de wijzigingstijd blijft behouden");
    assert.ok(fs.readdirSync(dataDir).some(naam => naam.endsWith(".bak")), "de reparatie maakt een eenmalige back-up");
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, "state.json"), "utf8"));
    assert.strictEqual(stored.kids.find(kandidaat => kandidaat.id === "kid_legacy1").createdAt, 0, "de reparatie wordt opgeslagen");
  });
}

function testActivityFeed() {
  const createdAt = Date.now() - 60000;
  const updatedAt = Date.now() - 30000;
  const activityPot = {...customPot, createdAt, updatedAt:createdAt, liquide:true};
  const activityKid = {
    key:"activitykid", naam:"Noor <i>", geboortejaar:2020, volwassen:2038, volwassenMaand:1,
    inlegKey:"inleg_activitykid", doelKey:"doel_activitykid", csvKey:"activitykid",
    createdAt, updatedAt, liquide:false,
  };
  const feedEntries = entries.map(entry => ({...entry, [key]:0}));
  const context = makeContext({...config, pots:[activityPot], kids:[activityKid], entries:feedEntries});
  context.meerUpdates();
  let html = context.elements.get("app").innerHTML;
  const potCreated = "Spaarpotje Vakantie &lt;b&gt; aangemaakt";
  const kidCreated = "Kinderpotje Noor &lt;i&gt; aangemaakt";
  const kidUpdated = "Kinderpotje Noor &lt;i&gt; aangepast";
  assert.ok(html.includes(potCreated), "een nieuw spaarpotje verschijnt in de activiteitfeed");
  assert.ok(!html.includes(kidCreated), "een kinderpotje met een latere wijziging toont geen aparte aanmaakregel");
  assert.ok(html.includes(kidUpdated), "de laatste wijziging van een kinderpotje verschijnt in de feed");
  assert.ok(!html.includes("Spaarpotje Vakantie &lt;b&gt; aangepast"), "aanmaken zonder latere wijziging geeft geen dubbele regel");
  assert.strictEqual((html.match(/class="update-pot-icoon"/g) || []).length, 2);
  const rows = html.split('<div class="upd-rij">');
  const potRow = rows.find(row => row.includes(potCreated));
  const kidRow = rows.find(row => row.includes(kidUpdated));
  assert.ok(potRow.includes('title="Liquide: direct opneembaar"'), "een liquide spaarpotje krijgt het druppelicoon");
  assert.ok(kidRow.includes('title="Niet liquide: vastgezet"'), "een niet-liquide kinderpotje krijgt het sloticoon");
  assert.ok(kidRow.includes('<rect x="5" y="11" width="14" height="9" rx="2"/>'));

  context.setSavingsOption("custom", activityPot.id, "rente", 2.5);
  html = context.elements.get("app").innerHTML;
  const potUpdated = "Spaarpotje Vakantie &lt;b&gt; aangepast";
  assert.ok(!html.includes(potCreated), "na een wijziging vervangt de aanpassingsregel de aanmaakregel");
  assert.ok(html.includes(potUpdated), "een aanpassing van een spaarpotje verschijnt in de feed");
  assert.ok(html.includes(kidUpdated), "de eerdere kinderpotje-wijziging blijft staan");
  assert.strictEqual((html.match(/class="update-pot-icoon"/g) || []).length, 2, "elke pot levert maximaal één activiteitsregel");
  assert.ok(html.indexOf(potUpdated) < html.indexOf(kidUpdated), "de nieuwste potactiviteit staat bovenaan");

  const nu = Date.now();
  const kidOp = (kidKey, naam, tijd) => ({key:kidKey, naam, inlegKey:`inleg_${kidKey}`, doelKey:`doel_${kidKey}`, csvKey:kidKey, createdAt:0, updatedAt:tijd, liquide:false});
  const tegelijk = makeContext({...config, pots:[], kids:[kidOp("groepkida", "Noor", nu - 60000), kidOp("groepkidb", "Sam", nu - 30000)]});
  tegelijk.meerUpdates();
  const groepHtml = tegelijk.elements.get("app").innerHTML;
  assert.ok(groepHtml.includes("Kinderpotjes Sam en Noor aangepast"), "twee wijzigingen binnen 10 minuten vormen één gezamenlijke activiteit (nieuwste eerst)");
  assert.ok(!groepHtml.includes("Kinderpotje Noor aangepast") && !groepHtml.includes("Kinderpotje Sam aangepast"), "de losse regels verdwijnen in de groep");
  assert.strictEqual((groepHtml.match(/class="update-pot-icoon"/g) || []).length, 1, "de groep telt als één feedregel");

  const uiteen = makeContext({...config, pots:[], kids:[kidOp("uiteenkida", "Noor", nu - 60000), kidOp("uiteenkidb", "Sam", nu - 12*60000)]});
  uiteen.meerUpdates();
  const uiteenHtml = uiteen.elements.get("app").innerHTML;
  assert.ok(uiteenHtml.includes("Kinderpotje Noor aangepast") && uiteenHtml.includes("Kinderpotje Sam aangepast"), "wijzigingen meer dan 10 minuten uit elkaar blijven aparte activiteiten");
  assert.strictEqual((uiteenHtml.match(/class="update-pot-icoon"/g) || []).length, 2);

  const bugKid = {key:"bugkid", naam:"Noor", inlegKey:"inleg_bugkid", doelKey:"doel_bugkid", csvKey:"bugkid", createdAt:nu, updatedAt:nu, liquide:false};
  const bugEntries = [{id:"oud", jaar:2020, maand:1, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, [bugKid.key]:25, updatedAt:1}];
  const bugContext = makeContext({...config, pots:[], kids:[bugKid], entries:bugEntries});
  assert.strictEqual(bugContext.api.getKids()[0].createdAt, 0, "de startup-reparatie herstelt een door sync overschreven aanmaakdatum");
  bugContext.meerUpdates();
  const bugHtml = bugContext.elements.get("app").innerHTML;
  assert.ok(bugHtml.includes("Kinderpotje Noor aangepast"), "na reparatie toont de feed de wijziging in plaats van de aanmaak");
  assert.ok(!bugHtml.includes("Kinderpotje Noor aangemaakt"), "de onterechte aanmaakregel is verdwenen");

  const legacy = makeContext({...config, pots:[customPot], kids:[]});
  assert.ok(!legacy.elements.get("app").innerHTML.includes('class="update-pot-icoon"'), "legacy potjes zonder bruikbare tijdstempels blijven buiten de feed");
  const source = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
  assert.ok(source.includes(".update-pot-icoon{"), "het poticoon heeft een grijs rondje");
}

function testHistoryStart() {
  const createdAt = new Date(2025, 5, 15).getTime();
  const historyPot = {...customPot, id:"historypot", key:"pot_historypot", entryKey:"pot_historypot", inlegKey:"inleg_pot_historypot", doelKey:"doel_pot_historypot", csvKey:"pot_historypot", naam:"Historiepot", createdAt, updatedAt:createdAt};
  const historyEntries = [
    {id:"before", jaar:2025, maand:5, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, [historyPot.key]:50, updatedAt:1},
    {id:"start", jaar:2025, maand:6, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, [historyPot.key]:75, updatedAt:2},
    {id:"after", jaar:2025, maand:7, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, [historyPot.key]:100, updatedAt:3},
  ];
  const historyConfig = {...config, pots:[historyPot], entries:historyEntries, settings:{...settings, [historyPot.doelKey]:150, [historyPot.inlegKey]:100}};
  const context = makeContext(historyConfig);
  const entriesNow = context.api.getState().entries;
  const normalizedPot = context.api.getPots()[0];
  assert.strictEqual(context.api.savingsHistorieActief(normalizedPot, entriesNow[0]), false, "voor de aanmaakmaand is de pot niet actief");
  assert.strictEqual(context.api.savingsHistorieActief(normalizedPot, entriesNow[1]), true, "de aanmaakmaand zelf telt wel");
  assert.strictEqual(context.api.customPotTotal(entriesNow[0]), 0);
  assert.strictEqual(context.api.customPotTotal(entriesNow[1]), 75);
  assert.strictEqual(context.api.entryTotal(entriesNow[0]), 1050, "oude potwaarde telt niet in het maandtotaal");
  assert.strictEqual(context.api.entryTotal(entriesNow[1]), 1125);
  assert.strictEqual(entriesNow[0][historyPot.key], 50, "de ruwe historische waarde blijft bewaard");
  const popupDeel = html => html.split('<div class="header"')[0];
  context.openDetail("before");
  assert.ok(!popupDeel(context.elements.get("app").innerHTML).includes("Historiepot"), "de oude maanddetail verbergt de pot");
  context.openDetail("start");
  assert.ok(popupDeel(context.elements.get("app").innerHTML).includes("Historiepot"), "vanaf de aanmaakmaand staat de pot in de detailpopup");
  context.closeDetail();
  const withHistory = makeContext({...historyConfig, pots:[{...historyPot, historieVoorAanmaak:true}]});
  assert.strictEqual(withHistory.api.customPotTotal(withHistory.api.getState().entries[0]), 50, "de toggle voegt oudere historie weer toe");
  assert.strictEqual(withHistory.api.entryTotal(withHistory.api.getState().entries[0]), 1100);
  withHistory.openDetail("before");
  assert.ok(popupDeel(withHistory.elements.get("app").innerHTML).includes("Historiepot"), "de toggle toont de pot ook in de oude detailpopup");
  withHistory.closeDetail();
  const legacy = makeContext({...historyConfig, pots:[{...historyPot, createdAt:0}]});
  assert.strictEqual(legacy.api.customPotTotal(legacy.api.getState().entries[0]), 50, "legacy zonder aanmaakdatum behoudt historie");
  const family = {people:config.people, kids:[], pots:[historyPot]};
  assert.strictEqual(serverEntryTotal(historyEntries[0], family), 1050, "de server spiegelt de aanmaakmaand");
  assert.strictEqual(serverEntryTotal(historyEntries[0], {...family, pots:[{...historyPot, historieVoorAanmaak:true}]}), 1100, "de server respecteert de historie-toggle");

  const beheer = makeContext(historyConfig);
  beheer.toonBeheer("custom", historyPot.id);
  const beheerHtml = beheer.elements.get("app").innerHTML;
  assert.ok(beheerHtml.includes("Eerdere historie toevoegen"), "beheer bevat de historie-optie");
  assert.ok(beheerHtml.includes("setBeheerVeld('historieVoorAanmaak',true)"), "de optie staat standaard uit");
  beheer.setBeheerVeld("historieVoorAanmaak", true);
  beheer.sluitBeheer();
  assert.strictEqual(beheer.api.getPots()[0].historieVoorAanmaak, false, "annuleren wijzigt de historie-optie niet");
  beheer.toonBeheer("custom", historyPot.id);
  beheer.setBeheerVeld("historieVoorAanmaak", true);
  beheer.pasBeheerToe();
  assert.strictEqual(beheer.api.getPots()[0].historieVoorAanmaak, true, "toepassen slaat de historie-optie op");
  assert.strictEqual(beheer.api.customPotTotal(beheer.api.getState().entries[0]), 50, "na toepassen telt de oude maand weer mee");

  const form = makeContext(config);
  form.togglePotForm("custom");
  assert.ok(form.elements.get("app").innerHTML.includes('aria-label="Eerdere historie toevoegen aan/uit" aria-pressed="false"'), "aanmaken bevat de optie standaard uit");
  form.setPotFormOptie("historieVoorAanmaak", true);
  assert.ok(form.elements.get("app").innerHTML.includes('aria-label="Eerdere historie toevoegen aan/uit" aria-pressed="true"'), "de aanmaakoptie is bedienbaar");

  const historyKid = {key:"historykid", naam:"Historie kind", geboortejaar:2020, volwassen:2038, volwassenMaand:1, inlegKey:"inleg_historykid", doelKey:"doel_historykid", csvKey:"historykid", createdAt, updatedAt:createdAt};
  const kidEntries = historyEntries.map(entry => ({...entry, [historyKid.key]:40}));
  const kidContext = makeContext({...historyConfig, kids:[historyKid], pots:[], entries:kidEntries});
  assert.strictEqual(kidContext.api.kidsTotal(kidContext.api.getState().entries[0]), 0, "ook kinderpotjes starten in de aanmaakmaand");
  assert.strictEqual(kidContext.api.kidsTotal(kidContext.api.getState().entries[1]), 40);
  const kidWithHistory = makeContext({...historyConfig, kids:[{...historyKid, historieVoorAanmaak:true}], pots:[], entries:kidEntries});
  assert.strictEqual(kidWithHistory.api.kidsTotal(kidWithHistory.api.getState().entries[0]), 40, "de historie-optie geldt ook voor kinderpotjes");
}

function testHistoryBackfill() {
  const createdAt = new Date(2025, 5, 15).getTime();
  const pot = {...customPot, id:"backfillpot", key:"pot_backfillpot", entryKey:"pot_backfillpot", inlegKey:"inleg_pot_backfillpot", doelKey:"doel_pot_backfillpot", csvKey:"pot_backfillpot", naam:"Backfill", createdAt, updatedAt:createdAt};
  const month = (id, maand, value, updatedAt) => ({id, jaar:2025, maand, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, [pot.entryKey]:value, updatedAt});
  const entries = [
    month("march", 3, 40, 1), month("april", 4, 0, 2), month("may", 5, 50, 3),
    month("june", 6, 75, 4), month("july", 7, 1000, 5),
  ];
  const backfillConfig = {...config, pots:[pot], kids:[], entries, settings:{...settings, [pot.doelKey]:150, [pot.inlegKey]:100}};
  const context = makeContext(backfillConfig);
  const aprilUpdatedAt = context.api.getState().entries.find(entry => entry.id === "april").updatedAt;
  const mayUpdatedAt = context.api.getState().entries.find(entry => entry.id === "may").updatedAt;
  context.toonBeheer("custom", pot.id);
  context.setBeheerVeld("historieVoorAanmaak", true);
  const formHtml = context.elements.get("app").innerHTML;
  assert.ok(formHtml.includes('id="historie-maanden-custom-backfillpot"'), "beheer vraagt om een aantal maanden");
  assert.ok(formHtml.includes('min="1" max="120"'), "de maandenkeuze is begrensd");
  context.setBeheerVeld("historieMaanden", "2");
  context.pasBeheerToe();
  const state = context.api.getState();
  const savedPot = context.api.getPots()[0];
  const byId = Object.fromEntries(state.entries.map(entry => [entry.id, entry]));
  assert.strictEqual(savedPot.historieVoorAanmaak, true);
  assert.strictEqual(savedPot.historieMaanden, 2, "de gekozen maandenlimiet wordt opgeslagen");
  assert.strictEqual(savedPot.createdAt, createdAt, "een geldige aanmaakdatum blijft ongewijzigd");
  assert.strictEqual(byId.april[pot.entryKey], 700, "een €0-maand krijgt de verwachte waarde op basis van saldo en inleg");
  assert.strictEqual(byId.may[pot.entryKey], 50, "een bestaand bedrag wordt niet overschreven");
  assert.strictEqual(byId.march[pot.entryKey], 40, "ook een waarde buiten de gekozen periode blijft ruw bewaard");
  assert.strictEqual(byId.may.updatedAt, mayUpdatedAt, "een behouden maand wordt niet aangeraakt");
  assert.ok(byId.april.updatedAt > aprilUpdatedAt, "een aangevulde maand krijgt een nieuwe mutatietijd");
  assert.strictEqual(state.entries.length, 5, "er worden geen nieuwe maandentries aangemaakt");
  assert.strictEqual(context.api.customPotTotal(byId.march), 0, "maanden vóór de gekozen limiet tellen niet mee");
  assert.strictEqual(context.api.customPotTotal(byId.april), 700);
  assert.strictEqual(context.api.customPotTotal(byId.may), 50);
  assert.strictEqual(context.verwachteHistorieBedrag(50, 100, 1), 0, "de schatting wordt nooit negatief");
  const family = {people:config.people, kids:[], pots:[savedPot]};
  assert.strictEqual(serverEntryTotal(byId.march, family), 1050, "de server past dezelfde maandenlimiet toe");
  assert.strictEqual(serverEntryTotal(byId.april, family), 1750);
  assert.strictEqual(serverEntryTotal(byId.may, family), 1100);

  const cancel = makeContext(backfillConfig);
  cancel.toonBeheer("custom", pot.id);
  cancel.setBeheerVeld("historieVoorAanmaak", true);
  cancel.setBeheerVeld("historieMaanden", "2");
  cancel.sluitBeheer();
  assert.strictEqual(cancel.api.getState().entries.find(entry => entry.id === "april")[pot.entryKey], 0, "annuleren vult geen historie");
  assert.strictEqual(cancel.api.getPots()[0].historieVoorAanmaak, false, "annuleren wijzigt de historie-optie niet");

  const invalid = makeContext(backfillConfig);
  invalid.toonBeheer("custom", pot.id);
  invalid.setBeheerVeld("historieVoorAanmaak", true);
  invalid.setBeheerVeld("historieMaanden", "0");
  invalid.pasBeheerToe();
  assert.ok(invalid.api.getBeheerPot(), "ongeldige maanden houden het beheer open");
  assert.ok(invalid.elements.get("app").innerHTML.includes("Kies een aantal maanden tussen 1 en 120."));
  assert.strictEqual(invalid.api.getState().entries.find(entry => entry.id === "april")[pot.entryKey], 0, "validatie wijzigt geen historie");
}

testValidation();
testActivityFeed();
testHistoryStart();
testHistoryBackfill();
testClient().then(testServer).then(testServerCreatedAtRepair).then(() => console.log("Spaarpottests: OK")).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
