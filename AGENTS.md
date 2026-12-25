# AGENTS.md — werkafspraken Financiële Hub

## Project
Offline-friendly PWA voor gezinsfinanciën: pure Node.js zonder frameworks of npm-dependencies.
De client is één groot bestand: `public/index.html` (CSS + JS inline). Server: `server.js`.
Rekenkern wordt gespiegeld tussen client en `mijlpalen.js` — wijzigingen in de een moeten
in de ander worden doorgevoerd.

## Tests
Altijd draaien na wijzigingen:
```bash
for test in tests/*.test.js; do node "$test"; done
```
De tests gebruiken fictieve gegevens, tijdelijke mappen en loopback.

## Versiebeleid (afspraak met de eigenaar)
- **Grote versie** = `vX.Y` (bijv. v1.7 → v1.8). **Kleine versie** = patch `vX.Y.Z`.
- Alleen grote versies geven een push-notificatie; patches niet.
- De eigenaar wil **geen versie-bump voor kleine tweaks/visuele wijzigingen**. Bump dus
  niet zelf; vraag het expliciet als een bump nodig lijkt.
- `APP_VERSION`/`BUILD` staan in `public/index.html`, `BUILD` ook in `server.js`, en de
  service-worker-cache (`finhub-vXX` in `public/sw.js`) loopt mee met het build-nummer.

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
`lente`, `ocean`, `sunset`. Keuze via dropdown in Instellingen. Oude sleutels
`finhub-dark`/`finhub-kerst` migreren automatisch. Sneeuw/sterren alleen bij `kerst`.

## Gezinsnaam en icoon
De familienaam en het icoon in de header staan in de gesynchroniseerde settings
(`familyLabel`/`familyIcon`), met `CONFIG.familyLabel` uit de runtime-config als fallback.
Bewerkbaar via Instellingen → Gezin; synchroniseert naar alle gebruikers. De header toont
"Financiële Hub" als grote titel met daaronder klein de familienaam met icoon (bewust zo
gekozen door de eigenaar; niet groter maken). Zie `familieGegevens()`.

## Privacy
`data/` bevat echte financiële gegevens (ook de familienaam) en staat in `.gitignore` — nooit
committen. In de broncode staat alleen de placeholder "Mijn familie".
