import CoreImage.CIFilterBuiltins
import FieldCore
import MapboxMaps
import SwiftUI
import UniformTypeIdentifiers

enum FieldTheme {
  static let primary = Color(red: 94 / 255, green: 106 / 255, blue: 210 / 255)
  static let canvas = Color(
    uiColor: UIColor {
      $0.userInterfaceStyle == .dark
        ? .black : UIColor(red: 0.98, green: 0.98, blue: 0.99, alpha: 1)
    })
  static let card = Color(
    uiColor: UIColor {
      $0.userInterfaceStyle == .dark
        ? UIColor(red: 10 / 255, green: 10 / 255, blue: 12 / 255, alpha: 1) : .white
    })
  static let border = Color(
    uiColor: UIColor {
      $0.userInterfaceStyle == .dark
        ? UIColor(red: 35 / 255, green: 35 / 255, blue: 43 / 255, alpha: 1) : .systemGray4
    })
}
extension View {
  @ViewBuilder func fieldGlass(corner: CGFloat = 16) -> some View {
    if #available(iOS 26.0, *) {
      self.glassEffect(.regular, in: RoundedRectangle(cornerRadius: corner))
    } else {
      self.background(.thinMaterial, in: RoundedRectangle(cornerRadius: corner)).overlay(
        RoundedRectangle(cornerRadius: corner).stroke(FieldTheme.border, lineWidth: 1))
    }
  }
  @ViewBuilder func fieldPrimary() -> some View {
    if #available(iOS 26.0, *) {
      self.buttonStyle(.glassProminent)
    } else {
      self.buttonStyle(.borderedProminent)
    }
  }
}
struct FieldCard<Content: View>: View {
  let content: Content
  init(@ViewBuilder content: () -> Content) { self.content = content() }
  var body: some View {
    VStack(alignment: .leading, spacing: 16) { content }.frame(
      maxWidth: .infinity, alignment: .leading
    ).padding(16).fieldGlass()
  }
}
struct RootView: View {
  @ObservedObject var model: FieldModel
  @Environment(\.scenePhase) private var scene
  var body: some View {
    Group {
      if model.userID != nil || model.demo {
        WorkspaceView(model: model)
      } else {
        LoginView(model: model)
      }
    }
    .font(.system(size: 14)).tint(FieldTheme.primary)
    .preferredColorScheme(
      model.appearance == "dark" ? .dark : model.appearance == "light" ? .light : nil
    )
    .onChange(of: scene) { _, value in
      if value == .inactive {
        if model.recording { model.pause() }
      } else {
        model.foreground(value == .active)
      }
    }
    .onOpenURL { model.queueInvite($0) }
    .confirmationDialog(
      "Einladung zum Feldtest", isPresented: $model.invitePrompt, titleVisibility: .visible
    ) {
      Button("Mit meinem Konto als Läufer beitreten") { Task { await model.acceptInvite() } }
      Button("Abbrechen", role: .cancel) { model.dismissInvite() }
    } message: {
      Text(
        "Nur Einladungen deines Testpartners annehmen. Anmeldung und aktive Internetsynchronisation sind erforderlich."
      )
    }
    .alert(
      "Feldtest",
      isPresented: Binding(get: { model.error != nil }, set: { if !$0 { model.error = nil } })
    ) {
      Button("OK") { model.error = nil }
    } message: {
      Text(model.error ?? "")
    }
  }
}
struct LoginView: View {
  @ObservedObject var model: FieldModel
  @State private var email = ""
  @State private var password = ""
  @State private var confirmation = ""
  @State private var registering = false
  @FocusState private var focus: AuthField?
  private enum AuthField: Hashable { case email, password, confirmation }
  private var valid: Bool {
    email.trimmingCharacters(in: .whitespaces).contains("@") && !password.isEmpty
      && (!registering || (password.count >= 8 && confirmation == password))
  }
  private func submit() {
    guard valid, !model.busy else { return }
    focus = nil
    let secret = password
    let email = email.trimmingCharacters(in: .whitespacesAndNewlines)
    password = ""
    confirmation = ""
    Task {
      if registering {
        await model.register(email: email, password: secret)
      } else {
        await model.login(email: email, password: secret)
      }
    }
  }
  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 24) {
        HStack {
          Image(systemName: "square.grid.2x2.fill").foregroundStyle(FieldTheme.primary)
          Text("MeshNetwork").fontWeight(.medium)
        }
        Text(registering ? "Konto erstellen" : "Willkommen zurück").font(
          .system(size: 28, weight: .semibold)
        ).tracking(-0.7)
        Text(
          "Mit dem vorhandenen Supabase-Konto anmelden. Zwei iPhones, zwei Meshtastic-Geräte, ein gemeinsamer Testlauf."
        ).foregroundStyle(.secondary)
        Picker("Konto", selection: $registering) {
          Text("Anmelden").tag(false)
          Text("Registrieren").tag(true)
        }.pickerStyle(.segmented)
        VStack(alignment: .leading, spacing: 16) {
          VStack(alignment: .leading, spacing: 6) {
            Text("E-Mail-Adresse").font(.caption).foregroundStyle(.secondary)
            TextField("name@beispiel.de", text: $email).textContentType(.username).keyboardType(
              .emailAddress
            ).textInputAutocapitalization(.never).autocorrectionDisabled().focused(
              $focus, equals: .email
            ).submitLabel(.next).onSubmit { focus = .password }.accessibilityIdentifier("email")
              .padding(14).fieldGlass(corner: 12)
          }
          VStack(alignment: .leading, spacing: 6) {
            Text("Passwort").font(.caption).foregroundStyle(.secondary)
            SecureField(registering ? "Mindestens 8 Zeichen" : "Dein Passwort", text: $password)
              .textContentType(registering ? .newPassword : .password).focused(
                $focus, equals: .password
              ).submitLabel(registering ? .next : .go).onSubmit {
                if registering { focus = .confirmation } else { submit() }
              }.accessibilityIdentifier("password").padding(14).fieldGlass(corner: 12)
          }
          if registering {
            VStack(alignment: .leading, spacing: 6) {
              Text("Passwort wiederholen").font(.caption).foregroundStyle(.secondary)
              SecureField("Passwort bestätigen", text: $confirmation).textContentType(.newPassword)
                .focused($focus, equals: .confirmation).submitLabel(.go).onSubmit { submit() }
                .accessibilityIdentifier("confirm-password").padding(14).fieldGlass(corner: 12)
            }
          }
          if let message = model.authNotice {
            Text(message).font(.callout).foregroundStyle(.secondary).accessibilityIdentifier(
              "auth-message")
          }
          Button(action: submit) {
            HStack {
              if model.busy { ProgressView() }
              Text(model.busy ? "Bitte warten …" : registering ? "Konto erstellen" : "Anmelden")
                .frame(maxWidth: .infinity)
            }
          }.fieldPrimary().disabled(model.busy || !valid).frame(minHeight: 48)
            .accessibilityIdentifier("auth-submit")
        }.font(.system(size: 16))
        if model.backend.client == nil {
          Text(
            "Local.xcconfig: öffentlichen Supabase-Key eintragen. Die bestehenden Konten bleiben unverändert."
          ).foregroundStyle(.secondary)
        }
        Button("Oberfläche als Demo ansehen") { model.startDemo() }.frame(minHeight: 44).disabled(
          model.busy
        ).accessibilityIdentifier("demo")
        Text(
          "Bestehende MeshNetwork-Konten funktionieren auch hier. Demo schreibt keine Daten nach Supabase."
        ).font(.caption)
          .foregroundStyle(.secondary)
      }.padding(24).padding(.top, 32)
    }.background(FieldTheme.canvas).scrollDismissesKeyboard(.interactively)
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button("Fertig") { focus = nil }
        }
      }
  }
}
struct WorkspaceView: View {
  @ObservedObject var model: FieldModel
  @State private var tab = 0
  @State private var showJoin = false
  @State private var joinCode = ""
  @State private var showInvite = false
  @State private var invite = ""
  @State private var showImporter = false
  @State private var export: URL?
  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          if model.demo {
            Label("DEMO · keine Feldmessung", systemImage: "info.circle").foregroundStyle(.orange)
          }
          if tab == 0 {
            testControls
            FieldMap(center: model.center, samples: model.ledger.samples, track: model.track)
              .frame(height: 430).clipShape(RoundedRectangle(cornerRadius: 12))
            FieldCard {
              HStack {
                Text("\(model.ledger.samples.count) Pakete")
                Spacer()
                Text(model.ledger.samples.last?.rssi.map { "\($0) dBm" } ?? "RSSI —")
                Spacer()
                Text(model.gps.fix?.accuracy.map { "GPS ±\(Int($0)) m" } ?? "GPS —")
              }
              Text(
                "15-m-Raster: nur gemessene Zellen. GPS >15 m bleibt ungefüllt. Keine geglättete Funkzusage."
              ).font(.caption).foregroundStyle(.secondary)
              Text(model.syncStatus).font(.caption)
            }
          } else if tab == 1 {
            measurements
          } else {
            FieldSettingsView(model: model)
          }
        }.padding(16)
      }.background(FieldTheme.canvas)
        .navigationTitle(["Feldtest", "Protokoll", "Einstellungen"][tab])
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom, spacing: 0) {
          FloatingFieldNavigation(selection: $tab)
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 8)
        }
        .toolbar {
          ToolbarItem(placement: .topBarTrailing) {
            Menu {
              Button("Test beitreten") { showJoin = true }
              Button("Range-Test-CSV importieren") { showImporter = true }
              Button("CSV exportieren") { export = model.exportURL() }
              if model.demo {
                Button("Demo verlassen") {
                  model.demo = false
                  model.session = nil
                  model.ledger = FieldLedger()
                  model.track = []
                }
              } else {
                Button("Abmelden") { Task { await model.logout() } }
              }
            } label: {
              Image(systemName: "ellipsis.circle").accessibilityLabel("Testmenü")
            }
          }
        }
        .sheet(isPresented: $showJoin) {
          NavigationStack {
            Form {
              TextField("Code, z.B. ABCD-EFGH", text: $joinCode).textInputAutocapitalization(
                .characters
              )
              .autocorrectionDisabled().textContentType(.oneTimeCode)
              Text(
                "8-stelligen Code eingeben oder den QR-Code mit der iPhone-Kamera scannen.")
              if !model.sessions.isEmpty {
                Menu("Mit demselben Konto: Test direkt öffnen") {
                  ForEach(model.sessions) { s in
                    Button(s.name) {
                      model.chooseRole(.walker)
                      model.adopt(s)
                      showJoin = false
                    }
                  }
                }
              }
              Button("Als Läufer beitreten") {
                let code = joinCode
                joinCode = ""
                showJoin = false
                Task { await model.join(code) }
              }
            }.navigationTitle("Gemeinsamer Test")
          }
        }
        .sheet(isPresented: $showInvite, onDismiss: { invite = "" }) {
          NavigationStack {
            VStack(spacing: 24) {
              Text("Läufer einladen").font(.title3)
              InvitationQR(code: invite).frame(width: 190, height: 190)
              Text(invite).font(.system(size: 30, weight: .medium, design: .monospaced))
                .textSelection(.enabled)
              Text(
                "QR-Code scannen oder Code eingeben. Eine Stunde gültig, nur dem Testpartner geben."
              ).foregroundStyle(.secondary)
              ShareLink(
                "Einladung teilen",
                item:
                  "MeshNetwork Feldtest\nCode: \(invite)\nmeshnetwork-field://join?code=\(invite)")
              Button("Code kopieren") {
                UIPasteboard.general.setItems(
                  [[UIPasteboard.typeAutomatic: invite]],
                  options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(300)])
              }
            }.padding(24).navigationTitle("Einladung")
          }
        }
        .sheet(isPresented: Binding(get: { export != nil }, set: { if !$0 { export = nil } })) {
          if let export { ShareSheet(url: export) }
        }
        .fileImporter(
          isPresented: $showImporter, allowedContentTypes: [.commaSeparatedText, .plainText]
        ) { result in
          guard case .success(let url) = result else { return }
          let allowed = url.startAccessingSecurityScopedResource()
          defer { if allowed { url.stopAccessingSecurityScopedResource() } }
          do {
            let file = try FileHandle(forReadingFrom: url)
            defer { try? file.close() }
            let data = try file.read(upToCount: 2_097_153) ?? Data()
            guard data.count <= 2_097_152 else {
              model.error = "CSV darf höchstens 2 MiB groß sein."
              return
            }
            Task { await model.importCSV(data) }
          } catch { model.error = "CSV-Datei konnte nicht gelesen werden." }
        }
    }
  }
  @ViewBuilder private var testControls: some View {
    FieldCard {
      Label(
        model.role == .tester ? "Fester Tester" : "Läufer",
        systemImage: model.role == .tester ? "antenna.radiowaves.left.and.right" : "figure.walk"
      )
      .font(.caption).foregroundStyle(.secondary)
      if let session = model.session {
        HStack {
          Text(session.name).fontWeight(.medium)
          Spacer()
          Text(session.status == "completed" ? "Beendet" : "2 × 2 km").foregroundStyle(.secondary)
        }
        Text(
          model.demo
            ? "Demo-Messpunkte"
            : model.recording
              ? "Aufzeichnung läuft"
              : session.status == "completed" ? "Test beendet" : "Bereit zum Aufzeichnen"
        ).font(.caption).foregroundStyle(.secondary)
        HStack {
          Button(model.recording ? "Aufzeichnung pausieren" : "Aufzeichnung starten") {
            if model.recording { model.pause() } else { Task { await model.startRecording() } }
          }.buttonStyle(.borderedProminent).disabled(
            model.demo || !model.ble.ready || model.busy || session.status == "completed"
          )
          .accessibilityIdentifier("record")
          if model.role == .tester && session.ownerID == model.userID {
            Button("Einladen") {
              Task {
                if let code = await model.invitation() {
                  invite = code
                  showInvite = true
                }
              }
            }.buttonStyle(.bordered).disabled(model.demo)
          }
        }
        if model.role == .tester && !model.demo && session.ownerID == model.userID {
          Menu("Weitere Aktionen") {
            Button("Test beenden") { Task { await model.finish() } }
            Button("Anderen Test vorbereiten") { model.prepareNewTest() }
          }.disabled(model.recording || model.pendingCount > 0)
        }
        if session.status == "completed" {
          Text(
            "Range-Test-Modul am Sender anschließend in der Meshtastic-App abschalten. Die App beendet nur die Aufzeichnung."
          ).font(.caption).foregroundStyle(.secondary)
        }
      } else {
        Text(
          model.role == .tester
            ? "Gerät verbinden, Test starten, Läufer einladen. GPS setzt den Mittelpunkt automatisch."
            : "Gerät verbinden und mit dem Code des Testers beitreten."
        ).foregroundStyle(.secondary)
        Button(
          model.ble.ready
            ? model.role == .tester ? "Test starten" : "Test beitreten" : "Gerät verbinden"
        ) {
          if !model.ble.ready {
            tab = 2
          } else if model.role == .walker {
            showJoin = true
          } else {
            Task {
              if let code = await model.startNewTest() {
                invite = code
                showInvite = true
              }
            }
          }
        }.buttonStyle(.borderedProminent).disabled(model.busy).frame(minHeight: 44)
      }
    }
  }
  private func metric(_ name: String, _ value: String) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(name).font(.caption).foregroundStyle(.secondary)
      Text(value).font(.system(.title3, design: .monospaced))
    }
  }
  private var measurements: some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Empfangene Range-Test-Pakete").font(.system(size: 20, weight: .medium))
      Text(
        "RSSI/SNR stammen aus LoRa-Paketen, nicht aus der Bluetooth-Suche. Punkte ohne zeitlich passenden GPS-Fix bleiben ungeortet."
      ).foregroundStyle(.secondary)
      if model.ledger.samples.isEmpty {
        FieldCard {
          Text("Noch keine Messung. Beide Range-Test-Module aktivieren und Geräte verbinden.")
        }
      }
      ForEach(Array(model.ledger.samples.suffix(100).reversed())) { s in
        FieldCard {
          HStack {
            Text("seq \(s.sequence)").font(.system(.body, design: .monospaced))
            Spacer()
            Text(s.source == "demo" ? "DEMO" : s.source == "csv" ? "CSV-Import" : "BLE / LoRa")
              .font(.caption)
          }
          HStack {
            Text(s.rssi.map { "\($0) dBm" } ?? "RSSI unbekannt")
            Spacer()
            Text(s.snr.map { String(format: "%.1f dB SNR", $0) } ?? "SNR unbekannt")
          }
          Text(
            s.position == nil ? "Position unbekannt / Paketzeit nicht passend" : "GPS zugeordnet"
          ).font(.caption).foregroundStyle(.secondary)
        }
      }
    }
  }
}
struct DeviceSetupView: View {
  @ObservedObject var model: FieldModel
  @ObservedObject private var ble: MeshtasticBluetooth
  @ObservedObject private var gps: LocationTracker
  init(model: FieldModel) {
    self.model = model
    ble = model.ble
    gps = model.gps
  }
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      FieldCard {
        Text("Dein Meshtastic-Gerät").font(.system(size: 20, weight: .medium))
        Label(
          ble.status,
          systemImage: ble.ready ? "checkmark.circle" : "antenna.radiowaves.left.and.right")
        if let firmware = ble.firmware { Text("Firmware \(firmware)") }
        if let node = ble.node {
          Text("Node !\(String(node,radix:16))").font(.system(.body, design: .monospaced))
        }
        Text(
          "Range Test: \(ble.rangeEnabled ? "aktiv" : "nicht bestätigt") · Senderintervall \(ble.senderInterval) s"
        ).foregroundStyle(.secondary)
        HStack {
          Button("Bluetooth suchen") { ble.scan() }.buttonStyle(.borderedProminent).disabled(
            model.demo)
          Button("Trennen") { ble.disconnect() }.buttonStyle(.bordered).disabled(model.demo)
        }
        ForEach(ble.devices) { d in Button(d.name) { ble.connect(d) }.frame(minHeight: 44) }
        Text(
          "In der Meshtastic-App: Range Test auf beiden Geräten aktivieren; Senderintervall am festen Knoten passend einstellen, am Läufer 0. Danach die Meshtastic-App trennen. Diese App verändert keine Funkparameter."
        ).font(.caption).foregroundStyle(.secondary)
        Text(
          "Firmware 2.8 entfernt Range Test. Kein automatisches Downgrade. Sendeintervall / Region / Duty Cycle prüfen und Modul nach dem Versuch abschalten."
        ).font(.caption).foregroundStyle(.secondary)
      }
      FieldCard {
        Text(gps.status)
        Button("GPS starten") { gps.start() }.disabled(model.demo)
        Text(
          "Im Vordergrund benutzen. Sperren oder Appwechsel pausiert die Aufzeichnung; das ist kein Nachweis eines Funklochs."
        ).font(.caption).foregroundStyle(.secondary)
      }
    }
  }
}
struct FloatingFieldNavigation: View {
  @Binding var selection: Int
  private let labels = ["Karte", "Protokoll", "Einstellungen"]
  private let icons = [
    "map", "list.bullet.rectangle", "gearshape",
  ]
  private let identifiers = ["nav-test", "nav-measurements", "nav-settings"]
  var body: some View {
    HStack(spacing: 4) {
      ForEach(0..<3, id: \.self) { index in
        Button {
          selection = index
        } label: {
          VStack(spacing: 5) {
            Image(systemName: icons[index]).font(.system(size: 20))
            Text(labels[index]).font(.system(size: 10, weight: .medium)).lineLimit(1)
              .minimumScaleFactor(0.8)
          }.frame(maxWidth: .infinity).frame(height: 54)
            .foregroundStyle(selection == index ? FieldTheme.primary : Color.secondary)
            .background(
              selection == index ? FieldTheme.primary.opacity(0.12) : .clear,
              in: RoundedRectangle(cornerRadius: 14)
            )
            .contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityLabel(labels[index]).accessibilityIdentifier(
          identifiers[index]
        )
        .accessibilityAddTraits(selection == index ? .isSelected : [])
      }
    }.padding(6).frame(maxWidth: 430).fieldGlass(corner: 26)
      .frame(maxWidth: .infinity).accessibilityElement(children: .contain)
      .accessibilityIdentifier("floating-navigation")
  }
}
struct FieldSettingsView: View {
  @ObservedObject var model: FieldModel
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      FieldCard {
        Text("Meine Rolle").font(.system(size: 20, weight: .medium))
        Picker(
          "Rolle auf diesem iPhone",
          selection: Binding(get: { model.role }, set: { model.chooseRole($0) })
        ) {
          Text("Fester Tester").tag(FieldRole.tester)
          Text("Läufer").tag(FieldRole.walker)
        }.pickerStyle(.segmented).disabled(model.recording).accessibilityIdentifier("role-picker")
        Text(
          model.role == .tester
            ? "Du bleibst am Sender, setzt den Standort und beobachtest die gemeinsamen Messungen."
            : "Du gehst die Testfläche ab und zeichnest Empfang sowie GPS-Route auf."
        ).foregroundStyle(.secondary)
        Text(
          "Rolle gilt nur für dieses iPhone. Zugriffsrechte kommen weiterhin aus Supabase; beide Geräte können dasselbe Konto nutzen. Während einer Aufzeichnung ist die Auswahl gesperrt."
        ).font(.caption).foregroundStyle(.secondary)
      }
      FieldCard {
        Text("Erscheinungsbild").fontWeight(.medium)
        Picker(
          "Erscheinungsbild",
          selection: Binding(get: { model.appearance }, set: { model.chooseAppearance($0) })
        ) {
          Text("System").tag("system")
          Text("Dunkel").tag("dark")
          Text("Hell").tag("light")
        }.disabled(model.appearanceSaving)
        Text(model.appearanceStatus).font(.caption).foregroundStyle(.secondary)
      }
      DisclosureGroup("Bluetooth und GPS") { DeviceSetupView(model: model) }
      FieldCard {
        Picker("Projekt", selection: $model.projectID) {
          Text("Automatisch: Feldtests").tag(nil as UUID?)
          ForEach(model.projects) { Text($0.name).tag(Optional($0.id)) }
        }
        Text("Optional. Ohne Auswahl wird ein privates Feldtest-Projekt verwendet.").font(.caption)
          .foregroundStyle(.secondary)
      }
      FieldCard {
        Text("Mapbox · vorbereitet").fontWeight(.medium)
        Text(
          "Der öffentliche Token ist eingebettet. Keine Eingabe nötig. Kartenabrufe unterliegen deinem Mapbox-Tarif."
        ).font(.caption).foregroundStyle(.secondary)
      }
      FieldCard {
        Text("Konto und Daten").fontWeight(.medium)
        Text(
          model.demo
            ? "Demo · keine Supabase-Schreibzugriffe" : "Bestehendes MeshNetwork-Supabase-Konto")
        Text(model.syncStatus).font(.caption).foregroundStyle(.secondary)
        if !model.demo {
          Button("Auf diesem iPhone abmelden") { Task { await model.logout() } }.frame(
            minHeight: 44)
        }
      }
    }
  }
}
struct FieldMap: View {
  var center: GeoPoint?
  var samples: [FieldSample]
  var track: [TrackRow]
  @Environment(\.colorScheme) private var scheme
  private var token: String {
    #if DEBUG
      if ProcessInfo.processInfo.arguments.contains("--no-mapbox") { return "" }
    #endif
    return PublicAppConfiguration.mapboxToken
  }
  var body: some View {
    if let center, token.hasPrefix("pk.") {
      NativeMap(center: center, samples: samples, track: track, dark: scheme == .dark, token: token)
        .id(token + "/" + String(center.latitude) + "/" + String(center.longitude))
    } else {
      FieldCard {
        Image(systemName: "map").font(.title2)
        Text(
          center == nil
            ? "Senderstandort noch nicht gesetzt" : "2 × 2 km · Karte noch nicht konfiguriert"
        ).fontWeight(.medium)
        Text(
          "Für die echte Mapbox-Karte einen öffentlichen Token unter Geräte eintragen. Ohne Token wird keine Basiskarte erfunden."
        ).foregroundStyle(.secondary)
        Text("Nur gemessene Empfangspunkte · keine CNN-Fläche").font(.caption)
      }
    }
  }
}
struct InvitationQR: View {
  let code: String
  private var image: UIImage? {
    let filter = CIFilter.qrCodeGenerator()
    filter.message = Data("meshnetwork-field://join?code=\(code)".utf8)
    guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
      let cg = CIContext().createCGImage(output, from: output.extent)
    else { return nil }
    return UIImage(cgImage: cg)
  }
  var body: some View {
    if let image {
      Image(uiImage: image).interpolation(.none).resizable().scaledToFit().padding(12).background(
        .white
      ).clipShape(RoundedRectangle(cornerRadius: 12)).accessibilityLabel("Einladungs-QR-Code")
    } else {
      Text("Code eingeben: \(code)")
    }
  }
}
struct NativeMap: View {
  var center: GeoPoint
  var samples: [FieldSample]
  var track: [TrackRow]
  var dark: Bool
  var token: String
  init(center: GeoPoint, samples: [FieldSample], track: [TrackRow], dark: Bool, token: String) {
    self.center = center
    self.samples = samples
    self.track = track
    self.dark = dark
    self.token = token
    MapboxOptions.accessToken = token
  }
  private func c(_ point: GeoPoint) -> CLLocationCoordinate2D {
    CLLocationCoordinate2D(latitude: point.latitude, longitude: point.longitude)
  }
  private var routeSegments: [[TrackRow]] {
    var result = [[TrackRow]]()
    for row in track {
      if let previous = result.last?.last,
        row.observedAt.timeIntervalSince(previous.observedAt) <= 30
      {
        result[result.count - 1].append(row)
      } else {
        result.append([row])
      }
    }
    return result.filter { $0.count > 1 }
  }
  private var measuredCells: FeatureCollection {
    let grid = FieldGrid(center: center)
    return FeatureCollection(
      features: grid.measurements(samples).map { measurement in
        var f = Feature(geometry: .polygon(Polygon([grid.polygon(measurement.cell).map(c)])))
        f.properties = ["rssi_color": .string(FieldGrid.rssiColor(measurement.sample.rssi!))]
        return f
      })
  }
  var body: some View {
    MapboxMaps.Map(
      initialViewport: .camera(
        // Mapbox uses 512-pixel zoom-0 tiles, not the 256-pixel OSM convention.
        center: c(center), zoom: log2(78271.51696 * cos(center.latitude * .pi / 180) * 300 / 2400),
        bearing: 0, pitch: 0)
    ) {
      GeoJSONSource(id: "field-raster-grid").data(
        .geometry(
          .multiLineString(MultiLineString(FieldGrid(center: center).lines.map { $0.map(c) }))))
      LineLayer(id: "field-raster-lines", source: "field-raster-grid").lineColor(UIColor.gray)
        .lineWidth(0.35).lineOpacity(0.35)
      GeoJSONSource(id: "field-raster-measured").data(.featureCollection(measuredCells))
      FillLayer(id: "field-raster-signal", source: "field-raster-measured").fillColor(
        Exp(.get) { "rssi_color" }
      ).fillOpacity(0.8)
      PolylineAnnotation(lineCoordinates: center.square.map(c)).lineColor(
        UIColor(FieldTheme.primary)
      ).lineWidth(1.5)
      ForEvery(Array(routeSegments.enumerated()), id: \.offset) { _, rows in
        PolylineAnnotation(lineCoordinates: rows.map { c($0.fix.point) }).lineColor(.gray)
          .lineWidth(2)
      }
      MapViewAnnotation(coordinate: c(center)) {
        Rectangle().fill(FieldTheme.primary).frame(width: 12, height: 12).overlay(
          Rectangle().stroke(.white, lineWidth: 2)
        ).accessibilityLabel("Fester Sender")
      }.priority(1000)
    }.mapStyle(dark ? .dark : .light)
      .gestureOptions(GestureOptions(rotateEnabled: false, pitchEnabled: false))
      .overlay(alignment: .topLeading) {
        Text("2 × 2 km · 15-m-Raster").font(.caption).padding(8).background(FieldTheme.card)
          .clipShape(RoundedRectangle(cornerRadius: 8)).padding(12)
      }
      .overlay(alignment: .bottom) {
        HStack(spacing: 12) {
          Text("RSSI")
          Text("< −100").foregroundStyle(.red)
          Text("−100…−80").foregroundStyle(.orange)
          Text("≥ −80 dBm").foregroundStyle(.green)
        }
        .font(.caption2).padding(8).background(FieldTheme.card).clipShape(
          RoundedRectangle(cornerRadius: 8)
        ).padding(.bottom, 30)
      }
  }
}
struct ShareSheet: UIViewControllerRepresentable {
  let url: URL
  func makeUIViewController(context: Context) -> UIActivityViewController {
    UIActivityViewController(activityItems: [url], applicationActivities: nil)
  }
  func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
