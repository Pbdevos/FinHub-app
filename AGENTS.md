# AGENTS.md — werkafspraken Financiële Hub

## Project
Offline-friendly PWA voor gezinsfinanciën: pure Node.js zonder frameworks of npm-dependencies.
De client is één groot bestand: `public/index.html` (CSS + JS inline). Server: `server.js`.
Het gedeelde model voor personen, beleggingsrekeningen, doelen, migraties, archiveringen en actuele
correcties staat in `public/accounts.js` en wordt door zowel client als server gebruikt.
Rekenkern wordt gespiegeld tussen client en `mijlpalen.js` — wijzigingen in de een moeten
in de ander worden doorgevoerd.

## Tests
Kies vóór de wijziging een testscope op basis van de feature en de impact. Draai niet standaard alles.
- **Alleen documentatie:** geen codetests; controleer de inhoud en de diff.
- **UI of beheervolgorde:** draai alleen de relevante client- en beheertests.
- **Rekenkern, synchronisatie of server:** draai de relevante tests voor beide spiegelkanten en de direct afhankelijke flows.
- **Brede of onvoldoende bekende impact:** verbreed de scope gericht. Draai de volledige suite alleen wanneer gerichte tests onvoldoende dekking bieden of wanneer de eigenaar daar expliciet om vraagt:
  ```bash
  for test in tests/*.test.js; do node "$test"; done
  ```
Leg de gekozen scope en de onderbouwing vast in de commit of PR. Controleer altijd de syntax van gewijzigd JavaScript en de diff.
De tests gebruiken fictieve gegevens, tijdelijke mappen en loopback.

## Versiebeleid (afspraak met de eigenaar)
- **Grote versie** = `vX.Y` (bijv. v1.7 → v1.8). **Kleine versie** = patch `vX.Y.Z`.
- Alleen grote versies geven een push-notificatie; patches niet. De server detecteert een grote
  release bij het opstarten via `APP_VERSION`, slaat deze eerst op en pusht daarna met een TTL van
  48 uur. Sync blijft als fallback bestaan en veroorzaakt geen duplicaten.
- De eigenaar wil **geen versie-bump voor kleine tweaks/visuele wijzigingen**. Bump dus
  niet zelf; vraag het expliciet als een bump nodig lijkt.
- `APP_VERSION`/`BUILD` staan in `public/index.html`, `BUILD` ook in `server.js`, en de
  service-worker-cache (`finhub-vXX` in `public/sw.js`) loopt mee met het build-nummer.
- Wijzigingen aan `index.html` of `accounts.js` vereisen altijd een gezamenlijke APP_VERSION-,
  BUILD- en CACHE-bump. `accounts.js` wordt network-first geserveerd; draai de service-worker-tests.

## Release-notes per grote versie (afspraak met de eigenaar)
- Bij **elke grote versie** hoort een korte samenvatting van de grootste veranderingen
  sinds de vorige grote versie. Die staat in `RELEASE_NOTES` in `public/index.html`,
  gesleuteld op grote versie (`"v1.7"`, `"v1.8"`, ...). Houd het kort (±6 bullets).
- De app toont deze notes automatisch één keer per grote versie in een sluitbaar paneel
  met geblurde achtergrond (hergebruik van de `welcome-overlay`/`welcome-card` classes).
- `localStorage`-sleutel `finhub-notes-seen` onthoudt welke grote versie al gezien is.
- Gebruikers kunnen het paneel heropenen via Instellingen → "Wat is nieuw?".
- Bij een nieuwe grote versie dus: (1) `RELEASE_NOTES` aanvullen, (2) tests draaien.

## Thema's
Eén themasysteem via `finhub-thema` in localStorage: `licht`, `donker`, `kerst`, `roze`,
`lente`, `ocean`, `sunset`, `disco`. Keuze via dropdown in Instellingen. Oude sleutels
`finhub-dark`/`finhub-kerst` migreren automatisch. Sneeuw/sterren alleen bij `kerst`.
- Kerst, Roze, Lente, Ocean, Sunset en Disco gebruiken gedeelde `--t-*`-kleurvariabelen voor
  oppervlakken en rasterlijnen. Roze, Lente, Ocean en Sunset hebben lage-contrast randen; Kerst
  gebruikt subtiele blauwgouden kaderranden met diepte via achtergrondverloop en schaduw. Licht en
  Donker hebben een eigen styling.
- Ocean is een licht, fris thema en hoort daarom niet in `THEMA_DONKER`.
- Alle thema's hebben een licht paneelverloop. Kerst en Disco behouden hun sterkere eigen verloop;
  de overige thema's gebruiken gedeelde `--panel-*`-variabelen met een subtiele eigen tint.
