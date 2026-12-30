const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const indexSource = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
const appVersion = indexSource.match(/const APP_VERSION = "([^"]+)"/)[1];
const build = indexSource.match(/const BUILD = "(b\d+)"/)[1];
const { makeContext } = require("./client-harness");
const {request, withServer} = require("./server-harness");

const config = {
  familyLabel: "Testfamilie",
  people: [
    { key: "personA", naam: "Alex", entryKey: "bufferA", inlegKey: "inlegA", csvKey: "bufferA", avatarClass: "person-a" },
    { key: "personB", naam: "Sam", entryKey: "bufferB", inlegKey: "inlegB", csvKey: "bufferB", avatarClass: "person-b" },
  ],
  kids: [
    { key: "kidA", naam: "Kind A", geboortejaar: 2020, volwassen: 2038, volwassenMaand: 1, inlegKey: "inlegKidA", doelKey: "doelKidA", csvKey: "kidA" },
  ],
  settings: {
    rendement: 5, inlegA: 100, inlegB: 50, inlegBux: 20, inlegIng: 30,
    inlegKidA: 10, bufferDoel: 1000, pensioenJaar: 2060, autoPilot: false,
    autoDag: 6, opnameSim: false, opnameSpaarKeren: 0, opnameSpaarBedrag: 0,
    opnameBufferKeren: 0, opnameBufferBedrag: 0,
    stortingSim: false, stortingSpaarKeren: 2, stortingSpaarBedrag: 600, vastlegUur: 17,
    kindDoel: 1000, doelKidA: 1000, kindRente: 1.5,
    hypoOrigineel: 200000, hypoRest: 100000, hypoMaandlast: 1000,
    hypoWoz: 300000, hypoWozPeildatum: "2025-01-01", hypoRente: 3,
    hypoStartJaar: 2020, hypoAuto: false, hypoMijlpaal: 0,
  },
  presentation: {
    milestoneAmounts: [1200, 5000], historyChartStep: 100,
    savingsNote: "Fictieve spaarnotitie", investmentBenchmark: "fictieve beleggingsbenchmark",
    wealthBenchmark: "fictieve vermogensbenchmark",
  },
  entries: [
    { id: "one", jaar: 2025, maand: 1, bufferA: 100, bufferB: 50, spaar: 200, bux: 300, ing: 400, kidA: 25, updatedAt: 1 },
    { id: "two", jaar: 2025, maand: 2, bufferA: 200, bufferB: 100, spaar: 300, bux: 400, ing: 500, kidA: 50, updatedAt: 2,
      comments: [{ id: "comment-1", door: "Alex", tekst: "Fictieve testopmerking", tijd: 2 }] },
  ],
  demo: null,
};

