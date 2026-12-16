import XCTest

@testable import FieldCore

final class RangeAdminTests: XCTestCase {
  func testAdminOnlyTargetsLocalNode() throws {
    let radio = try ProtoMessage(
      RangeAdmin.localPacket(admin: RangeAdmin.getRange, node: 123, id: 42))
    let p = try XCTUnwrap(radio.message(1))
    XCTAssertEqual(p.number(1, wire: 5), 123)
    XCTAssertEqual(p.number(2, wire: 5), 123)
    XCTAssertEqual(p.number(9), 0)
    let data = try XCTUnwrap(p.message(4))
    XCTAssertEqual(data.number(1), 6)
    XCTAssertEqual(try data.message(2)?.number(7), 4)
  }
  func testRangeSettingsPreserveOtherFlagsAndPasskey() throws {
    let key = Data([1, 2, 3])
    let admin = try ProtoMessage(
      RangeAdmin.setRange(interval: 60, save: true, clearOnReboot: false, passkey: key))
    let range = try XCTUnwrap(try admin.message(35)?.message(5))
    XCTAssertEqual(range.number(1), 1)
    XCTAssertEqual(range.number(2), 60)
    XCTAssertEqual(range.number(3), 1)
    XCTAssertEqual(range.number(4), 0)
    XCTAssertEqual(admin.bytes(101), key)
  }
  func testCannotWriteUnboundedIntervalOrMissingPasskey() {
    XCTAssertThrowsError(
      try RangeAdmin.setRange(interval: 1, save: false, clearOnReboot: false, passkey: Data([1])))
    XCTAssertThrowsError(
      try RangeAdmin.setRange(interval: 60, save: false, clearOnReboot: false, passkey: Data()))
  }
}