- Periode-sliders gebruiken `--t-slider-fill`/`--t-slider-thumb` voor het gebruikte deel en
  `--t-track` voor het veel subtielere ongebruikte deel; de omgekeerde historieslider keert dit om.
- Kerst heeft een blauwere sterrenhemel met prominente witte en gouden sterren, warme gloed en
  veertien witte bolletjes die in twee tegengestelde banen dwarrelen. Roze, Lente, Ocean en Sunset
  hebben eigen subtiele decoratie via `#thema-atmosfeer`. Disco heeft een bewegende achtergrond,
  28 confettideeltjes en pulserende accenten. Alle thema's hebben glanzende gevulde balken via `--bar-shine-*`, met een
  vaste intensiteit en snelheid per thema en zonder gebruikersinstelling; Disco is het sterkst en
  snelst. Animaties en balkglans verdwijnen bij `prefers-reduced-motion`.

## Gezinsnaam en icoon
De familienaam en het icoon in de header staan in de gesynchroniseerde settings
(`familyLabel`/`familyIcon`), met `CONFIG.familyLabel` uit de runtime-config als fallback.
Bewerkbaar via Instellingen → **Gezin en ik**; synchroniseert naar alle gebruikers. Onder die
ene kop staan het familie-icoon links van de familienaam en het ronde profielicoon links van
de eigen naam, zonder verklarende tekst. Klikken op het familie-icoon opent een blur-popup met
40 keuzes uit `GEZIN_ICONEN`. Kiezen slaat `familyIcon` op en sluit de popup. De header toont
"Financiële Hub" als grote titel met daaronder klein de familienaam met icoon (bewust zo
gekozen door de eigenaar; niet groter maken). Zie `familieGegevens()`. Het veld Naam heeft een
zichtbare kleine titel; naar een geboortejaar wordt nooit gevraagd.

## Mobiel compact (afspraak met de eigenaar)
Doel: zoveel mogelijk informatie in zo min mogelijk verticale ruimte op mobiel, zonder te proppen.
- Potjes staan op mobiel standaard als **compacte rijen** (naam, bedrag, %, mini-balk); tikken
  klapt de volledige kaart open. Schakelen via de knop "Compact/Volledig" bij Spaarpotjes.
  De niet-gevulde mini-balk gebruikt de per thema lichtere `--pot-track`, nooit een verdonkerde
  potkleur.
- **Inzichten, Hypotheek, Historie, Projectie-grafiek, Aannames en Eerdere pensioenleeftijd zijn
  inklapbaar** via `sectieKop()`; de kop blijft altijd zichtbaar mét kerncijfer (bijv. "3/5 op orde",
  "Nog € 100.000" of de gezamenlijke pensioenleeftijd).
- Voorkeuren worden bewaard in localStorage: `finhub-ui-inzichten`, `finhub-ui-hypo`,
  `finhub-ui-histchart`, `finhub-ui-projchart`, `finhub-ui-aannames`, `finhub-ui-potjes`,
  `finhub-ui-buffer`, `finhub-ui-beleggingen`, `finhub-ui-pensioen`.
- Default op mobiel (max-width 767px) = compact/ingeklapt; op desktop = open/volledig.
- Op mobiel staan Liquide en Niet liquide met hun SVG-iconen in twee kolommen; daaronder staan
  totaal vermogen exclusief en inclusief overwaarde, met het overwaardebedrag vermeld.
- Header is compact: YTD inline naast het totaal, kleinere fonts op mobiel. De fontverhouding
  appnaam groot / familienaam klein blijft zoals gekozen (zie boven).

## Overzicht en inzichten (afspraak met de eigenaar)
- De blokken **Liquide** en **Niet liquide** tonen alleen label, icoon en bedrag, zonder
  verklarende subtekst. De twee totaalvermogenblokken behouden hun eigen relevante toelichting.
- **Hypotheek**: ingeklapt staat onder de kop een compacte grijze voortgangsbalk voor het
  afbetaalde deel (`afgelostPct`, `var(--slate-400)`), met progressbar-accessibility. Uitgeklapt
  blijft de bestaande groene balk met WOZ-informatie.
- **Inzichten**: geen "Gezondheid"-capsule meer. Alleen ingeklapt staan drie gekleurde stippen
  naast de kop, afgeleid van de eerste drie echte gezondheidssignalen (groen/oranje/rood/grijs).
  Het kerncijfer `x/y op orde` blijft staan; uitgeklapt tonen de bestaande volledige signaalrijen.