const context = makeContext(config);
const welcomeContext = makeContext({...config, people:[{...config.people[0], naam:"Persoon A"}]});
const welcomeHtml = welcomeContext.elements.get("app").innerHTML;
assert.ok(welcomeHtml.includes("Jouw naam"));
assert.ok(!welcomeHtml.includes("Geboortejaar"), "de welkomstflow vraagt geen geboortejaar");
assert.ok(!welcomeHtml.includes("Jouw kleur"), "de welkomstflow heeft geen profielkleurkeuze");
assert.strictEqual(context.api.isReleaseMilestone("v1.7"), true);
assert.strictEqual(context.api.isReleaseMilestone("v1.7.2"), true);
assert.strictEqual(context.api.isReleaseMilestone("v1.6.1"), true);
assert.strictEqual(context.api.isReleaseMilestone("v1.6.2"), true);
assert.strictEqual(context.api.isReleaseMilestone("v1.6.3"), true);
assert.strictEqual(context.api.isReleaseMilestone("v1.7.1"), true);
assert.strictEqual(context.api.isReleaseMilestone("v1"), false);
assert.strictEqual(context.api.isReleaseMilestone("1.7"), false);
assert.strictEqual(context.api.isGroteRelease("v1.8"), true);
assert.strictEqual(context.api.isGroteRelease("v1.9"), true);
assert.strictEqual(context.api.isGroteRelease("v1.8.2"), false);
assert.strictEqual(context.api.isGroteRelease("v1.7.2"), false);
assert.strictEqual(context.api.isGroteRelease("v1.7.3"), false);
assert.strictEqual(context.api.shade("#EC4899", .35), "rgb(83,25,54)");
assert.strictEqual(JSON.stringify(context.api.getReleases().map(r => r.versie)), JSON.stringify([appVersion]));
assert.ok(context.elements.get("app").innerHTML.includes(appVersion));
assert.ok(context.elements.get("app").innerHTML.includes(build));
assert.strictEqual(context.api.getKids()[0].eindJaar, 2038);
assert.strictEqual(context.api.getKids()[0].eindMaand, 1);
assert.strictEqual(context.api.getKids()[0].liquide, false, "kinderpot is standaard niet liquide");
assert.strictEqual(context.api.nietLiquideKidsTotal(context.api.getState().entries[1]), 50, "niet-liquide kid telt in nietLiquideKidsTotal");
assert.strictEqual(context.api.liquideSavingsTotal(context.api.getState().entries[1]), 0, "niet-liquide kid telt niet in liquideSavingsTotal");
const liquideKidContext = makeContext({...config, kids:[{...config.kids[0], liquide:true}]});
assert.strictEqual(liquideKidContext.api.getKids()[0].liquide, true);
assert.strictEqual(liquideKidContext.api.liquideSavingsTotal(liquideKidContext.api.getState().entries[1]), 50, "liquide kid telt mee in liquideSavingsTotal");
assert.strictEqual(liquideKidContext.api.nietLiquideKidsTotal(liquideKidContext.api.getState().entries[1]), 0, "liquide kid telt niet in nietLiquideKidsTotal");
assert.ok(!context.elements.get("app").innerHTML.includes("18e"));
assert.ok(!context.elements.get("app").innerHTML.includes("Spaarrente kinderpotjes"));
assert.ok(!context.elements.get("app").innerHTML.includes("toggleInfo('kids')"));
assert.ok(context.elements.get("app").innerHTML.includes('class="sluit" onclick="toggleHypo()" aria-label="Hypotheek uitvouwen"'));
context.navigator.onLine = true;
context.api.setPushStatus("aan");
context.fetchCalls.length = 0;
context.render();
assert.ok(!context.fetchCalls.some(args => String(args[0]).includes("/api/push")), "client verstuurt zelf geen pushes meer");
context.navigator.onLine = false;
const releaseContext = makeContext(config, {
  "finhub-releases": JSON.stringify([
    { versie: "v1.6.1", tijd: 1, tekst: "🚀 Financiële Hub v1.6.1 uitgebracht" },
    { versie: "v1.7", tijd: 2, tekst: "🚀 Financiële Hub v1.7 uitgebracht" },
    { versie: "v1.8", tijd: 3, tekst: "🚀 Financiële Hub v1.8 uitgebracht" },
  ]),
});
assert.strictEqual(JSON.stringify(releaseContext.api.getReleases().map(r => r.versie)), JSON.stringify(["v1.6.1","v1.7","v1.8",appVersion]));
releaseContext.meerUpdates();
const releaseFeedHtml = releaseContext.elements.get("app").innerHTML;
assert.ok(releaseFeedHtml.includes("v1.7 uitgebracht"), "alleen een hoofdversie verschijnt in de updatefeed");
assert.ok(!releaseFeedHtml.includes("v1.6.1 uitgebracht"), "een oude tussenversie verdwijnt uit de updatefeed");
assert.ok(releaseFeedHtml.includes("v1.8 uitgebracht"), "de vorige grote versie blijft in de updatefeed");
assert.ok(!releaseFeedHtml.includes(`${appVersion} uitgebracht`), "de huidige patch verschijnt niet in de updatefeed");
const kerstContext = makeContext(config, { "finhub-thema": "kerst" });
assert.strictEqual(kerstContext.api.isKerstModus(), true);
assert.strictEqual(kerstContext.api.getThema(), "kerst");
assert.strictEqual(kerstContext.elements.get("kerst-sneeuw").children.length, 14, "feestelijke sneeuw: 14 witte bolletjes");
const sneeuwBolletjes = kerstContext.elements.get("kerst-sneeuw").children;
assert.ok(sneeuwBolletjes.every(v => v.className.split(" ").includes("sneeuwvlok")));
assert.ok(sneeuwBolletjes.some(v => v.className.split(" ").includes("sneeuwvlok-alt")), "de bolletjes gebruiken twee dwarrelbanen");
assert.ok(sneeuwBolletjes.every(v => v.textContent === "" && v.style.width === v.style.height && /px$/.test(v.style.width)), "sneeuw bestaat uit ronde CSS-bolletjes zonder vloktekens");
const discoContext = makeContext(config, { "finhub-thema": "disco" });
assert.strictEqual(discoContext.api.getThema(), "disco");
assert.strictEqual(discoContext.elements.get("thema-atmosfeer").children.length, 28, "Disco heeft 28 confettideeltjes");
assert.ok(discoContext.elements.get("thema-atmosfeer").children.every(deeltje => deeltje.className.includes("disco-confetti")));
assert.strictEqual(discoContext.elements.get("kerst-sneeuw").children.length, 0, "Disco toont geen kerst-sneeuw");
discoContext.setThema("ocean");
assert.strictEqual(discoContext.elements.get("thema-atmosfeer").children.length, 0, "confetti wordt opgeruimd bij een themawissel");
discoContext.setThema("disco");
assert.strictEqual(discoContext.elements.get("thema-atmosfeer").children.length, 28, "confetti keert terug bij Disco");
for(const theme of ["licht","donker","kerst","roze","lente","ocean","sunset","disco"]){
  const themeContext = makeContext(config, { "finhub-thema": theme });
  const html = themeContext.elements.get("app").innerHTML;
  for(const color of ["#2A9AF0","#3AA475","#FA500F"]){
    assert.ok(html.includes(`style="color:${color}"`), `${theme}: vaste potkleur ${color} blijft overal gelijk`);
  }
  assert.ok(!html.includes("color:var(--sky)") && !html.includes("color:var(--green)") && !html.includes("color:var(--orange)"), `${theme}: potbedragen gebruiken geen themavariabelen`);
}
const pageSource = indexSource;
const refinementStart = pageSource.indexOf("  body.kerst{\n    --t-bg:#061a38");
assert.ok(refinementStart >= 0, "de gezamenlijke thema-verfijning is aanwezig");
const refinementCss = pageSource.slice(refinementStart, pageSource.indexOf("</style>", refinementStart));
const themeSelectors = {kerst:"body.kerst", roze:"body.thema-roze", lente:"body.thema-lente", ocean:"body.thema-ocean", sunset:"body.thema-sunset", disco:"body.thema-disco"};
const cssVariables = (selector, source) => {
  const start = source.indexOf(`  ${selector}{`);
  const end = source.indexOf("}", start);
  assert.ok(start >= 0 && end > start, `${selector}: CSS-variabelen zijn vindbaar`);
  const block = source.slice(start, end);
  return Object.fromEntries([...block.matchAll(/--([\w-]+):([^;}+]+)/g)].map(match => [match[1], match[2].trim()]));
};
const themeVariables = selector => Object.fromEntries(Object.entries(cssVariables(selector, refinementCss)).filter(([name]) => name.startsWith("t-")));
const luminance = hex => {
  const normalized = hex.length === 4 ? `#${hex.slice(1).split("").map(value => value + value).join("")}` : hex;
  const values = normalized.match(/[a-f\d]{2}/gi).map(value => parseInt(value, 16) / 255).map(value => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
};
const contrast = (a, b) => {
  const high = Math.max(luminance(a), luminance(b)), low = Math.min(luminance(a), luminance(b));
  return (high + 0.05) / (low + 0.05);
};
for(const [theme, selector] of Object.entries(themeSelectors)){
  const variables = themeVariables(selector);
  const fillContrast = contrast(variables["t-slider-fill"], variables["t-card"]);
  const trackContrast = contrast(variables["t-track"], variables["t-card"]);
  const borderContrast = contrast(variables["t-border"], variables["t-card"]);
  assert.ok(fillContrast > trackContrast * 1.5, `${theme}: het gebruikte slider-deel is duidelijk prominenter dan het ongevulde deel`);
  if(theme !== "kerst") assert.ok(borderContrast < 1.6 && borderContrast < fillContrast, `${theme}: panelranden blijven subtieler dan de slider-vulling`);
  assert.ok(contrast(variables["t-text"], variables["t-card"]) >= 7, `${theme}: hoofdtekst blijft goed leesbaar`);
  assert.ok(contrast(variables["t-muted"], variables["t-card"]) >= 4.5 && contrast(variables["t-muted"], variables["t-card2"]) >= 4.5, `${theme}: kleine tekst heeft voldoende contrast op beide oppervlakken`);
  assert.ok(contrast(variables["t-accent"], "#fff") >= 4.5, `${theme}: witte tekst op actieve knoppen blijft leesbaar`);
}
const effectThemes = [
  ["licht", ":root", pageSource],
  ["donker", "body.dark", pageSource],
  ...Object.entries(themeSelectors).map(([theme, selector]) => [theme, selector, refinementCss]),
];
for(const [theme, selector, source] of effectThemes){
  const variables = cssVariables(selector, source);
  assert.ok(Number(variables["bar-shine-opacity"]) > 0 && Number(variables["bar-shine-opacity"]) <= .75, `${theme}: balkglans heeft een vaste, geldige intensiteit`);
  assert.ok(Number.parseFloat(variables["bar-shine-duration"]) > 0, `${theme}: balkglans heeft een vaste, geldige snelheid`);
  if(!["kerst","disco"].includes(theme)){
    for(const name of ["panel-base","panel-glow","panel-fade"]) assert.ok(variables[name], `${theme}: paneelverloop heeft een eigen ${name}`);
  }
}
assert.ok(pageSource.includes("body .wrap .card{background-color:var(--panel-base);background-image:radial-gradient("), "alle gewone panelen delen het lichte verloop");
assert.ok(/body\.kerst \.card\{[^}]*background:radial-gradient\(/.test(pageSource) && pageSource.includes("body.thema-disco .card{background:linear-gradient("), "Kerst en Disco behouden hun sterkere paneelverlopen");
assert.ok(pageSource.includes("body :is(.bar>div,.savings-row-progress>div)::after{") && pageSource.includes("animation:bar-shine var(--bar-shine-duration)"), "alle gevulde balken delen de per thema afgestemde glansanimatie");
assert.ok(contrast("#95602f", "#fff") >= 4.5 && contrast("#3f7f65", "#fff") >= 4.5, "ook oranje en groene knoppen behouden leesbare witte tekst");
assert.ok(luminance(themeVariables("body.thema-ocean")["t-bg"]) > 0.85, "Ocean heeft een echte lichte, frisse achtergrond");
assert.ok(pageSource.includes('<div id="thema-atmosfeer" aria-hidden="true"></div>'), "de decoratielaag is altijd aanwezig maar alleen per thema zichtbaar");
assert.ok(pageSource.includes("--t-bg:#061a38") && pageSource.includes("#164a80"), "Kerst heeft een blauwer hemelverloop");
assert.ok(pageSource.includes("--kerst-rand:rgba(147,197,253,.18)") && pageSource.includes("border:1px solid var(--kerst-rand)"), "Kerst heeft subtiele kaderranden");
assert.ok(pageSource.includes("border-top-color:var(--kerst-rand-goud)"), "Kerst-kaders hebben een subtiele gouden bovenrand");
assert.ok(pageSource.includes("drop-shadow(0 0 8px rgba(255,255,255,.9))") && pageSource.includes("@keyframes kerst-goud{from{opacity:.4}to{opacity:.85}}"), "Kerst-sterren fonkelen prominenter");
for(const marker of ["@keyframes kerst-dwarrel", "@keyframes kerst-dwarrel-alt", "border-radius:50%;background:rgba(255,255,255,.9)"]){
  assert.ok(pageSource.includes(marker), `Kerst-sneeuw gebruikt witte dwarrelende bolletjes: ${marker}`);
}
assert.ok(!pageSource.includes("@keyframes kerst-val"), "de oude rechte sneeuwval is vervangen");
for(const marker of ["body.kerst #thema-atmosfeer{background:", "@keyframes roze-drijf", "@keyframes lente-wieg", "@keyframes ocean-rimpel", "@keyframes sunset-gloed", "@keyframes disco-achtergrond", "@keyframes disco-kaart", "@keyframes disco-val-links", "@keyframes bar-shine"]){
  assert.ok(refinementCss.includes(marker), `thema-decoratie en gedeelde glans: ${marker}`);
}
assert.ok(refinementCss.includes("@media(prefers-reduced-motion:reduce)") && refinementCss.includes("#thema-atmosfeer::before,#thema-atmosfeer::after"), "alle thema-animaties respecteren reduced motion");
assert.ok(refinementCss.includes(".sneeuwvlok{display:none}"), "ook de dwarrelende Kerst-bolletjes verdwijnen bij reduced motion");
assert.ok(refinementCss.includes("body :is(.bar>div,.savings-row-progress>div)::after{display:none}"), "balkglans verdwijnt in elk thema bij reduced motion");
assert.ok(refinementCss.includes("body.thema-disco,body.thema-disco *,body.thema-disco *::before,body.thema-disco *::after{animation:none!important;transition:none!important}"), "Disco zet alle animaties en transities stil bij reduced motion");
assert.ok(refinementCss.includes("body.thema-disco .disco-confetti{display:none}"), "confetti verdwijnt bij reduced motion");
assert.ok(refinementCss.includes("@media(hover:hover) and (pointer:fine)"), "hoverfeedback is alleen voor precieze desktop pointers actief");
assert.ok(refinementCss.includes("button:not(:disabled):hover{transform:translateY(-2px) scale(1.04)}"), "buttons krijgen een duidelijk zichtbare hover-upscale");
assert.ok(refinementCss.includes(".tabs button:not(.active):not(:disabled):hover{background:var(--slate-200)"), "inactieve tabs krijgen een duidelijke hoverachtergrond");
assert.ok(refinementCss.includes("box-shadow:0 6px 16px rgba(15,23,42,.20)"), "knoppen krijgen een zichtbaarere hover-schaduw");
assert.ok(refinementCss.includes("button:not(:disabled):hover{transform:none}"), "hover-upscale verdwijnt bij reduced motion");
assert.ok(pageSource.includes("--detail-surface:#f8fafc") && pageSource.includes("--detail-surface:#243349"), "maandvlakken hebben een lichtere oppervlakte in licht en donker");
assert.ok(refinementCss.includes("--detail-surface:var(--t-card2)") && refinementCss.includes("--detail-surface-strong:var(--t-border)"), "alle thema's delen de verhoogde maandvlakken");
assert.ok(pageSource.includes(".month-entry{display:flex;") && pageSource.includes("background:var(--detail-surface);box-shadow:0 2px 8px var(--detail-shadow)"), "entries gebruiken zachte vlakken zonder harde rand");
assert.ok(pageSource.includes(".comment-list{display:flex;flex-direction:column;") && pageSource.includes(".comment-bubble.own{align-self:flex-end;"), "comments gebruiken chat-bubbels met een eigen reactie rechts");
assert.ok(pageSource.includes("--comment-own-surface:#f1f5f9") && pageSource.includes("background:var(--comment-own-surface)"), "eigen comments zijn in white mode lichter");
assert.ok(pageSource.includes("max-width:82%;margin:0 .75rem"), "commentbubbels staan minder ver tegen de zijkanten");
assert.ok(pageSource.includes(".detail-popup{position:relative;display:flex;flex-direction:column;height:90vh;max-width:44rem;max-height:90vh;overflow:hidden;padding:0}"), "de maandpopup heeft een vaste hoogte");
assert.ok(pageSource.includes(".detail-popup .card{flex:1;min-height:0;overflow-y:auto;"), "de maandpopup scrolt intern");
assert.ok(pageSource.includes(".detail-close{position:absolute;top:.65rem;right:.65rem;"), "de sluitknop blijft rechtsboven staan");
assert.ok(!refinementCss.includes("--sky:"), "thema's overschrijven de vaste potkleuren niet meer");
assert.ok(context.periodeSlider("10j", "setProjRangeIdx").includes('class="periode-slider" style="width:100%;--periode-pct:75.00%"'), "de periode-vulling volgt de geselecteerde periode");
assert.ok(context.periodeSlider("5j", "setRangeIdx").includes("--periode-pct:62.50%"), "de bestaande periode-schuif blijft ongewijzigd");
const historieSchuif = context.historieSlider("5j");
assert.ok(historieSchuif.includes('class="periode-slider periode-slider-reverse"'), "Historie gebruikt de omgekeerde schuif");
assert.ok(historieSchuif.includes("--periode-pct:40.00%") && historieSchuif.includes('max="5" step="1" value="2"'), "5 jaar staat op de juiste omgekeerde positie");
assert.ok(historieSchuif.includes('class="historie-nu-label"') && historieSchuif.includes('class="historie-selected-label" style="font-size:.8rem;white-space:nowrap">5 jaar</b>'), "nu staat vast rechts en het gekozen label staat links");
const historieTicks = ["alles", "10j", "5j", "1j", "3m", "nu"].map(label => historieSchuif.indexOf(`>${label}</button>`));
assert.ok(historieTicks.every((position, index) => position >= 0 && (index === 0 || position > historieTicks[index-1])), "de stappen lopen van alles links naar nu rechts");
const nuSchuif = context.historieSlider("1m");
assert.ok(nuSchuif.includes("--periode-pct:100.00%") && nuSchuif.includes('max="5" step="1" value="5"') && nuSchuif.includes(">Nu</b>"), "nu staat aan rechts");
const allesSchuif = context.historieSlider("alles");
assert.ok(allesSchuif.includes("--periode-pct:0.00%") && allesSchuif.includes('max="5" step="1" value="0"') && allesSchuif.includes(">Alles</b>"), "alles staat aan links");
const historyRangeContext = makeContext(config);
historyRangeContext.setTab("historie");
historyRangeContext.setHistoryRangeIdx(4);
assert.ok(historyRangeContext.elements.get("app").innerHTML.includes('max="5" step="1" value="4"') && historyRangeContext.elements.get("app").innerHTML.includes(">3 maanden</b>"), "één stap links vanaf nu kiest 3 maanden");
historyRangeContext.setHistoryRangeIdx(5);
assert.ok(historyRangeContext.elements.get("app").innerHTML.includes(">Nu</b>"), "de rechterstap kiest nu");
historyRangeContext.setHistoryRangeIdx(0);
assert.ok(historyRangeContext.elements.get("app").innerHTML.includes(">Alles</b>"), "de meest linkse stap kiest alles");
assert.ok(!pageSource.includes("kerst-decoratie"));
assert.ok(!pageSource.includes("🎄"));
assert.ok(!pageSource.includes("⛄"));
kerstContext.toggleKerst();
assert.strictEqual(kerstContext.api.isKerstModus(), false);
assert.strictEqual(kerstContext.api.getThema(), "licht");
assert.strictEqual(kerstContext.elements.get("kerst-sneeuw").children.length, 0, "sneeuw verdwijnt bij uitzetten");
assert.strictEqual(kerstContext.storage.get("finhub-thema"), "licht");
const legacyKerstContext = makeContext(config, { "finhub-kerst": "1" });
assert.strictEqual(legacyKerstContext.api.getThema(), "kerst", "oude kerst-sleutel migreert naar thema");
const legacyDarkContext = makeContext(config, { "finhub-dark": "1" });
assert.strictEqual(legacyDarkContext.api.getThema(), "donker", "oude dark-sleutel migreert naar thema");
const jaarGrafiek = context.chart([
  {label:"dec 2025", jaar:2025, maand:12, totaal:100},
  {label:"jan 2026", jaar:2026, maand:1, totaal:200},
], [{key:"totaal", name:"Totaal", color:"#2A9AF0"}], {height:300, id:"jaar-test"});
assert.strictEqual((jaarGrafiek.match(/class="jaarlijn"/g) || []).length, 1, "een jaarovergang krijgt precies één verticale jaarlijn");
assert.ok(jaarGrafiek.includes('class="jaarlijn"') && jaarGrafiek.includes('stroke-dasharray="4 4"'), "de jaarlijn blijft een subtiele gestippelde lijn");
const stapelSeries = [
  {key:"smallLiquid", name:"Klein liquide", color:"#111111", liquide:true, stack:"1"},
  {key:"smallNon", name:"Klein niet-liquide", color:"#222222", liquide:false, stack:"1"},
  {key:"bigLiquid", name:"Groot liquide", color:"#333333", liquide:true, stack:"1"},
  {key:"bigNon", name:"Groot niet-liquide", color:"#444444", liquide:false, stack:"1"},
];
const stapelPunten = [
  {label:"m1", jaar:2025, maand:1, smallLiquid:200, smallNon:1000, bigLiquid:800, bigNon:100},
  {label:"m2", jaar:2025, maand:2, smallLiquid:900, smallNon:100, bigLiquid:100, bigNon:1000},
];
assert.strictEqual(JSON.stringify(context.stackOrder(stapelSeries, stapelPunten[0]).map(s => s.key)), '["smallNon","bigNon","bigLiquid","smallLiquid"]', "niet-liquide staat onderop en liquide bovenop, binnen groepen groot naar klein");
assert.strictEqual(JSON.stringify(context.stackOrder(stapelSeries, stapelPunten[1]).map(s => s.key)), '["bigNon","smallNon","smallLiquid","bigLiquid"]', "het laatste punt bepaalt de volgorde van het hele grafiekoverzicht");
const stapelBounds = context.stackLayerBounds(stapelSeries, stapelPunten);
const bound = key => stapelBounds.get(stapelSeries.find(s => s.key === key));
assert.strictEqual(bound("bigNon").lower[0], 0);
assert.strictEqual(bound("bigNon").lower[1], 0, "de grootste niet-liquide pot op het laatste punt blijft overal onderop");
assert.strictEqual(bound("smallNon").lower[0], 100, "de volgorde wisselt niet mee met de saldi per punt");
assert.strictEqual(bound("smallNon").lower[1], 1000);
assert.strictEqual(bound("smallLiquid").lower[0], 1100);
assert.strictEqual(bound("smallLiquid").lower[1], 1100, "ook liquide lagen houden hun vaste plek");
assert.strictEqual(bound("bigLiquid").lower[0], 1300);
assert.strictEqual(bound("bigLiquid").lower[1], 2000);
assert.strictEqual(bound("bigLiquid").upper[0], 2100);
assert.strictEqual(bound("bigLiquid").upper[1], 2100, "de totale stapelhoogte blijft behouden");
const omgekeerdeBounds = context.stackLayerBounds(stapelSeries, stapelPunten.slice().reverse());
const omgekeerdeBound = key => omgekeerdeBounds.get(stapelSeries.find(s => s.key === key));
assert.strictEqual(omgekeerdeBound("smallNon").lower[0], 0, "bij een andere periode bepaalt het nieuwe laatste punt de volgorde");
assert.strictEqual(omgekeerdeBound("bigNon").lower[0], 100);
const stapelSvg = context.chart(stapelPunten, stapelSeries, {height:300, id:"stapel-test"});
assert.strictEqual((stapelSvg.match(/class="stack-layer"/g) || []).length, 4, "elke reeks krijgt een eigen stapellaag");
assert.ok(stapelSvg.includes('data-stack-key="smallNon" data-liquide="false"') && stapelSvg.includes('data-stack-key="smallLiquid" data-liquide="true"'), "lagen dragen hun sleutel en liquiditeit");
const mixedKids = [
  {...config.kids[0], id:"kid_nonliquid", key:"kid_nonliquid", naam:"Niet-liquide kind", liquide:false, inlegKey:"inleg_kid_nonliquid", doelKey:"doel_kid_nonliquid"},
  {...config.kids[0], id:"kid_liquid", key:"kid_liquid", naam:"Liquide kind", liquide:true, inlegKey:"inleg_kid_liquid", doelKey:"doel_kid_liquid"},
];
const mixedContext = makeContext({...config, kids:mixedKids, pots:[], entries:config.entries.map(entry => ({...entry, kid_nonliquid:100, kid_liquid:50})), settings:{...config.settings, inleg_kid_nonliquid:10, doel_kid_nonliquid:1000, inleg_kid_liquid:20, doel_kid_liquid:1000}});
mixedContext.setTab("historie");
const mixedHistoryHtml = mixedContext.elements.get("app").innerHTML;
assert.ok(mixedHistoryHtml.includes('data-stack-key="kidsNietLiquide" data-liquide="false"'), "Historie splitst niet-liquide kinderpotjes af");
assert.ok(mixedHistoryHtml.includes('data-stack-key="kidsLiquide" data-liquide="true"'), "Historie splitst liquide kinderpotjes af");
mixedContext.setTab("projectie");
const mixedProjectieHtml = mixedContext.elements.get("app").innerHTML;
assert.ok(mixedProjectieHtml.includes('data-stack-key="kidsNietLiquide" data-liquide="false"'), "Projectie splitst niet-liquide kinderpotjes af");
assert.ok(mixedProjectieHtml.includes('data-stack-key="kidsLiquide" data-liquide="true"'), "Projectie splitst liquide kinderpotjes af");
mixedContext.toggleSeries("kids");
const mixedProjectieZonderKidsHtml = mixedContext.elements.get("app").innerHTML;
assert.ok(!mixedProjectieZonderKidsHtml.includes('data-stack-key="kidsNietLiquide"') && !mixedProjectieZonderKidsHtml.includes('data-stack-key="kidsLiquide"'), "de gezamenlijke projectie-toggle verbergt beide kinderpotlagen");
assert.ok(legacyDarkContext.elements.get("app").innerHTML.includes('class="bar noodbuffer-voortgang"'), "de noodbufferbalk heeft een eigen dark-mode track");
assert.ok(legacyDarkContext.elements.get("app").innerHTML.includes('class="bar hypotheek-compact-voortgang"'), "de ingeklapte hypotheekbalk behoudt zijn eigen class");
const openHypoDarkContext = makeContext(config, { "finhub-dark": "1", "finhub-ui-hypo": "1" });
assert.ok(openHypoDarkContext.elements.get("app").innerHTML.includes('class="bar hypotheek-voortgang"'), "ook de uitgeklapte hypotheekbalk heeft een eigen dark-mode track");
const rozeContext = makeContext(config, { "finhub-thema": "roze" });
assert.strictEqual(rozeContext.api.getThema(), "roze");
assert.strictEqual(rozeContext.api.isKerstModus(), false);
assert.strictEqual(rozeContext.elements.get("kerst-sneeuw").children.length, 0, "geen sneeuw buiten kerst");
rozeContext.setThema("ocean");
assert.strictEqual(rozeContext.api.getThema(), "ocean");
assert.strictEqual(rozeContext.storage.get("finhub-thema"), "ocean");
// Release-notes per grote versie (terugkerende gebruiker = welcome al afgerond)
const WELCOME_DONE = { "financiele-hub-welcome-done": "1" };
assert.strictEqual(context.api.groteVersie("v1.7.4"), "v1.7");
assert.strictEqual(context.api.groteVersie("v1.8"), "v1.8");
assert.strictEqual(context.api.groteVersie("v1.8.2"), "v1.8");
assert.ok(Array.isArray(context.api.getReleaseNotes()["v1.7"]) && context.api.getReleaseNotes()["v1.7"].length > 0);
const notesContext = makeContext(config, WELCOME_DONE);
assert.strictEqual(notesContext.api.getNotesOpen(), true, "notes openen automatisch bij een niet-gezien grote versie");
assert.ok(notesContext.elements.get("app").innerHTML.includes("Wat is er nieuw in v1.8?"));
assert.ok(notesContext.elements.get("app").innerHTML.includes("welcome-overlay"), "notes gebruiken de blur-overlay");
notesContext.sluitReleaseNotes();
assert.strictEqual(notesContext.api.getNotesOpen(), false);
assert.strictEqual(notesContext.storage.get("finhub-notes-seen"), "v1.8");
assert.ok(!notesContext.elements.get("app").innerHTML.includes("Wat is er nieuw in"));
const notesSeenContext = makeContext(config, { ...WELCOME_DONE, "finhub-notes-seen": "v1.8" });
assert.strictEqual(notesSeenContext.api.getNotesOpen(), false, "eerder geziene notes blijven dicht");
notesSeenContext.toonReleaseNotes();
assert.strictEqual(notesSeenContext.api.getNotesOpen(), true, "notes zijn handmatig te heropenen");
notesSeenContext.sluitReleaseNotes();
const notesWelcomeContext = makeContext(config);
assert.strictEqual(notesWelcomeContext.api.getNotesOpen(), false, "bij een nieuwe installatie gaat de welcome vóór de notes");
// Gezinsnaam en icoon (gesynchroniseerde settings, runtime-config als fallback)
const gezinStandaard = context.api.familieGegevens({});
assert.strictEqual(gezinStandaard.label, "Testfamilie");
assert.strictEqual(gezinStandaard.icoon, "🏠");
const gezinVos = context.api.familieGegevens({familyLabel:"🦊 Familie de Vos"});
assert.strictEqual(gezinVos.label, "Familie de Vos", "emoji-voorvoegsel wordt als icoon hergebruikt");
assert.strictEqual(gezinVos.icoon, "🦊");
const gezinExpliciet = context.api.familieGegevens({familyLabel:"Familie de Vos", familyIcon:"❤️"});
assert.strictEqual(gezinExpliciet.label, "Familie de Vos");
assert.strictEqual(gezinExpliciet.icoon, "❤️", "expliciet icoon wint");
const gezinLeeg = context.api.familieGegevens({familyLabel:"  "});
assert.strictEqual(gezinLeeg.label, "Testfamilie", "lege naam valt terug op config");
assert.strictEqual(gezinLeeg.icoon, "🏠");
assert.ok(context.api.GEZIN_ICONEN.includes("🦊"));
const overzichtHtml = context.elements.get("app").innerHTML;
assert.ok(overzichtHtml.includes('<h1 style="margin:0">Financiële Hub</h1>'), "appnaam is de grote h1");
assert.ok(overzichtHtml.includes("🏠 Testfamilie"), "familienaam met icoon staat klein onder de appnaam");
assert.ok(overzichtHtml.includes('onclick="toggleBuffer()"'), "noodbuffer heeft een inklap-pijltje");
for(const fn of ["toggleBuffer", "toggleBeleggingen", "toggleHypo", "toggleInzichten"]){
  assert.ok(overzichtHtml.includes(`data-inklapbaar onclick="handleInklapClick(event, this, ${fn})"`), `${fn} is via de hele kaart te bedienen`);
}
assert.ok(overzichtHtml.includes('class="updatepanel" data-inklapbaar onclick="toggleUpdatePaneelFromPanel(event)"'), "ook het updatepaneel is via de hele kaart te bedienen");
assert.ok(!overzichtHtml.includes("toggleInfo('buffer')"), "noodbuffer heeft geen informatieknop meer");
assert.ok(overzichtHtml.includes('id="noodbuffer-details"'), "desktop toont standaard de buffer details");
assert.ok(overzichtHtml.includes("Aanvulling zodra de noodbuffer op doel is."));
assert.ok(!overzichtHtml.includes('<span class="muted">Aanvulling</span>'), "zolang de buffer niet op doel is wordt nog geen inleg getoond");
assert.ok(!overzichtHtml.includes("groeit vrij") && !overzichtHtml.includes("Vaste aanvulling"), "oude spaarlabels zijn weg");
context.toggleBuffer();
const bufferIngeklaptHtml = context.elements.get("app").innerHTML;
assert.strictEqual(context.api.isBufferOpen(), false);
assert.ok(!bufferIngeklaptHtml.includes('id="noodbuffer-details"'), "ingeklapt verbergt de individuele bufferdelen");
assert.strictEqual(context.storage.get("finhub-ui-buffer"), "0", "buffer-inklappen wordt onthouden");
context.toggleBuffer();
assert.ok(context.elements.get("app").innerHTML.includes('id="noodbuffer-details"'), "uitvouwen toont de bufferdelen weer");
const bufferDoelContext = makeContext({...config, settings:{...config.settings, bufferDoel:300}});
const bufferDoelHtml = bufferDoelContext.elements.get("app").innerHTML;
assert.ok(/<span class="muted">Aanvulling<\/span><span>\+€\s*150\/m<\/span>/.test(bufferDoelHtml), "volle buffer toont de daadwerkelijke aanvulling");
assert.ok(!bufferDoelHtml.includes("Aanvulling zodra de noodbuffer op doel is."), "uitleg verdwijnt zodra de buffer op doel is");
const beleggingenContext = makeContext(config);
const beleggingenHtml = beleggingenContext.elements.get("app").innerHTML;
assert.ok(beleggingenHtml.includes('onclick="toggleBeleggingen()"'), "beleggingen heeft een inklap-pijltje");
assert.ok(beleggingenHtml.includes('id="beleggingen-details"'), "desktop toont standaard de beleggingsdetails");
assert.ok(!beleggingenHtml.includes('>pensioenpot</span>'), "de pensioenpot-tag is verwijderd");
beleggingenContext.toggleBeleggingen();
const beleggingenIngeklaptHtml = beleggingenContext.elements.get("app").innerHTML;
assert.strictEqual(beleggingenContext.api.isBeleggingenOpen(), false);
assert.ok(!beleggingenIngeklaptHtml.includes('id="beleggingen-details"'), "ingeklapt verbergt BUX en ING");
assert.ok(!beleggingenIngeklaptHtml.includes("toggleInfo"), "de informatieknop is verwijderd");
assert.ok(!beleggingenIngeklaptHtml.includes("Dit is jullie pensioenpot voor later."), "de oude infonote is verwijderd");
assert.strictEqual(beleggingenContext.storage.get("finhub-ui-beleggingen"), "0", "beleggingen-inklappen wordt onthouden");
context.setSettings({familyLabel:"Familie de Vos", familyIcon:"🦊"});
assert.strictEqual(context.api.getState().settings.familyLabel, "Familie de Vos");
assert.strictEqual(context.api.getState().settings.familyIcon, "🦊");
assert.ok(context.elements.get("app").innerHTML.includes("🦊 Familie de Vos"), "header volgt de nieuwe familienaam en icoon");
// Mobiel compact: inklapbare secties met kerncijfer en compacte potrijen (eigen context)
const uiContext = makeContext(config);
assert.strictEqual(uiContext.api.isInzichtenOpen(), true, "desktop: insights standaard open");
uiContext.toggleInzichten();
assert.strictEqual(uiContext.api.isInzichtenOpen(), false);
assert.strictEqual(uiContext.storage.get("finhub-ui-inzichten"), "0", "inklappen wordt onthouden");
const ingeklaptHtml = uiContext.elements.get("app").innerHTML;
assert.ok(!ingeklaptHtml.includes("insight-health-list"), "ingeklapt: geen gezondheidsrijen");
assert.ok(ingeklaptHtml.includes("op orde"), "kerncijfer blijft in de kop zichtbaar");
assert.strictEqual((ingeklaptHtml.match(/class="gezondheid-dot"/g) || []).length, 3, "ingeklapt toont drie gezondheidsstippen");
assert.ok(ingeklaptHtml.includes("#ef4444") && ingeklaptHtml.includes("#10b981"), "stipkleuren volgen de echte signalen");
assert.ok(!ingeklaptHtml.includes(">Gezondheid</span>"), "de Gezondheid-capsule is weg");
assert.strictEqual(uiContext.api.isPotjesCompact(), false, "desktop: potjes standaard als kaarten");
uiContext.setPotjesCompact(true);
assert.strictEqual(uiContext.storage.get("finhub-ui-potjes"), "compact");
const compactHtml = uiContext.elements.get("app").innerHTML;
assert.ok(compactHtml.includes("togglePotRow"), "compacte potrijen zijn uitklapbaar");
assert.ok(compactHtml.includes('data-inklapbaar onclick="handleInklapClick(event, this, togglePotRow, &quot;'), "ook de voortgangsbalk van een compacte potrij toggelt");
assert.ok(!compactHtml.includes("savings-card-header"), "compact: geen volledige kaarten");
assert.ok(compactHtml.includes('class="savings-row-progress" style="height:3px;background:var(--pot-track)"'), "de niet-gevulde balktrack gebruikt de lichtere themakleur");
assert.ok(!compactHtml.includes("height:3px;background:rgb(83,25,54)"), "de compacte balktrack is niet meer donkerder gemaakt met de potkleur");
assert.ok(indexSource.includes("--pot-track:#475569") && indexSource.includes("--pot-track:#3b5478") && indexSource.includes("--pot-track:#55367d"), "ook donkere thema's hebben een zichtbaar lichtere compacttrack");
const uiKidId = uiContext.api.getKids()[0].id;
uiContext.togglePotRow("kid", uiKidId);
assert.ok(uiContext.elements.get("app").innerHTML.includes("savings-card-header"), "uitgeklapte rij toont de volledige kaart");
assert.ok(uiContext.elements.get("app").innerHTML.includes('data-inklapbaar onclick="handleInklapClick(event, this, togglePotRow, &quot;'), "de uitgeklapte potkaart is ook via niet-interactieve delen te sluiten");
assert.ok(uiContext.elements.get("app").innerHTML.includes("Nog "), "kerncijfer in de ingeklapte hypotheek-kop");
assert.ok(uiContext.elements.get("app").innerHTML.includes('class="bar hypotheek-compact-voortgang"'), "ingeklapt toont een hypotheekbalk");
assert.ok(uiContext.elements.get("app").innerHTML.includes('aria-valuenow="50"'), "de hypotheekbalk gebruikt de echte betalingsvoortgang");
assert.ok(uiContext.elements.get("app").innerHTML.includes("background:var(--slate-400)"), "de compacte hypotheekbalk is grijs");
uiContext.toggleHypo();
assert.ok(!uiContext.elements.get("app").innerHTML.includes("hypotheek-compact-voortgang"), "de compacte balk verdwijnt bij uitvouwen");
assert.strictEqual(uiContext.storage.get("finhub-ui-hypo"), "1", "hypotheek-inklappen wordt onthouden");
uiContext.toggleHypo();
assert.strictEqual(uiContext.storage.get("finhub-ui-hypo"), "0");
uiContext.setTab("historie");
uiContext.toggleHistChart();
assert.strictEqual(uiContext.api.isHistChartOpen(), false);
assert.strictEqual(uiContext.storage.get("finhub-ui-histchart"), "0");
uiContext.setTab("projectie");
uiContext.toggleProjChart();
assert.strictEqual(uiContext.api.isProjChartOpen(), false);
assert.strictEqual(uiContext.storage.get("finhub-ui-projchart"), "0");
const aannamesContext = makeContext(config);
aannamesContext.setTab("projectie");
assert.strictEqual(aannamesContext.api.isAannamesOpen(), true, "Aannames is op desktop standaard open");
assert.ok(aannamesContext.elements.get("app").innerHTML.includes('data-inklapbaar onclick="handleInklapClick(event, this, toggleAannames)"'), "Aannames is via de hele kaart inklapbaar");
assert.ok(aannamesContext.elements.get("app").innerHTML.includes('id="rendement"'), "open Aannames toont de instellingen");
aannamesContext.toggleAannames();
assert.strictEqual(aannamesContext.api.isAannamesOpen(), false);
assert.strictEqual(aannamesContext.storage.get("finhub-ui-aannames"), "0", "Aannames-inklappen wordt onthouden");
assert.ok(!aannamesContext.elements.get("app").innerHTML.includes('id="rendement"'), "ingeklapt Aannames verbergt de instellingen");
assert.ok(aannamesContext.elements.get("app").innerHTML.includes("5% rendement"), "ingeklapt Aannames toont het rendement als kerncijfer");
aannamesContext.toggleAannames();
assert.strictEqual(aannamesContext.storage.get("finhub-ui-aannames"), "1");
const aannamesDichtContext = makeContext(config, { "finhub-ui-aannames": "0" });
aannamesDichtContext.setTab("projectie");
assert.strictEqual(aannamesDichtContext.api.isAannamesOpen(), false, "de opgeslagen Aannames-voorkeur wordt bij het laden gebruikt");
assert.ok(uiContext.elements.get("app").innerHTML.includes("header-totaal-rij"), "totaal/YTD-rij heeft een class zodat YTD op mobiel eronder kan");
const overviewHtml = context.elements.get("app").innerHTML;
assert.ok(overviewHtml.length > 1000, "render genereert HTML");
assert.ok(overviewHtml.includes('class="grid g3 vaste-potten"'), "de drie vaste potten delen een compacte mobiele layout");
assert.ok(overviewHtml.includes("Inzichten"));
assert.ok(overviewHtml.indexOf("Hypotheek") < overviewHtml.indexOf("<h3>Inzichten</h3>"));
assert.ok(overviewHtml.indexOf("<h3>Inzichten</h3>") < overviewHtml.indexOf("footer-version"));
assert.ok(!overviewHtml.includes(">Gezondheid</span>"), "de Gezondheid-capsule is ook uitgeklapt weg");
assert.ok(!overviewHtml.includes('class="gezondheid-dots"'), "statusstippen zijn alleen voor de ingeklapte kop");
assert.ok(overviewHtml.includes("insight-health-list"));
assert.ok(overviewHtml.includes("insight-health-goed"));
assert.ok(overviewHtml.includes("insight-health-laag"));
assert.ok(overviewHtml.includes("Aandacht:</b><span>Liquide spaargeld verder opbouwen.</span>"));
assert.ok(overviewHtml.includes("Sterk:</b><span>Vermogen boven de mediaan.</span>"));
assert.ok(overviewHtml.includes("Mediaan Nederland · alle huishoudens"));
assert.ok(!overviewHtml.includes("Vergelijking met Nederland"));
assert.ok(!overviewHtml.includes("insight-compare-row"));
assert.ok(!overviewHtml.includes("Groei dit jaar"));
assert.ok(!overviewHtml.includes("Direct beschikbaar"));
assert.ok(overviewHtml.includes('<div class="muted">Niet liquide</div>'));
assert.ok(overviewHtml.includes('class="grid vermogen-grid"'), "vermogensblokken hebben een eigen responsive grid");
assert.ok(overviewHtml.includes("Totaal vermogen exclusief overwaarde"));
assert.ok(overviewHtml.includes("Totaal vermogen inclusief overwaarde"));
assert.ok(overviewHtml.includes("Overwaarde:"), "het inclusieve blok vermeldt de overwaarde");
assert.strictEqual((overviewHtml.match(/class="vermogen-icoon"/g) || []).length, 2, "beide liquiditeitsblokken hebben een icoon");
assert.ok(!overviewHtml.includes("Beleggingen en spaarpotjes voor later"), "uitleg onder niet-liquide is verwijderd");
assert.ok(!overviewHtml.includes("noodbuffer + spaargeld"), "uitleg onder liquide is verwijderd");
assert.ok(overviewHtml.includes("settings-gear"));
assert.ok(overviewHtml.includes("footer-version"));
assert.ok(!overviewHtml.includes("fictieve beleggingsbenchmark"));
assert.ok(!overviewHtml.includes("fictieve vermogensbenchmark"));
assert.ok(!overviewHtml.includes("BUX + ING ·"));
assert.strictEqual(context.api.inzichtBenchmark({}).vermogen, 135500);
assert.strictEqual(context.api.inzichtBenchmark({}).liquide, 21500);
assert.strictEqual(context.api.inzichtBenchmark({inzichtLeeftijd:40}).vermogen, 120100);
assert.strictEqual(context.api.inzichtBenchmark({inzichtLeeftijd:40}).liquide, 15200);
assert.strictEqual(context.api.gezondheidSignaal(100, 100).niveau, "goed");
assert.strictEqual(context.api.gezondheidSignaal(75, 100).niveau, "medium");
assert.strictEqual(context.api.gezondheidSignaal(49, 100).niveau, "laag");
assert.strictEqual(context.api.gezondheidSignaal(0, 0).niveau, "neutraal");
assert.strictEqual(context.api.gezondheidSignaal(75, 100).verhouding, .75);
assert.ok(!pageSource.includes("insight-compare-row"));
assert.ok(pageSource.includes(".insight-health-medium"));
const eigenBenchmark = context.api.inzichtBenchmark({inzichtLeeftijd:40, inzichtMediaanVermogen:99000, inzichtMediaanLiquide:12000, inzichtMediaanBeleggingen:6800, inzichtBenchmarkLabel:"Eigen groep"});
assert.strictEqual(eigenBenchmark.vermogen, 99000);
assert.strictEqual(eigenBenchmark.liquide, 12000);
assert.strictEqual(eigenBenchmark.beleggingen, 6800);
assert.strictEqual(eigenBenchmark.label, "Eigen groep");
assert.strictEqual(context.api.nietLiquideSavingsTotal(context.api.getState().entries[1]), 50);
assert.strictEqual(liquideKidContext.api.nietLiquideSavingsTotal(liquideKidContext.api.getState().entries[1]), 0);
assert.ok(context.api.signedEur(-500).includes("−"));
assert.ok(!context.elements.get("app").innerHTML.includes("Fictieve spaarnotitie"), "ook de spaar-infonotitie is weg");
assert.strictEqual(context.api.entryTotal(config.entries[1]), 1550);
assert.strictEqual(context.api.bufferTotal(config.entries[1]), 300);
assert.strictEqual(context.api.kidsTotal(config.entries[1]), 50);
assert.strictEqual(context.api.totalInleg(config.settings), 210);
const next = context.api.expectedNext(config.entries[1], config.settings, 2025, 3);
assert.strictEqual(next.bufferA, 300);
assert.strictEqual(next.bufferB, 150);
assert.strictEqual(next.kidA, 60);
assert.strictEqual(next.bux, 420);
assert.strictEqual(next.ing, 530);
const projection = context.api.potVooruit(config.entries[1], config.settings);
assert.ok(projection.length > 12);
assert.ok(Number.isFinite(projection[0].forecast));
const projectionWithStorting = context.api.potVooruit(config.entries[1], { ...config.settings, stortingSim: true });
assert.strictEqual(projectionWithStorting[1].spaarFc - projection[1].spaarFc, 100);
// Buffer-overflow: als de inleg de buffer net vols maakt, moet de rest naar spaar gaan
const overflowEntry = { ...config.entries[1], bufferA: 950, bufferB: 0, spaar: 0 };
const overflowSettings = { ...config.settings, bufferDoel: 1000, inlegA: 100, inlegB: 0, inlegBux: 0, inlegIng: 0, rendement: 0 };
const overflowProjection = context.api.potVooruit(overflowEntry, overflowSettings);
assert.strictEqual(overflowProjection[1].bufferFc, 1000, "buffer wordt aangevuld tot doel");
assert.strictEqual(overflowProjection[1].spaarFc, 50, "overflow van 50 gaat naar spaar en gaat niet verloren");
const csv = context.api.toCsv(config.entries);
assert.ok(csv.startsWith("jaar;maand;bufferA;bufferB;spaar;bux;ing;kidA"));
const parsed = context.api.parseCsv(csv);
assert.strictEqual(parsed.length, 2);
assert.strictEqual(parsed[1].bufferA, 200);
assert.strictEqual(parsed[1].bufferB, 100);
assert.strictEqual(parsed[1].kidA, 50);
assert.strictEqual(context.api.hypoLooptijdMaanden({ hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0 }), 12);
assert.strictEqual(context.api.hypoRestAutomatisch({ hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0, hypoStartJaar: 2020, hypoRest: 1200 }, 2020, 12), 100);
assert.strictEqual(context.api.hypoRestAutomatisch({ hypoOrigineel: 1200, hypoMaandlast: 100, hypoRente: 0, hypoStartJaar: 2020, hypoRest: 1200 }, 2021, 1), 0);

context.setTab("inleg");
const inlegHtml = context.elements.get("app").innerHTML;
assert.strictEqual((inlegHtml.match(/rgba\(42,154,240,0\.35\)/g) || []).length, 2, "beide bufferrijen hebben een blauwe rand");
assert.strictEqual((inlegHtml.match(/rgba\(42,154,240,0\.07\)/g) || []).length, 2, "beide bufferrijen hebben een blauwe achtergrond");
assert.strictEqual((inlegHtml.match(/background:#2A9AF0;flex:none\"><\/span>Buffer /g) || []).length, 2, "beide noodbuffers gebruiken de vaste blauwe kleur");
assert.ok(!inlegHtml.includes('background:#EC4899;flex:none"></span>Buffer '), "een profielkleur verandert de bufferkleur niet");
assert.ok(inlegHtml.includes("background:#EC4899"));
assert.ok(inlegHtml.includes("ING (belegd)"));
assert.ok(inlegHtml.includes("Tik om de bedragen aan te passen."));
assert.ok(!inlegHtml.includes("De vastlegdag is de"));
assert.ok(!inlegHtml.includes("#9734B5"));
const zeroInlegContext = makeContext({...config, settings:{...config.settings, inlegA:0, inlegB:0, inlegBux:0, inlegIng:0, inlegKidA:0, spaarInleg:0}});
const zeroOverviewHtml = zeroInlegContext.elements.get("app").innerHTML;
assert.ok(!/\+\s*€\s*0/.test(zeroOverviewHtml), "nul-inleg toont geen +€0/m op het overzicht");
zeroInlegContext.setTab("inleg");
const zeroInlegHtml = zeroInlegContext.elements.get("app").innerHTML;
assert.ok(!zeroInlegHtml.includes('class="inleg-value"'), "nul-inleg toont geen bedragstekst op het tabblad Inleg");
zeroInlegContext.setEditInleg(true);
const zeroInlegEditHtml = zeroInlegContext.elements.get("app").innerHTML;
assert.strictEqual((zeroInlegEditHtml.match(/class="inleg-input"[^>]*value="0"/g) || []).length, 6, "bewerken behoudt zichtbare nulwaarden in alle invoervelden");
assert.ok(context.api.collapseIcon(false).includes("◀"));
assert.ok(context.api.collapseIcon(true).includes("▼"));
const inklapContext = makeContext(config);
const inklapRoot = {};
const klikOpKaart = { defaultPrevented:false, target:{ closest:() => inklapRoot } };
inklapContext.handleInklapClick(klikOpKaart, inklapRoot, inklapContext.toggleBuffer);
assert.strictEqual(inklapContext.api.isBufferOpen(), false, "klik op een niet-interactief kaartdeel klapt in");
inklapContext.handleInklapClick(klikOpKaart, inklapRoot, inklapContext.toggleBuffer);
assert.strictEqual(inklapContext.api.isBufferOpen(), true, "klik op een niet-interactief kaartdeel klapt uit");
inklapContext.handleInklapClick({ target:{ closest:() => ({}) } }, inklapRoot, inklapContext.toggleBuffer);
assert.strictEqual(inklapContext.api.isBufferOpen(), true, "interactieve kinderen toggelen de kaart niet");
inklapContext.handleInklapClick({ defaultPrevented:true, target:{ closest:() => inklapRoot } }, inklapRoot, inklapContext.toggleBuffer);
assert.strictEqual(inklapContext.api.isBufferOpen(), true, "reeds afgehandelde clicks toggelen de kaart niet");
const buitenPaneel = {}, binnenPaneel = {};
let genesteTeller = 0;
const genesteToggle = () => { genesteTeller++; };
inklapContext.handleInklapClick({ target:{ closest:() => binnenPaneel } }, buitenPaneel, genesteToggle);
assert.strictEqual(genesteTeller, 0, "een genest paneel toggelt niet ook het bovenliggende paneel");
inklapContext.handleInklapClick({ target:{ closest:() => binnenPaneel } }, binnenPaneel, genesteToggle);
assert.strictEqual(genesteTeller, 1, "het geneste paneel toggelt zelf wel");
assert.strictEqual(context.inklapAttrs("setOpnameOpen", true), 'data-inklapbaar onclick="handleInklapClick(event, this, setOpnameOpen, true)"');
assert.ok(context.inklapAttrs("togglePotRow", "kid", "kid_A").includes("&quot;kid&quot;, &quot;kid_A&quot;"), "potargumenten worden veilig geserialiseerd");
context.setTab("historie");
const historyHtml = context.elements.get("app").innerHTML;
assert.ok(historyHtml.includes('data-inklapbaar onclick="handleInklapClick(event, this, toggleHistChart)"'), "de historie-grafiek is via de hele kaart te bedienen");
assert.ok(historyHtml.includes('class="periode-slider periode-slider-reverse"') && historyHtml.includes("setHistoryRangeIdx"), "Historie gebruikt de omgekeerde periode-schuif");
assert.ok(historyHtml.includes('data-stack-key="kids" data-liquide="false"'), "kinderpotjes met gelijke liquiditeit blijven één niet-liquide laag");
assert.ok(historyHtml.includes("history-month"));
assert.ok(historyHtml.includes("history-meta"));
assert.ok(historyHtml.includes('title="1 opmerking"'));
assert.ok(historyHtml.includes('title="2 mijlpalen"'));
assert.ok(!historyHtml.includes("💬 1</span>"));
assert.ok(!historyHtml.includes("🎉 2</span>"));
assert.ok(!historyHtml.includes('onclick="exportCsv()"'));
assert.ok(!historyHtml.includes('onclick="toggleCsv()"'));
const langeHistorieContext = makeContext({...config, entries:[
  ...config.entries,
  ...Array.from({length:12}, (_, i) => ({
    id:`extra-${i}`, jaar:2025+Math.floor((i+2)/12), maand:(i+2)%12+1,
    bufferA:100+i, bufferB:50+i, spaar:200+i, bux:300+i, ing:400+i, kidA:25+i, updatedAt:i+3,
  })),
]});
langeHistorieContext.setTab("historie");
assert.ok(langeHistorieContext.elements.get("app").innerHTML.includes('data-inklapbaar onclick="handleInklapClick(event, this, setHistMeer, true)"'), "een lange historie is via de hele kaart uit te klappen");
langeHistorieContext.setHistMeer(true);
assert.ok(langeHistorieContext.elements.get("app").innerHTML.includes('data-inklapbaar onclick="handleInklapClick(event, this, setHistMeer, false)"'), "een uitgeklapte lange historie is via de hele kaart in te klappen");
const popupContext = makeContext(config);
const navButton = (html, label) => html.match(new RegExp(`<button[^>]*aria-label="${label}(?: · [^"]+)?"[^>]*>`))?.[0] || "";
popupContext.setTab("historie");
popupContext.openDetail("one");
const firstMonthPopupHtml = popupContext.elements.get("app").innerHTML;
assert.ok(firstMonthPopupHtml.includes('onclick="openDetail(\'two\')"'), "de volgende-knop opent de volgende maand");
assert.ok(navButton(firstMonthPopupHtml, "Vorige maand").includes("disabled"), "de eerste maand heeft geen vorige maand");
popupContext.openDetail("two");
const monthPopupHtml = popupContext.elements.get("app").innerHTML;
const monthNavHtml = monthPopupHtml.match(/<nav class="month-nav"[\s\S]*?<\/nav>/)?.[0] || "";
assert.ok(monthNavHtml.includes("month-nav-prev") && monthNavHtml.includes("month-nav-title") && monthNavHtml.includes("month-nav-next"), "de maandnavigatie heeft drie vaste onderdelen");
assert.ok(monthNavHtml.indexOf("month-nav-prev") < monthNavHtml.indexOf("month-nav-title") && monthNavHtml.indexOf("month-nav-title") < monthNavHtml.indexOf("month-nav-next"), "de maandnaam staat tussen vorige en volgende");
assert.ok(monthNavHtml.includes('<h3 class="month-nav-title"><span>feb 2025</span>'), "de maandnaam staat in de centrale navigatierij");
assert.ok(monthPopupHtml.includes('class="month-entry"') && monthPopupHtml.includes('class="month-entry month-entry-total"'), "de maandentries en het totaal gebruiken de nieuwe vlakken");
assert.ok(monthPopupHtml.includes('class="comment-bubble own"') && monthPopupHtml.includes('class="comment-text"'), "de bestaande comment verschijnt als chat-bubbel");
assert.ok(monthPopupHtml.includes('class="sluit detail-close" onclick="closeDetail()" aria-label="Sluiten"'), "de maandpopup heeft een eigen sluitknop rechtsboven");
assert.ok(monthPopupHtml.includes('class="welcome-card detail-popup"'), "historie opent een blur-popup");
assert.ok(monthPopupHtml.includes('role="dialog"'));
assert.ok(monthPopupHtml.includes("Fictieve testopmerking"), "de popup bevat de bestaande maandinformatie");
assert.ok(monthPopupHtml.includes("Opmerkingen") && monthPopupHtml.includes("Bedragen aanpassen"));
assert.ok(monthPopupHtml.includes("history-month"), "de historie blijft onder de popup zichtbaar");
assert.ok(monthPopupHtml.includes('onclick="openDetail(\'one\')"'), "de vorige-knop opent de vorige maand");
const upcomingFromHistory = popupContext.api.getState().vooruit;
assert.ok(upcomingFromHistory, "de maandreeks bevat ook de komende inleg");
assert.ok(monthPopupHtml.includes(`onclick="openDetail('${upcomingFromHistory.id}')"`), "vanuit de laatste historie maand is de komende maand te openen");
popupContext.setDetailEdit(true);
const monthEditHtml = popupContext.elements.get("app").innerHTML;
assert.strictEqual((monthEditHtml.match(/onclick="saveDetail\(\)"/g) || []).length, 1, "bewerken heeft precies één accepterknop");
assert.ok(monthEditHtml.includes("Nieuwe waarden accepteren"));
assert.ok(!monthEditHtml.includes("Opslaan (stap 2)") && !monthEditHtml.includes("Bedragen aanpassen"), "de dubbele opslaanbediening is verdwenen");
assert.ok(navButton(monthEditHtml, "Vorige maand").includes("disabled") && navButton(monthEditHtml, "Volgende maand").includes("disabled"), "maandwissel is tijdens bewerken uitgeschakeld");
const detailKeys = ["bufferA", "bufferB", "spaar", "bux", "ing", "kidA"];
const detailOriginal = popupContext.api.getState().entries.find(entry => entry.id === "two");
for(const key of detailKeys) popupContext.document.getElementById(`ed-${key}`).value = String(detailOriginal[key]);
popupContext.document.getElementById("ed-spaar").value = "350";
popupContext.saveDetail();
const detailSaved = popupContext.api.getState().entries.find(entry => entry.id === "two");
assert.strictEqual(detailSaved.spaar, 350, "de accepterknop slaat de nieuwe waarden op");
assert.strictEqual(detailSaved.bufferA, 200);
assert.strictEqual(detailSaved.kidA, 50, "ongewijzigde waarden blijven behouden");
assert.ok(popupContext.elements.get("app").innerHTML.includes("Wijzigingen in feb 2025 opgeslagen."));
popupContext.closeDetail();
assert.ok(!popupContext.elements.get("app").innerHTML.includes("detail-popup"), "sluiten verwijdert de popup");
popupContext.setTab("inleg");
const futureEntry = popupContext.api.getState().vooruit;
assert.ok(futureEntry, "er is een toekomstige maand om te openen");
popupContext.openDetail(futureEntry.id);
const futurePopupHtml = popupContext.elements.get("app").innerHTML;
assert.ok(futurePopupHtml.includes('class="welcome-card detail-popup"'), "ook komende inleg opent dezelfde popup");
assert.ok(futurePopupHtml.includes("komende inleg") && futurePopupHtml.includes("Bedragen aanpassen"));
assert.ok(futurePopupHtml.includes("Komende inleg"), "de komende maand blijft onder de popup zichtbaar");
assert.ok(futurePopupHtml.includes('onclick="openDetail(\'two\')"'), "vanuit de komende maand is de vorige maand te openen");
assert.ok(navButton(futurePopupHtml, "Volgende maand").includes("disabled"), "de laatste maand heeft geen volgende maand");
popupContext.setTab("overzicht");
assert.ok(!popupContext.elements.get("app").innerHTML.includes("detail-popup"), "een tabwissel sluit de popup");
const cristineContext = makeContext({
  ...config,
  people: config.people.map(person => person.key === "personB" ? {...person, naam:"Cristine"} : person),
  entries: config.entries.map(entry => ({...entry, comments:[{id:"cristine-comment", door:"Cristine", tekst:"Roze profiel"}]})),
});
const cristineOverviewHtml = cristineContext.elements.get("app").innerHTML;
assert.ok(cristineOverviewHtml.includes("<b>Cristine</b>") && cristineOverviewHtml.includes("background:#2A9AF0"), "Noodbuffer in Overzicht blijft blauw");
cristineContext.setTab("historie");
cristineContext.openDetail("two");
const cristineHtml = cristineContext.elements.get("app").innerHTML;
assert.ok(cristineHtml.includes('class="avatar" style="background:#EC4899"'), "Cristine gebruikt haar standaard roze profielkleur in comments");
assert.ok(cristineHtml.includes('class="comment-bubble"'), "een comment van een ander profiel blijft een eigen bubbel");
cristineContext.setTab("inleg");
const cristineInlegHtml = cristineContext.elements.get("app").innerHTML;
assert.ok(cristineInlegHtml.includes("Buffer Cristine") && cristineInlegHtml.includes("background:#2A9AF0"), "Noodbuffer in Inleg blijft blauw");
context.toggleUpdatePaneel();
assert.strictEqual(context.api.isUpdatePaneelDicht(), true);
context.toggleUpdatePaneelFromPanel({ target: { closest: () => null } });
assert.strictEqual(context.api.isUpdatePaneelDicht(), false);
context.toggleUpdatePaneelFromPanel({ target: { closest: () => null } });
assert.strictEqual(context.api.isUpdatePaneelDicht(), true, "een open updatepaneel klapt ook via de kaart zelf in");
context.toggleUpdatePaneelFromPanel({ target: { closest: () => ({}) } });
assert.strictEqual(context.api.isUpdatePaneelDicht(), true);
context.handleUpdatePaneelKeydown({ key: "Enter", target: { closest: () => ({}) }, preventDefault() {} });
assert.strictEqual(context.api.isUpdatePaneelDicht(), true);
context.handleUpdatePaneelKeydown({ key: "Enter", target: { closest: () => null }, preventDefault() {} });
assert.strictEqual(context.api.isUpdatePaneelDicht(), false);
context.setTab("projectie");
let projectieHtml = context.elements.get("app").innerHTML;
assert.ok(projectieHtml.includes('data-inklapbaar onclick="handleInklapClick(event, this, toggleProjChart)"'), "de projectie-grafiek is via de hele kaart te bedienen");
assert.ok(projectieHtml.includes('class="periode-slider"') && !projectieHtml.includes("periode-slider-reverse"), "Projectie behoudt de bestaande periode-schuif");
assert.ok(projectieHtml.includes('data-inklapbaar onclick="handleInklapClick(event, this, setOpnameOpen, true)"'), "opname-details zijn via het hele paneel te openen");
assert.ok(projectieHtml.includes('data-inklapbaar onclick="handleInklapClick(event, this, setStortingOpen, true)"'), "storting-details zijn via het hele paneel te openen");
assert.ok(projectieHtml.includes('onclick="setSettings({opnameSim:true})"'));
assert.ok(projectieHtml.includes('aria-pressed="false"'));
assert.ok(projectieHtml.includes("<span>Details</span>"));
assert.ok(projectieHtml.includes('class="collapse-icon"'));
assert.ok(!projectieHtml.includes('id="opnbufkeren"'));
context.setSettings({ opnameSim: true });
assert.strictEqual(context.api.getState().settings.opnameSim, true);
assert.ok(!context.elements.get("app").innerHTML.includes('id="opnbufkeren"'), "toggle zonder details te openen");
context.setOpnameOpen(true);
projectieHtml = context.elements.get("app").innerHTML;
assert.ok(projectieHtml.includes(">Aanpassen</button>"));
assert.ok(projectieHtml.match(/<input id="opnbufkeren"[^>]+>/)[0].includes("disabled"));
context.setOpnameEdit(true);
projectieHtml = context.elements.get("app").innerHTML;
assert.ok(projectieHtml.includes(">Gereed</button>"));
assert.ok(!projectieHtml.match(/<input id="opnbufkeren"[^>]+>/)[0].includes("disabled"));
context.setOpnameOpen(false);
context.setOpnameOpen(true);
assert.ok(context.elements.get("app").innerHTML.match(/<input id="opnbufkeren"[^>]+>/)[0].includes("disabled"));
context.setSettings({ stortingSim: true });
assert.strictEqual(context.api.getState().settings.stortingSim, true);
assert.ok(context.elements.get("app").innerHTML.includes("gesimuleerde spaarinleg"));
assert.ok(!context.elements.get("app").innerHTML.includes('id="stortingkeren"'));
context.setStortingOpen(true);
projectieHtml = context.elements.get("app").innerHTML;
assert.ok(projectieHtml.includes(">Aanpassen</button>"));
assert.ok(projectieHtml.match(/<input id="stortingkeren"[^>]+>/)[0].includes("disabled"));
context.setStortingEdit(true);
projectieHtml = context.elements.get("app").innerHTML;
assert.ok(projectieHtml.includes(">Gereed</button>"));
assert.ok(!projectieHtml.match(/<input id="stortingkeren"[^>]+>/)[0].includes("disabled"));
context.setStortingOpen(false);
context.setStortingOpen(true);
assert.ok(context.elements.get("app").innerHTML.match(/<input id="stortingkeren"[^>]+>/)[0].includes("disabled"));
context.setSettings({personKleur_personA:"#123456"});
context.setTab("instellingen");
const settingsHtml = context.elements.get("app").innerHTML;
assert.ok(settingsHtml.includes("#123456"), "een geldige profielkleur wordt buiten Noodbuffer gebruikt");
assert.ok(settingsHtml.includes("settings-gear"));
assert.ok(settingsHtml.includes(appVersion));
assert.ok(settingsHtml.includes(build));
assert.ok(settingsHtml.includes('>Versie</span>'));
assert.ok(settingsHtml.includes('title="Instellingen">⚙</button>'));
assert.ok(settingsHtml.includes(">Gezin en ik</div>"), "familie en profiel delen één instellingenkop");
assert.ok(!settingsHtml.includes("Mijn gegevens"), "de losse profielkop is verwijderd");
assert.ok(!settingsHtml.includes("Tik op het icoon voor meer keuzes."), "de verklarende familietekst is verwijderd");
assert.ok(settingsHtml.includes('id="gezin-naam"'), "familienaam is invoerbaar");
assert.ok(settingsHtml.includes("Familienaam"));
assert.ok(settingsHtml.includes('id="gezin-icoon"'), "het gekozen familieicoon staat naast de naam");
assert.ok(settingsHtml.indexOf('id="gezin-icoon"') < settingsHtml.indexOf('id="gezin-naam"'), "het familieicoon staat links van de familienaam");
assert.ok(settingsHtml.includes('class="avatar" style="background:#123456;width:1.8rem;height:1.8rem;font-size:.75rem;margin-bottom:.1rem"'), "het profiel gebruikt zijn eigen profielkleur");
assert.ok(!settingsHtml.includes('aria-label="Kleur wijzigen"'), "profielinstellingen hebben geen kleurkiezer");
assert.ok(settingsHtml.includes('for="profiel-naam"'), "het naamveld heeft een zichtbare titel");
assert.ok(!settingsHtml.includes('id="profiel-geboortejaar"'), "profielinstellingen vragen geen geboortejaar");
assert.ok(!settingsHtml.includes("Geboortedatum (jaar)"));
assert.ok(!settingsHtml.includes('aria-label="Geboortejaar"'));
assert.ok(!settingsHtml.includes('class="gezin-icoon-grid"'), "de icoonpopup is standaard gesloten");
assert.ok(settingsHtml.includes("🦊"), "icoon-keuze met vosje aanwezig");
assert.ok(settingsHtml.includes("Thema"));
assert.ok(settingsHtml.includes("thema-keuze"));
assert.ok(settingsHtml.includes('value="licht"'));
assert.ok(settingsHtml.includes('value="donker"'));
assert.ok(settingsHtml.includes('value="kerst"'));
assert.ok(settingsHtml.includes('value="roze"'));
assert.ok(settingsHtml.includes('value="lente"'));
assert.ok(settingsHtml.includes('value="ocean"'));
assert.ok(settingsHtml.includes('value="sunset"'));
assert.ok(settingsHtml.includes("Demo-modus"));
assert.ok(settingsHtml.includes("Push-notificaties"));
assert.ok(settingsHtml.includes("Debug testmeldingen"));
assert.ok(settingsHtml.includes('onclick="setSettings({debugPush:true})"'));
assert.ok(settingsHtml.includes('aria-label="Debug testmeldingen aan/uit" aria-pressed="false"'));
assert.ok(settingsHtml.includes('onclick="toonPushInfo()"'));
assert.ok(settingsHtml.includes("Wanneer worden pushberichten verstuurd?"));
assert.ok(settingsHtml.includes('aria-haspopup="dialog"'));
assert.ok(!settingsHtml.includes('id="push-info-dialog"'), "de push-uitleg is standaard gesloten");
const pushInfoContext = makeContext(config);
pushInfoContext.setTab("instellingen");
pushInfoContext.toonPushInfo();
assert.strictEqual(pushInfoContext.api.isPushInfoOpen(), true);
const pushInfoHtml = pushInfoContext.elements.get("app").innerHTML;
assert.ok(pushInfoHtml.includes('class="welcome-overlay"'), "de push-uitleg gebruikt de blur-overlay");
assert.ok(pushInfoHtml.includes('id="push-info-dialog"'));
assert.ok(pushInfoHtml.includes('role="dialog"'));
assert.ok(pushInfoHtml.includes('aria-modal="true"'));
assert.ok(pushInfoHtml.includes('aria-labelledby="push-info-titel"'));
assert.strictEqual((pushInfoHtml.match(/class="push-info-item"/g) || []).length, 6, "alle zes soorten pushberichten worden uitgelegd");
for (const tekst of ["Maandelijkse stand:", "Nieuwe mijlpalen:", "Nieuwe opmerking:", "Nieuw spaar- of kinderpotje:", "Grote app-update:", "Welkomst- en testmelding:"]) {
  assert.ok(pushInfoHtml.includes(tekst), `push-uitleg bevat ${tekst}`);
}
assert.ok(pushInfoHtml.includes("de 6e"));
assert.ok(pushInfoHtml.includes("17:00"));
assert.ok(pushInfoHtml.includes("zoals v1.8"));
assert.ok(pushInfoHtml.includes("zoals v1.7.1"));
assert.ok(pushInfoHtml.includes("Correcties in de historie"));
pushInfoContext.sluitPushInfo();
assert.strictEqual(pushInfoContext.api.isPushInfoOpen(), false);
assert.ok(!pushInfoContext.elements.get("app").innerHTML.includes('id="push-info-dialog"'));
const debugPushContext = makeContext({...config, settings:{...config.settings, debugPush:true}});
debugPushContext.setTab("instellingen");
const debugPushSettingsHtml = debugPushContext.elements.get("app").innerHTML;
assert.ok(debugPushSettingsHtml.includes('onclick="setSettings({debugPush:false})"'));
assert.ok(debugPushSettingsHtml.includes('aria-label="Debug testmeldingen aan/uit" aria-pressed="true"'));
debugPushContext.toonPushInfo();
const debugPushInfoHtml = debugPushContext.elements.get("app").innerHTML;
assert.strictEqual((debugPushInfoHtml.match(/class="push-info-item"/g) || []).length, 7, "ingeschakelde debug krijgt een eigen uitlegregel");
assert.ok(debugPushInfoHtml.includes("Debug testmelding:"));
assert.ok(debugPushInfoHtml.includes("daarna elke 5 minuten"));
debugPushContext.setSettings({debugPush:false});
assert.strictEqual(debugPushContext.api.getState().settings.debugPush, false, "de debugtoggle wijzigt de gesynchroniseerde setting");
const pushInfoAangepastContext = makeContext({...config, settings:{...config.settings, autoDag:31, vastlegUur:18}});
pushInfoAangepastContext.setTab("instellingen");
pushInfoAangepastContext.toonPushInfo();
const pushInfoAangepastHtml = pushInfoAangepastContext.elements.get("app").innerHTML;
assert.ok(pushInfoAangepastHtml.includes("de 31e; in kortere maanden de laatste dag"));
assert.ok(pushInfoAangepastHtml.includes("18:00"));
assert.ok(settingsHtml.includes("CSV"));
assert.ok(settingsHtml.includes('onclick="exportCsv()">Export</button>'));
assert.ok(settingsHtml.includes('onclick="toggleCsv()">Import</button>'));
assert.ok(!settingsHtml.includes("inzicht-leeftijd"));
assert.ok(!settingsHtml.includes("inzicht-mediaan"));
assert.ok(!settingsHtml.includes("Dit ben ik"));
const icoonContext = makeContext(config);
icoonContext.setTab("instellingen");
assert.strictEqual(icoonContext.api.GEZIN_ICONEN.length, 40, "de icoonpopup heeft veertig keuzes");
assert.strictEqual(new Set(icoonContext.api.GEZIN_ICONEN).size, 40, "alle icoonkeuzes zijn uniek");
icoonContext.toggleGezinIcoon();
const icoonPopupHtml = icoonContext.elements.get("app").innerHTML;
assert.strictEqual(icoonContext.api.isGezinIcoonOpen(), true);
assert.ok(icoonPopupHtml.includes('role="dialog"'), "de icoonkeuzes openen in een popup");
assert.strictEqual((icoonPopupHtml.match(/class="gezin-icoon-option"/g) || []).length, 40, "alle iconen staan in de popup");
icoonContext.kiesGezinIcoon("🦊");
assert.strictEqual(icoonContext.api.getState().settings.familyIcon, "🦊", "de icoonkeuze wordt opgeslagen");
assert.strictEqual(icoonContext.api.isGezinIcoonOpen(), false, "kiezen sluit de popup");
assert.strictEqual(icoonContext.api.familieGegevens(icoonContext.api.getState().settings).label, "Testfamilie", "de familienaam blijft behouden");
assert.ok(!icoonContext.elements.get("app").innerHTML.includes('class="gezin-icoon-grid"'));
const csvContext = makeContext(config);
csvContext.setTab("instellingen");
csvContext.exportCsv();
assert.ok(csvContext.elements.get("app").innerHTML.includes('id="csvbox"'));
assert.ok(csvContext.elements.get("app").innerHTML.includes(csvContext.api.csvHeader()));
csvContext.document.getElementById("csvbox").value = csvContext.api.toCsv(config.entries);
csvContext.importCsv();
assert.strictEqual(csvContext.api.getState().entries.length, 2);
assert.ok(csvContext.elements.get("app").innerHTML.includes("2 maanden geïmporteerd"));
csvContext.toggleCsv();
assert.ok(!csvContext.elements.get("app").innerHTML.includes('id="csvbox"'));
context.setSettings({inzichtLeeftijd:40, inzichtBenchmarkLabel:"Eigen groep", inzichtMediaanBeleggingen:6800});
assert.strictEqual(context.api.getState().settings.inzichtLeeftijd, 40);
assert.strictEqual(context.api.getState().settings.inzichtBenchmarkLabel, "Eigen groep");
context.setTab("overzicht");
const insightHtml = context.elements.get("app").innerHTML;
assert.ok(insightHtml.includes("Eigen groep"));
assert.ok(insightHtml.includes("35 tot 45 jaar"));
assert.ok(insightHtml.includes('<b class="insight-health-label">Beleggingen</b>'));
for (const tabName of ["overzicht", "projectie", "historie", "inleg"]) {
  context.setTab(tabName);
  const tabHtml = context.elements.get("app").innerHTML;
  assert.ok(tabHtml.includes("footer-version"), `versievoet op ${tabName}`);
  assert.strictEqual((tabHtml.match(/<div(?:\s|>)/g) || []).length, (tabHtml.match(/<\/div>/g) || []).length, `div-balans op ${tabName}`);
}
context.setTab("overzicht");

const demoConfig = {
  ...config,
  demo: {
    family: {
      man: "Demo A", vrouw: "Demo B",
      people: config.people.map((person, index) => ({ ...person, naam: index === 0 ? "Demo A" : "Demo B" })),
      kids: config.kids.map((kid) => ({ ...kid, naam: "Demo kind" })),
    },
    hypotheek: { origineel: 1000, resterend: 500, maandlast: 50, woz: 2000, wozPeildatum: "2025-01-01" },
    settings: config.settings,
    entries: config.entries,
    settingsUpdatedAt: 0,
  },
};
const demoContext = makeContext(demoConfig);
demoContext.toggleDemo();
assert.ok(demoContext.elements.get("app").innerHTML.includes("Demo-modus"));

const defaultConfig = JSON.parse(fs.readFileSync(path.join(root, "config.default.json"), "utf8"));
const emptyContext = makeContext(defaultConfig);
assert.ok(emptyContext.elements.get("app").innerHTML.length > 100);
assert.ok(!/NaN|Infinity|undefined/.test(emptyContext.elements.get("app").innerHTML), "lege configuratie zonder ongeldige waarden");
assert.ok(emptyContext.elements.get("app").innerHTML.includes("Doel instellen"));
assert.ok(emptyContext.elements.get("app").innerHTML.includes("Leg een maand vast voor jullie gezondheidssignalen."));
const savedEmpty = {
  entries: [],
  settings: { ...emptyContext.api.getState().settings, bufferDoel: 123 },
  settingsUpdatedAt: 7,
  vooruit: null,
  verwijderd: {},
};
const restoredEmpty = makeContext(defaultConfig, { "financiele-hub-v7": JSON.stringify(savedEmpty) });
assert.strictEqual(restoredEmpty.api.getState().entries.length, 0);
assert.strictEqual(restoredEmpty.api.getState().settings.bufferDoel, 123);
assert.strictEqual(restoredEmpty.api.getState().settingsUpdatedAt, 7);

async function testClientVerstuurtGeenPushes() {
  const releaseContext = makeContext(config, {
    "finhub-releases": JSON.stringify([{versie:"v1.7", tijd:2, tekst:"🚀 Financiële Hub v1.7 uitgebracht"}]),
  });
  await new Promise(resolve => setImmediate(resolve));
  releaseContext.navigator.onLine = true;
  releaseContext.api.setPushStatus("aan");
  releaseContext.fetchCalls.length = 0;
  releaseContext.render();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!releaseContext.fetchCalls.some(args => String(args[0]).includes("/api/push")), "client verstuurt zelf geen pushes meer");
  assert.strictEqual(JSON.stringify(releaseContext.api.getReleases().map(r => r.versie)), JSON.stringify(["v1.7",appVersion]), "releases blijven vastgelegd voor de feed");

  const commentContext = makeContext(config);
  commentContext.navigator.onLine = true;
  commentContext.fetch = async (route, options = {}) => {
    commentContext.fetchCalls.push([route, options]);
    return {ok:true, json:async () => route === "/api/state" && !options.method ? commentContext.api.getState() : {}};
  };
  commentContext.fetchCalls.length = 0;
  commentContext.openDetail("two");
  commentContext.document.getElementById("commentbox").value = "Direct gesynchroniseerd";
  commentContext.plaatsComment();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(commentContext.fetchCalls.some(([route, options]) => route === "/api/state" && options.method === "POST"), "een comment start onmiddellijk een state-sync");
  assert.ok(commentContext.api.getState().entries[1].comments.some(comment => comment.tekst === "Direct gesynchroniseerd"));
  assert.ok(!commentContext.fetchCalls.some(([route]) => route === "/api/push"), "de client verstuurt de event-push nog steeds niet zelf");
}

async function testCompactSyncLabel() {
  const syncContext = makeContext(config);
  syncContext.navigator.onLine = true;
  syncContext.fetch = async (route, options = {}) => {
    syncContext.fetchCalls.push([route, options]);
    return {ok:true, json:async () => route === "/api/state" && !options.method ? syncContext.api.getState() : {}};
  };
  await syncContext.sync();
  const html = syncContext.elements.get("app").innerHTML;
  const label = html.match(/<span class="sync ok"[^>]*>[^<]*<\/span>/)?.[0];
  assert.ok(label, "de gesynchroniseerde status blijft zichtbaar");
  const visible = label.replace(/<[^>]+>/g, "");
  assert.ok(/^⟳ \d/.test(visible), "het sync-icoon en de datum staan zonder scheidingsstipje in het label");
  assert.ok(!visible.includes("Gesynchroniseerd"), "de volledige statustekst staat niet meer in het label");
  assert.ok(label.includes('title="Gesynchroniseerd · ') && label.includes('aria-label="Gesynchroniseerd · '), "tooltip en schermlezer behouden de volledige status");
  const header = html.match(/<div class="header"[\s\S]*?<div class="tabs-row">/)?.[0] || "";
  const familyIndex = header.indexOf("Testfamilie");
  const syncIndex = header.indexOf('class="sync ok"');
  const totalIndex = header.indexOf('class="header-vermogen"');
  assert.ok(familyIndex >= 0 && familyIndex < syncIndex && syncIndex < totalIndex && !header.includes('class="pillrow"'), "sync staat bij de familienaam en niet op een eigen rij onder de header");
}

async function testServer() {
  const port = 18422;
  return withServer({prefix:"/tmp/finhub-server-test-", port, setup:dataDir => {
    fs.copyFileSync(path.join(root, "config.default.json"), path.join(dataDir, "config.json"));
  }}, async ({dataDir}) => {
    const health = await request(port, "/api/health");
    assert.strictEqual(JSON.parse(health.body).build, build);
    const runtime = await request(port, "/runtime-config.js");
    assert.strictEqual(runtime.status, 200);
    assert.ok(runtime.body.includes("window.FINHUB_CONFIG"));
    assert.ok(runtime.body.includes("Testfamilie") === false);
    const index = await request(port, "/");
    assert.strictEqual(index.status, 200);
    assert.ok(index.body.includes("/runtime-config.js"));
    const state = await request(port, "/api/state");
    assert.strictEqual(state.status, 200);
    const debugState = await request(port, "/api/state", "POST", {entries:[], settings:{debugPush:true}, settingsUpdatedAt:Date.now()});
    assert.strictEqual(debugState.status, 200);
    assert.strictEqual(JSON.parse(debugState.body).settings.debugPush, true, "de debugsetting blijft een boolean bij serversync");
    fs.writeFileSync(path.join(dataDir, "config.json"), JSON.stringify({ ...config, familyLabel: "Testfamilie</script>\u2028" }));
    fs.writeFileSync(path.join(dataDir, "demo.json"), JSON.stringify(demoConfig.demo));
    const customRuntime = await request(port, "/runtime-config.js");
    assert.strictEqual(customRuntime.status, 200);
    assert.ok(customRuntime.body.includes("Testfamilie"));
    assert.ok(customRuntime.body.includes("Demo A"));
    assert.ok(customRuntime.body.includes("fictieve beleggingsbenchmark"));
    assert.ok(customRuntime.body.includes("Testfamilie\\u003c/script>\\u2028"));
    assert.ok(!customRuntime.body.includes("</script>"));
    assert.ok(!customRuntime.body.includes("\u2028"));
  });
}

testClientVerstuurtGeenPushes().then(testCompactSyncLabel).then(testServer).then(() => console.log("Runtime- en servertests: OK")).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
