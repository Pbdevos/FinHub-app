# Financiële Hub

Een offline-friendly PWA voor gezamenlijk financieel overzicht, met synchronisatie naar een eigen server op TrueNAS SCALE.

Pure Node.js, zonder frameworks of npm-dependencies.

## Features (v1.7.2)

- **Overzicht** — buffers, spaargeld, beleggingen en kinderpotjes met doelen
- **Eigen spaarpotten** — naam, maandelijkse inleg, per-pot rente en een automatische of zelfgekozen kleur; één toevoegknop met categorie Algemeen of Kinderen, en onafhankelijke toggles voor geld-einddoel en einddatum
- **Liquide geld per potje** — per spaarpotje en kinderpotje instelbaar of het meetelt als liquide geld; algemene potjes staan standaard aan, kinderpotjes standaard uit
- **Inzichten** — apart paneel op Overzicht met buffer, groei, liquide aandeel en inleg, plus een indicatieve vergelijking met CBS-medianen per leeftijdsgroep; leeftijd en benchmark-overrides zijn instelbaar via het tandwiel naast de tabs
- **Gezamenlijk beheer** — eigen potten en kinderpotjes gebruiken dezelfde kaarten, met aanpasbare naam, kleur, doelen, einddatums en rente; toevoegen, aanpassen en verwijderen kan ook tijdelijk in demo-modus
- **Kalender-einddatum** — de einddatum kies je met een native maandkiezer (kalenderweergave) in plaats van losse maand- en jaarvelden
- **Potinformaties** — compacte kaarten met beheer-capsule, doel en einddatum rechts, verwachte spaardoeldatum, en waarschuwingen of surplus op de einddatum
- **Projectie** — vermogensverloop met rendement, inleg, opname- en spaarinleg-simulatie; meerdere kinderpotjes vormen samen één reeks in projectie en historie
- **Historie** — maandgrafieken, verschillen en opmerkingen
- **Inleg** — vaste maandbedragen en een instelbare vastlegdag
- **Mijlpalen** — doelen, records en groeireeksen; release-mijlpalen voor versies zoals 1.7, 1.7.1 en 1.7.2, gesynchroniseerd tussen apparaten
- **Hypotheek** — annuïteit, aflossingsvoortgang en overwaarde
- **Kinderpotjes** — prognose en benodigde maandinleg
- **Push en offline** — versleutelde Web Push met deduplicatie per toestel, retries en prioritaire releases; lokale opslag en synchronisatie bij herstel van de verbinding
- **Demo en back-ups** — afschermde demo-modus met tijdelijk potjes toevoegen, aanpassen en verwijderen zonder opslag of synchronisatie, plus dagelijkse statesnapshots
- **Kerstmodus** — optionele volledig witte sneeuwvlokjes op dit toestel, zonder kerstdecoratie
- **Privéconfiguratie** — persoons- en financiële gegevens staan buiten Git

