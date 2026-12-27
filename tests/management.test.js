const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const {spawn} = require("child_process");
const {makeContext} = require("./client-harness");

const root = path.resolve(__dirname, "..");
const legacyKid = {key:"k1", naam:"Noor <b>", geboortejaar:2020, volwassen:2038, volwassenMaand:6, inlegKey:"inlegK1", doelKey:"doelK1", csvKey:"k1"};
const customPot = {id:"managepot1", key:"pot_managepot1", entryKey:"pot_managepot1", type:"custom", inlegKey:"inleg_pot_managepot1", doelKey:"doel_pot_managepot1", csvKey:"pot_managepot1", naam:"Vakantie <i>", kleur:"#8B5CF6", doel:800, inleg:40, createdAt:1, updatedAt:1};
const settings = {
  rendement:5, inlegPersonA:100, inlegPersonB:50, inlegBux:20, inlegIng:30,
  bufferDoel:1000, pensioenJaar:2060, autoPilot:false, autoDag:6,
  opnameSim:false, opnameSpaarKeren:0, opnameSpaarBedrag:0, opnameBufferKeren:0, opnameBufferBedrag:0,
  stortingSim:false, stortingSpaarKeren:0, stortingSpaarBedrag:0, kindDoel:1000, kindRente:1.5,
  doelK1:1200, inlegK1:25, [customPot.doelKey]:800, [customPot.inlegKey]:40,
  hypoOrigineel:1000, hypoRest:500, hypoMaandlast:50, hypoWoz:2000, hypoWozPeildatum:"2025-01-01",
  hypoRente:3, hypoStartJaar:2020, hypoAuto:false, hypoMijlpaal:0, vastlegUur:17,
};
const entries = [
  {id:"one", jaar:2025, maand:1, bufferA:100, bufferB:50, spaar:200, bux:300, ing:400, k1:50, [customPot.key]:60, updatedAt:1},
  {id:"two", jaar:2025, maand:2, bufferA:200, bufferB:100, spaar:300, bux:400, ing:500, k1:100, [customPot.key]:120, updatedAt:2},
];
const config = {
  familyLabel:"Testfamilie",
  people:[
    {key:"personA", naam:"Alex", entryKey:"bufferA", inlegKey:"inlegPersonA", csvKey:"bufferA", avatarClass:"person-a"},
    {key:"personB", naam:"Sam", entryKey:"bufferB", inlegKey:"inlegPersonB", csvKey:"bufferB", avatarClass:"person-b"},
  ],
  kids:[legacyKid], pots:[customPot], settings, entries, presentation:{milestoneAmounts:[], historyChartStep:100}, demo:null,
};

