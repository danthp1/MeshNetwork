import XCTest

@testable import FieldCore

final class SignalSimulationTests: XCTestCase {
  func testVirtualWalkerStaysInsideExactTestSquare() {
    let center = GeoPoint(latitude: 52.51, longitude: 13.4)
    let grid = FieldGrid(center: GeoPoint(latitude: 52.51, longitude: 13.4))
    for step in 0..<520 {
      XCTAssertNotNil(grid.cell(at: SignalSimulation.point(step: step, center: center)))
    }
  }
  func testSyntheticSignalIsBoundedAndReproducible() {
    XCTAssertEqual(
      SignalSimulation.rssi(distance: 100, step: 7), SignalSimulation.rssi(distance: 100, step: 7))
    for step in 0..<100 {
      XCTAssertTrue(
        (-125 ... -45).contains(SignalSimulation.rssi(distance: Double(step) * 30, step: step)))
    }
  }
  func testDemoCSVCannotBeReimportedAsAFieldMeasurement() throws {
    let now = Date()
    var ledger = FieldLedger()
    try ledger.append(
      FieldSample(
        sessionID: UUID(), segmentID: UUID(),
        packet: RangePacket(sender: 123, sequence: 1, receivedAt: now, rssi: -80),
        observedAt: now, fix: nil, source: "demo"))
    XCTAssertTrue(ledger.csv.contains(",demo"))
    XCTAssertThrowsError(try RangeCSV.parse(Data(ledger.csv.utf8), session: UUID()))
  }
}
