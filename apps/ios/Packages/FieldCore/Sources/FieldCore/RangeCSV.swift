import Foundation

public enum RangeCSV {
  public static func senderID(_ value: String) -> UInt32? {
    if let decimal = UInt32(value) { return decimal }
    if let signed = Int32(value), signed < 0 { return UInt32(bitPattern: signed) }
    if value.first == "!", value.count == 9 { return UInt32(value.dropFirst(), radix: 16) }
    return nil
  }
  public static func parse(_ data: Data, session: UUID, now: Date = Date()) throws -> [FieldSample]
  {
    guard data.count <= 2_097_152, let text = String(data: data, encoding: .utf8) else {
      throw FieldError.invalid
    }
    var rows = [[String]]()
    var row = [String]()
    var value = ""
    var quoted = false
    let chars = Array(text)
    var i = 0
    while i < chars.count {
      let c = chars[i]
      if c == "\"" {
        if quoted && i + 1 < chars.count && chars[i + 1] == "\"" {
          value.append(c)
          i += 1
        } else {
          quoted.toggle()
        }
      } else if c == "," && !quoted {
        row.append(value)
        value = ""
      } else if c == "\n" && !quoted {
        row.append(value.trimmingCharacters(in: .newlines))
        if row != [""] { rows.append(row) }
        row = []
        value = ""
      } else {
        value.append(c)
      }
      guard rows.count <= 4096, value.count <= 512, row.count <= 32 else {
        throw FieldError.capacity
      }
      i += 1
    }
    guard !quoted else { throw FieldError.invalid }
    row.append(value.trimmingCharacters(in: .newlines))
    if row != [""] { rows.append(row) }
    guard let rawHeader = rows.first, rows.count >= 2 else { throw FieldError.invalid }
    let header = rawHeader.map { $0.lowercased().trimmingCharacters(in: .whitespacesAndNewlines) }
    guard Set(header).count == header.count, header.allSatisfy({ !$0.isEmpty }) else {
      throw FieldError.invalid
    }
    let segment = UUID()
    let date = ISO8601DateFormatter()
    return try rows.dropFirst().map { row in
      guard row.count == header.count else { throw FieldError.invalid }
      let values = Dictionary(uniqueKeysWithValues: zip(header, row))
      // Do not relabel exported artificial RSSI as a genuine CSV field measurement.
      guard values["source"]?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() != "demo"
      else { throw FieldError.invalid }
      for key in ["rx_rssi", "rx rssi", "rx_snr", "rx snr", "accuracy_m"] {
        if let raw = values[key], !raw.isEmpty, Double(raw) == nil { throw FieldError.invalid }
      }
      for key in ["rx_rssi", "rx rssi"] {
        if let raw = values[key], !raw.isEmpty, Int(raw) == nil { throw FieldError.invalid }
      }
      guard let sender = values["from"].flatMap(senderID), sender > 0,
        let seq = values["sequence"].flatMap(UInt32.init)
          ?? values["payload"].flatMap(RangeProtocol.sequence)
      else { throw FieldError.invalid }
      let radioTime = (values["radio_time"] ?? values["time"]).flatMap { date.date(from: $0) }
      let rssi = (values["rx_rssi"] ?? values["rx rssi"]).flatMap(Int.init)
      let snr = (values["rx_snr"] ?? values["rx snr"]).flatMap(Double.init)
      let packet = RangePacket(
        sender: sender, sequence: seq, receivedAt: radioTime, rssi: rssi, snr: snr)
      var sample = FieldSample(
        sessionID: session, segmentID: segment, packet: packet, observedAt: now, fix: nil,
        source: "csv")
      let latitude = values["rx_lat"] ?? values["rx lat"]
      let longitude = values["rx_long"] ?? values["rx long"]
      if let lat = latitude, let lon = longitude, !lat.isEmpty || !lon.isEmpty {
        guard let p = Double(lat), let q = Double(lon) else { throw FieldError.invalid }
        sample.position = GPSFix(
          point: GeoPoint(latitude: p, longitude: q),
          accuracy: values["accuracy_m"].flatMap(Double.init), time: radioTime ?? now)
      }
      guard sample.valid else { throw FieldError.invalid }
      return sample
    }
  }
}