async function testClientManagement() {
  const context = makeContext(config);
  const kid = context.api.getKids()[0];
  assert.strictEqual(kid.key, "k1", "legacy-kindersleutel blijft behouden");
  assert.strictEqual(kid.id, "kid_k1", "ook een korte legacy-sleutel krijgt een stabiele ID");
  const html = context.elements.get("app").innerHTML;
  assert.ok(html.includes("Noor &lt;b&gt;"));
  assert.ok(html.includes("Vakantie &lt;i&gt;"));
  assert.ok(html.includes('class="savings-detail-row"><span>Doel</span>'));
  assert.ok(html.includes('class="savings-detail-row"><span>Einddatum</span><b>jun 2038</b></div>'));
  assert.ok(!html.includes('onclick="verwijderPot'), "verwijderen zit standaard verstopt in het formulier");
  assert.ok(!html.includes('onclick="verwijderKid'));
  assert.ok(html.includes("⚙"), "tandwiel aanwezig");
  assert.ok(html.includes(">beheer<"), "beheer-knop met tekst in de bovenrij");
  assert.ok(html.includes('class="savings-detail-row"><span>Rente</span>'), "rente staat standaard klein vermeld");
  assert.ok(html.includes("Doel in jul 2026."));
  assert.ok(html.includes("(+"));
  assert.ok(!html.includes("Bij de huidige inleg"));
  assert.ok(!html.includes("Einddatum: "));
  assert.ok(!html.includes('id="pot-info-'), "aparte info-knop is verdwenen");
  assert.ok(html.includes("savings-manage-button"), "beheer-knop staat in de bovenrij");
  assert.ok(html.includes("+ voeg spaarpotje toe"));
  assert.ok(!html.includes("+ voeg kinderpotje toe"));

  context.setSavingsEdit("custom", customPot.id, true);
  const manageHtml = context.elements.get("app").innerHTML;
  assert.ok(manageHtml.includes(`id="naam-custom-${customPot.id}"`), "beheer opent direct het bewerkformulier");
  assert.ok(manageHtml.includes('onclick="verwijderRekening'), "weghalen staat in de aanpassingsopties");
  assert.ok(manageHtml.includes("optie-rij"), "aanpassingsopties zijn uniform opgebouwd");
  context.setSavingsEdit("custom", customPot.id, false);
  assert.ok(!context.elements.get("app").innerHTML.includes(`id="naam-custom-${customPot.id}"`), "beheer sluit het formulier weer");
  assert.ok(!context.elements.get("app").innerHTML.includes('onclick="verwijderRekening'), "weghalen is weer verborgen");

  const customInfoHtml = context.elements.get("app").innerHTML;
  assert.ok(customInfoHtml.includes('<span>Rente</span><b>0%</b>'));
  assert.ok(!customInfoHtml.includes("Bij de huidige inleg"));
  const kidInfoHtml = context.elements.get("app").innerHTML;
  assert.ok(kidInfoHtml.includes("Nodig:"), "benodigde inleg zit kort in de statustekst");
  assert.ok(!kidInfoHtml.includes("Verwacht saldo op de einddatum"));
  assert.ok(!kidInfoHtml.includes("Benodigde maandinleg"));

  const latePot = {...customPot, einddatumActief:true, eindJaar:2025, eindMaand:4, rente:0};
  const lateContext = makeContext({...config, kids:[], pots:[latePot]});
  const lateProjection = lateContext.api.savingsPrognose(lateContext.api.getPots()[0], entries[1], lateContext.api.getState().settings);
  assert.strictEqual(lateProjection.goalPoint.jaar, 2026);
  assert.strictEqual(lateProjection.goalPoint.maand, 7);
  assert.strictEqual(lateProjection.endBalance, 200);
  assert.strictEqual(lateProjection.benodigd, 340);
  const lateHtml = lateContext.elements.get("app").innerHTML;
  assert.ok(lateHtml.includes('class="savings-warning"'));
  assert.ok(lateHtml.includes("Pas in jul 2026 (na apr 2025)"));
  assert.ok(lateHtml.includes("(−"));
  assert.ok(lateHtml.includes('class="savings-detail-row"><span>Einddatum</span><b>apr 2025</b></div>'));

  const surplusPot = {...customPot, doel:150, einddatumActief:true, eindJaar:2025, eindMaand:4, rente:0};
  const surplusSettings = {...settings, [customPot.doelKey]:150, [customPot.inlegKey]:100};
  const surplusContext = makeContext({...config, kids:[], pots:[surplusPot], settings:surplusSettings});
  const surplusProjection = surplusContext.api.savingsPrognose(surplusContext.api.getPots()[0], entries[1], surplusContext.api.getState().settings);
  assert.strictEqual(surplusProjection.goalPoint.jaar, 2025);
  assert.strictEqual(surplusProjection.goalPoint.maand, 3);
  assert.strictEqual(surplusProjection.endBalance, 320);
  assert.strictEqual(surplusContext.api.nextSavingsAmount(120, surplusContext.api.getPots()[0], surplusContext.api.getState().settings, surplusContext.api.monthIndex(2025, 3), true), 150, "de werkelijke pot stopt nog steeds bij het doel");
  const surplusHtml = surplusContext.elements.get("app").innerHTML;
  assert.ok(surplusHtml.includes('class="savings-surplus"'));
  assert.ok(surplusHtml.includes("Doel in mrt 2025."));
  assert.ok(surplusHtml.includes("(+"));

  const onTimePot = {...customPot, doel:200, einddatumActief:true, eindJaar:2025, eindMaand:4, rente:0};
  const onTimeSettings = {...settings, [customPot.doelKey]:200};
  const onTimeContext = makeContext({...config, kids:[], pots:[onTimePot], settings:onTimeSettings});
  const onTimeHtml = onTimeContext.elements.get("app").innerHTML;
  assert.ok(!onTimeHtml.includes('class="savings-warning"'));
  assert.ok(onTimeHtml.includes("Doel in apr 2025."));
  assert.ok(onTimeHtml.includes("(op doel)"));

  const optionContext = makeContext(config);
  const optionPotId = optionContext.api.getPots()[0].id;
  optionContext.setSavingsOption("custom", optionPotId, "doelActief", false);
  assert.strictEqual(optionContext.api.potDoel(optionContext.api.getState().settings, optionContext.api.getPots()[0]), 0);
  const inactiveState = optionContext.api.getState();
  const mergedInactive = optionContext.api.mergeStates(inactiveState, {...inactiveState, pots:inactiveState.pots.map(pot => ({...pot}))});
  assert.strictEqual(mergedInactive.pots[0].doel, customPot.doel, "een uitgeschakeld doel behoudt zijn oude waarde");
  optionContext.setSavingsOption("custom", optionPotId, "doelActief", true);
  optionContext.setSavingsOption("custom", optionPotId, "einddatumActief", true);
  optionContext.setSavingsOption("custom", optionPotId, "eindJaar", 2030);
  optionContext.setSavingsOption("custom", optionPotId, "eindMaand", 12);
  optionContext.toonBeheer("custom", optionPotId);
  optionContext.setBeheerVeld("rente", "1.25");
  optionContext.pasBeheerToe();
  const optionPot = optionContext.api.getPots()[0];
  assert.strictEqual(optionPot.doelActief, true);
  assert.strictEqual(optionPot.einddatumActief, true);
  assert.strictEqual(optionContext.api.savingsEndIndex(optionPot), optionContext.api.monthIndex(2030, 12));
  assert.strictEqual(optionPot.rente, 1.25);
  const optionKid = optionContext.api.getKids()[0];
  assert.strictEqual(optionContext.api.kidRente(optionContext.api.getState().settings, optionKid), 1.5);
  assert.strictEqual(optionContext.api.nextSavingsAmount(1200, optionKid, optionContext.api.getState().settings, optionContext.api.monthIndex(2037, 1), false), 1225, "een kinderdoel blijft een richtdoel");
  optionContext.setSavingsOption("kid", optionKid.id, "rente", 3);
  assert.strictEqual(optionContext.api.kidRente(optionContext.api.getState().settings, optionContext.api.getKids()[0]), 3);

  const renameContext = makeContext(config);
  const renamePotId = renameContext.api.getPots()[0].id;
  renameContext.setSavingsOption("custom", renamePotId, "naam", "Neue Name <b>");
  assert.strictEqual(renameContext.api.getPots()[0].naam, "Neue Name <b>");
  assert.ok(renameContext.api.getPots()[0].updatedAt > customPot.updatedAt);
  renameContext.setSavingsOption("custom", renamePotId, "naam", "");
  assert.strictEqual(renameContext.api.getPots()[0].naam, "Neue Name <b>", "lege naam wordt genegeerd");
  renameContext.setSavingsOption("custom", renamePotId, "kleur", "#FF5500");
  assert.strictEqual(renameContext.api.getPots()[0].kleur, "#FF5500");
  renameContext.setSavingsOption("custom", renamePotId, "kleur", "niet-een-kleur");
  assert.strictEqual(renameContext.api.getPots()[0].kleur, "#FF5500", "ongeldige kleur wordt genegeerd");
  renameContext.setSavingsEndDate("custom", renamePotId, "2032-06");
  const datedPot = renameContext.api.getPots()[0];
  assert.strictEqual(datedPot.eindJaar, 2032);
  assert.strictEqual(datedPot.eindMaand, 6);
  renameContext.setSavingsEndDate("custom", renamePotId, "on geldige datum");
  assert.strictEqual(renameContext.api.getPots()[0].eindJaar, null);
  assert.strictEqual(renameContext.api.getPots()[0].eindMaand, null);
  renameContext.setSavingsEndDate("custom", renamePotId, "2033-12");
  assert.strictEqual(renameContext.api.getPots()[0].eindJaar, 2033);
  assert.strictEqual(renameContext.api.getPots()[0].eindMaand, 12);

  const kidRenameContext = makeContext(config);
  const kidRenameId = kidRenameContext.api.getKids()[0].id;
  kidRenameContext.setSavingsOption("kid", kidRenameId, "naam", "Nieuw Kind");
  assert.strictEqual(kidRenameContext.api.getKids()[0].naam, "Nieuw Kind");
  kidRenameContext.setSavingsOption("kid", kidRenameId, "kleur", "#00FF88");
  assert.strictEqual(kidRenameContext.api.getKids()[0].kleur, "#00FF88");

  context.setSavingsEdit("kid", kid.id, true);
  assert.ok(context.elements.get("app").innerHTML.includes(`id="doel-kid-${kid.id}"`));
  context.setSavingsAmount("kid", kid.id, "doel", 1500);
  assert.strictEqual(context.api.getState().settings[kid.doelKey], 1500);
  assert.strictEqual(context.api.getKids()[0].doel, 1500);
  assert.ok(context.api.getState().kidsUpdatedAt > 0);
  context.setSavingsEdit("custom", customPot.id, true);
  const editHtml = context.elements.get("app").innerHTML;
  assert.ok(editHtml.includes(`id="naam-custom-${customPot.id}"`), "naamveld staat in de beheer-pop-up");
  assert.ok(editHtml.includes("setBeheerVeld") && editHtml.includes("'kleur'"), "kleurkiezer staat in de pop-up");
  assert.ok(editHtml.includes(`id="rente-custom-${customPot.id}" type="number" min="0" step="0.01"`), "bestaande potjes accepteren rente op hundredsten");
  assert.ok(editHtml.includes("welcome-overlay"), "beheer opent als pop-up met blurry achtergrond");
  assert.ok(editHtml.includes("Annuleren") && editHtml.includes("Toepassen"), "annuleren en toepassen onderin");
  context.setBeheerVeld("einddatumActief", true);
  const editHtmlEnd = context.elements.get("app").innerHTML;
  assert.ok(editHtmlEnd.includes(`id="einddatum-custom-${customPot.id}"`), "maandkiezer staat in de pop-up");
  context.sluitBeheer();
  context.setSavingsAmount("custom", customPot.id, "doel", 900);
  assert.strictEqual(context.api.getState().settings[customPot.doelKey], 900);
  assert.strictEqual(context.api.getPots()[0].doel, 900);
  assert.ok(context.api.getState().potsUpdatedAt > 0);

  const globalSettings = {...settings};
  delete globalSettings.doelK1;
  const globalContext = makeContext({...config, settings:globalSettings});
  const globalKid = globalContext.api.getKids()[0];
  assert.strictEqual(globalContext.api.kidDoel(globalContext.api.getState().settings, globalKid), 1000);
  globalContext.setSettings({kindDoel:1400});
  assert.strictEqual(globalContext.api.kidDoel(globalContext.api.getState().settings, globalKid), 1400, "algemeen kinddoel blijft dynamisch");
  assert.strictEqual(globalContext.api.getState().settings[globalKid.doelKey], undefined, "sync maakt geen vast individueel doel");

  context.navigator.onLine = false;
  context.verwijderPot(customPot.id);
  assert.strictEqual(context.api.archivePreview().amount, 120, "het archiveerbedrag is het actuele pot saldo");
  assert.strictEqual(context.api.getActivePots().length, 1, "openen van de dialoog verwijdert niets");
  context.api.setArchiveChoice("withdrawn");
  await context.api.confirmArchive();
  assert.strictEqual(context.api.getActivePots().length, 1, "offline archiveren wijzigt niets");
  assert.ok(context.elements.get("app").innerHTML.includes("Verbind met de server"));
  context.api.closeArchive();

  const kidContext = makeContext(config);
  kidContext.navigator.onLine = false;
  const legacyId = kidContext.api.getKids()[0].id;
  kidContext.verwijderKid(legacyId);
  assert.strictEqual(kidContext.api.archivePreview().amount, 100, "ook een kinderpotje gebruikt het actuele saldo");
  assert.strictEqual(kidContext.api.getActiveKids().length, 1);
  kidContext.api.closeArchive();

  const addContext = makeContext(config);
  addContext.navigator.onLine = false;
  addContext.togglePotForm("kid");
  addContext.setPotFormVeld("naam", "Nieuwe <i>kind</i>");
  addContext.setPotFormVeld("doel", "2000");
  addContext.setPotFormVeld("inleg", "50");
  addContext.setPotFormVeld("eindJaar", "2040");
  addContext.setPotFormVeld("eindMaand", "6");
  await addContext.voegKidToe();
  const added = addContext.api.getKids().find(item => item.naam === "Nieuwe <i>kind</i>");
  assert.ok(added, "nieuw kinderpotje is lokaal toegevoegd");
  assert.strictEqual(added.doel, 2000);
  assert.strictEqual(added.inleg, 50);
  assert.strictEqual(added.eindJaar, 2040);
  assert.strictEqual(added.eindMaand, 6);
  assert.strictEqual(added.historieVoorAanmaak, false, "nieuwe potten starten zonder eerdere historie");
  assert.strictEqual(added.volwassen, undefined);
  assert.strictEqual(addContext.api.getState().settings[added.doelKey], 2000);
  assert.strictEqual(addContext.api.getState().settings[added.inlegKey], 50);
  assert.strictEqual(addContext.api.getState().vooruit[added.key], 50, "nieuwe kinderinleg staat direct in komende inleg");
  assert.ok(addContext.elements.get("app").innerHTML.includes("Nieuwe &lt;i&gt;kind&lt;/i&gt;"));

  const demoConfig = {...config, demo:{
    family:{people:config.people, kids:config.kids, pots:config.pots},
    settings:{...settings}, entries:config.entries,
    hypotheek:{origineel:1000, resterend:500, maandlast:50, woz:2000, wozPeildatum:"2025-01-01"},
  }};
  const demoContext = makeContext(demoConfig);
  demoContext.navigator.onLine = true;
  const realStateBefore = JSON.stringify(demoContext.api.getState());
  const localStorageBefore = demoContext.storage.get("financiele-hub-v7");
  const demoDataRequests = () => demoContext.fetchCalls.filter(([route]) => route === "/api/state" || route.startsWith("/api/pots") || route.startsWith("/api/kids"));
  demoContext.toggleDemo();
  const demoHtml = demoContext.elements.get("app").innerHTML;
  assert.ok(demoHtml.includes("+ voeg spaarpotje toe"));
  assert.ok(!demoHtml.includes("+ voeg kinderpotje toe"));
  assert.ok(demoHtml.includes("worden niet opgeslagen of gesynchroniseerd"));
  assert.ok(demoHtml.includes("⚙"), "demopotjes hebben een tandwiel om aan te passen");
  demoContext.setTab("instellingen");
  assert.ok(demoContext.elements.get("app").innerHTML.includes("Demo-modus is actief"));
  demoContext.setTab("overzicht");

  demoContext.togglePotForm("custom");
  assert.ok(demoContext.elements.get("app").innerHTML.includes('id="nieuw-pot-naam"'));
  assert.ok(demoContext.elements.get("app").innerHTML.includes('id="nieuw-pot-type"'));
  assert.ok(demoContext.elements.get("app").innerHTML.includes("Eerdere historie toevoegen"), "aanmaken biedt de historie-optie");
  demoContext.setPotFormOptie("historieVoorAanmaak", true);
  demoContext.setPotFormVeld("naam", "Demo <b>vakantie</b>");
  demoContext.setPotFormVeld("doel", "1200");
  demoContext.setPotFormVeld("inleg", "75");
  demoContext.setPotFormVeld("eindJaar", "2031");
  demoContext.setPotFormVeld("eindMaand", "8");
  demoContext.setPotFormKleur("#123ABC");
  demoContext.setPotFormOptie("einddatumActief", true);
  await demoContext.voegPotToe();
  let currentDemo = demoContext.api.getDemoState();
  const demoPot = currentDemo.family.pots.find(item => item.naam === "Demo <b>vakantie</b>");
  assert.ok(demoPot, "demo-spaarpot is aan de tijdelijke demo-state toegevoegd");
  assert.strictEqual(demoPot.doel, 1200);
  assert.strictEqual(demoPot.inleg, 75);
  assert.strictEqual(demoPot.kleur, "#123ABC");
  assert.strictEqual(demoPot.eindJaar, 2031);
  assert.strictEqual(demoPot.eindMaand, 8);
  assert.strictEqual(demoPot.historieVoorAanmaak, true, "de gekozen historie-optie wordt bij aanmaken bewaard");
  assert.strictEqual(currentDemo.settings[demoPot.doelKey], 1200);
  assert.strictEqual(currentDemo.settings[demoPot.inlegKey], 75);
  assert.ok(demoContext.elements.get("app").innerHTML.includes("Demo &lt;b&gt;vakantie&lt;/b&gt;"));

  demoContext.togglePotForm("custom");
  demoContext.setPotFormType("kid");
  const kidFormHtml = demoContext.elements.get("app").innerHTML;
  assert.ok(kidFormHtml.includes("Nieuw kinderpotje"));
  assert.ok(kidFormHtml.includes('<option value="kid" selected>'));
  demoContext.setPotFormVeld("naam", "Demo kind erin");
  demoContext.setPotFormVeld("doel", "2000");
  demoContext.setPotFormVeld("inleg", "40");
  demoContext.setPotFormVeld("eindJaar", "2040");
  demoContext.setPotFormVeld("eindMaand", "6");
  await demoContext.voegKidToe();
  currentDemo = demoContext.api.getDemoState();
  const demoKid = currentDemo.family.kids.find(item => item.naam === "Demo kind erin");
  assert.ok(demoKid, "demo-kinderpotje is aan de tijdelijke demo-state toegevoegd");
  assert.strictEqual(demoKid.doel, 2000);
  assert.strictEqual(demoKid.inleg, 40);
  assert.strictEqual(currentDemo.settings[demoKid.doelKey], 2000);
  assert.strictEqual(currentDemo.settings[demoKid.inlegKey], 40);
  assert.ok(demoContext.elements.get("app").innerHTML.includes("Demo kind erin"));

  demoContext.setSavingsEdit("custom", demoPot.id, true);
  const demoEditHtml = demoContext.elements.get("app").innerHTML;
  assert.ok(demoEditHtml.includes(`id="naam-custom-${demoPot.id}"`));
  assert.ok(demoEditHtml.includes(`id="einddatum-custom-${demoPot.id}"`));
  assert.ok(demoEditHtml.includes(`onclick="verwijderRekening('custom','${demoPot.id}')"`));
  demoContext.setSavingsOption("custom", demoPot.id, "naam", "Demo vakantie aangepast");
  demoContext.setSavingsOption("custom", demoPot.id, "kleur", "#FF5500");
  demoContext.setSavingsOption("custom", demoPot.id, "rente", 2.5);
  demoContext.setSavingsEndDate("custom", demoPot.id, "2032-09");
  demoContext.setSavingsAmount("custom", demoPot.id, "doel", 1500);
  demoContext.setSavingsAmount("custom", demoPot.id, "inleg", 80);
  currentDemo = demoContext.api.getDemoState();
  const editedDemoPot = currentDemo.family.pots.find(item => item.id === demoPot.id);
  assert.strictEqual(editedDemoPot.naam, "Demo vakantie aangepast");
  assert.strictEqual(editedDemoPot.kleur, "#FF5500");
  assert.strictEqual(editedDemoPot.rente, 2.5);
  assert.strictEqual(editedDemoPot.eindJaar, 2032);
  assert.strictEqual(editedDemoPot.eindMaand, 9);
  assert.strictEqual(editedDemoPot.doel, 1500);
  assert.strictEqual(editedDemoPot.inleg, 80);
  assert.strictEqual(currentDemo.settings[editedDemoPot.doelKey], 1500);
  assert.strictEqual(currentDemo.settings[editedDemoPot.inlegKey], 80);
  assert.ok(demoContext.elements.get("app").innerHTML.includes("Demo vakantie aangepast"));

  const originalKidId = demoContext.api.getKids()[0].id;
  demoContext.setSavingsOption("kid", originalKidId, "naam", "Demo kind aangepast");
  currentDemo = demoContext.api.getDemoState();
  assert.strictEqual(currentDemo.family.kids.find(item => item.id === originalKidId).naam, "Demo kind aangepast");
  demoContext.verwijderKid(originalKidId);
  assert.strictEqual(demoContext.api.archivePreview().source.id, originalKidId);
  demoContext.api.setArchiveChoice("withdrawn");
  await demoContext.api.confirmArchive();
  currentDemo = demoContext.api.getDemoState();
  assert.ok(currentDemo.family.kids.find(item => item.id === originalKidId).archivedAt, "demo-kinderpotje is gearchiveerd");
  assert.ok(!demoContext.api.getActiveKids().some(item => item.id === originalKidId), "gearchiveerd demo-kinderpotje is niet meer actief");
  assert.ok(demoContext.api.getActiveKids().some(item => item.id === demoKid.id), "andere demopotjes blijven actief");

  assert.strictEqual(JSON.stringify(demoContext.api.getState()), realStateBefore, "echte state blijft ongewijzigd");
  assert.strictEqual(demoContext.storage.get("financiele-hub-v7"), localStorageBefore, "demo-wijzigingen worden niet lokaal opgeslagen");
  assert.strictEqual(demoDataRequests().length, 0, "demo-wijzigingen worden niet naar de state- of pot-API gestuurd");
  assert.strictEqual(demoConfig.demo.family.pots.length, 1, "geconfigureerde demo-data blijft ongewijzigd");
  assert.strictEqual(demoConfig.demo.family.kids.length, 1);
  assert.strictEqual(demoConfig.demo.family.kids[0].naam, legacyKid.naam);

  demoContext.toggleDemo();
  demoContext.toggleDemo();
  currentDemo = demoContext.api.getDemoState();
  assert.ok(!currentDemo.family.pots.some(item => item.id === demoPot.id), "opnieuw demo starten reset tijdelijke potjes");
  assert.ok(!currentDemo.family.kids.some(item => item.id === demoKid.id), "opnieuw demo starten reset tijdelijke kinderpotjes");
  assert.strictEqual(currentDemo.family.kids.find(item => item.id === originalKidId).naam, legacyKid.naam, "opnieuw demo starten herstelt gearchiveerde demo-potjes");
  assert.ok(!currentDemo.family.kids.find(item => item.id === originalKidId).archivedAt, "de demo-reset verwijdert de archiveermetadata");
  assert.strictEqual(demoDataRequests().length, 0);

  const secondKid = {key:"k2", naam:"Tweede kind", geboortejaar:2021, volwassen:2039, volwassenMaand:12, inlegKey:"inlegK2", doelKey:"doelK2", csvKey:"k2"};
  const groupedEntries = entries.map((entry, index) => ({...entry, k2:index === 0 ? 25 : 50}));
  const groupedContext = makeContext({...config,
    kids:[legacyKid, secondKid],
    settings:{...settings, doelK2:900, inlegK2:30},
    entries:groupedEntries,
  });
  const groupedLatest = groupedContext.api.getState().entries[1];
  const groupedSettings = groupedContext.api.getState().settings;
  const groupedKids = groupedContext.api.getKids();
  assert.strictEqual(groupedKids.length, 2);
  assert.strictEqual(groupedContext.api.kidsTotal(groupedLatest), Number(groupedLatest.k1) + Number(groupedLatest.k2));
  const groupedProjection = groupedContext.api.potVooruit(groupedLatest, groupedSettings);
  assert.strictEqual(groupedProjection[0].kids, Number(groupedLatest.k1) + Number(groupedLatest.k2));
  const expectedNextKids = groupedKids.reduce((sum, kid) => sum + groupedContext.api.nextSavingsAmount(
    Number(groupedLatest[kid.key]) || 0, kid, groupedSettings, groupedContext.api.monthIndex(2025, 3), true,
  ), 0);
  assert.strictEqual(groupedProjection[1].kids, expectedNextKids, "projectie telt meerdere kinderpotjes bij elkaar op");
  groupedContext.setTab("projectie");
  const groupedProjectionHtml = groupedContext.elements.get("app").innerHTML;
  assert.ok(groupedProjectionHtml.includes("Kinderpotjes"));
  assert.ok(!groupedProjectionHtml.includes("Tweede kind"), "projectie toont geen afzonderlijke kinderpotjesreeks");
  groupedContext.setTab("historie");
  const groupedHistoryHtml = groupedContext.elements.get("app").innerHTML;
  assert.ok(groupedHistoryHtml.includes("Kinderpotjes"));
  assert.ok(!groupedHistoryHtml.includes("Tweede kind"), "historie toont geen afzonderlijke kinderpotjesreeks");
  assert.ok(!groupedHistoryHtml.includes("Noor &lt;b&gt;"), "historie groepeert ook legacy-kinderpotjes");

  const datedKid = {id:"kid_datum1", key:"k3", naam:"Datum kind", geboortejaar:2020, volwassen:2025, volwassenMaand:4,
    inlegKey:"inlegK3", doelKey:"doelK3", csvKey:"k3", rente:12};
  const datedEntries = entries.map(entry => ({...entry, k3:100}));
  const datedContext = makeContext({...config, kids:[datedKid], pots:[],
    settings:{...settings, doelK3:1000, inlegK3:25}, entries:datedEntries});
  const datedLatest = datedContext.api.getState().entries[1];
  const datedSettings = datedContext.api.getState().settings;
  const datedProjection = datedContext.api.potVooruit(datedLatest, datedSettings);
  assert.strictEqual(datedProjection[0].kids, 100, "de werkelijke startwaarde blijft zichtbaar");
  assert.strictEqual(datedProjection[1].kids, 126, "voor de einddatum lopen inleg en rente nog door");
  assert.strictEqual(datedProjection[2].kids, 0, "op de einddatum wordt het kinderpotje volledig opgenomen");
  assert.strictEqual(datedProjection[3].kids, 0, "na de einddatum volgt geen rente of nieuwe inleg");
  assert.strictEqual(datedProjection[4].kids, 0, "het kinderpotje blijft ook later leeg");
  assert.ok(datedContext.api.expectedNext(datedLatest, datedSettings, 2025, 4).k3 > 0, "de werkelijke komende inleg blijft ongewijzigd");
  datedContext.setTab("projectie");
  const datedProjectionHtml = datedContext.elements.get("app").innerHTML;
  assert.ok(!datedProjectionHtml.includes("Kinderpotjes blijven doorlopen"));
  assert.ok(datedProjection[2].kids === 0, "de einddatum blijft een expliciete grens");
}

