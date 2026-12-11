import Combine
import FieldCore
import SwiftUI

struct TrackRow: Codable, Identifiable {
  var serverOrder: Int64? = nil
  var userID: UUID? = nil
  var id: UUID
  var sessionID: UUID
  var latitude: Double
  var longitude: Double
  var accuracyM: Double
  var observedAt: Date
  enum CodingKeys: String, CodingKey {
    case id, latitude, longitude
    case serverOrder = "server_order"
    case userID = "user_id"
    case sessionID = "session_id"
    case accuracyM = "accuracy_m"
    case observedAt = "observed_at"
  }
  var fix: GPSFix {
    GPSFix(
      point: GeoPoint(latitude: latitude, longitude: longitude), accuracy: accuracyM,
      time: observedAt)
  }
}
@MainActor final class FieldModel: ObservableObject {
  @Published var userID: UUID?
  @Published var projects: [ProjectRow] = []
  @Published var sessions: [SessionRow] = []
  @Published var projectID: UUID?
  @Published var session: SessionRow?
  @Published var role: FieldRole = .tester
  @Published var ledger = FieldLedger()
  @Published var track: [TrackRow] = []
  @Published var center: GeoPoint?
  @Published var recording = false
  @Published var demo = false
  @Published var busy = false
  @Published var error: String?
  @Published var authNotice: String?
  @Published var syncStatus = "Noch kein Testlauf"
  @Published var pendingCount = 0
  @Published var appearance = "system"
  @Published var appearanceStatus = "Gerätelokale Demo-Einstellung"
  @Published var appearanceSaving = false
  @Published var invitePrompt = false
  private var pendingInvite: String?
  let ble = MeshtasticBluetooth(), gps = LocationTracker(), backend = FieldBackend()
  private var pending: [FieldSample] = [], pendingTrack: [TrackRow] = []
  private var segment = UUID(), started = Date(), epoch = UUID()
  private var sampleCursor: Int64 = 0, trackCursor: Int64 = 0
  private var poll: Task<Void, Never>?
  private var archive: URL?
  private var observers = Set<AnyCancellable>()
  var canRecord: Bool {
    !demo && session?.status != "completed" && session?.recordingKind != "import" && ble.ready
      && ble.rangeEnabled
      && RangeProtocol.firmwareSupportsRangeTest(ble.firmware) == true && ble.node != nil
      && (role == .tester
        ? (ble.senderInterval > 0 && (session == nil || ble.node == session?.senderNodeID))
        : (ble.senderInterval == 0 && session != nil && ble.node != session?.senderNodeID))
  }
  init() {
    role = FieldRole(rawValue: UserDefaults.standard.string(forKey: "field.role") ?? "") ?? .tester
    ble.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }.store(
      in: &observers)
    gps.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }.store(
      in: &observers)
    ble.onDisconnect = { [weak self] in self?.pause() }
    ble.onPacket = { [weak self] p in self?.receive(p) }
    gps.onFix = { [weak self] f in self?.location(f) }
  }
  func chooseRole(_ value: FieldRole) {
    guard !recording else {
      error = "Aufzeichnung zuerst pausieren, bevor du die Rolle wechselst."
      return
    }
    role = value
    if !demo { UserDefaults.standard.set(value.rawValue, forKey: "field.role") }
  }
  func queueInvite(_ url: URL) {
    guard url.scheme == "meshnetwork-field", url.host == "join",
      let code = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: {
        $0.name == "code"
      })?.value,
      code.filter { $0 != "-" && !$0.isWhitespace }.count == 8
        || (code.count == 64 && code.allSatisfy(\.isHexDigit))
    else { return }
    pendingInvite = code
    invitePrompt = true
  }
  func acceptInvite() async {
    guard let code = pendingInvite, userID != nil, !demo, !recording, pendingCount == 0 else {
      error = "Zuerst anmelden, laufende Messung pausieren und offene Daten synchronisieren."
      return
    }
    pendingInvite = nil
    await join(code)
  }
  func dismissInvite() {
    pendingInvite = nil
    invitePrompt = false
  }
  func restoreAccount() async {
    let ticket = epoch
    let id = await backend.restore()
    guard ticket == epoch, !demo else { return }
    userID = id
    if id != nil { await loadProjects() }
  }
  func login(email: String, password: String) async {
    busy = true
    authNotice = nil
    defer { busy = false }
    do {
      userID = try await backend.signIn(email: email, password: password)
      await loadProjects()
    } catch {
      self.authNotice =
        backend.client == nil
        ? "Supabase-Konfiguration fehlt. Local.xcconfig einrichten."
        : "Anmeldung fehlgeschlagen. Bestehendes Konto und Passwort prüfen."
    }
  }
  func register(email: String, password: String) async {
    busy = true
    authNotice = nil
    defer { busy = false }
    do {
      userID = try await backend.signUp(email: email, password: password)
      if userID != nil {
        await loadProjects()
      } else {
        authNotice =
          "Bestätigungslink wurde angefordert. E-Mail öffnen, Konto bestätigen und danach hier anmelden."
      }
    } catch {
      authNotice = "Registrierung fehlgeschlagen. E-Mail, Passwort und vorhandenes Konto prüfen."
    }
  }
  func logout() async {
    pause()
    poll?.cancel()
    epoch = UUID()
    ble.disconnect()
    gps.stop()
    do {
      try await backend.signOut()
      userID = nil
      session = nil
      ledger = FieldLedger()
      track = []
      pending = []
      pendingTrack = []
      projects = []
      sessions = []
    } catch { self.error = "Abmelden fehlgeschlagen. Noch angemeldet." }
  }
  func loadProjects() async {
    if let userID {
      do {
        let pref = try await backend.appearance(userID)
        if ["system", "dark", "light"].contains(pref.themeMode) {
          appearance = pref.themeMode
          appearanceStatus = "Erscheinungsbild aus Supabase"
        }
      } catch { appearanceStatus = "Erscheinungsbild konnte nicht geladen werden" }
    }
    do {
      projects = try await backend.projects()
      projectID = projectID ?? projects.first?.id
    } catch { self.error = "Projekte des bestehenden Kontos konnten nicht geladen werden." }
    do { sessions = try await backend.sessions() } catch {
      syncStatus = "Feldtest-Schema noch nicht verfügbar / Zugriff prüfen"
    }
  }
  func chooseAppearance(_ value: String) {
    guard !appearanceSaving, ["system", "dark", "light"].contains(value) else { return }
    let previous = appearance
    appearance = value
    guard let owner = userID, !demo else {
      appearanceStatus = "Gerätelokale Demo-Einstellung"
      return
    }
    let ticket = epoch
    appearanceSaving = true
    Task {
      guard self.userID == owner, self.epoch == ticket else { return }
      await saveAppearance(previous: previous)
    }
  }
  func saveAppearance(previous: String) async {
    guard let userID, !demo else {
      appearanceStatus = "Gerätelokale Demo-Einstellung"
      return
    }
    let ticket = epoch
    let value = appearance
    appearanceSaving = true
    appearanceStatus = "In Supabase speichern …"
    defer { if ticket == epoch { appearanceSaving = false } }
    do {
      let saved = try await backend.saveAppearance(value, user: userID)
      guard ticket == epoch, self.userID == userID else { return }
      appearance = saved.themeMode
      appearanceStatus = "In Supabase gespeichert"
    } catch {
      guard ticket == epoch else { return }
      appearance = previous
      appearanceStatus = "Speichern fehlgeschlagen; alter Wert wiederhergestellt"
    }
  }
  func setSenderLocation() {
    guard let f = gps.fix, f.valid, abs(f.time.timeIntervalSinceNow) <= 10, !recording,
      session == nil
    else {
      error = "Frischen GPS-Fix abwarten. Senderposition ist während eines Tests gesperrt."
      return
    }
    center = f.point
  }
  func create() async -> String? {
    let ticket = epoch
    let owner = userID
    guard let center, center.valid, let node = ble.node, canRecord, session == nil
    else {
      error = "Projekt, Sender-GPS und unterstützten Range-Test-Sender verbinden."
      return nil
    }
    busy = true
    defer { busy = false }
    do {
      let result = try await backend.createWithInvite(
        project: projectID, center: center, node: node)
      guard owner == userID, ticket == epoch else { return nil }
      adopt(result.session)
      return result.code
    } catch {
      self.error = "Testlauf konnte nicht angelegt werden. Schema, Konto und Projektzugriff prüfen."
      return nil
    }
  }
  func startNewTest() async -> String? {
    guard !busy, role == .tester, ble.ready, session == nil else {
      error = "Zuerst einen unterstützten Range-Test-Sender verbinden und das Modul aktivieren."
      return nil
    }
    busy = true
    defer { busy = false }
    do { try await ble.configureRangeTest(role: role) } catch {
      self.error = "Range Test nicht bestätigt. Firmware, LoRa-Region und BLE-Verbindung prüfen."
      return nil
    }
    guard canRecord else {
      error = "Verbundenes Gerät passt nicht zur gewählten Rolle."
      return nil
    }
    gps.start()
    let ticket = epoch
    let deadline = Date().addingTimeInterval(15)
    while gps.fix == nil && Date() < deadline {
      try? await Task.sleep(for: .milliseconds(250))
      guard ticket == epoch, !Task.isCancelled else { return nil }
    }
    guard let fix = gps.fix, fix.valid, abs(fix.time.timeIntervalSinceNow) <= 10 else {
      error = "Standort fehlt. GPS erlauben und Test erneut starten."
      return nil
    }
    center = fix.point
    let code = await create()
    if code != nil { start() }
    return code
  }
  func adopt(_ value: SessionRow) {
    sampleCursor = 0
    trackCursor = 0
    pause()
    poll?.cancel()
    epoch = UUID()
    session = value
    center = value.center
    segment = UUID()
    ledger = FieldLedger()
    track = []
    pending = []
    pendingTrack = []
    pendingCount = 0
    if let userID {
      let folder = URL.applicationSupportDirectory.appending(
        path: "FieldTests/\(userID.uuidString)")
      try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      archive = folder.appending(path: "\(value.id.uuidString).json")
      restoreArchive()
    }
    let ticket = epoch
    poll = Task { [weak self] in
      while !Task.isCancelled {
        guard let self, self.epoch == ticket, !self.demo else { return }
        await self.sync(ticket)
        try? await Task.sleep(for: .seconds(4))
      }
    }
  }
  func join(_ code: String) async {
    guard !recording, pendingCount == 0 else {
      error = "Aufzeichnung pausieren und offene Daten zuerst synchronisieren."
      return
    }
    let ticket = epoch
    let owner = userID
    let normalized = code.filter { !$0.isWhitespace && $0 != "-" }
    guard
      (normalized.count == 64 && normalized.allSatisfy(\.isHexDigit))
        || (normalized.count == 8
          && normalized.allSatisfy({ $0.isASCII && ($0.isLetter || "23456789".contains($0)) }))
    else {
      error = "Bitte den 8-stelligen Einladungscode eingeben."
      return
    }
    busy = true
    defer { busy = false }
    do {
      let joined = try await backend.join(
        normalized.count == 64 ? normalized.lowercased() : normalized.uppercased())
      guard ticket == epoch, owner == userID else { return }
      chooseRole(.walker)
      adopt(joined)
    } catch {
      self.error = "Einladung ungültig, abgelaufen oder anderer Läufer bereits zugeordnet."
    }
  }
  func invitation() async -> String? {
    guard let session, !demo, session.ownerID == userID else { return nil }
    do { return try await backend.invite(session.id) } catch {
      self.error = "Nur der Besitzer kann eine neue Einladung erstellen."
      return nil
    }
  }
  func start() {
    guard session != nil, canRecord, session?.status != "completed" else {
      error =
        "Range-Test-Modul und Firmware prüfen: Senderintervall >0, Läuferintervall 0. Firmware 2.8 ist nicht unterstützt."
      return
    }
    started = Date()
    segment = UUID()
    recording = true
    UIApplication.shared.isIdleTimerDisabled = true
    gps.start()
  }
  func startRecording() async {
    guard !demo, !busy, session != nil else { return }
    guard let node = ble.node, let s = session,
      role == .tester ? node == s.senderNodeID : node != s.senderNodeID
    else {
      error = "Das verbundene Gerät passt nicht zur Rolle dieses Testlaufs."
      return
    }
    busy = true
    defer { busy = false }
    let ticket = epoch
    do {
      try await ble.configureRangeTest(role: role)
      guard ticket == epoch else { return }
      start()
    } catch {
      self.error =
        "Range Test konnte nicht am Gerät bestätigt werden. Erneut verbinden und versuchen."
    }
  }
  func pause() {
    recording = false
    UIApplication.shared.isIdleTimerDisabled = false
    gps.stop()
  }
  func foreground(_ active: Bool) {
    if !active {
      pause()
      poll?.cancel()
      syncStatus = "App pausiert · keine Funkverlust-Aussage"
    } else if let s = session, !demo {
      let oldLedger = ledger
      let oldTrack = track
      let oldPending = pending
      let oldPendingTrack = pendingTrack
      adopt(s)
      ledger = oldLedger
      track = oldTrack
      pending = oldPending
      pendingTrack = oldPendingTrack
    }
  }
  private func receive(_ packet: RangePacket) {
    guard recording, !demo, role == .walker, let session, packet.sender == session.senderNodeID
    else { return }
    if let time = packet.receivedAt, time < started.addingTimeInterval(-1) { return }
    if let previous = ledger.samples.last(where: {
      $0.segmentID == segment && $0.sender == packet.sender
    }),
      packet.sequence < previous.sequence, let time = packet.receivedAt,
      let old = previous.radioTime, time > old
    {
      pause()
      error =
        "Sequenz zurückgesetzt oder Reihenfolge unklar. Sender prüfen und einen neuen Aufzeichnungsabschnitt starten."
      return
    }
    let sample = FieldSample(
      sessionID: session.id, segmentID: segment, packet: packet, observedAt: Date(), fix: gps.fix)
    do {
      if try ledger.append(sample) {
        pending.append(sample)
        pendingCount = pending.count + pendingTrack.count
        persist()
      }
    } catch {
      pause()
      self.error = "Messspeicher voll oder Paket ungültig. Exportieren, nicht weiter aufzeichnen."
    }
  }
  private func location(_ fix: GPSFix) {
    guard recording, role == .walker, let session, !demo else { return }
    if let last = track.last, last.fix.point.distance(to: fix.point) < 5,
      fix.time.timeIntervalSince(last.observedAt) < 10
    {
      return
    }
    guard track.count < 4096, let accuracy = fix.accuracy else {
      pause()
      error = "Routenspeicher voll."
      return
    }
    let row = TrackRow(
      id: UUID(), sessionID: session.id, latitude: fix.point.latitude,
      longitude: fix.point.longitude, accuracyM: accuracy, observedAt: fix.time)
    track.append(row)
    pendingTrack.append(row)
    pendingCount = pending.count + pendingTrack.count
    persist()
  }
  private func sync(_ ticket: UUID) async {
    guard let s = session, let userID, ticket == epoch, !demo else { return }
    do {
      if !pending.isEmpty {
        let batch = Array(pending.prefix(64))
        try await backend.save(batch, user: userID)
        guard ticket == epoch else { return }
        let ids = Set(batch.map(\.id))
        pending.removeAll { ids.contains($0.id) }
      }
      if !pendingTrack.isEmpty {
        let batch = Array(pendingTrack.prefix(64))
        try await backend.saveTrack(batch, user: userID)
        guard ticket == epoch else { return }
        let ids = Set(batch.map(\.id))
        pendingTrack.removeAll { ids.contains($0.id) }
      }
      let remote = try await backend.samples(s.id, after: sampleCursor)
      guard ticket == epoch else { return }
      for sample in remote.samples { _ = try ledger.append(sample) }
      sampleCursor = remote.cursor
      let route = try await backend.track(s.id, after: trackCursor)
      guard ticket == epoch else { return }
      let ids = Set(track.map(\.id))
      let merged = track + route.rows.filter { !ids.contains($0.id) }
      guard merged.count <= 4096 else {
        pause()
        throw FieldError.capacity
      }
      track = merged
      trackCursor = route.cursor
      track.sort { $0.observedAt < $1.observedAt }
      let latest = try await backend.session(s.id)
      guard ticket == epoch else { return }
      session = latest
      if latest.status == "completed" { pause() }
      pendingCount = pending.count + pendingTrack.count
      syncStatus = "Supabase synchronisiert · alle 4 s"
      persist()
    } catch {
      if ticket == epoch {
        syncStatus = "Sync unterbrochen · lokal gesichert, erneut in 4 s"
        pendingCount = pending.count + pendingTrack.count
      }
    }
  }
  func finish() async {
    guard let s = session, !demo else { return }
    pause()
    await sync(epoch)
    guard pending.isEmpty, pendingTrack.isEmpty else {
      error = "Erst alle lokalen Messungen synchronisieren."
      return
    }
    do { session = try await backend.finish(s.id) } catch {
      self.error = "Nur der Besitzer kann den gemeinsamen Test beenden."
    }
  }
  struct Archive: Codable {
    var ledger: FieldLedger
    var track: [TrackRow]
    var pending: [FieldSample]
    var pendingTrack: [TrackRow]
  }
  private func persist() {
    guard let archive, !demo else { return }
    do {
      let data = try JSONEncoder().encode(
        Archive(ledger: ledger, track: track, pending: pending, pendingTrack: pendingTrack))
      try data.write(
        to: archive, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      pause()
      self.error = "Lokale Sicherung fehlgeschlagen. Aufzeichnung pausiert."
    }
  }
  private func restoreArchive() {
    guard let archive, let data = try? Data(contentsOf: archive), data.count <= 8_388_608,
      let saved = try? JSONDecoder().decode(Archive.self, from: data),
      saved.ledger.samples.count <= 4096,
      saved.ledger.samples.allSatisfy({ $0.valid && $0.sessionID == session?.id }),
      saved.track.count <= 4096,
      saved.track.allSatisfy({ $0.fix.valid && $0.sessionID == session?.id }),
      saved.pending.allSatisfy({ $0.valid && $0.sessionID == session?.id }),
      saved.pendingTrack.allSatisfy({ $0.fix.valid && $0.sessionID == session?.id })
    else { return }
    ledger = saved.ledger
    track = saved.track
    pending = saved.pending
    pendingTrack = saved.pendingTrack
  }
  func importCSV(_ data: Data) async {
    guard !recording, session == nil, let projectID, let center, !demo else {
      error =
        "CSV nur in einen neuen Import-Test laden. Zuerst den echten Senderstandort setzen; Empfangspositionen sind keine Senderposition."
      return
    }
    do {
      let rows = try RangeCSV.parse(data, session: UUID())
      guard let first = rows.first,
        rows.allSatisfy({ $0.sender == first.sender })
      else {
        error = "CSV muss einen Sender und gültige Empfangspositionen enthalten."
        return
      }
      let created = try await backend.create(
        project: projectID, center: center, node: first.sender, kind: "import")
      adopt(created)
      for var s in rows {
        s.sessionID = created.id
        if try ledger.append(s) { pending.append(s) }
      }
      pendingCount = pending.count
      persist()
      syncStatus = "CSV-Import · kein Live-Funknachweis"
    } catch {
      self.error =
        "CSV ungültig oder Import nicht erlaubt. Keine Daten als Live-Messung übernommen."
    }
  }
  func exportURL() -> URL? {
    let url = URL.temporaryDirectory.appending(
      path: "range-test-\(session?.id.uuidString ?? UUID().uuidString).csv")
    do {
      try Data(ledger.csv.utf8).write(to: url, options: [.atomic, .completeFileProtection])
      return url
    } catch {
      self.error = "Export fehlgeschlagen."
      return nil
    }
  }
  func prepareNewTest() {
    guard !recording, pendingCount == 0 else {
      error = "Aufzeichnung pausieren und offene Messungen zuerst synchronisieren."
      return
    }
    syncStatus = "Noch kein Testlauf"
    poll?.cancel()
    epoch = UUID()
    session = nil
    center = nil
    archive = nil
    ledger = FieldLedger()
    track = []
    pending = []
    pendingTrack = []
    Task { await loadProjects() }
  }
  func startDemo() {
    pause()
    poll?.cancel()
    epoch = UUID()
    demo = true
    role = .walker
    let p = GeoPoint(latitude: 52.51, longitude: 13.4)
    let id = UUID()
    session = SessionRow(
      id: id, projectID: UUID(), ownerID: UUID(), name: "DEMO · Berlin", status: "running",
      senderNodeID: 123, latitude: p.latitude, longitude: p.longitude, recordingKind: "demo")
    center = p
    ledger = FieldLedger()
    track = []
    pending = []
    pendingTrack = []
    pendingCount = 0
    let now = Date()
    for i in 0..<16 {
      let t = now.addingTimeInterval(Double(i - 16) * 30)
      let f = GPSFix(
        point: p.offset(east: Double(i) * 45, north: Double(i) * 30), accuracy: 5, time: t)
      _ = try? ledger.append(
        FieldSample(
          sessionID: id, segmentID: segment,
          packet: RangePacket(
            sender: 123, sequence: UInt32(i + 1), receivedAt: t, rssi: -70 - i * 2,
            snr: Double(8 - i)), observedAt: t, fix: f, source: "demo"))
      track.append(
        TrackRow(
          id: UUID(), sessionID: id, latitude: f.point.latitude, longitude: f.point.longitude,
          accuracyM: 5, observedAt: t))
    }
    syncStatus = "DEMO · keine BLE-Verbindung, keine Supabase-Schreibzugriffe"
  }
}
extension FieldBackend {
  func session(_ id: UUID) async throws -> SessionRow {
    guard let client else { throw FieldError.invalid }
    return try await client.from("field_test_sessions").select().eq("id", value: id.uuidString)
      .single().execute().value
  }
  func track(_ id: UUID, after cursor: Int64) async throws -> (rows: [TrackRow], cursor: Int64) {
    guard let client else { throw FieldError.invalid }
    var result = [TrackRow]()
    var next = cursor
    for page in 0..<9 {
      let rows: [TrackRow] = try await client.from("field_test_track_points").select().eq(
        "session_id", value: id.uuidString
      ).gt("server_order", value: String(cursor)).order("server_order").range(
        from: page * 500, to: page * 500 + 499
      ).execute()
        .value
      guard rows.allSatisfy({ $0.sessionID == id && ($0.serverOrder ?? 0) > cursor }) else {
        throw FieldError.invalid
      }
      next = max(next, rows.last?.serverOrder ?? cursor)
      result += rows
      if rows.count < 500 { break }
    }
    guard result.count <= 4096, result.allSatisfy({ $0.fix.valid }) else {
      throw FieldError.invalid
    }
    return (result, next)
  }
  func saveTrack(_ rows: [TrackRow], user: UUID) async throws {
    guard let client, rows.count <= 64, rows.allSatisfy({ $0.fix.valid }) else {
      throw FieldError.invalid
    }
    let bound = rows.map { row in
      var value = row
      value.userID = user
      return value
    }
    try await client.from("field_test_track_points").upsert(
      bound, onConflict: "id", ignoreDuplicates: true
    ).execute()
  }
}
