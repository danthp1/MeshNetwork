# MeshNetwork Feldtest — SwiftUI / iPhone

## Version 0.4: gemeinsamer Test für zwei Nutzer

1. Beide iPhones melden sich mit **zwei bestehenden Supabase-Konten** an.
2. Auf **Karte → Test anlegen** Namen und Typ wählen: **Feldtest** oder
   **Simulation**. Das Anlegen braucht weder BLE noch GPS. Der Ersteller wird
   serverseitig Tester; ein privater Test und ein Einladungs-Code entstehen atomar.
3. Der zweite Nutzer wählt **Beitreten**, gibt den Code ein (oder scannt den QR)
   und wird Läufer. Ein dritter Nutzer ist ausgeschlossen. Beide Rollen sind in
   Supabase gespeichert und können nicht über den lokalen Rollen-Picker gefälscht
   werden. Gespeicherte Tests lassen sich direkt auf der Karte wieder öffnen.
4. Feldtest: Jeder verbindet unter **Einstellungen → Bluetooth und GPS** genau
   sein eigenes Meshtastic-Gerät. Beim ersten Start setzt der Tester mit frischem
   GPS den festen Mittelpunkt und bindet die Sender-Node. Der Läufer muss eine
   andere Node benutzen. Node-Bindungen bleiben innerhalb des Tests unverändert.
5. **Meinen Teil starten / pausieren** steuert nur die eigene Rolle. Beide sehen
   den zuletzt in Supabase bestätigten Partnerstatus (4-s-Abgleich). Start/Pause
   werden mit idempotenter Operations-ID in einer unveränderlichen Historie
   gespeichert. Das Protokoll zeigt Statuswechsel und Pakete.
6. Shared-Simulation: Kein LoRa nötig. Tester startet zuerst (Autolauf setzt eine
   ausdrücklich virtuelle Berliner Fläche; GPS-Modus nimmt echten Standort).
   Läufer startet anschließend mit Autolauf oder eigenem GPS. Künstliche Pakete
   entstehen nur, wenn beide Rollen als gestartet gemeldet sind. Sie werden
   ausschließlich in einem `recording_kind="simulation"`-Test gespeichert.
7. Aufzeichnung im Vordergrund; Appwechsel pausiert lokal. Offline liegen
   Messungen, Route und Statusbefehle im geschützten Account-/Session-Archiv und
   werden später synchronisiert. Start benötigt eine Serverbestätigung. Status
   ist kein Hardware-Liveness-Nachweis; bei Offline-Geräten kann er veraltet sein.

Echte Tests erlauben nur `source="ble"`, Simulationen nur `source="demo"`;
keine Vermischung und kein Import von Demo-CSV als Feldmessung. Der lokal flüchtige
Demo-Modus auf der Anmeldung bleibt zusätzlich verfügbar. Die feste Senderposition
und die Route des Läufers sind gespeichert; nur der Läufer liefert RSSI/SNR.
Pause betrifft die App-Aufzeichnung, nicht garantiert die Firmware-Sendeaktivität;
Range Test nach dem Versuch in der Meshtastic-App abschalten. Echte BLE/Admin/RF-
und GPS-Feldqualifikation bleibt offen.

