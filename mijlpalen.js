/*
 * Mijlpalen en automatische maandvastlegging — rekenkern voor de server.
 * Deze functies zijn een-op-een gespiegeld aan de client in public/index.html,
 * zodat de server dezelfde maandstanden en mijlpalen berekent als de app.
 * De planner (planner.js) gebruikt ze om zelf de maand vast te leggen en om
 * de maandelijkse push met mijlpalen samen te stellen.
 */
const {savingsEndIndex, potDoel, potInleg, kidDoel, kidInleg, potRente, kidRente, normHistorieMaanden} = require("./pots.js");
const accounts = require("./public/accounts.js");

const MAANDEN = ["jan","feb","mrt","apr","mei","jun","jul","aug","sep","okt","nov","dec"];
const num = (object, key) => Number(object?.[key]) || 0;
const sumKeys = (object, keys) => keys.reduce((total, key) => total + num(object, key), 0);
const monthIndex = (jaar, maand) => Number(jaar) * 12 + Number(maand) - 1;
const eur = n => new Intl.NumberFormat("nl-NL",{style:"currency",currency:"EUR",maximumFractionDigits:0}).format(Math.max(0,Math.round(n)));

const bufferTotal = (entry, family) => (family.people || []).reduce((total, person) => total + accounts.personValue(person, entry), 0);
const investmentTotal = (entry, family) => investmentsForFamily(family, entry).reduce((total, investment) => total + accounts.investmentValue(investment, entry), 0);
const kidsTotal = (entry, family) => sumKeys(entry, savingsKeysForEntry(family.kids || [], entry));
const customPotTotal = (entry, family) => sumKeys(entry, savingsKeysForEntry(family.pots || [], entry));
const entryTotal = (entry, family) => bufferTotal(entry, family) + kidsTotal(entry, family) + customPotTotal(entry, family) + num(entry, "spaar") + investmentTotal(entry, family);

function investmentsForFamily(family, entry, settings) {
  if (Array.isArray(family?.investments)) return family.investments;
  return accounts.legacyInvestments({}, settings ? {settings} : {}, {entries:entry ? [entry] : []});
}

const savingsDoel = (settings, item) => item.type === "kid" ? kidDoel(settings, item) : potDoel(settings, item);
const savingsInleg = (settings, item) => item.type === "kid" ? kidInleg(settings, item) : potInleg(settings, item);
const savingsRente = (settings, item) => item.type === "kid" ? kidRente(settings, item) : potRente(settings, item);
const savingsHistorieActief = (item, entry) => {
  if(!item) return false;
  const archived = accounts.archiveMonth(item);
  if(entry && archived !== null && monthIndex(entry.jaar, entry.maand) >= archived) return false;
  if(!entry && archived !== null) return false;
  if(!entry || !Number(item.createdAt)) return true;
  const created = new Date(Number(item.createdAt));
  if(Number.isNaN(created.getTime())) return true;
  const entryMonth = monthIndex(entry.jaar, entry.maand);
  if(!Number.isFinite(entryMonth)) return true;
  const createdMonth = created.getFullYear()*12 + created.getMonth();
  if(item.historieVoorAanmaak === true){
    const months = normHistorieMaanden(item.historieMaanden);
    return !months || entryMonth >= createdMonth - months;
  }
  return entryMonth >= createdMonth;
};
const savingsValue = (item, entry) => item && savingsHistorieActief(item, entry) ? num(entry, item.entryKey || item.key) : 0;
const savingsKeysForEntry = (items, entry) => items.filter(item => savingsHistorieActief(item, entry)).map(item => item.entryKey || item.key);

function nextSavingsAmount(balance, item, settings, targetMonth, withInterest = true){
  const current = Math.max(0, Number(balance) || 0);
  const end = savingsEndIndex(item);
  const monthlyRente = withInterest ? savingsRente(settings, item) / 100 / 12 : 0;
  if(end !== null && targetMonth > end) return item.type === "kid" && withInterest ? current * (1 + monthlyRente) : current;
  const next = current * (1 + monthlyRente) + savingsInleg(settings, item);
  const goal = accounts.accountDoel(settings, item);
  const action = accounts.accountDoelActie(item, settings);
  if(action === "opname" && (item.legacyDoelActie === true || (item.legacyDoelActie === undefined && item.doelActie === undefined))){
    if(goal > 0 && current >= goal) return current;
    return goal > 0 ? Math.min(goal, next) : next;
  }
  return accounts.applyGoal(current, next, goal, action);
}

