import Foundation

public enum FieldError: Error { case invalid, capacity }
public struct GeoPoint: Codable, Equatable, Sendable {
  public var latitude: Double
  public var longitude: Double
  public init(latitude: Double, longitude: Double) {
    self.latitude = latitude
    self.longitude = longitude
  }
  public var valid: Bool {
    latitude.isFinite && longitude.isFinite && abs(latitude) <= 85 && abs(longitude) <= 180
  }
  public func offset(east: Double, north: Double) -> GeoPoint {
    let d = hypot(east, north) / 6_371_008.8
    let b = atan2(east, north)
    let p = latitude * .pi / 180
    let l = longitude * .pi / 180
    let p2 = asin(sin(p) * cos(d) + cos(p) * sin(d) * cos(b))
    let l2 = l + atan2(sin(b) * sin(d) * cos(p), cos(d) - sin(p) * sin(p2))
    return GeoPoint(
      latitude: p2 * 180 / .pi,
      longitude: (l2 * 180 / .pi + 540).truncatingRemainder(dividingBy: 360) - 180)
  }
  public func distance(to other: GeoPoint) -> Double {
    let p = latitude * .pi / 180
    let q = other.latitude * .pi / 180
    let h =
      pow(sin((q - p) / 2), 2) + cos(p) * cos(q)
      * pow(sin((other.longitude - longitude) * .pi / 360), 2)
    return 6_371_008.8 * 2 * atan2(sqrt(max(0, h)), sqrt(max(0, 1 - h)))
  }
  public var square: [GeoPoint] {
    [(-1000.0, 1000.0), (1000, 1000), (1000, -1000), (-1000, -1000), (-1000, 1000)].map {
      offset(east: $0.0, north: $0.1)
    }
  }
}
public struct GPSFix: Codable, Equatable, Sendable {
  public var point: GeoPoint
  public var accuracy: Double?
  public var time: Date
  public init(point: GeoPoint, accuracy: Double?, time: Date) {
    self.point = point
    self.accuracy = accuracy
    self.time = time
  }
  public var valid: Bool {
    point.valid && (accuracy == nil || (accuracy!.isFinite && accuracy! >= 0 && accuracy! <= 50))
  }
}
public enum FieldRole: String, Codable, CaseIterable, Sendable { case tester, walker }
public struct RangePacket: Equatable, Sendable {
  public var sender: UInt32
  public var packetID: UInt32
  public var sequence: UInt32
  public var receivedAt: Date?
  public var rssi: Int?
  public var snr: Double?
  public var hopLimit: UInt32
  public init(
    sender: UInt32, packetID: UInt32 = 0, sequence: UInt32, receivedAt: Date? = nil,
    rssi: Int? = nil, snr: Double? = nil, hopLimit: UInt32 = 0
  ) {
    self.sender = sender
    self.packetID = packetID
    self.sequence = sequence
    self.receivedAt = receivedAt
    self.rssi = rssi
    self.snr = snr
    self.hopLimit = hopLimit
  }
}
public struct FieldSample: Codable, Equatable, Identifiable, Sendable {
  public var id: UUID
  public var sessionID: UUID
  public var segmentID: UUID
  public var sender: UInt32
  public var packetID: UInt32
  public var sequence: UInt32
  public var observedAt: Date
  public var radioTime: Date?
  public var position: GPSFix?
  public var rssi: Int?
  public var snr: Double?
  public var source: String
  public init(
    sessionID: UUID, segmentID: UUID, packet: RangePacket, observedAt: Date, fix: GPSFix?,
    source: String = "ble"
  ) {
    id = UUID()
    self.sessionID = sessionID
    self.segmentID = segmentID
    sender = packet.sender
    packetID = packet.packetID
    sequence = packet.sequence
    self.observedAt = observedAt
    radioTime = packet.receivedAt
    rssi = packet.rssi
    snr = packet.snr
    self.source = source
    // Do not attach today's GPS to a queued/historical packet or unknown radio clock.
    position = fix.flatMap { f in
      guard f.valid, f.accuracy != nil, let t = packet.receivedAt,
        abs(t.timeIntervalSince(f.time)) <= 10,
        abs(observedAt.timeIntervalSince(t)) <= 15
      else { return nil }
      return f
    }
  }
  public var valid: Bool {
    sender > 0 && observedAt.timeIntervalSince1970.isFinite
      && (radioTime == nil || radioTime!.timeIntervalSince1970.isFinite)
      && (position == nil || position!.valid) && (rssi == nil || (-200 ... -1).contains(rssi!))
      && (snr == nil || (snr!.isFinite && (-100...100).contains(snr!)))
      && ["ble", "csv", "demo"].contains(source)
  }
}
public struct FieldLedger: Codable, Sendable {
  public var samples: [FieldSample] = []
  public init() {}
  public mutating func append(_ sample: FieldSample) throws -> Bool {
    guard sample.valid else { throw FieldError.invalid }
    if samples.contains(where: {
      $0.sessionID == sample.sessionID && $0.segmentID == sample.segmentID
        && $0.sender == sample.sender && $0.sequence == sample.sequence
    }) {
      return false
    }
    guard samples.count < 4096 else { throw FieldError.capacity }
    samples.append(sample)
    return true
  }
  public var sequenceGaps: Int {
    Dictionary(grouping: samples, by: { "\($0.sessionID)/\($0.segmentID)/\($0.sender)" }).values
      .reduce(0) { n, rows in
        let sequences = Set(rows.map(\.sequence))
        guard let first = sequences.min(), let last = sequences.max() else { return n }
        return n + Int(UInt64(last) - UInt64(first) + 1) - sequences.count
      }
  }
  public var csv: String {
    let date = ISO8601DateFormatter()
    let header =
      "id,session_id,segment_id,from,sequence,observed_at,radio_time,rx_lat,rx_long,accuracy_m,rx_rssi,rx_snr,source\n"
    return header
      + samples.map { s in
        [
          s.id.uuidString, s.sessionID.uuidString, s.segmentID.uuidString,
          String(s.sender), String(s.sequence), date.string(from: s.observedAt),
          s.radioTime.map(date.string) ?? "",
          s.position.map { String($0.point.latitude) } ?? "",
          s.position.map { String($0.point.longitude) } ?? "",
          s.position?.accuracy.map { String($0) } ?? "", s.rssi.map(String.init) ?? "",
          s.snr.map { String($0) } ?? "", s.source,
        ].joined(separator: ",")
      }.joined(separator: "\n")
  }
}

