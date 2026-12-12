import FieldCore
import XCTest

@testable import MeshNetworkField

final class FieldWireTests: XCTestCase {
  func testSampleSerializationKeepsDatabaseNamesAndActorBinding() throws {
    let user = UUID()
    let s = FieldSample(
      sessionID: UUID(), segmentID: UUID(),
      packet: RangePacket(sender: 123, sequence: 10, rssi: -90, snr: 0), observedAt: Date(),
      fix: nil)
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .iso8601
    let raw = try encoder.encode(SampleRow(s, user: user))
    let object = try XCTUnwrap(JSONSerialization.jsonObject(with: raw) as? [String: Any])
    XCTAssertEqual(object["sender_node_id"] as? Int, 123)
    XCTAssertEqual((object["user_id"] as? String)?.lowercased(), user.uuidString.lowercased())
    XCTAssertEqual(object["snr_db"] as? Double, 0)
    XCTAssertNil(object["server_order"])
    XCTAssertNil(object["senderNodeID"])
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .iso8601
    XCTAssertEqual(try decoder.decode(SampleRow.self, from: raw).sample.sequence, 10)
  }
  func testTrackSerializationKeepsSnakeCaseFields() throws {
    let row = TrackRow(
      id: UUID(), sessionID: UUID(), latitude: 52.5, longitude: 13.4, accuracyM: 5,
      observedAt: Date())
    let object = try XCTUnwrap(
      JSONSerialization.jsonObject(with: JSONEncoder().encode(row)) as? [String: Any])
    XCTAssertEqual(object["accuracy_m"] as? Double, 5)
    XCTAssertNotNil(object["session_id"])
    XCTAssertNil(object["sessionID"])
  }
  func testSessionDecodingUsesExistingDatabaseDTO() throws {
    let id = UUID()
    let project = UUID()
    let owner = UUID()
    let raw = try JSONSerialization.data(withJSONObject: [
      "id": id.uuidString, "project_id": project.uuidString, "owner_id": owner.uuidString,
      "name": "Range Test", "status": "running", "sender_node_id": 123, "latitude": 52.5,
      "longitude": 13.4, "recording_kind": "live",
    ])
    let row = try JSONDecoder().decode(SessionRow.self, from: raw)
    XCTAssertEqual(row.projectID, project)
    XCTAssertEqual(row.senderNodeID, 123)
    XCTAssertTrue(row.center?.valid == true)
  }
}