## Potkaarten (afspraak met de eigenaar)
- **Nieuw potje aanmaken** opent via "+ voeg spaarpotje toe" een blur-popup (`pot-form-popup`) met
  **Annuleren** en **Toevoegen**. De categorie Kinderen kies je binnen die popup. Validatiefouten blijven
  in de popup zichtbaar; annuleren en een tabwissel sluiten de popup zonder iets toe te voegen.
- De **beheer-knop (⚙ + woord "beheer")** staat in de **bovenrij**, links naast het
  inklap-pijltje. Die opent een **pop-up met blurry achtergrond** (`renderBeheerPopup`,
  hergebruik van `welcome-overlay`/`welcome-card`).
- De pop-up werkt met een **draft**: velden wijzigen alleen het concept
  (`setBeheerVeld`); onderin staan **grijze "Annuleren"** (`sluitBeheer`, wijzigt niets) en
  **groene "Toepassen"** (`pasBeheerToe`, past alles toe). Verwijderen staat ook in de
  pop-up en gaat **altijd** via de gedeelde saldo-bewuste archive-dialoog.
- Het formulier is **uniform**: elke optie is een `optieRij()` (label links, bediening
  rechts, subtle scheidingslijn). De **einddatum** (`input[type=month]`) heeft eigen styling
  per thema zodat hij er niet uit springt.
- Het **inklap-pijltje is kaal** (class `sluit`, geen rondje/`.ibtn`).
- **Liquiditeit-iconen**: grijze SVG's (`slotIcoon(liquide)`), **vóór de naam** geplaatst:
  druppel = liquide, dicht slot = niet liquide. Zichtbaar op kaarten, compactste rijen én
  de vaste potten (noodbuffer/spaargeld = liquide, beleggingen = niet liquide). Geen emoji.
- **Vaste potten compact**: de drie vaste kaarten hebben class `vaste-pot` (minder padding,
  kleinere `.big`, strakkere rijen); niet verder uithollen. Beheer- en inklapacties staan in
  `.vaste-pot-acties`, die met `margin-left:auto` rechts uitgelijnd blijft en op smalle schermen mag wrappen.
- **Noodbuffer**: kaal collapse-pijltje via `toggleBuffer()`; alleen uitgeklapt verschijnen de
  individuele persoonsrijen. Elke persoonsrij heeft een eigen beheerknop voor naam, actuele waarde
  en inleg. Het gezamenlijke bufferdoel blijft via de categorie-beheerknop wijzigen; toevoegen gaat
  via **Noodbuffer toevoegen** en archiveren via de gedeelde archive-flow. De persoonsrijen hebben
  geen direct verwijderkruisje; weghalen blijft beschikbaar via **beheer → Weghalen**.
  Noodbufferweergaven in Overzicht en Inleg gebruiken altijd `NOODBUFFER_KLEUR`. Daarbuiten
  gebruiken profielavatars en comments `personKleur`; `person-b` is standaard `#EC4899` en een
  geldige bestaande profielkleur blijft gelden. Er is geen kleurkiezer en er wordt nooit naar een
  geboortejaar gevraagd. De informatieknop en -notitie zijn bewust weg. Mobiel start ingeklapt,
  desktop open; de keuze wordt bewaard in `finhub-ui-buffer`.
- **Beleggingen**: zelfde inklapmodel als de noodbuffer via `toggleBeleggingen()` en
  `finhub-ui-beleggingen`. Beleggingsrekeningen zijn dynamische records met een eigen
  beheerknop voor naam, actuele waarde, inleg en optioneel doel; ze kunnen worden toegevoegd
  en via die beheerpopup gearchiveerd. De rekeningrij heeft geen direct verwijderkruisje.
  Nieuwe installaties hebben geen vooringevulde rekeningen. Alle
  beleggingsweergaven gebruiken `BELEGGING_KLEUR` (`#FA500F`); de toevoegdialoog heeft geen
  kleurkeuze. Informatieknoppen en -notities zijn verwijderd.
- **Gezamenlijk spaargeld**: geen "groeit vrij"-label of "Vaste aanvulling"-rij. Voor het
  bufferdoel staat één korte uitleg; zodra de buffer op doel is, toont een rij de werkelijke
  maandelijkse aanvulling uit de bufferinleg. Alle weergaven gebruiken `SPAAR_KLEUR` (`#3AA475`).