function expectedNext(vorige, settings, jaar, maand, family, correcties = null){
  vorige = accounts.applyCorrections(vorige, correcties);
  const targetMonth = monthIndex(jaar, maand);
  const people = accounts.peopleForMonth(family.people || [], targetMonth);
  const investments = investmentsForFamily(family, vorige, settings).filter(investment => accounts.activeForMonth(investment, targetMonth));
  const buffers = people.map((person) => accounts.personValue(person, vorige));
  const inlegs = people.map((person) => accounts.personInleg(settings, person));
  const totaal = buffers.reduce((sum, value) => sum + value, 0);
  const inlegTotaal = inlegs.reduce((sum, value) => sum + value, 0);
  let naarSpaar = 0;
  if(totaal >= num(settings, "bufferDoel")){
    naarSpaar = inlegTotaal;
  }else{
    const ruimte = num(settings, "bufferDoel") - totaal;
    if(inlegTotaal <= ruimte){
      for(let i = 0; i < buffers.length; i++) buffers[i] += inlegs[i];
    }else if(inlegTotaal > 0){
      const fractie = ruimte / inlegTotaal;
      for(let i = 0; i < buffers.length; i++) buffers[i] += inlegs[i] * fractie;
      naarSpaar = inlegTotaal - ruimte;
    }
  }
  const goalTransferCandidates = [];
  const goal = accounts.spaarGoal(settings);
  const spaarItem = {type:"savings", doelKey:"spaarDoel", doel:num(settings, "spaarDoel"), doelActief:settings.spaarDoelActief === true, doelActie:settings.spaarDoelActie};
  const spaarCurrent = num(vorige, "spaar");
  const spaarNext = spaarCurrent + naarSpaar + num(settings, "spaarInleg");
  const spaarRaw = Math.max(0, Math.round(spaarNext));
  const spaarTransfer = goal.actie === "opname" && Boolean(accounts.accountDoelBestemming(spaarItem, settings));
  const result = {
    id: null, jaar, maand,
    spaar: spaarTransfer ? spaarRaw : Math.max(0, Math.round(accounts.applyGoal(spaarCurrent, spaarNext, goal.doel, goal.actie))),
    updatedAt: 0, door: null, comments: [], deletedComments: [],
  };
  if(vorige.goalTransfers) result.goalTransfers = {...vorige.goalTransfers};
  if(spaarTransfer) goalTransferCandidates.push({item:spaarItem, type:"savings", id:"spaar", entryKey:"spaar", current:spaarCurrent, next:spaarRaw, goal:goal.doel, carry:naarSpaar});
  people.forEach((person, index) => { result[person.entryKey] = Math.round(buffers[index]); });
  investments.forEach(investment => {
    const current = accounts.investmentValue(investment, vorige);
    const next = current + accounts.investmentInleg(settings, investment);
    const action = accounts.accountDoelActie(investment, settings);
    const transfer = action === "opname" && Boolean(accounts.accountDoelBestemming(investment, settings));
    result[investment.entryKey] = transfer ? next : accounts.applyGoal(current, next, accounts.accountDoel(settings, investment), action);
    if(transfer) goalTransferCandidates.push({item:investment, type:"investment", id:investment.id, entryKey:investment.entryKey, current, next, goal:accounts.accountDoel(settings, investment)});
  });
  (family.kids || []).filter(kid => accounts.activeForMonth(kid, targetMonth)).forEach((kid) => {
    const key = kid.entryKey || kid.key;
    const current = savingsValue(kid, vorige);
    const end = savingsEndIndex(kid);
    const action = accounts.accountDoelActie(kid, settings);
    const transfer = action === "opname" && Boolean(accounts.accountDoelBestemming(kid, settings)) && (end === null || targetMonth <= end);
    if(transfer){
      const next = current + savingsInleg(settings, kid);
      result[key] = next;
      goalTransferCandidates.push({item:kid, type:"kid", id:kid.id, entryKey:key, current, next, goal:accounts.accountDoel(settings, kid)});
    }else result[key] = nextSavingsAmount(current, kid, settings, targetMonth, false);
  });
  (family.pots || []).filter(pot => accounts.activeForMonth(pot, targetMonth)).forEach((pot) => {
    const current = savingsValue(pot, vorige);
    const end = savingsEndIndex(pot);
    const action = accounts.accountDoelActie(pot, settings);
    const transfer = action === "opname" && Boolean(accounts.accountDoelBestemming(pot, settings)) && (end === null || targetMonth <= end);
    if(transfer){
      const next = current + savingsInleg(settings, pot);
      result[pot.entryKey] = next;
      goalTransferCandidates.push({item:pot, type:"pot", id:pot.id, entryKey:pot.entryKey, current, next, goal:accounts.accountDoel(settings, pot)});
    }else result[pot.entryKey] = nextSavingsAmount(current, pot, settings, targetMonth, false);
  });
  return accounts.applyGoalTransfers(result, vorige, family, settings, goalTransferCandidates, jaar, maand);
}