De automatische vergelijkingen in Inzichten gebruiken indicatieve [CBS StatLine-cijfers over 2024](https://opendata.cbs.nl/#/CBS/nl/dataset/83834NED/table). Ze zijn geen persoonlijke norm; leeftijd en benchmarkbedragen kun je in de app overschrijven.

## Privacy en opslag

`config.default.json` bevat alleen lege, generieke startwaarden. De echte configuratie staat op de server in:

- `data/config.json` — namen, veldkoppelingen, instellingen en presentatiekeuzes
- `data/demo.json` — afgeschermde demodata
- `data/state.json` — gesynchroniseerde maandgegevens, instellingen, eigen spaarpotten, kinderpotjes en verwijdermarkeringen
- `data/vapid.json` en `data/push.json` — pushsleutels en abonnementen

De volledige map `data/` staat in `.gitignore`. Deel deze map nooit via Git. Ook `/runtime-config.js`, `/api/state`, `/api/pots` en `/api/kids` bevatten privégegevens: gebruik daarom afgeschermde toegang zoals Tailscale en stel de app niet onbeveiligd open op internet.

## Installatie

1. Clone de repository naar een zelfgekozen app-map:
   ```bash
   git clone <repository-url> /pad/naar/finhub
   ```
2. Mount die map in de TrueNAS Custom App op `/app`, gebruik image `node:22-alpine`, command `node /app/server.js` en poort `8322`.
3. Of gebruik Docker Compose vanuit de repository:
   ```bash
   FINHUB_APP_DIR=/pad/naar/finhub docker compose up -d
   ```
4. Open `http://<nas-adres>:8322` via het beveiligde thuis- of Tailscale-netwerk.

## Migratie van een bestaande installatie

Maak eerst een back-up. Voer daarna het migratiescript uit vóór je de oude `public/index.html` vervangt:

```bash
node scripts/migrate-config.js /pad/naar/oude-index.html /pad/naar/finhub/data
```

Het script:

- laat `data/state.json` ongewijzigd;
- schrijft `config.json` en `demo.json` met bestandsmodus `0600`;
- bewaart bestaande state-, config- en demo-back-ups in `data/backups/`;
- behoudt de legacy-veldsleutels, zodat bestaande serverdata en telefoon-localStorage leesbaar blijven;
- weigert een bestaande configuratie te overschrijven tenzij bewust `--force` wordt meegegeven.

## Automatisch bijwerken op TrueNAS

`scripts/update-from-git.sh` voert een fetch uit, maar werkt alleen bij een nieuwe commit. Het maakt dan een volledige back-up buiten de app-map, behoudt `data/`, voert zo nodig de legacy-migratie uit en herstart pas na een geslaagde update de ingestelde container. Een mislukte herstart wordt bij de volgende controle opnieuw geprobeerd. `flock` voorkomt overlappende runs. De migratie draait zonder netwerk in het Node Docker-image; Node hoeft niet op de NAS-host geïnstalleerd te zijn.

Zet het script en zijn configuratie buiten de repository, bijvoorbeeld:

```bash
sudo install -d -m 0700 /pad/naar/finhub-tools
sudo install -m 0700 scripts/update-from-git.sh /pad/naar/finhub-tools/finhub-update
sudo install -m 0600 /dev/null /pad/naar/finhub-tools/finhub-updater.env
sudoedit /pad/naar/finhub-tools/finhub-updater.env
```

Voorbeeld van `/pad/naar/finhub-tools/finhub-updater.env`:

```bash
FINHUB_REPO="https://github.com/<owner>/<repository>.git"
FINHUB_APP_DIR="/pad/naar/finhub"
FINHUB_CONTAINER="<containernaam>"
FINHUB_BACKUP_DIR="/pad/naar/finhub-backups"
FINHUB_BRANCH="main"
```

Plan het daarna als `root` in de TrueNAS Cron Jobs, omdat de gewone gebruikersaccount niet altijd Docker-rechten heeft:

```cron
*/5 * * * * FINHUB_CONFIG=/pad/naar/finhub-tools/finhub-updater.env /pad/naar/finhub-tools/finhub-update >>/var/log/finhub-update.log 2>&1
```

De eerste run kan een bestaande niet-Git app-map migreren. Het script gebruikt daarna bewust alleen fast-forward updates; het overschrijft geen afwijkende lokale Git-history.

## Tests

```bash
node tests/runtime.test.js
node tests/service-worker.test.js
node tests/migrate-config.test.js
node tests/updater.test.js
node tests/pots.test.js
node tests/management.test.js
node tests/push.test.js
```

De tests gebruiken fictieve gegevens, tijdelijke mappen, loopback en een nep-Dockercommando.

## Data en herstel

- De server maakt dagelijkse snapshots in `data/backups/` en bewaart de nieuwste 30.
- De updater maakt bij iedere nieuwe commit een volledige app- en databack-up in `FINHUB_BACKUP_DIR`.
- CSV import/export blijft beschikbaar via Historie.
- Herstellen: stop de container, zet de gewenste back-up terug en start de container opnieuw.
