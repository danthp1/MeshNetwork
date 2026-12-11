# MeshNetwork Feldtest — SwiftUI / iPhone

## Version 0.2: einfacher Ablauf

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

Die älteren Detailabschnitte unten beschreiben die Basiskomponenten. Für Version
0.2 sind zusätzlich `20261211123000_field_test_easy_sharing.sql` und die Angaben
dieses Abschnitts maßgeblich. Aktuelle Evidenz: 20 Core-Tests, 3 DTO-Tests,
4 Simulator-UI-Tests, 25 SQL-Assertions und 55 echte lokale Auth/RLS/REST-Checks.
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
  nicht wiederholtem Download kompletter Logs. Einladung ist ein einmal
  angezeigter 256-bit-Code, in der DB nur als Hash, 24 h gültig; Rotation ersetzt
  den alten Link. Beigetretene Mitglieder bleiben berechtigt.
- Geschütztes, account-/session-scoped lokales JSON-Outbox-Archiv, maximal
  4.096 Messungen und 4.096 Routenpunkte. Erst nach erfolgreichem Upload als
  synchronisiert markiert. CSV-Import nur in einen separaten Importlauf; kein
  Empfangspunkt wird als Senderposition verwendet. CSV-/Share-Export.
- Bestehende Supabase-`user_preferences`: Theme lesen/speichern, vorhandene
  Accent-Präferenz nicht überschreiben. Die native Basispalette bleibt Lavender.
- Klar markierte Demo ohne BLE, GPS oder Supabase-Schreibzugriffe.
- Schwebende Bottom-Navigation: Test, Messungen, Geräte, Einstellungen.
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
Passwörter oder JWTs in diese Datei. Ein eigener öffentlicher Mapbox-Token lässt
sich auch in der App unter **Einstellungen** setzen.
Web-URL-beschränkte Tokens nicht als automatisch native-kompatibel annehmen.
Mapbox-Tarif/Attribution beachten; Logo und Attribution bleiben im SDK erhalten.

Auf echten iPhones in Xcode **Signing & Capabilities → Team** auswählen,
Developer Mode aktivieren und beide Geräte installieren. Im Simulator ist BLE
nicht als echter Hardwaretest möglich. Die Demo lässt sich über das Login-Menü
oder das Launch-Argument `--demo` öffnen.

## Supabase-Schema

Drei additive Migrationen, keine Änderungen an bisherigen Migrationen:

1. `20261211120000_field_test_sessions.sql`: Sessions, Mitglieder, private
   Invite-Hashes, Messungen und Routen; Owner-/Member-RLS, Auth-only RPCs.
2. `20261211121000_field_test_recording_guards.sql`: verifiziertes Beenden,
   terminale Sessions und serverseitige 4.096-Row-Grenzen.
3. `20261211122000_field_test_sync_cursors.sql`: per-session, nach dem Session-
   Lock zugewiesene Sync-Cursor; kein clientseitiges Fälschen der Reihenfolge.

**Stand:** im isolierten lokalen 553xx-Stack angewendet und geprüft, noch nicht
in Produktion deployt. Vor dem echten gemeinsamen Versuch über das vorhandene
geprüfte GitOps-Verfahren veröffentlichen. Bis dahin funktionieren bestehender
Login/Projekte, aber neue Produktions-Testläufe noch nicht. Keine ungeprüften
Produktionsdaten oder neuen Compute-/API-Hosts wurden angelegt.

## Ablauf auf zwei iPhones

1. Firmware fixieren und Range-Test-Unterstützung prüfen. Port 66 ist im
   aktuellen Protobuf-Stand ab **2.8 als entfernt** markiert; App blockiert 2.8.
2. In der offiziellen Meshtastic-App **auf beiden Geräten** Range Test aktivieren.
   Fester Sender: geeignetes Senderintervall >0; Läufer: Intervall 0. Gleiche
   Region, Kanal/Preset und Antennenaufbau prüfen. Duty Cycle beachten; keine
   pauschale Zulassungs-/Sendeleistungszusage. Die App schreibt keine Funk-/Admin-
   oder Firmwareeinstellungen. Danach die offizielle App von BLE trennen.
3. In MeshNetwork anmelden, Gerät unter **Geräte** verbinden und GPS erlauben.
   Beim Sender am tatsächlichen Node **Sender hier setzen**, bestehendes Projekt
   wählen und Testlauf anlegen. Senderposition danach nicht verändern.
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
unabhängige Feld-/CNN-Trainingsqualifikation. Karte zeigt höchstens die letzten
300 georteten Empfänge, Tabelle die letzten 100; Export enthält alle gespeicherten.

## Verifikation

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test --package-path Packages/FieldCore
python3 scripts/check_backend.py --local-dir /path/to/isolated-553xx-worktree
```

14 Core-Tests, 3 native DTO-Tests, 3 Simulator-UI-Tests und 51 echte lokale Auth/RLS/REST-Checks bestanden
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
