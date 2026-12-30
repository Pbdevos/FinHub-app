const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
const accountsSource = fs.readFileSync(path.join(root, "public/accounts.js"), "utf8");
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map((match) => match[1]).filter(Boolean);
const clientSource = [accountsSource, ...scripts].join("\n");

function makeContext(runtimeConfig, initialStorage = {}) {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, {
      id, innerHTML: "", value: "", style: {}, dataset: {}, children: [],
      classList: { toggle() {} }, querySelectorAll: () => [],
      appendChild(child) { this.children.push(child); },
      replaceChildren() { this.children.length = 0; },
    });
    return elements.get(id);
  };
  const storage = new Map(Object.entries(initialStorage).map(([key, value]) => [key, String(value)]));
  const createdElements = [], objectUrls = [];
  const urlApi = {
    createObjectURL: blob => {
      const url = `blob:test-${objectUrls.length + 1}`;
      objectUrls.push({url, blob, revoked:false});
      return url;
    },
    revokeObjectURL: url => {
      const item = objectUrls.find(candidate => candidate.url === url);
      if(item) item.revoked = true;
    },
  };
  const context = {
    console,
    window: { FINHUB_CONFIG: runtimeConfig, matchMedia: () => ({ matches: false }) },
    document: {
      body: { classList: { toggle() {} }, appendChild(child) { this.child = child; } },
      hidden: false,
      getElementById: element,
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: tagName => {
        const item = {tagName, style: {}, className: "", textContent: "", click() { this.clicked = true; }, remove() { this.removed = true; }};
        createdElements.push(item);
        return item;
      },
    },
    localStorage: {
      getItem: (key) => storage.has(key) ? storage.get(key) : null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
    navigator: { onLine: false },
    fetchCalls: [],
    fetch: async (...args) => { context.fetchCalls.push(args); throw new Error("offline"); },
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: () => 0,
    clearTimeout() {},
    Date,
    Math,
    JSON,
    Intl,
    Number,
    String,
    Array,
    Object,
    Promise,
    Error,
    TypeError,
    RegExp,
    Map,
    Set,
    Uint8Array,
    ArrayBuffer,
    DataView,
    TextEncoder,
    Blob,
    URL: urlApi,
    atob: (value) => Buffer.from(value, "base64").toString("binary"),
    btoa: (value) => Buffer.from(value, "binary").toString("base64"),
    confirm: () => true,
    Notification: { permission: "denied" },
    elements,
    createdElements,
    objectUrls,
    storage,
  };
  context.window.window = context.window;
  context.window.document = context.document;
  context.window.localStorage = context.localStorage;
  context.window.navigator = context.navigator;
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(clientSource, context, { timeout: 5000 });
  context.api = vm.runInContext(`({
    entryTotal, bufferTotal, investmentTotal, kidsTotal, customPotTotal, customPotInleg, totalInleg, expectedNext, potVooruit, pensioenPrognose, pensioenGeboortejaarKey,
    savingsHistorieActief, savingsValue,
    toCsv, parseCsv, excelSheets, toExcelBytes, excelCrc32, excelSheetXml, hypoLooptijdMaanden, hypoRestAutomatisch, ratio,
    normEntry, normPot, normKid, mergeStates, mergePots, mergeKids, csvHeader, getState: () => state, getDemoState: () => demoState,
    potDoel, potInleg, kidDoel, kidInleg, potRente, kidRente, potForecastKey, kiesVrijePotKleur, getPots: () => state.pots || [], getKids: () => state.kids || [],
    getActivePots: () => activePotsFor(demoMode && demoState ? archiveFamily() : REAL_FAM), getActiveKids: () => activeKidsFor(demoMode && demoState ? archiveFamily() : REAL_FAM),
    getPeople: () => state.people || [], getInvestments: () => state.investments || [], setPeople, setInvestments,
    activePeople, activeInvestments, transferDestinations, goalTransferDestination, applyGoalTransfers, accountDoelBestemming, parseDoelBestemming, archivePreview, openArchive, closeArchive, setArchiveChoice, setArchiveDestination, confirmArchive,
    toggleInvestmentForm, setInvestmentFormVeld, addInvestment,
    togglePersonForm, setPersonFormVeld, addPerson,
    monthIndex, savingsEndIndex, nextSavingsAmount, savingsPrognose, setSavingsOption, setPotFormOptie, nieuwPotForm,
    saveInleg, verwijderRekening, accountDoel, accountDoelActie, applyGoal, spaarGoal, getBeheerItems: () => laatsteBeheerItems,
    isReleaseMilestone, isGroteRelease, shade, getReleases: () => state.releases || [], mergeReleases, normReleases, liquideSavingsTotal, nietLiquideKidsTotal, nietLiquideSavingsTotal,
    inzichtBenchmark, gezondheidSignaal, signedEur, collapseIcon,
    isUpdatePaneelDicht: () => updatePaneelDicht, isKerstModus: () => kerstModus, getThema: () => thema,
    groteVersie, getNotesOpen: () => notesOpen, getReleaseNotes: () => RELEASE_NOTES,
    familieGegevens, GEZIN_ICONEN,
    isInzichtenOpen: () => inzichtenOpen, isHistChartOpen: () => histChartOpen,
    isProjChartOpen: () => projChartOpen, isAannamesOpen: () => aannamesOpen, isPotjesCompact: () => potjesCompact,
    isBufferOpen: () => bufferOpen, isBeleggingenOpen: () => beleggingenOpen,
    isGezinIcoonOpen: () => gezinIcoonOpen,
    isPushInfoOpen: () => pushInfoOpen,
    getBeheerPot: () => beheerPot, getBeheerDraft: () => beheerDraft,
    getSpaarBeheerDraft: () => spaarBeheerDraft, getSavingsItems: () => laatsteSavingsItems,
    corrigeerActueleWaarde, herstelActueleWaarde, toonSpaarBeheer, sluitSpaarBeheer, setSpaarBeheerVeld, pasSpaarBeheerToe,
    setPushStatus: value => { PUSH.status = value; },
    openTransfer, closeTransfer, setTransferDestination, setTransferAmount, confirmTransfer, transferSource,
    getTransferTarget: () => transferTarget, getTransferDestination: () => transferDestination, getTransferAmount: () => transferAmount,
  })`, context);
  return context;
}

module.exports = { makeContext, clientSource };