function hypoLooptijdMaanden(s){
  const P = Number(s.hypoOrigineel)||0, M = Number(s.hypoMaandlast)||0;
  const r = num(s, "hypoRente")/100/12;
  if(P<=0 || M<=0) return 0;
  if(r===0) return Math.ceil(P/M);
  if(M<=P*r) return 0;
  return Math.ceil(-Math.log(1 - P*r/M) / Math.log(1+r));
}
function hypoRestAutomatisch(s, jaar, maand){
  const P = Number(s.hypoOrigineel)||0, M = Number(s.hypoMaandlast)||0;
  const r = num(s, "hypoRente")/100/12;
  const n = hypoLooptijdMaanden(s);
  if(P<=0 || !n) return Number(s.hypoRest)||0;
  const p = (jaar - num(s, "hypoStartJaar"))*12 + (maand-1);
  if(p<=0) return P;
  if(p>=n) return 0;
  if(r===0) return Math.max(0, P-M*p);
  return P*Math.pow(1+r,p) - M*((Math.pow(1+r,p)-1)/r);
}

/* ---------- Mijlpalen van de nieuwste maand ---------- */
const mDrempels = [[0.25,"een kwart"],[0.5,"de helft"],[0.75,"drie kwart"]];
const mGrensTxt = v => v>=1000000 ? `€${v/1000000} mln` : `€${v/1000}.000`;