function personRegressionConfig() {
  return {...config, kids:[], pots:[], investments:[], settings:{...settings, personNaam_personA:"Alexweergave"}};
}

function testPersonManagementRegression() {
  const context = makeContext(personRegressionConfig());
  assert.ok(!context.elements.get("app").innerHTML.includes("openArchive('person','personA')"), "de noodbufferentry heeft geen direct verwijderkruisje");
  const historicalBefore = JSON.stringify(context.api.getState().entries);
  context.toonBeheer("person", "personA");
  assert.strictEqual(context.api.getBeheerPot().type, "person");
  assert.strictEqual(context.api.getBeheerDraft().naam, "Alexweergave");
  assert.strictEqual(context.api.getBeheerDraft().huidig, 200, "beheer gebruikt het actuele saldo en niet de volgende inleg");
  const html = context.elements.get("app").innerHTML;
  assert.ok(html.includes('id="naam-person-personA"'));
  assert.ok(html.includes('id="beheer-actueel-person-personA"'));
  assert.ok(html.includes('id="beheer-inleg-person-personA"'));
  assert.ok(html.includes("verwijderRekening('person','personA')"), "weghalen blijft via de gedeelde archive-flow beschikbaar");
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
}

function testDemoPersonManagementRegression() {
  const base = personRegressionConfig();
  const context = makeContext({...base, demo:{family:{people:base.people, investments:[], pots:[], kids:[]}, settings:{...base.settings}, entries:base.entries, hypotheek:{}}});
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

function request(port, route, method = "GET", payload) {
  return new Promise((resolve, reject) => {
    const req = http.request({host:"127.0.0.1", port, path:route, method, headers:payload ? {"Content-Type":"application/json"} : {}}, res => {
      let body = "";
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => resolve({status:res.statusCode, body, headers:res.headers}));
    });
    req.on("error", reject);
    if (payload) req.write(JSON.stringify(payload));
    req.end();
  });
}

