# Financiële Hub

**Jullie geld. Jullie doelen. Eén helder overzicht.**

Financiële Hub maakt van losse rekeningen, spaarpotjes en doelen één rustig financieel dashboard voor jullie gezin. Leg periodiek de stand vast en zie direct waar jullie staan, wat er groeit en welke stap de volgende is. Geen versnipperde sheets meer—wel één duidelijk beeld van jullie financiële toekomst.

## Waarom Financiële Hub?

- **Alles op één plek.** Buffer, spaargeld, beleggingen, spaarpotjes, kinderpotjes en hypotheek komen samen in één overzicht.
- **Doelen die jullie verder helpen.** Stel per potje de inleg, rente, einddatum en het doel in. De prognose laat zien wanneer jullie er komen.
- **Inzicht in plaats van giswerk.** Zie het verschil tussen liquide en niet-liquide vermogen, volg de groei en bepaal per potje of het geld direct opneembaar is. Een vergelijking met [Nederlandse medianen](https://opendata.cbs.nl/#/CBS/nl/dataset/83834NED/table) geeft extra context.
- **Samen, online én offline.** Deel de stand via jullie eigen server, werk offline verder en krijg een melding bij belangrijke mijlpalen.
- **Privé by design.** Financiële gegevens blijven buiten Git. Demo-modus, back-ups en CSV-export geven jullie controle over de gegevens.

## Zo werkt het

1. **Leg de maand vast.** Vul de actuele standen aan; Financiële Hub bewaart de historie.
2. **Maak jullie plannen concreet.** Geef elk spaarpotje een eigen doel, inleg en looptijd.
3. **Bekijk jullie vooruitgang.** Ontdek mijlpalen, prognoses en inzichten op het overzicht.

## Automatisch waar het kan, persoonlijk waar het moet

- **Stel het eenmalig in, daarna updaten de financiën zichzelf.** Met vaste maandelijkse inleg en automatische vastlegging werkt Financiële Hub de standen voor je bij.
- **Meldingen, ook als de app dicht is.** De server legt op de vastlegdag (standaard de 6e) zelf de maand vast wanneer autoPilot aan staat en stuurt dan één melding met de maandstand en de mijlpalen. Mijlpalen worden alleen op dat vastlegmoment vastgesteld: het corrigeren van de historie of het veranderen van een oudere mijlpaal zorgt niet opnieuw voor een melding. Nieuwe opmerkingen en nieuwe potjes geven direct een eenmalige melding, ook wanneer ze offline zijn aangemaakt en later synchroniseren. Grote app-updates (zoals v1.7 of v1.8) geven wel een aparte melding, kleine updates (v1.7.1) niet.
- **Eenvoudig instellen, altijd corrigeerbaar.** Beheer via het tandwiel en tabblad Inleg de maandelijkse inleg en andere instellingen, corrigeer historie achteraf en plaats per maandopgave een eigen comment.

**Klaar voor meer rust en overzicht?** Start met jullie eerste maand en zie wat Financiële Hub voor jullie doet.

## Snel starten

Financiële Hub is een offline-friendly PWA, gebouwd met pure Node.js zonder frameworks of npm-dependencies.

```bash
git clone <repository-url> /pad/naar/finhub
cd /pad/naar/finhub
FINHUB_APP_DIR=/pad/naar/finhub docker compose up -d
```

Open daarna `http://<nas-adres>:8322` via een beveiligd thuis- of Tailscale-netwerk.

## Installatie op TrueNAS (stap voor stap)

1. **Kopieer de app naar je NAS.** Kloond de repository naar een map op je NAS, bijvoorbeeld `/mnt/tank/apps/finhub`. Op TrueNAS kan dat via de shell, of door de bestanden via SMB/netwerk-share te kopiëren. Je hebt alleen de bestanden uit de repository nodig; de map `data/` wordt zelf aangemaakt.
2. **Maak een Custom App aan.** Ga naar **Apps → Discover Apps → (via "Custom App" / "Add custom app")** en vul in:
   - **Image:** `node:22-alpine`
   - **Command:** `node /app/server.js`
   - **Port:** `8322` (host poort 8322 → container poort 8322)
   - **Volume:** mount je app-map op `/app` in de container
   - **Environment:** `PORT=8322` en `HOST=0.0.0.0`
3. **Start de app** en open `http://<nas-adres>:8322` in je browser. De welkomstwizard vraagt je naam en die van je eventuele partner; daarna kun je direct potjes aanmaken.
4. **Zet HTTPS op voor volledig gebruik.** Offline modus, installatie als app op je telefoon en push-notificaties vereisen HTTPS. De eenvoudigste manier is **Tailscale**: installeer Tailscale op je NAS en op je telefoon, en open de app via je Tailscale-adres (`https://<nas-tailscale-naam>:8322`). Zonder HTTPS werkt de app alleen online via een gewone browser.
5. **Installeer als app (optioneel).** Open de app via het HTTPS-adres in je browser en kies **"Zet op beginscherm"** / **"App installeren"**. Daarna opent Financiële Hub net als een gewone app.

### Bijwerken naar een nieuwe versie

Vervang de bestanden in je app-map door de nieuwste versie (bijv. opnieuw klonen of een zip uitpakken), **behoud de map `data/`**, en herstart de app. In `data/` staan al je gegevens; die map wordt nooit overschreven door een update. Maak vooraf een back-up als je twijfelt.

## Beveiliging met een 6-cijferige code (optioneel)

Standaard is de app niet afgeschermd: iedereen die je NAS-netwerk kan bereiken, kan de app openen. Je kunt een code instellen via **⚙️ Instellingen → Beveiliging**:

- **Dagelijkse code:** 6 cijfers. Bij elke keer dat je de app opent, moet je deze eerst invoeren.
- **Admin-code:** kies je zelf bij het instellen (minimaal 6 tekens). Onder het code-invoerscherm staat een knop **"Beheerder? Log in met admin-code"**. Hiermee kan de beheerder altijd binnenkomen, ook als de dagelijkse code vergeten is, en de code resetten via Instellingen.

Good om te weten:

- De codes worden **gehasht** opgeslagen in `data/auth.json`; niemand kan ze uitlezen.
- Na 5 mislukte pogingen volgt een tijdelijke blokkade van 15 minuten.
- Zolang de code aan staat, zijn de data-endpoints van de server afgeschermd. Ontgrendelen vereist verbinding met je server; **offline ontgrendelen kan niet**.
- Dit is een afschermlaag voor thuisgebruik, geen versleuteling. Wie fysieke toegang heeft tot een ontgrendeld apparaat of de browser-opslag, kan technisch nog steeds bij lokaal gecachte gegevens. Gebruik daarnaast dus altijd een beveiligd netwerk (bijv. Tailscale).
- Verloor je zowel de code als de admin-code? Verwijder dan `data/auth.json` op je NAS en herstart de app; de beveiliging is dan volledig gereset.

## Demo-modus

Via **⚙️ Instellingen → Demo-modus** bekijk je de app met fictieve voorbeeldgegevens (het gezin "Alex en Sam", met spaarpotjes en een kinderpotje). Handig om de app eerst uit te proberen zonder eigen cijfers in te voeren. Wijzigingen in de demo worden niet opgeslagen.

- De standaard demo-data staat in `demo.default.json` in de repository.
- **Eigen demo-data:** zet een bestand `demo.json` in de map `data/` op je server. Die overschrijft de standaard en blijft behouden bij updates.
- **Herstellen:** met de knop **"Demo-data herstellen"** in Instellingen verwijder je je eigen `data/demo.json`; de app valt dan terug op de standaard demo-data.

## Privé en onder jullie controle

De echte configuratie en financiële gegevens staan op de server in `data/`. Die map staat in `.gitignore` en **moet nooit via Git worden gedeeld**. Gebruik afgeschermde toegang zoals Tailscale en stel de app niet onbeveiligd open op internet.

## Voor beheerders

- **Bestaande installatie migreren?** Maak eerst een back-up en voer daarna uit:
  ```bash
  node scripts/migrate-config.js /pad/naar/oude-index.html /pad/naar/finhub/data
  ```
  Bestaande configuratie wordt niet zonder `--force` overschreven.
- **Automatisch bijwerken:** gebruik `scripts/update-from-git.sh`. Het script maakt back-ups, behoudt `data/` en voert alleen fast-forward updates uit. Zet het script en de configuratie buiten de repository; de benodigde omgevingsvariabelen staan bovenaan het script.
- **Herstel en export:** de server bewaart dagelijkse snapshots (nieuwste 30). CSV import/export is beschikbaar via ⚙️ Instellingen.
- **Tests draaien:**
  ```bash
  for test in tests/*.test.js; do node "$test"; done
  ```
  De tests gebruiken fictieve gegevens, tijdelijke mappen en loopback.
