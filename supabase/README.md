# Supabase entwickeln und veröffentlichen

Die lokale Konfiguration wurde mit **Supabase CLI 3.5.0** initialisiert und nach
TOML konvertiert. `scripts/supabase` pinnt dieselbe CLI-Version und behebt auf
Homebrew-Macs den häufig fehlenden `/opt/homebrew/bin`-PATH.

## Voraussetzungen

- Node.js 20+ und npm; keine globale Supabase-Installation nötig.
- Laufender Docker-kompatibler Dienst für lokale Datenbank, Auth und SQL-Tests.
- Cloud-Anmeldung nur für ein gehostetes Projekt.

Alle Befehle vom Repository-Stamm ausführen:

```bash
./scripts/supabase --version
./scripts/supabase start
./scripts/supabase test db
./scripts/supabase db lint --schema public,private --level error --fail-on error
./scripts/supabase stop
```

Das Linting prüft nur unsere Anwendungsschemas, nicht die internen
PostGIS-Extension-Funktionen.

`start` wendet Migrationen auf einen neuen lokalen Stack an. Nach neuen
Migrationen auf einem laufenden Stack: `./scripts/supabase migration up`.
`db reset` ist nur für eine bewusst zurückzusetzende **lokale** Entwicklungs-
datenbank geeignet; es löscht lokale Daten. Nicht unbedacht remote verwenden.

Studio: `http://127.0.0.1:54323`; lokale Testmails: `http://127.0.0.1:54324`.
Es gibt keine mitgelieferten echten Nutzer oder Standardpasswörter.

## Neue Cloud-Instanz

Für dieses Repository ist das neue Projekt bereits angelegt und verknüpft:
`ovybozhraazgetqdmezz` in „Uni“, Region `eu-west-1`. Nicht erneut erstellen.
Deployments erfolgen nach einem erfolgreichen Merge auf `main`, siehe
[GitOps](../docs/GITOPS.md). Die folgenden Befehle sind eine Anleitung für
zukünftige, gesondert bestätigte neue Umgebungen.

```bash
./scripts/supabase login
./scripts/supabase orgs list
./scripts/supabase projects list
```

Vor Erstellung prüfen: ausgewählte Organisation ist im Free-Plan und hat einen
freien Projektslot. Der Organisationsplan muss gegebenenfalls im Dashboard
bestätigt werden. Keine bestehenden Projekte löschen oder einen kostenpflichtigen
Plan aktivieren, um automatisch Platz zu schaffen.

Danach mit bestätigter Organisations-ID und Region erstellen:

```bash
./scripts/supabase projects create meshnetwork --org-id YOUR_ORG_ID --region eu-central-1
./scripts/supabase link YOUR_NEW_PROJECT_REF
./scripts/supabase db push --remote --dry-run
./scripts/supabase db push --remote --yes
```

Die CLI fragt das neue Datenbankpasswort interaktiv ab. Im automatisierten Ablauf
wird es sicher bereitgestellt; nicht in Befehlszeilen, Logs oder Git speichern.
`eu-central-1` ist ein Regionsbeispiel für Frankfurt, kein bereits bestätigtes Ziel.
Nicht auf ein vorhandenes fremdes Projekt linken und dort diese Migration ausführen.

CLI v3 verwendet für Cloud-Datenbankoperationen `--remote`; ältere Anleitungen mit
`--linked` sind nicht der hier versionierte Ablauf.

Der Release nutzt mit CLI-Access-Token temporäre Datenbank-Login-Credentials
statt eines dauerhaften Admin-Passworts. Auth-/API-Einstellungen stammen nur
aus der sparsamen `infra/production/supabase/config.toml`, niemals aus der
lokalen Entwicklungsdatei mit lokalen Dienst-URLs.

Nach dem Frontend-Aufbau Supabase Site URL, Redirect URLs, GitHub OAuth und ggf.
SMTP im neuen Projekt konfigurieren, siehe [../docs/AUTH.md](../docs/AUTH.md).
Ein `config push` erfolgt nur nach Prüfung des Cloud-Diffs; die lokale
Konfiguration enthält absichtlich lokale URLs und ist kein Produktionsprofil.

## Weitere Migrationen und Typen

```bash
./scripts/supabase migration new describe_change
# SQL im erzeugten Migrationsfile bearbeiten, lokal anwenden und testen.
./scripts/supabase migration up
./scripts/supabase test db
./scripts/supabase gen types --lang typescript --schema public
```

Typen später in das vorhandene Frontend schreiben. Das Frontend existiert derzeit
noch nicht. Geometrien für Karten weiterhin als kontrolliertes GeoJSON ausgeben.

`supabase/.temp`, `.branches`, `.env`, Backups und Datenbankpasswörter gehören
nicht ins Repository. Die SQL-Migrationen, Tests und lokale Konfiguration schon.