async function testServerManagement() {
  const dataDir = fs.mkdtempSync("/tmp/finhub-management-test-");
  const defaultConfig = JSON.parse(fs.readFileSync(path.join(root, "config.default.json"), "utf8"));
  fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify({...defaultConfig, kids:[legacyKid], settings:{...defaultConfig.settings, ...settings}}));
  fs.writeFileSync(path.join(dataDir, "state.json"), JSON.stringify({entries, settings, settingsUpdatedAt:2, pots:[customPot], potsUpdatedAt:1, verwijderdePots:{}, kids:[legacyKid], kidsUpdatedAt:0, verwijderdeKids:{}, vooruit:null, verwijderd:{}}));
  const port = 18424;
  const child = spawn(process.execPath, [path.join(root, "server.js")], {env:{...process.env, HOST:"127.0.0.1", PORT:String(port), DATA_DIR:dataDir}, stdio:["ignore", "pipe", "pipe"]});
  try {
    let ready = false;
    for (let i=0; i<50; i++) {
      try { if ((await request(port, "/api/health")).status === 200) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, "server start op loopback");
    let response = await request(port, "/api/kids", "POST", {id:"badkid01", naam:"Fout jaar", doel:1000, inleg:20, geboortejaar:1800});
    assert.strictEqual(response.status, 400);
    response = await request(port, "/api/kids", "POST", {id:"baddate1", naam:"Foute datum", doel:1000, inleg:20, einddatumActief:true, eindJaar:2030, eindMaand:13});
    assert.strictEqual(response.status, 400);
    response = await request(port, "/api/kids", "POST", {id:"newkid01", naam:"Server kind", doel:1000, inleg:25, geboortejaar:2021, automatisch:true});
    assert.strictEqual(response.status, 201, response.body);
    const created = JSON.parse(response.body);
    assert.strictEqual(created.kid.key, "kid_newkid01");
    assert.strictEqual(created.kid.eindJaar, 2039);
    assert.strictEqual(created.kid.eindMaand, 12);
    assert.strictEqual(created.kid.volwassen, undefined);
    assert.strictEqual(created.state.kids.length, 2);
    assert.strictEqual(created.state.settings[created.kid.doelKey], 1000);

    response = await request(port, "/api/pots/delete", "POST", {id:customPot.id});
    assert.strictEqual(response.status, 200, response.body);
    assert.strictEqual(JSON.parse(response.body).state.pots.length, 0);
    response = await request(port, "/api/kids/delete", "POST", {id:"kid_k1"});
    assert.strictEqual(response.status, 200, response.body);
    assert.strictEqual(JSON.parse(response.body).state.kids.length, 1);

    response = await request(port, "/api/state", "POST", {entries:[], settings:{}, settingsUpdatedAt:0, pots:[customPot], potsUpdatedAt:0, verwijderdePots:{}, kids:[legacyKid], kidsUpdatedAt:0, verwijderdeKids:{}, verwijderd:[]});
    assert.strictEqual(response.status, 200, response.body);
    const afterStale = JSON.parse(response.body);
    assert.strictEqual(afterStale.pots.length, 0, "server accepteert geen stale pot na delete");
    assert.ok(!afterStale.kids.some(kid => kid.key === "k1"), "server accepteert geen stale kind na delete");
    assert.ok(afterStale.kids.some(kid => kid.key === "kid_newkid01"));
    const rawState = JSON.parse(fs.readFileSync(path.join(dataDir, "state.json"), "utf8"));
    assert.strictEqual(rawState.entries[0].k1, 50, "ruwe kinderhistorie blijft bewaard");
    assert.strictEqual(rawState.entries[0][customPot.key], 60, "ruwe eigen-pothistorie blijft bewaard");

    response = await request(port, "/runtime-config.js");
    assert.ok(response.body.includes("kid_newkid01"));
    assert.ok(!response.body.includes("Noor"));
    assert.ok(!response.body.includes("Vakantie"));

    const newKid = afterStale.kids.find(kid => kid.key === "kid_newkid01");
    const updatedKid = {...newKid, doel:1500, inleg:35, updatedAt:(newKid.updatedAt || 0) + 1};
    response = await request(port, "/api/state", "POST", {entries:[], settings:{[newKid.doelKey]:1500, [newKid.inlegKey]:35}, settingsUpdatedAt:Date.now() + 1000, pots:[], potsUpdatedAt:0, kids:[updatedKid], kidsUpdatedAt:updatedKid.updatedAt, verwijderd:[]});
    assert.strictEqual(response.status, 200, response.body);
    const updated = JSON.parse(response.body);
    assert.strictEqual(updated.settings[newKid.doelKey], 1500);
    assert.strictEqual(updated.settings[newKid.inlegKey], 35);
  } finally {
    child.kill("SIGTERM");
    fs.rmSync(dataDir, {recursive:true, force:true});
  }
}

testClientManagement()
  .then(testPersonManagementRegression)
  .then(testDemoPersonManagementRegression)
  .then(testServerManagement)
  .then(() => console.log("Beheertests: OK"))
  .catch(error => {
  console.error(error);
  process.exitCode = 1;
});
