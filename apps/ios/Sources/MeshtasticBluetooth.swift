import Combine
import CoreBluetooth
import FieldCore

@MainActor final class MeshtasticBluetooth: NSObject, ObservableObject {
  struct Device: Identifiable {
    let id: UUID
    let name: String
    let peripheral: CBPeripheral
  }
  @Published var devices: [Device] = []
  @Published var status = "Nicht verbunden"
  @Published var ready = false
  @Published var node: UInt32?
  @Published var firmware: String?
  @Published var rangeEnabled = false
  @Published var senderInterval: UInt32 = 0
  @Published var configuring = false
  private var region: UInt64?
  private var adminState = 0
  private var adminRequest: UInt32 = 0
  private var targetInterval: UInt32 = 0
  private var adminContinuation: CheckedContinuation<Void, Error>?
  private var adminDeadline: Task<Void, Never>?
  var onPacket: ((RangePacket) -> Void)?
  var onDisconnect: (() -> Void)?
  private var central: CBCentralManager!
  private var peripheral: CBPeripheral?
  private var from: CBCharacteristic?, to: CBCharacteristic?, notify: CBCharacteristic?
  private var nonce: UInt32 = 0
  private var reading = false, pendingRead = false, configurationComplete = false
  private var timeout: Task<Void, Never>?
  private let service = CBUUID(string: "6ba1b218-15a8-461f-9fa8-5dcae273eafd")
  private let fromID = CBUUID(string: "2c55e69e-4993-11ed-b878-0242ac120002")
  private let toID = CBUUID(string: "f75c76d2-129e-4dad-a1dd-7866124401e7")
  private let notifyID = CBUUID(string: "ed9da18c-a800-4f66-a670-aa7547e34453")
  func scan() {
    if central == nil {
      central = CBCentralManager(delegate: self, queue: .main)
      return
    }
    guard central.state == .poweredOn else {
      status = "Bluetooth nicht verfügbar / Berechtigung prüfen"
      return
    }
    devices = []
    status = "Meshtastic-Geräte suchen …"
    central.scanForPeripherals(
      withServices: [service], options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
    timeout?.cancel()
    timeout = Task {
      try? await Task.sleep(for: .seconds(15))
      guard !Task.isCancelled else { return }
      central.stopScan()
      if peripheral == nil { status = devices.isEmpty ? "Kein Gerät gefunden" : "Gerät auswählen" }
    }
  }
  func connect(_ device: Device) {
    disconnect()
    central.stopScan()
    peripheral = device.peripheral
    peripheral?.delegate = self
    status = "Verbinden …"
    central.connect(device.peripheral)
    timeout = Task {
      try? await Task.sleep(for: .seconds(25))
      guard !Task.isCancelled, !ready else { return }
      disconnect()
      status = "Verbindung / Konfiguration hat das Zeitlimit überschritten"
    }
  }
  func disconnect() {
    finishAdmin(success: false)
    region = nil
    timeout?.cancel()
    central?.stopScan()
    if let peripheral { central?.cancelPeripheralConnection(peripheral) }
    peripheral = nil
    from = nil
    to = nil
    notify = nil
    reading = false
    pendingRead = false
    ready = false
    configurationComplete = false
    node = nil
    firmware = nil
    rangeEnabled = false
    senderInterval = 0
    status = "Nicht verbunden"
    onDisconnect?()
  }
  func configureRangeTest(role: FieldRole) async throws {
    guard ready, node != nil, RangeProtocol.firmwareSupportsRangeTest(firmware) == true,
      !configuring
    else { throw FieldError.invalid }
    if role == .tester && (region ?? 0) == 0 {
      status = "Zuerst die LoRa-Region am Gerät konfigurieren"
      throw FieldError.invalid
    }
    targetInterval = role == .tester ? 60 : 0
    if rangeEnabled, senderInterval == targetInterval { return }
    configuring = true
    status = "Range Test automatisch einrichten …"
    adminState = 1
    try await withCheckedThrowingContinuation { continuation in
      adminContinuation = continuation
      do { try sendAdmin(RangeAdmin.getRange) } catch { finishAdmin(success: false) }
      adminDeadline = Task {
        try? await Task.sleep(for: .seconds(12))
        guard !Task.isCancelled else { return }
        finishAdmin(success: false)
      }
    }
  }
  private func sendAdmin(_ data: Data) throws {
    guard let node, let peripheral, let to else { throw FieldError.invalid }
    adminRequest = UInt32.random(in: 1...UInt32.max)
    let packet = try RangeAdmin.localPacket(admin: data, node: node, id: adminRequest)
    guard packet.count <= peripheral.maximumWriteValueLength(for: .withResponse) else {
      throw FieldError.invalid
    }
    peripheral.writeValue(packet, for: to, type: .withResponse)
  }
  private func finishAdmin(success: Bool) {
    adminDeadline?.cancel()
    adminDeadline = nil
    adminState = 0
    configuring = false
    let continuation = adminContinuation
    adminContinuation = nil
    if continuation != nil {
      status =
        success
        ? "Range Test aktiv · am Gerät bestätigt"
        : "Range-Test-Einstellung nicht bestätigt · erneut versuchen"
    }
    if success {
      continuation?.resume()
    } else {
      continuation?.resume(throwing: FieldError.invalid)
    }
  }
  private func adminReply(_ frame: ProtoMessage) throws {
    guard configuring, let packet = try frame.message(2),
      packet.number(1, wire: 5) == node.map(UInt64.init),
      let decoded = try packet.message(4), decoded.number(1) == 6, let raw = decoded.bytes(2)
    else { return }
    if let reply = decoded.number(7, wire: 5), reply > 0, reply != adminRequest { return }
    let admin = try ProtoMessage(raw)
    guard let range = try admin.message(8)?.message(5) else { return }
    if adminState == 1 {
      guard let key = admin.bytes(101), !key.isEmpty else {
        finishAdmin(success: false)
        return
      }
      // Passkey remains only inside this callback; no logs, observable state or disk.
      let command = try RangeAdmin.setRange(
        interval: targetInterval, save: range.number(3) == 1, clearOnReboot: range.number(4) == 1,
        passkey: key)
      adminState = 2
      try sendAdmin(command)
    } else if adminState == 3 {
      rangeEnabled = range.number(1) == 1
      senderInterval = UInt32(truncatingIfNeeded: range.number(2) ?? 0)
      finishAdmin(success: rangeEnabled && senderInterval == targetInterval)
    }
  }
  private func read() {
    guard let peripheral, let from else { return }
    if reading {
      pendingRead = true
      return
    }
    reading = true
    peripheral.readValue(for: from)
  }
  private func fail() {
    disconnect()
    status = "BLE-Fehler: Gerät und Meshtastic-App-Verbindung prüfen"
  }
}
extension MeshtasticBluetooth: @preconcurrency CBCentralManagerDelegate {
  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state == .poweredOn {
      scan()
    } else {
      disconnect()
      status =
        central.state == .unauthorized
        ? "Bluetooth-Zugriff nicht erlaubt" : "Bluetooth ist ausgeschaltet / nicht verfügbar"
    }
  }
  func centralManager(
    _ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any], rssi _: NSNumber
  ) {
    guard devices.count < 20, !devices.contains(where: { $0.id == peripheral.identifier }) else {
      return
    }
    devices.append(
      Device(
        id: peripheral.identifier, name: peripheral.name ?? "Meshtastic", peripheral: peripheral))
    // Advertisement RSSI is BLE signal strength, NEVER the LoRa measurement.
  }
  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    guard self.peripheral === peripheral else { return }
    status = "Gerätekonfiguration lesen …"
    peripheral.discoverServices([service])
  }
  func centralManager(
    _ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?
  ) { if self.peripheral === peripheral { fail() } }
  func centralManager(
    _ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?
  ) { if self.peripheral === peripheral { disconnect() } }
}
extension MeshtasticBluetooth: @preconcurrency CBPeripheralDelegate {
  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    guard self.peripheral === peripheral else { return }
    guard error == nil, let s = peripheral.services?.first(where: { $0.uuid == service }) else {
      fail()
      return
    }
    peripheral.discoverCharacteristics([fromID, toID, notifyID], for: s)
  }
  func peripheral(
    _ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?
  ) {
    guard self.peripheral === peripheral else { return }
    guard error == nil, let c = service.characteristics else {
      fail()
      return
    }
    from = c.first { $0.uuid == fromID }
    to = c.first { $0.uuid == toID }
    notify = c.first { $0.uuid == notifyID }
    guard let from, let to, let notify, from.properties.contains(.read),
      to.properties.contains(.write), notify.properties.contains(.notify)
    else {
      fail()
      return
    }
    // Subscribe BEFORE draining to avoid the empty-queue/notification race.
    peripheral.setNotifyValue(true, for: notify)
  }
  func peripheral(
    _ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic,
    error: Error?
  ) {
    guard self.peripheral === peripheral else { return }
    guard error == nil, characteristic.isNotifying, let to else {
      fail()
      return
    }
    nonce = UInt32.random(in: 1...UInt32.max)
    // Only a read-config request. No radio, channel, admin or firmware writes.
    peripheral.writeValue(ProtoMessage.configRequest(nonce), for: to, type: .withResponse)
  }
  func peripheral(
    _ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?
  ) {
    guard self.peripheral === peripheral else { return }
    if error != nil {
      fail()
    } else {
      if adminState == 2 {
        adminState = 3
        do { try sendAdmin(RangeAdmin.getRange) } catch { finishAdmin(success: false) }
      }
      read()
    }
  }
  func peripheral(
    _ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?
  ) {
    guard self.peripheral === peripheral else { return }
    guard error == nil else {
      fail()
      return
    }
    if characteristic.uuid == notifyID {
      read()
      return
    }
    guard characteristic.uuid == fromID else { return }
    reading = false
    guard let data = characteristic.value, !data.isEmpty else {
      if configurationComplete {
        ready = true
        timeout?.cancel()
        status = "Verbunden · Konfiguration vollständig"
      }
      if pendingRead {
        pendingRead = false
        read()
      }
      return
    }
    do {
      let frame = try ProtoMessage(data)
      if let config = try frame.message(5), let lora = try config.message(6) {
        region = lora.number(7)
      }
      try adminReply(frame)
      if let info = try frame.message(3), let n = info.number(1), n <= UInt32.max {
        node = UInt32(n)
      }
      if let meta = try frame.message(13) { firmware = meta.string(1) }
      if let module = try frame.message(9), let range = try module.message(5) {
        rangeEnabled = range.number(1) == 1
        senderInterval = UInt32(truncatingIfNeeded: range.number(2) ?? 0)
      }
      if frame.number(7) == UInt64(nonce) { configurationComplete = true }
      if frame.number(8) == 1 {
        fail()
        return
      }
      if ready, let packet = try RangeProtocol.packet(data) { onPacket?(packet) }
    } catch {
      fail()
      return
    }
    read()
  }
}
