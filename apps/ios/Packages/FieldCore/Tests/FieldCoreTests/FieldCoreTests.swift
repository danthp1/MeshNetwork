import XCTest

@testable import FieldCore

final class FieldCoreTests: XCTestCase {
  func testCSVSenderSignedFirmwareAndHexIDs() {
    XCTAssertEqual(RangeCSV.senderID("-2147483648"), 2_147_483_648)
    XCTAssertEqual(RangeCSV.senderID("!deadbeef"), 3_735_928_559)
    XCTAssertNil(RangeCSV.senderID("4294967296"))
    XCTAssertNil(RangeCSV.senderID("!invalid!"))
  }
  func testNormalizedDuplicateCSVHeadersAreRejectedWithoutCrash() {
    XCTAssertThrowsError(
      try RangeCSV.parse(Data("from, FROM ,payload\n1,1,seq 1".utf8), session: UUID()))
  }
  func testDuplicateWireScalarAndWrongWireTypeAreNotAccepted() throws {
    let message = try ProtoMessage(Data([13, 1, 0, 0, 0, 13, 2, 0, 0, 0]))
    XCTAssertNil(message.number(1))
    XCTAssertNil(try ProtoMessage(Data([8, 1])).number(1, wire: 5))
  }
  func testSquareOneKilometreEachWay() {
    let p = GeoPoint(latitude: 52.51, longitude: 13.4)
    XCTAssertEqual(p.distance(to: p.offset(east: 1000, north: 0)), 1000, accuracy: 0.01)
    XCTAssertEqual(p.distance(to: p.offset(east: 0, north: -1000)), 1000, accuracy: 0.01)
    XCTAssertEqual(p.square.count, 5)
    XCTAssertEqual(p.square.first, p.square.last)
    for c in p.square { XCTAssertEqual(p.distance(to: c), sqrt(2) * 1000, accuracy: 0.01) }
  }
  func testCoordinateBounds() {
    XCTAssertFalse(GeoPoint(latitude: .nan, longitude: 0).valid)
    XCTAssertFalse(GeoPoint(latitude: 86, longitude: 0).valid)
  }
  func testMissingAndStaleGPSNotAssignedToQueuedPackets() {
    let t = Date()
    let fix = GPSFix(point: GeoPoint(latitude: 52, longitude: 13), accuracy: 5, time: t)
    for radio in [nil, t.addingTimeInterval(-30)] as [Date?] {
      let sample = FieldSample(
        sessionID: UUID(), segmentID: UUID(),
        packet: RangePacket(sender: 1, sequence: 1, receivedAt: radio), observedAt: t, fix: fix)
      XCTAssertNil(sample.position)
    }
    let live = FieldSample(
      sessionID: UUID(), segmentID: UUID(),
      packet: RangePacket(sender: 1, sequence: 1, receivedAt: t), observedAt: t, fix: fix)
    XCTAssertEqual(live.position, fix)
  }
  func testBadAccuracyNotMapped() {
    let t = Date()
    let fix = GPSFix(point: GeoPoint(latitude: 52, longitude: 13), accuracy: 100, time: t)
    XCTAssertNil(
      FieldSample(
        sessionID: UUID(), segmentID: UUID(),
        packet: RangePacket(sender: 1, sequence: 1, receivedAt: t), observedAt: t, fix: fix
      ).position)
  }
  func testDedupAndGapsArePerSenderSegment() throws {
    var ledger = FieldLedger()
    let session = UUID()
    let segment = UUID()
    func sample(_ n: UInt32, sender: UInt32 = 1, segmentID: UUID? = nil) -> FieldSample {
      FieldSample(
        sessionID: session, segmentID: segmentID ?? segment,
        packet: RangePacket(sender: sender, sequence: n), observedAt: Date(), fix: nil)
    }
    XCTAssertTrue(try ledger.append(sample(4)))
    XCTAssertFalse(try ledger.append(sample(4)))
    _ = try ledger.append(sample(6))
    XCTAssertEqual(ledger.sequenceGaps, 1)
    _ = try ledger.append(sample(5))
    XCTAssertEqual(ledger.sequenceGaps, 0)
    _ = try ledger.append(sample(1, segmentID: UUID()))
    _ = try ledger.append(sample(100, sender: 2))
    XCTAssertEqual(ledger.sequenceGaps, 0)
  }
  func testSequenceAndFirmware() {
    for s in ["seq -1", "seq  1", "seq 1x", "seq 4294967296", "hello 1"] {
      XCTAssertNil(RangeProtocol.sequence(s))
    }
    XCTAssertEqual(RangeProtocol.sequence("seq 123"), 123)
    XCTAssertEqual(RangeProtocol.firmwareSupportsRangeTest("2.7.15"), true)
    XCTAssertEqual(RangeProtocol.firmwareSupportsRangeTest("2.8.0"), false)
    XCTAssertNil(RangeProtocol.firmwareSupportsRangeTest(nil))
  }
  func testMalformedWireDoesNotCrash() {
    for bytes in [
      [0], [18, 255], [18, 255, 255, 255, 255, 255, 255, 255, 255, 255, 1], [15], [128], [9, 1],
    ] as [[UInt8]] {
      XCTAssertThrowsError(try ProtoMessage(Data(bytes)))
    }
    XCTAssertThrowsError(try ProtoMessage(Data(repeating: 0, count: 513)))
    XCTAssertEqual(ProtoMessage.configRequest(123), Data([24, 123]))
  }
  func testRangeWireParsingAndMQTTExcluded() throws {
    let payload = Data([8, 66, 18, 5] + Array("seq 1".utf8))
    var packet = Data([13, 1, 0, 0, 0, 34, UInt8(payload.count)])
    packet.append(payload)
    var envelope = Data([18, UInt8(packet.count)])
    envelope.append(packet)
    XCTAssertEqual(try RangeProtocol.packet(envelope)?.sequence, 1)
    packet.append(contentsOf: [112, 1])
    envelope = Data([18, UInt8(packet.count)])
    envelope.append(packet)
    XCTAssertNil(try RangeProtocol.packet(envelope))
  }
  func testCSVIsExplicitImportAndPreservesMissingSignal() throws {
    let csv = "time,from,rx lat,rx long,rx snr,payload\n12:01:02,12,52.5,13.4,-3,\"seq 42\"\n"
    let rows = try RangeCSV.parse(Data(csv.utf8), session: UUID())
    XCTAssertEqual(rows.count, 1)
    XCTAssertEqual(rows[0].source, "csv")
    XCTAssertNil(rows[0].rssi)
    XCTAssertNil(rows[0].radioTime)
    XCTAssertNil(rows[0].position?.accuracy)
    XCTAssertEqual(rows[0].position?.point.latitude, 52.5)
  }
  func testCSVRejectsMalformedAndImpossibleCoordinates() {
    for s in [
      "from,payload\n1,\"seq 1", "from,from,payload\n1,1,seq 1", "from,payload\n1,seq -1",
      "from,payload,rx lat,rx long\n1,seq 1,91,13",
    ] {
      XCTAssertThrowsError(try RangeCSV.parse(Data(s.utf8), session: UUID()))
    }
  }
  func testExportRoundtrip() throws {
    var ledger = FieldLedger()
    _ = try ledger.append(
      FieldSample(
        sessionID: UUID(), segmentID: UUID(),
        packet: RangePacket(sender: 5, sequence: 10, rssi: -90), observedAt: Date(), fix: nil))
    let rows = try RangeCSV.parse(Data(ledger.csv.utf8), session: UUID())
    XCTAssertEqual(rows[0].rssi, -90)
    XCTAssertNil(rows[0].position)
  }
}