- **Inlegtab**: noodbufferrijen gebruiken altijd `NOODBUFFER_KLEUR` (`#2A9AF0`) en
  beleggingsrijen altijd `BELEGGING_KLEUR` (`#FA500F`), nooit een oude of themakleur.
  Gearchiveerde personen en rekeningen verdwijnen uit deze lijst maar blijven in historische
  maanddetails beschikbaar. Dezelfde `inlegRow()`, `saveInleg()` en `verwijderRekening()`
  worden in Inleg en beheer gebruikt; beide plekken kunnen inleg wijzigen. Noodbufferrekeningen
  hebben in Inleg geen verwijderkruisje en worden alleen via beheer weggehaald.
- **Statustekst zo kort mogelijk** ("Doel in jul 2026.", "Nodig: € 50/mnd.", "(+€ 120)").
  Een inleg van nul toont geen `+€0/m`-tekst; het invoerveld blijft bij bewerken wel `0` tonen.
- **Rente staat altijd klein** als detailrij; overige info zit in de statustekst.
- Uitgeklapte potjes houden **dezelfde voldoende tussenruimte** via `.potlijst` (gap .75rem,
  zowel in compacte als volledige modus).

## Doelen en gedeelde bediening
- Spaarpotjes, kinderpotjes, gezamenlijk spaargeld en beleggingsrekeningen hebben een
  optioneel doel. De actie is `markeer`, `stop` of `opname`; nieuwe doelen standaard `markeer`.
  De zichtbare keuzes zijn **Doorsparen**, **Inleg stoppen** en **Geld in een ander potje storten**.
  Bij `opname` met een geldige `doelBestemming` gaat het saldo eenmalig naar die bestemming en stopt
  de eigen inleg. `goalTransfers` op de maandentry voorkomt dubbele overboekingen in client, server
  en prognose. Een oude `opname` zonder bestemming behoudt het legacy-gedrag totdat een bestemming
  wordt gekozen. Legacy algemene potjes migreren naar `opname` met `legacyDoelActie` en legacy
  kinderpotjes naar `markeer`. `applyGoal()` mag een saldo bij `stop` nooit verlagen wanneer het al
  boven het doel staat.
- **Geld in ander potje storten** staat in het beheerpaneel van elke rekening, niet op de
  rekeningentry of compactrij. De dialoog vraagt bestemming en bedrag en werkt bron en bestemming
  atomair bij via `state.correcties`; historie blijft ongewijzigd en synchronisatie gebruikt de
  bestaande correctiemerge.
- `spaarDoel`, `spaarDoelActief`, `spaarDoelActie` en `spaarDoelBestemming` sturen gezamenlijk sparen
  aan. Beleggingen hebben een eigen `doelKey`, `doel`, `doelActief`, `doelActie` en `doelBestemming`.
- De maandelijkse opname uit beheer is verwijderd, inclusief `spaarOpname` en de bijbehorende
  berekening. Bestaande settings migreren die dode sleutel weg. De afzonderlijke opnamesimulatie
  in de projectie blijft een eigen functie.

## Grafiekstapeling
- Historie en Projectie bepalen de stapelvolgorde **één keer per grafiekoverzicht** (per ingestelde
  periode), op basis van het laatste zichtbare punt: bij Historie is dat de actuele stand (nu), bij
  Projectie het laatste projectiepunt. Die vaste volgorde geldt voor de hele grafiek; lagen wisselen
  nooit binnen één overzicht van plek.
- Niet-liquide onderop, liquide bovenop; binnen beide groepen aflopend op bedrag, zodat grotere lagen
  lager liggen dan kleinere.
- Kinderpotjes met dezelfde liquiditeit blijven één groep. Bij een mix splitsen ze in
  `kidsNietLiquide` en `kidsLiquide`; totalen en de gezamenlijke projectie-toggle blijven behouden.

## Historie en maanddetails
- Algemene en kinderpotjes hebben `createdAt`, `historieVoorAanmaak` en `historieMaanden`.
  Standaard tellen ze in maandtotalen, grafieken, mijlpalen en details pas vanaf de aanmaakmaand;
  ruwe oudere waarden blijven bewaard. Legacy-potten zonder bruikbare aanmaakdatum blijven volledig zichtbaar.
- Aanmaken behoudt de toggle **Eerdere historie toevoegen** voor het meetellen van alle ruwe oude
  maanden. Beheer vraagt bij deze toggle ook **Aantal maanden historie** (1–120). Toepassen vult
  alleen ontbrekende of €0-potwaarden in bestaande maandentries vóór aanmaak met
  `max(0, huidig saldo − inleg × maanden terug)`, zonder rente. Bestaande bedragen blijven behouden
  en er worden geen nieuwe maandentries aangemaakt. `historieMaanden` begrenst welke oude maanden
  meetellen; een legacy-toggle zonder maanden blijft alle ruwe historie toestaan. Annuleren wijzigt
  niets. De regel is gespiegeld in `pots.js` en `mijlpalen.js`.
