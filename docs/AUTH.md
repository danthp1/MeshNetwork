# Login und Sicherheit

## Login-Plan

- Supabase Auth verwaltet Nutzer, Sessions und Passwörter.
- Später optional **GitHub OAuth**: vermeidet für einen kostenlosen MVP die
  Einschränkungen des Supabase-Standard-Mailversands.
- Optional E-Mail/Passwort mit E-Mail-Bestätigung, Passwort-Reset und geeignetem
  SMTP-Anbieter. Der Standard-Maildienst ist kein allgemeiner Produktions-Maildienst.
- Lokal können Bestätigungs-/Reset-Mails im Supabase-Mailviewer getestet werden.
- Ein Datenbanktrigger erzeugt `profiles`; Rollen werden nicht aus frei
  veränderbaren `raw_user_meta_data` übernommen.

Der Auth-Dienst und das E-Mail-/Passwort-Frontend sind eingerichtet.
GitHub OAuth und ein produktionsgeeigneter Mailanbieter bleiben offen.
Anmeldung, Session-Wiederherstellung und Logout wurden gegen eine lokale
Supabase-Instanz auf Desktop und Mobil getestet.

## GitHub Pages und Rücksprung-URLs

Frontend-Ziel: `https://danthp1.github.io/MeshNetwork/`.

- Vite-Basispfad: `/MeshNetwork/`.
- HashRouter für UI-Navigation, damit Pages keine serverseitigen SPA-Routen braucht.
- OAuth-/E-Mail-Rücksprung auf die tatsächlich vorhandene **Root-Datei**:
  `https://danthp1.github.io/MeshNetwork/`, nicht auf eine fehlende `/auth/callback`-Route.
- Supabase-Client mit PKCE; Auth-Code aus dem Querystring vor UI-Navigation
  austauschen und anschließend aus der URL entfernen. Kein impliziter
  Auth-Fragment-Flow, der mit HashRouter kollidiert.
- Site URL und erlaubte Redirect URLs in der Cloud ausdrücklich setzen;
  die lokale `config.toml` wird nicht automatisch in die Cloud übernommen.
- Die GitHub OAuth App hat als Provider-Callback die Supabase-Adresse
  `https://<project-ref>.supabase.co/auth/v1/callback`, nicht die Pages-Adresse.

## Eigentum und Autorisierung

Jedes Projekt gehört `auth.users.id`. RLS erlaubt nur dem Eigentümer Zugriff
auf Projekt, Szenarien, Gebäude, Messungen, Ergebnisse und Storage-Objekte.
Ein öffentlicher GitHub-Quellcode bedeutet nicht, dass Projektdaten öffentlich sind.

Die zukünftige API akzeptiert `Authorization: Bearer <access-token>` und prüft
das Token serverseitig, z. B. zunächst mit Supabase `auth.get_user(token)`.
Danach vergleicht sie Nutzer-ID und Projekteigentümer. Keine Berechtigung aus
unverifizierten JWT-Claims, Browser-Rollen oder einer übergebenen `owner_id` ableiten.

Eine spätere lokale JWKS-Prüfung muss Signatur, zugelassene Algorithmen,
Issuer, Audience, Ablaufzeit und Subject validieren. Account-/Session-Widerruf
und Cache-Verhalten müssen bewusst behandelt werden.

## Schlüssel und CORS

- `VITE_SUPABASE_URL` und der Publishable Key sind browseröffentlich.
  Das ist vorgesehen; RLS und serverseitige Prüfungen schützen die Daten.
- `SUPABASE_SERVICE_ROLE_KEY`, DB-Passwort, Personal Access Token und OAuth-
  Client Secret dürfen niemals in `VITE_*`, GitHub Pages oder ins Git gelangen.
- `.env.example` enthält nur Platzhalter. Echte `.env`-Dateien sind ignoriert.
- CORS erlaubt exakt `https://danthp1.github.io` und die lokalen Entwicklungs-
  Origins, ohne Pfad. CORS ist kein Ersatz für Authentifizierung.
- Logs enthalten keine Tokens, Passwörter oder vertraulichen Import-URLs.

Vor Öffnung für beliebige Nutzer: serverseitige Import-/Rechenlimits, Rate Limiting,
gegebenenfalls CAPTCHA, Kostenlimits und Account-/Asset-Löschung implementieren.
