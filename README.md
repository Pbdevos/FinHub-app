# Financiële Hub

> **Status: hobbyproject.** Dit is een persoonlijk leer- en hobbyproject, geen ondersteund product. Installatie en updates vereisen technische kennis. Gebruik de app op eigen risico, maak regelmatig back-ups en stel hem niet openbaar op internet beschikbaar. Standaard is er geen volwaardige authenticatie; gebruik daarom alleen een vertrouwd en afgeschermd netwerk of schakel de hieronder beschreven Tailscale-allowlist in.

**Jullie geld. Jullie doelen. Eén helder overzicht.**

Financiële Hub maakt van losse rekeningen, spaarpotjes en doelen één rustig financieel dashboard voor jullie gezin. Leg periodiek de stand vast en zie direct waar jullie staan, wat er groeit en welke stap de volgende is. Geen versnipperde sheets meer—wel één duidelijk beeld van jullie financiële toekomst.

## Waarom Financiële Hub?

- **Alles op één plek.** Buffer, spaargeld, beleggingen, spaarpotjes, kinderpotjes en hypotheek komen samen in één overzicht.
- **Doelen die jullie verder helpen.** Stel per potje de inleg, rente, einddatum en een optioneel doel in. Kies bij een behaald doel voor doorsparen, stoppen met inleggen of eenmalige overboeking naar een ander potje. Ook gezamenlijk spaargeld en beleggingsrekeningen hebben een doel en beheer.
- **Direct corrigeren.** Pas de actuele waarde van een potje of van gezamenlijk spaargeld aan zonder de historie te wijzigen. De komende inleg en prognose rekenen direct met de correctie mee.
- **Inzicht in plaats van giswerk.** Zie het verschil tussen liquide en niet-liquide vermogen, volg de groei en bepaal per potje of het geld direct opneembaar is. Een vergelijking met [Nederlandse medianen](https://opendata.cbs.nl/#/CBS/nl/dataset/83834NED/table) geeft extra context.
- **Samen, online én offline.** Deel de stand via jullie eigen server, werk offline verder en krijg een melding bij belangrijke mijlpalen.
- **Privé by design.** Financiële gegevens blijven buiten Git. Demo-modus, back-ups en CSV-export geven jullie controle over de gegevens.

## Zo werkt het

1. **Leg de maand vast.** Vul de actuele standen aan; Financiële Hub bewaart de historie.
2. **Maak jullie plannen concreet.** Geef elk spaarpotje een eigen doel, inleg en looptijd.
3. **Bekijk jullie vooruitgang.** Ontdek mijlpalen, prognoses en inzichten op het overzicht.

## Automatisch waar het kan, persoonlijk waar het moet

- **Stel het eenmalig in, daarna updaten de financiën zichzelf.** Met vaste maandelijkse inleg en automatische vastlegging werkt Financiële Hub de standen voor je bij.
- **Meldingen, ook als de app dicht is.** De server legt op de vastlegdag (standaard de 6e) zelf de maand vast wanneer autoPilot aan staat en stuurt dan één melding met de maandstand en de mijlpalen. Mijlpalen worden alleen op dat vastlegmoment vastgesteld: het corrigeren van de historie of het veranderen van een oudere mijlpaal zorgt niet opnieuw voor een melding. Nieuwe opmerkingen en nieuwe potjes geven direct een eenmalige melding, ook wanneer ze offline zijn aangemaakt en later synchroniseren. Grote app-updates (zoals v1.7 of v1.8) geven wel een aparte melding, kleine updates (v1.7.1) niet. Onder **Instellingen → Push-notificaties** kun je debug testmeldingen inschakelen: die komen direct en daarna elke vijf minuten binnen, met datum en tijd.
- **Eenvoudig instellen, altijd corrigeerbaar.** Beheer via het tandwiel en tabblad Inleg de maandelijkse inleg en andere instellingen, corrigeer historie achteraf en plaats per maandopgave een eigen comment.

**Klaar voor meer rust en overzicht?** Start met jullie eerste maand en zie wat Financiële Hub voor jullie doet.

## Snel starten

Financiële Hub is een offline-friendly PWA, gebouwd met pure Node.js zonder frameworks of npm-dependencies.

```bash
git clone <repository-url> /pad/naar/finhub
cd /pad/naar/finhub
FINHUB_APP_DIR=/pad/naar/finhub docker compose up -d
```

Open daarna `http://<nas-adres>:8322` via een beveiligd thuis- of Tailscale-netwerk. Op TrueNAS kan de map ook als Custom App op `/app` worden gemount met image `node:22-alpine`, command `node /app/server.js` en poort `8322`.

## Tailscale-toegang met een allowlist

Met Tailscale Serve kan FinHub het ingelogde Tailscale-account automatisch herkennen en alleen e-mailadressen uit een allowlist op je NAS toelaten. Zonder `TAILSCALE_ALLOWLIST_FILE` blijft de bestaande handmatige profielkeuze ongewijzigd.

1. Kopieer `tailscale-users.example.json` naar `data/tailscale-users.json` en vul je eigen gegevens in:
   ```json
   {
     "users": [
       { "email": "alex@example.org", "profile": "personA" },
       { "email": "sam@example.org", "profile": "personB" }
     ]
   }
   ```
   `profile` is de bestaande profiel-`key` of `-id` uit `data/config.json`, niet de weergavenaam. De gekoppelde profielnaam, avatar, profielkleur en familieopmaak blijven zoals ze al waren. Onder **Instellingen → Gezin en ik** staat het herkende account als `Tailscale: naam@example.org`.
2. Start FinHub en Tailscale Serve in **dezelfde host of netwerknamespace**, met FinHub uitsluitend op loopback:
   ```bash
   HOST=127.0.0.1 \
   TAILSCALE_ALLOWLIST_FILE=/pad/naar/finhub/data/tailscale-users.json \
   node server.js
   tailscale serve 8322
   ```
   Publiceer poort 8322 niet rechtstreeks op je LAN of internet en gebruik geen Tailscale Funnel. FinHub weigert te starten met een allowlist op een niet-loopback `HOST` en weigert ook identiteitsheaders van niet-loopback clients. Zo kan een directe client de Tailscale-header niet zelf vervalsen. Zie de [officiële uitleg over Tailscale identity headers](https://tailscale.com/kb/1312/serve#identity-headers).
3. Bij Docker stel je `FINHUB_HOST=127.0.0.1` en `TAILSCALE_ALLOWLIST_FILE=/app/data/tailscale-users.json` in. Verwijder dan de `ports:`-mapping en laat Tailscale Serve vanuit een sidecar in dezelfde netwerknamespace naar `127.0.0.1:8322` proxyen.

De allowlist wordt bij elk verzoek opnieuw gelezen; wijzigingen zijn dus direct actief zonder herstart. Een onbekend e-mailadres of een koppeling naar een ontbrekend/gearchiveerd profiel krijgt **403**. Bij een onleesbaar of ongeldig bestand weigert de server gesloten met **503**. `/api/health` blijft zonder identiteit beschikbaar, maar bevat geen financiële gegevens.

Push-abonnementen worden in deze modus aan het geverifieerde e-mailadres gekoppeld. Abonnementen zonder geldige koppeling ontvangen geen meldingen, ook niet via openstaande retries. Open de app na activatie één keer om een bestaand abonnement opnieuw te koppelen; na intrekking uit de allowlist stopt de verzending direct.

In Tailscale-modus is een online identiteitscontrole bij het openen vereist en wordt de offline app-cache uitgeschakeld. Zo blijft een eerder gecachet profiel geen toegang houden na intrekking. Reeds gedownloade gegevens op een apparaat kunnen niet op afstand worden gewist.

### Tijdelijke lokale noodtoegang bij een internetstoring

In de beveiligde Tailscale-modus luistert FinHub alleen op `127.0.0.1` en is directe poortmapping uitgeschakeld. Bij een internetstoring is Tailscale niet betrouwbaar beschikbaar. Een bestaande Tailscale-verbinding kan soms tijdelijk doorwerken, maar reken er niet op dat FinHub via je lokale netwerk bereikbaar blijft.

Voor noodtoegang via een **vertrouwd lokaal netwerk** kun je de oude handmatige modus tijdelijk herstellen. **Deze modus heeft geen echte authenticatie. Gebruik deze modus alleen tijdelijk en publiceer poort 8322 nooit naar internet.**

1. Open de TrueNAS-webinterface via je lokale netwerk en ga naar **Apps → FinHub → Edit**.
2. Zet onder **Network Configuration** de optie **Host Network** uit en herstel de poortmapping `8322 → 8322`.
3. Zet onder **Container Configuration → Environment Variables**:

   | Name | Value |
   |---|---|
   | `PORT` | `8322` |
   | `HOST` | `0.0.0.0` |

   Verwijder ook de variabele `TAILSCALE_ALLOWLIST_FILE`. Het allowlist-bestand zelf blijft ongewijzigd op de NAS staan.
4. Sla op, laat FinHub herstarten en open `http://<nas-adres>:8322`.

Zet na de storing de beveiliging direct terug:

1. Zet **Host Network** weer aan; de poortmapping verdwijnt daardoor automatisch.
2. Gebruik deze omgevingsvariabelen:

   | Name | Value |
   |---|---|
   | `PORT` | `8322` |
   | `HOST` | `127.0.0.1` |
   | `TAILSCALE_ALLOWLIST_FILE` | `/app/data/tailscale-users.json` |

3. Sla op en laat FinHub opnieuw herstarten.

Als je Serve-regel al naar `http://127.0.0.1:8322/` wijst en de herstelde poortmapping ook op loopback luistert, kan die regel ongewijzigd blijven. Gebruik geen `tailscale serve reset`, want daarmee kun je ook de configuratie van andere apps verwijderen. Een permanente, beveiligde lokale login is niet standaard aanwezig; bovenstaande stappen zijn alleen een noodprocedure.

## Actuele waarden corrigeren

Wijzig op een uitgeklapte potkaart direct **Actuele waarde**, of gebruik de beheerpopup. Bij **Gezamenlijk spaargeld → beheer** stel je de maandelijkse storting en een optioneel doel in. Dezelfde inlegrij en bewerkacties zijn beschikbaar op het tabblad **Inleg** en in beheer. Een correctie wijzigt geen historische maanden, maar wel de actuele totalen, prognose en komende inleg. Bij het vastleggen wordt de gecorrigeerde stand de nieuwe basis. Met **Herstel** gebruik je weer de historische waarde.

## Rekeningen en potjes beheren

Nieuwe installaties starten zonder beleggingsrekeningen. Voeg een rekening toe via **Beleggingen → + Beleggingsrekening toevoegen**. Elke beleggingsrekening heeft een beheerknop voor naam, actuele waarde, inleg en doel; weghalen doe je via die beheerpopup. Elke noodbufferrekening heeft eveneens een eigen beheerknop voor naam, actuele waarde en inleg. Het gezamenlijke bufferdoel beheer je via **Noodbuffer → beheer**, een extra rekening voeg je toe via **+ Noodbuffer toevoegen**.

Bij het weghalen van een beleggingsrekening, noodbufferrekening, spaarpotje of kinderpotje kies je wat er met het actuele saldo is gebeurd. De volgende maandelijkse inleg is niet bij dat bedrag inbegrepen en stopt na het weghalen:

- **Overgeboekt:** kies één bestaande bestemming. Het actuele saldo wordt daar eenmalig bij opgeteld en de bronrekening stopt met meetellen en met inleggen.
- **Opgenomen of niet meer ondergebracht:** het actuele saldo wordt vanaf die maand niet meer aan een potje toegerekend.

De rekening of het potje blijft in eerdere maanden zichtbaar. Archiveren vereist een serververbinding en maakt een back-up; in demo-modus blijft de wijziging tijdelijk. Het laatste actieve profiel kan niet worden gearchiveerd.

## Geld overboeken zonder weghalen

Met **Geld in ander potje storten** in het beheerpaneel van een rekening kies je een bestemming en bedrag. De knop staat niet op de rekeningentry zelf. Alleen de actuele stand van bron en bestemming verandert; de historie blijft behouden en de wijziging synchroniseert via de bestaande correcties. Noodbufferrekeningen verwijder je niet langer via een direct kruisje, maar via **beheer → Weghalen**.

Bij **Actie bij behalen doel → Geld in een ander potje storten** kies je ook een bestemming. Bij het behalen van het doel gaat het saldo eenmalig naar dat potje en stopt de eigen inleg. Een vastgelegde doeloverboeking wordt in een latere maand niet herhaald. Bestaande oude opname-acties zonder bestemming behouden hun oude gedrag totdat je een bestemming kiest.

## Privé en onder jullie controle

De echte configuratie en financiële gegevens staan op de server in `data/`. Die map staat in `.gitignore` en **moet nooit via Git worden gedeeld**. Gebruik afgeschermde toegang zoals Tailscale en stel de app niet onbeveiligd open op internet.

## Voor beheerders

- **Bestaande installatie migreren?** Maak eerst een back-up en voer daarna uit:
  ```bash
  node scripts/migrate-config.js /pad/naar/oude-index.html /pad/naar/finhub/data
  ```
  Bestaande configuratie wordt niet zonder `--force` overschreven.
- **Automatisch bijwerken:** gebruik `scripts/update-from-git.sh`. Het script maakt back-ups, behoudt `data/` en voert alleen fast-forward updates uit. Zet het script en de configuratie buiten de repository; de benodigde omgevingsvariabelen staan bovenaan het script.
- **Herstel en export:** de server bewaart dagelijkse snapshots (nieuwste 30). Via ⚙️ Instellingen exporteer je maandstanden als CSV of als Excel-bestand (`.xlsx`, met tabbladen **Maandstanden** en **Rekeningen**); CSV-import blijft beschikbaar.
- **Tests draaien:**
  ```bash
  for test in tests/*.test.js; do node "$test"; done
  ```
  De tests gebruiken fictieve gegevens, tijdelijke mappen en loopback.