- De historie-schuif loopt van **alles** links via **10j, 5j, 1j en 3m** naar **nu** rechts;
  het gekozen periode-label staat links en de vulling loopt richting nu. Projectie behoudt de
  bestaande periode-schuif.
- Historie- en komende-maanddetails openen in dezelfde blur-popup (`detail-popup`) met vaste hoogte
  en intern scrollbare inhoud, met de bestaande bedragen, opmerkingen, mijlpalen en bewerkacties.
  Een sluitknop rechtsboven, de overlay of een tabwissel sluit de popup.
- Binnen de maanddetail-popup wisselen **Vorige maand** en **Volgende maand** door alle historie-
  maanden en de komende inleg. De maandnaam staat horizontaal gecentreerd tussen deze knoppen.
  Tijdens bedragen bewerken zijn de knoppen uitgeschakeld, zodat niet-opgeslagen invoer niet
  stilletjes verloren gaat.
- Entries en comments gebruiken thema-afhankelijke lichtere vlakken. Comments zijn compacte
  chat-bubbels met eigen reacties subtiel rechts en een lichtere eigen achtergrond in white mode.
- Bedragen bewerken heeft één groene knop **Nieuwe waarden accepteren**. De voormalige tweestaps-
  bediening en dubbele opslaanknoppen zijn verwijderd.

## Dynamische rekeningen archiveren
Personen, beleggingsrekeningen, algemene potjes en kinderpotjes hebben `createdAt`, `updatedAt`,
`archivedAt` en optionele `archive`-metadata. Een rekening telt in maanden vóór de archiveermaand
mee en vanaf die maand niet meer. Bij archiveren kiest de gebruiker het actuele saldo overboeken
naar een bestaande bestemming of opnemen/niet meer toerekenen. De volgende maandelijkse inleg is
geen onderdeel van dat saldo en stopt ook, inclusief een eventuele doorberekening naar spaargeld.
De server valideert het bedrag en de bestemming opnieuw en wijzigt bron, bestemming en metadata
atomair via `/api/people/archive`, `/api/investments/archive`, `/api/pots/archive` of
`/api/kids/archive`. Het laatste actieve profiel kan niet worden gearchiveerd. Nieuwe installaties
hebben geen vooringevulde beleggingsrekeningen; bestaande legacy-records migreren eenmalig met
back-up via `public/accounts.js`. Een expliciete `createdAt: 0` betekent dat legacy-historie geen
aanmaakgrens heeft en moet bij normalisatie en latere wijzigingen `0` blijven.

## Actuele correcties
- `state.correcties` bevat per entry-key `{waarde, updatedAt}`. Een `null`-waarde is een
  herstelmarkering die bij sync voorkomt dat een oudere correctie terugkeert. De nieuwste
  timestamp per key wint; revisies moeten strikt oplopend blijven, ook binnen één milliseconde.
- Correcties wijzigen nooit `entries`. Ze worden toegepast op de actuele weergave, totalen,
  prognose, komende inleg en archiveerbedragen. Ook zonder historie vormen ze een startbasis.
- Bij een gewijzigd rekeningrecord of een nieuwe correctie herberekent `zorgVooruit()` alleen de
  betrokken rekeningkeys; handmatige waarden van andere rekeningen in dezelfde komende maand blijven
  bewaard. Demo-personen en -beleggingen worden bij het starten van de demo genormaliseerd zodat
  hun stabiele ID's ook in beheer werken.
- Bij vastleggen schrijven client en `planner.js` de gecorrigeerde komende maand naar `entries`
  en markeren ze de correcties als verlopen. De vastgelegde maand is daarna de nieuwe basis.
- `spaarInleg` en de spaardoelinstellingen zijn echte maandgegevens voor de komende inleg en
  prognose. `spaarSettingsUpdatedAt` zorgt dat alleen de spaarwaarde bij wijzigingen wordt
  herberekend. Houd `expectedNext` in de client en `mijlpalen.js` spiegelijk en test zowel sync
  als vastleggen. `reset()` behoudt de instellingen van personen, beleggingen, potjes en kinderen.

## Privacy
`data/` bevat echte financiële gegevens (ook de familienaam) en staat in `.gitignore` — nooit
committen. In de broncode staat alleen de placeholder "Mijn familie".