function mijlpalenVoorMaand(sorted, family, settings, presentation){
  const out = [];
  if(!Array.isArray(sorted) || sorted.length < 2) return out;
  const mTot = e => entryTotal(e, family);
  const mPct = (v,d) => d>0 ? v/d : 0;
  const mGrenzen = Array.isArray(presentation?.milestoneAmounts) ? presentation.milestoneAmounts.map(Number).filter(v=>v>0) : [];
  const i = sorted.length - 1;
  const e = sorted[i], p = sorted[i-1];
  const crossing = (was,nw,t)=> was < t && nw >= t;
  for(const kid of family.kids || []){
    const was = mPct(savingsValue(kid, p), kidDoel(settings, kid)), nw = mPct(savingsValue(kid, e), kidDoel(settings, kid));
    for(const [t,l] of mDrempels) if(crossing(was,nw,t)) out.push(`Potje van ${kid.naam} voor ${l} gevuld.`);
    if(crossing(was,nw,1)) out.push(`Potje van ${kid.naam} is vol — doel gehaald!`);
  }
  for(const pot of family.pots || []){
    const doel = potDoel(settings, pot);
    const was = mPct(savingsValue(pot, p), doel), nw = mPct(savingsValue(pot, e), doel);
    for(const [t,l] of mDrempels) if(crossing(was,nw,t)) out.push(`Spaarpot ${pot.naam} voor ${l} gevuld.`);
    if(crossing(was,nw,1)) out.push(`Spaarpot ${pot.naam} is vol — doel gehaald!`);
  }
  {
    const was = mPct(bufferTotal(p, family), num(settings, "bufferDoel")), nw = mPct(bufferTotal(e, family), num(settings, "bufferDoel"));
    for(const [t,l] of mDrempels) if(crossing(was,nw,t)) out.push(`Noodbuffer voor ${l} gevuld.`);
    if(crossing(was,nw,1)) out.push(`Noodbuffer vol: vangnet compleet. Vanaf nu schuift de inleg vanzelf naar het spaargeld.`);
  }
  const sharedGoal = accounts.spaarGoal(settings).doel;
  {
    const was = mPct(num(p, "spaar"), sharedGoal), nw = mPct(num(e, "spaar"), sharedGoal);
    for(const [t,l] of mDrempels) if(crossing(was,nw,t)) out.push(`Gezamenlijk spaargeld voor ${l} gevuld.`);
    if(crossing(was,nw,1)) out.push(`Gezamenlijk spaargeld heeft zijn doel gehaald.`);
  }
  for(const investment of investmentsForFamily(family, e, settings)){
    const goal = accounts.accountDoel(settings, investment);
    const was = mPct(accounts.investmentValue(investment, p), goal), nw = mPct(accounts.investmentValue(investment, e), goal);
    for(const [t,l] of mDrempels) if(crossing(was,nw,t)) out.push(`${investment.naam} voor ${l} gevuld.`);
    if(crossing(was,nw,1)) out.push(`${investment.naam} heeft zijn doel gehaald.`);
  }
  const gates = (was,nw,label)=>{ for(const g of mGrenzen) if(crossing(was,nw,g)) out.push(`${label} door de ${mGrensTxt(g)}.`); };
  gates(investmentTotal(p, family), investmentTotal(e, family), "Beleggingen");
  gates(num(p, "spaar"), num(e, "spaar"), "Spaarpot");
  gates(mTot(p), mTot(e), "Totaal vermogen");
  // Records: maandverhoging (goud = hoogste ooit, zilver = op één na hoogste)
  const deltas = [];
  for(let k=1;k<sorted.length;k++) deltas.push(mTot(sorted[k])-mTot(sorted[k-1]));
  const laatsteDelta = deltas[deltas.length-1];
  if(laatsteDelta>0 && deltas.length>=2){
    const rang = 1 + deltas.filter(d=>d>laatsteDelta).length;
    if(rang===1) out.push(`🥇 Allertijdsrecord: grootste maandverhoging ooit (+${eur(laatsteDelta)}).`);
    else if(rang===2) out.push(`🥈 Op één na grootste maandverhoging ooit (+${eur(laatsteDelta)}).`);
  }
  // Records: jaar-op-jaar
  const yoy = [];
  for(let k=12;k<sorted.length;k++) yoy.push(mTot(sorted[k])-mTot(sorted[k-12]));
  if(yoy.length>=2){
    const y = yoy[yoy.length-1];
    if(y>0){
      const rang = 1 + yoy.filter(v=>v>y).length;
      if(rang===1) out.push(`🥇 Record: grootste jaar-op-jaar groei ooit (+${eur(y)} t.o.v. ${MAANDEN[e.maand-1]} vorig jaar).`);
      else if(rang===2) out.push(`🥈 Op één na hoogste jaar-op-jaar groei ooit (+${eur(y)}).`);
    }
  }
  // Groeistreak
  let streak = 0;
  for(let k=sorted.length-1;k>=1;k--){ if(mTot(sorted[k])-mTot(sorted[k-1])>0) streak++; else break; }
  if([6,12,18,24,36,48,60].includes(streak)) out.push(`🔥 Al ${streak} maanden op rij gegroeid.`);
  return out;
}

const HYPO_TEKSTEN = {0.25:"Hypotheek voor een kwart afbetaald.",0.5:"Helft van de hypotheek afbetaald — de rente weegt nu minder zwaar mee.",0.75:"Drie kwart van de hypotheek afbetaald.",1:"Hypotheek volledig afbetaald!"};
function hypoMijlpaal(settings){
  const origineel = num(settings, "hypoOrigineel"), resterend = num(settings, "hypoRest");
  const afbetaald = origineel>0 ? (origineel-resterend)/origineel : 0;
  return afbetaald>=1 ? 1 : afbetaald>=0.75 ? 0.75 : afbetaald>=0.5 ? 0.5 : afbetaald>=0.25 ? 0.25 : 0;
}

module.exports = {MAANDEN, num, monthIndex, eur, bufferTotal, investmentTotal, kidsTotal, customPotTotal, entryTotal,
  savingsHistorieActief, savingsValue, nextSavingsAmount, expectedNext, hypoLooptijdMaanden, hypoRestAutomatisch,
  mijlpalenVoorMaand, hypoMijlpaal, HYPO_TEKSTEN};