// Small independent protobuf wire reader for documented Meshtastic API fields.
// Not a copy of firmware/SDK source. Unknown fields (including channel keys) are skipped.
public struct ProtoMessage {
  private var fields: [Int: [(Int, Data)]] = [:]
  public init(_ data: Data) throws {
    guard data.count <= 512 else { throw FieldError.invalid }
    let bytes = Array(data)
    var i = 0
    func varint() throws -> UInt64 {
      var value: UInt64 = 0
      for shift in stride(from: 0, through: 63, by: 7) {
        guard i < bytes.count else { throw FieldError.invalid }
        let b = bytes[i]
        i += 1
        if shift == 63 && b > 1 { throw FieldError.invalid }
        value |= UInt64(b & 127) << shift
        if b < 128 { return value }
      }
      throw FieldError.invalid
    }
    while i < bytes.count {
      let tag = try varint()
      let number = Int(tag >> 3)
      let wire = Int(tag & 7)
      guard number > 0 else { throw FieldError.invalid }
      let value: Data
      if wire == 0 {
        let v = try varint()
        value = withUnsafeBytes(of: v.littleEndian) { Data($0) }
      } else {
        let size: Int
        switch wire {
        case 1: size = 8
        case 5: size = 4
        case 2:
          let count = try varint()
          guard count <= UInt64(bytes.count) else { throw FieldError.invalid }
          size = Int(count)
        default: throw FieldError.invalid
        }
        guard size >= 0 && size <= bytes.count - i else { throw FieldError.invalid }
        value = Data(bytes[i..<i + size])
        i += size
      }
      fields[number, default: []].append((wire, value))
    }
  }
  public func bytes(_ n: Int) -> Data? {
    guard fields[n]?.count == 1 else { return nil }
    return fields[n]?.last.flatMap { $0.0 == 2 ? $0.1 : nil }
  }
  public func number(_ n: Int, wire expected: Int? = nil) -> UInt64? {
    guard fields[n]?.count == 1, let (wire, data) = fields[n]?.last, [0, 1, 5].contains(wire),
      expected == nil || wire == expected
    else { return nil }
    return data.enumerated().reduce(0) { $0 | UInt64($1.element) << ($1.offset * 8) }
  }
  public func string(_ n: Int) -> String? { bytes(n).flatMap { String(data: $0, encoding: .utf8) } }
  public func message(_ n: Int) throws -> ProtoMessage? { try bytes(n).map(ProtoMessage.init) }
  public static func configRequest(_ nonce: UInt32) -> Data {
    var result: [UInt8] = [24]
    var v = nonce
    while v > 127 {
      result.append(UInt8(v & 127) | 128)
      v >>= 7
    }
    result.append(UInt8(v))
    return Data(result)
  }
}
public enum RangeProtocol {
  public static func sequence(_ text: String) -> UInt32? {
    guard text.count <= 32, text.hasPrefix("seq ") else { return nil }
    let suffix = text.dropFirst(4)
    guard !suffix.isEmpty && suffix.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
    return UInt32(suffix)
  }
  public static func packet(_ data: Data) throws -> RangePacket? {
    let envelope = try ProtoMessage(data)
    guard let p = try envelope.message(2), let decoded = try p.message(4),
      decoded.number(1, wire: 0) == 66,
      let text = decoded.string(2), let sequence = sequence(text), let from = p.number(1, wire: 5),
      from > 0, from <= UInt32.max,
      (p.number(14, wire: 0) ?? 0) == 0, ![5, 6, 7].contains(p.number(21, wire: 0) ?? 0),
      (p.number(15, wire: 0) ?? 0) <= (p.number(9, wire: 0) ?? 0)
    else { return nil }
    let rx = p.number(7, wire: 5).flatMap { $0 > 0 ? Date(timeIntervalSince1970: Double($0)) : nil }
    let rssi = p.number(12, wire: 0).map { Int(Int32(truncatingIfNeeded: $0)) }.flatMap {
      (-200 ... -1).contains($0) ? $0 : nil
    }
    let snr = p.number(8, wire: 5).map { Double(Float(bitPattern: UInt32(truncatingIfNeeded: $0))) }
      .flatMap { $0.isFinite && (-100...100).contains($0) ? $0 : nil }
    return RangePacket(
      sender: UInt32(from), packetID: UInt32(truncatingIfNeeded: p.number(6, wire: 5) ?? 0),
      sequence: sequence,
      receivedAt: rx, rssi: rssi, snr: snr,
      hopLimit: UInt32(truncatingIfNeeded: p.number(9, wire: 0) ?? 0))
  }
  public static func firmwareSupportsRangeTest(_ version: String?) -> Bool? {
    guard let version else { return nil }
    let pieces = version.split(separator: ".")
    guard pieces.count >= 3, let major = Int(pieces[0]), let minor = Int(pieces[1]),
      let patch = Int(pieces[2]), major >= 0, minor >= 0, patch >= 0
    else { return nil }
    return major == 2 && minor < 8
  }
}
