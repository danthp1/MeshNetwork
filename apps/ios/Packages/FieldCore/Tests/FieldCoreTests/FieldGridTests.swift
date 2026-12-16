import XCTest

@testable import FieldCore

final class FieldGridTests: XCTestCase {
  let center = GeoPoint(latitude: 52.51, longitude: 13.4)
  func testGridHasExactExtentAndNarrowLastCell() {
    let grid = FieldGrid(center: center)
    XCTAssertEqual(grid.lines.count, 270)
    let cell = try! XCTUnwrap(grid.cell(at: center.offset(east: 999, north: 999)))
    XCTAssertEqual(cell.row, 133)
    XCTAssertEqual(cell.column, 133)
    let p = grid.polygon(cell)
    XCTAssertEqual(p[0].distance(to: p[1]), 5, accuracy: 0.02)
    XCTAssertEqual(p[0].distance(to: p[3]), 5, accuracy: 0.02)
  }
  func testOutsideDoesNotGainCoverage() {
    let grid = FieldGrid(center: center)
    XCTAssertNil(grid.cell(at: center.offset(east: 1001, north: 0)))
    XCTAssertNil(grid.cell(at: center.offset(east: 0, north: -1001)))
    XCTAssertEqual(grid.cell(at: center)?.column, 66)
  }
  func testOnlyAccurateMeasuredRSSICellsAreFilled() {
    let now = Date()
    let session = UUID()
    let segment = UUID()
    let point = center.offset(east: 2, north: 2)
    func sample(_ accuracy: Double?, _ rssi: Int?) -> FieldSample {
      FieldSample(
        sessionID: session, segmentID: segment,
        packet: RangePacket(sender: 1, sequence: 1, receivedAt: now, rssi: rssi), observedAt: now,
        fix: GPSFix(point: point, accuracy: accuracy, time: now))
    }
    let grid = FieldGrid(center: center)
    XCTAssertEqual(grid.measurements([sample(5, -90)]).count, 1)
    XCTAssertTrue(grid.measurements([sample(30, -90), sample(nil, -90), sample(5, nil)]).isEmpty)
    XCTAssertEqual(FieldGrid.rssiColor(-90), "#d9aa50")
  }
}