Lokale Evidenz: **23 Core-Tests, 17 native App-/DTO-Tests, 6 Simulator-UI-Tests,
103 echte Auth/RLS/REST-Prüfungen und 70 SQL-Assertions bestanden**. iPhoneOS-
Release-Build und Swift-Format-Lint bestanden. Evidenz unter `.build/`, insbesondere
`native-tests-v04-summary.json`, `backend-checks-v04.json` und
`sql-workflow-v04.log`. Der
[GitOps-Release 48961927193](https://github.com/danthp1/MeshNetwork/actions/runs/48961927193)
für `73556e9` ist erfolgreich, einschließlich Datenbankprüfungen und Supabase-
Deployment. `devicectl` bestätigt 0.4.0 / Build 4 auf dem verbundenen iPhone.

## Lokale Demo (seit Version 0.3)

Das App-Icon verwendet die hochgeladene Originalgrafik aus
`Assets/FieldIconOriginal.jpg`, ohne nachgezeichnetes Motiv. Der äußere graue
Mockup-Rand wird beschnitten; das Asset ist 1024×1024 px und ohne Transparenz.

1. Auf der Anmeldung **Oberfläche als Demo ansehen** wählen; angemeldet im
   Testmenü **Ohne LoRa simulieren**. Laufende echte Messungen vorher pausieren
   und offene Daten synchronisieren.
2. **Automatischer Lauf** bewegt einen virtuellen Läufer jede Sekunde durch die
   Berliner Testfläche. **Mein iPhone-GPS** verwendet deine echte Route und setzt
   den Mittelpunkt beim ersten frischen Standort. Nur RSSI/SNR sind künstlich.
3. **Simulation starten**, dann **Simulation pausieren / fortsetzen**. Pause
   behält die Punkte. Zurücksetzen oder Moduswechsel beginnt einen neuen Lauf;
   vorher bei Bedarf CSV exportieren. Appwechsel pausiert die Simulation.
4. Bei verweigertem GPS erscheint ein Hinweis; ohne ersten Fix nach 30 Sekunden
   endet das Warten. Der automatische Lauf braucht keine Standortfreigabe.
5. **Demo verlassen** stoppt GPS/Timer und öffnet den vorherigen echten Test
   wieder, sofern einer offen war. Die Rolle wird wiederhergestellt.

Alle Pakete **dieser lokalen Demo** tragen `source="demo"`. Sie bleiben flüchtig/lokal,
gelangen weder in die echte Outbox noch in Supabase; CSV markiert sie als Demo
und lässt sich nicht als echter Feldtest reimportieren.
Maximal 4.096 Pakete/Routenpunkte. Mapbox benötigt für die Basiskarte Internet.
Kein kalibriertes Funkmodell und keine RF-/CNN-Feldqualifikation. Die lokale Demo
ist keine Supabase-Session; für zwei Nutzer den neuen Simulationstest anlegen.
Unbesuchte oder ungenaue Rasterzellen bleiben leer.

## Einfacher Feldtest-Ablauf

- Native Liquid Glass ab iOS 26, Material-Fallback für ältere Geräte. Beschriftete
  Login-/Registrierungsfelder mit Fokusführung und E-Mail-Bestätigungsstatus.
- Floating Bottom-Bar mit nur Karte, Protokoll und Einstellungen. Rolle und
  Bluetooth/GPS liegen in Einstellungen; kein manueller Token-Eintrag nötig.
- „Test starten“ übernimmt frisches GPS und legt Session **und** Einladung in
  einer Transaktion an. Ohne Projektauswahl entsteht ein privates Feldtest-
  Projekt. Der Partner nutzt QR-Code oder achtstelligen Code (eine Stunde,
  authentifiziert, maximal 20 Versuche pro fünf Minuten).
- 2×2 km mit 15-m-Raster; letzte Randzellen sind 5 m breit. Nur GPS-zugeordnete
  RSSI-Messungen mit Genauigkeit ≤15 m färben eine Zelle. Unbesuchte, ungenaue
  oder signalunbekannte Zellen bleiben leer. Feste RSSI-Farbbänder, keine
  Interpolation/Distanzsimulation oder physikalische Reichweitenzusage.
- Range Test wird beim Start am **lokal verbundenen** Gerät eingerichtet:
  Tester 60 s, Läufer 0. Andere Funkparameter und vorhandene Save/Clear-Flags
  bleiben erhalten. Admin-Passkey bleibt nur im BLE-Callback; Readback muss die
  Änderung bestätigen. Firmware 2.8 bleibt unsupported; Sender braucht eine
  konfigurierte LoRa-Region. Diese Funktion ist noch nicht hardwareverifiziert.
- Der vorhandene öffentliche Mapbox-Token wird ohne Nutzereingabe in die App
  eingebettet: `PublicAppConfiguration.swift` liest den Build-Time-Info.plist-Wert
  aus ignorierter lokaler Konfiguration. Keine Token-Verschleierung und keine
  Umgehung der GitHub-Push-Protection, niemals ein Service-/Secret-Key.

Simulator-RSSI ist synthetisch; Hardware- und Produktionsstatus separat prüfen.

Native iOS-App für zwei Meshtastic-Geräte und zwei Teilnehmer. Verwendet
`../../DESIGN.md`: kompakte System-/Inter-Fallback-Typografie, schwarze/neutrale
Flächen, Haarlinien, 8/12-px-Radien, sparsame Lavender-Akzente, statische
Quadratmarker und Hell/Dunkel/System. Native SwiftUI-/SF-Symbols statt React-
Komponenten; keine dekorativen Reichweitenkreise oder fremden Font-CDNs.

## Implementiert

- CoreBluetooth: Meshtastic-Service, Konfigurations-Nonce, Notify-vor-Drain,
  serielles FIFO-Lesen, Timeout/Disconnect und Firmware-/Range-Test-Prüfung.
  Ausgewertet wird Port 66 (`seq N`); MQTT/Relay-Pakete werden nicht als direkte
  Range-Test-Messung übernommen. BLE-Advertising-RSSI ist **kein** LoRa-RSSI.
- Fester Tester und Läufer; Senderpunkt einmal aus frischem iPhone-GPS setzen.
  Mapbox Maps iOS 11.19.0 zeigt eine nominale 2×2-km-Fläche, 1 km in jede
  Himmelsrichtung, GPS-Route und Empfangsquadrate. Keine flächige Funkzusage.
  Rotieren/Pitchen ist abgeschaltet; GPS-Pausen >30 s werden nicht verbunden.
- Bestehendes Supabase-Projekt `ovybozhraazgetqdmezz`, bestehende Email-/Passwort-
  Konten und Projekte. Keine neue Organisation/Instanz. Auth-Tokens liegen in
  der SDK-Keychain; Logout ist gerätelokal und meldet den Partner nicht ab.
- Private Testläufe, eingeladener Läufer oder dasselbe Konto auf beiden iPhones,
  unveränderliche Messungen und GPS-Routen. 4-s-Sync mit serverseitigen Cursorn,
  nicht wiederholtem Download kompletter Logs. Die aktuelle Einladung ist ein
  achtstelliger Code/QR, in der DB nur als Hash, eine Stunde gültig; Rotation
  ersetzt den alten Link. Beigetretene Mitglieder bleiben berechtigt.
- Geschütztes, account-/session-scoped lokales JSON-Outbox-Archiv, maximal
  4.096 Messungen und 4.096 Routenpunkte. Erst nach erfolgreichem Upload als
  synchronisiert markiert. CSV-Import nur in einen separaten Importlauf; kein
  Empfangspunkt wird als Senderposition verwendet. CSV-/Share-Export.
- Bestehende Supabase-`user_preferences`: Theme lesen/speichern, vorhandene
  Accent-Präferenz nicht überschreiben. Die native Basispalette bleibt Lavender.
- Klar markierte Demo ohne BLE oder Supabase-Schreibzugriffe; GPS optional.
- Schwebende Bottom-Navigation: Karte, Protokoll, Einstellungen.
  Die Rollenwahl liegt ausschließlich unter Einstellungen und gilt pro iPhone;
  eine laufende Aufzeichnung muss vor dem Rollenwechsel pausiert werden.

## Öffnen und bauen

Das generierte Projekt ist `MeshNetworkField.xcodeproj`, Schema `MeshNetworkField`.
Xcode 27.2 ist unter `/Applications/Xcode.app` vorhanden. Die globale
`xcode-select`-Auswahl wurde **nicht** geändert; CLI-Aufrufe benötigen daher:

```sh
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
cp Local.example.xcconfig Local.xcconfig
# PUBLIC Supabase Publishable Key und nativen öffentlichen Mapbox pk.-Token eintragen.
xcodegen generate
xcodebuild -project MeshNetworkField.xcodeproj -scheme MeshNetworkField \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

`Local.xcconfig` ist ignoriert; im aktuellen Arbeitsbaum ist der öffentliche Key
des bestehenden Supabase-Projekts schon vorbereitet. Auch der bereits öffentlich
ausgelieferte Mapbox-Token ist hier vorbereitet; Style-Abruf ohne Origin-Trick
und native Simulator-Karte wurden geprüft. Keine Service-/Secret-Keys,
Passwörter oder JWTs in diese Datei. Einen eigenen öffentlichen Mapbox-Token
in `Local.xcconfig` setzen und die App neu bauen; kein manueller Token-Dialog.
Web-URL-beschränkte Tokens nicht als automatisch native-kompatibel annehmen.
Mapbox-Tarif/Attribution beachten; Logo und Attribution bleiben im SDK erhalten.

Auf echten iPhones in Xcode **Signing & Capabilities → Team** auswählen,
Developer Mode aktivieren und beide Geräte installieren. Im Simulator ist BLE
nicht als echter Hardwaretest möglich. Die Demo lässt sich über das Login-Menü
oder das Launch-Argument `--demo` öffnen.

## Supabase-Schema

Fünf additive Migrationen, keine Änderungen an bisherigen Migrationen:

1. `20261211120000_field_test_sessions.sql`: Sessions, Mitglieder, private
   Invite-Hashes, Messungen und Routen; Owner-/Member-RLS, Auth-only RPCs.
2. `20261211121000_field_test_recording_guards.sql`: verifiziertes Beenden,
   terminale Sessions und serverseitige 4.096-Row-Grenzen.
3. `20261211122000_field_test_sync_cursors.sql`: per-session, nach dem Session-
   Lock zugewiesene Sync-Cursor; kein clientseitiges Fälschen der Reihenfolge.

4. `20261211123000_field_test_easy_sharing.sql`: atomare Session/Einladung,
   kurze Codes, Ablauf/Rate-Limit und automatische private Feldtest-Projekte.
5. `20261211180000_field_test_shared_workflow.sql`: Lobby ohne BLE/GPS,
   serverseitige Tester-/Läufer-Zuordnung, lokale Node-Bindungen, dauerhafte
   idempotente Start/Pause-Historie und strikt getrennte Simulationstests.

**Stand:** lokal geprüft und in Produktion über den erfolgreichen
[GitOps-Run 48825366300](https://github.com/danthp1/MeshNetwork/actions/runs/48825366300)
für `f583a31` veröffentlicht. Migration-only, bestehende Produktionskonfiguration
erhalten, CNN-Dienste weiter deaktiviert. Echter BLE-/RF-Test bleibt offen.

## Ablauf auf zwei iPhones

1. Firmware fixieren und Range-Test-Unterstützung prüfen. Port 66 ist im
   aktuellen Protobuf-Stand ab **2.8 als entfernt** markiert; App blockiert 2.8.
2. In der offiziellen Meshtastic-App Region, Kanal/Preset und Antennenaufbau
   prüfen. Duty Cycle beachten; keine pauschale Zulassungs-/Sendeleistungszusage.
   Danach die offizielle App von BLE trennen. MeshNetwork konfiguriert Range Test
   am jeweils lokal verbundenen Gerät: Tester 60 s, Läufer 0, mit Readback;
   andere Funkparameter bleiben unverändert. Noch nicht hardwareverifiziert.
3. In MeshNetwork anmelden, Rolle unter **Einstellungen** wählen, unter
   **Bluetooth und GPS** das Gerät verbinden und GPS erlauben. Beim Sender
   **Test starten**: frisches GPS setzt den Mittelpunkt, Session und Einladung
   entstehen atomar. Projekt optional. Senderposition danach nicht verändern.
4. Partner mit bestehendem Konto per Einladung beitreten lassen — oder auf beiden
   iPhones dasselbe Konto nutzen und den gespeicherten Lauf öffnen. Rolle Läufer
   wählen; der verbundene Empfänger muss eine andere Node-ID als der Sender haben.
5. Aufzeichnung starten. App im Vordergrund halten; der Bildschirm bleibt während
   der Aufzeichnung wach. Sperren/Appwechsel/BLE-Abbruch pausiert, danach bewusst
   einen neuen Abschnitt starten. Bei unklarer Sequenzrücksetzung ebenfalls prüfen.
6. Lokal offene Messungen synchronisieren, CSV exportieren, Lauf beenden und
   anschließend Range-Test-Senden in der offiziellen Meshtastic-App abschalten.

RSSI/SNR und Paketzeit bleiben roh. GPS wird nur zugeordnet, wenn seine Genauigkeit
≤50 m beträgt und die Geräte-Paketzeit zeitlich passt. Bei unbekannter/alter
Gerätezeit bleiben Pakete ungeortet; Gerätezeit vor dem Versuch prüfen, z.B. über
die offizielle App. Sequenzlücken sind **keine bestätigte RF-Verlustquote**; BLE,
FIFO, Sendepause und Aufzeichnungsausfälle können ebenfalls fehlen. Keine
unabhängige Feld-/CNN-Trainingsqualifikation. Karte färbt die zuletzt gemessene
RSSI-Zelle bei GPS-Genauigkeit ≤15 m; Tabelle zeigt die letzten 100 Pakete,
Export enthält alle gespeicherten.

## Verifikation

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --package-path Packages/FieldCore
python3 scripts/check_backend.py --local-dir /path/to/isolated-553xx-worktree
```

Für Version 0.3 bestanden **23 Core-Tests, 10 native App-/DTO-Tests und
5 Simulator-UI-Tests**, Swift-Format-Lint und iPhone-Release-Build. Resultate:
`.build/core-tests-v03.log`, `.build/native-tests-v03-summary.json` und
`.build/DerivedData/Logs/Test/Test-MeshNetworkField-2026.12.11_17-50-37-+0100.xcresult`.
Icon und iPhoneOS-Plattform sind im Paket geprüft (`.build/ipa-v03-report.json`). Der vorherige
Backend-Gate bestand 25 SQL-Assertions und 55 echte lokale Auth/RLS/REST-Checks
(synthetische Beobachtungen, kein Hardware-Nachweis). Der Backend-Gate prüft drei
Konten, Einladungsrotation, Besitzer/Partner/Fremdzugriff, null-GPS, Duplikate,
CSV-/BLE-Trennung, 4.096-Row-Grenze, unveränderlichen Sender/Abschluss und Cursor.
Alle Testnutzer und Projekte werden bereinigt. Xcode-Simulator-Diagnostiksammlung
kann wegen der globalen CommandLineTools-Auswahl warnen; `.xcresult` bestätigt
die Testresultate. Simulator-/iPhone-Build sind getrennt von Signing und BLE-Test.

## Sideloadly

Ein Release-iPhoneOS-Build (arm64, nicht Simulator) wird als
`.build/Sideloadly/MeshNetworkField.ipa` vorbereitet. Die IPA enthält nur die App
und notwendige Frameworks, keine lokalen Archive oder Kontopasswörter. Sie muss
von Sideloadly mit deinem Konto signiert werden. Apple-ID-/2FA-Bestätigung ist
ein Nutzerschritt; ohne erfolgreiche Installation wird kein Hardware-Erfolg
behauptet. Bestehende fremde Apps werden nicht gelöscht.

Aktuelle IPA: **0.4.0 / Build 4**, Originalicon, lokale Demo und gemeinsamer
Feld-/Simulationstest. Über Sideloadly installiert: `devicectl` bestätigt
Version 0.4.0 / Build 4 auf
dem verbundenen iPhone, Bundle-ID `com.meshnetwork.fieldtest.W6967Z72BC`.
Bei weiteren Updates über die vorhandene Version installieren, ohne die App
vorher zu löschen. Echte GPS-/BLE-/RF-Feldversuche bleiben separat zu prüfen.
