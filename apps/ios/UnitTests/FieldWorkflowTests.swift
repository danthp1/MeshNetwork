import FieldCore
import XCTest

@testable import MeshNetworkField

final class FieldWorkflowTests: XCTestCase {
  @MainActor private func simulationModel() -> FieldModel {
    let model = FieldModel(backend: FieldBackend(client: nil))
    let user = UUID()
    let owner = UUID()
    let session = SessionRow(
      id: UUID(), projectID: UUID(), ownerID: owner,
      name: "Shared simulation", status: "running", senderNodeID: 123,
      latitude: 52.51, longitude: 13.4, recordingKind: "simulation", workflowVersion: 2)
    model.userID = user
    model.session = session
    model.center = session.center
    model.role = .walker
    model.participants = [
      ParticipantRow(
        sessionID: session.id, userID: owner, role: .tester, state: "recording", revision: 1,
        updatedAt: Date()),
      ParticipantRow(
        sessionID: session.id, userID: user, role: .walker, state: "recording", revision: 1,
        updatedAt: Date()),
    ]
    model.chooseSimulationMode(.gps)
    return model
  }
  @MainActor func testSharedSimulationEntersOnlyItsOwnMarkedOutbox() {
    let model = simulationModel()
    model.recording = true
    let fix = GPSFix(point: model.center!, accuracy: 5, time: Date())
    model.gps.onFix?(fix)
    XCTAssertFalse(model.demo)
    XCTAssertTrue(model.sharedSimulation)
    XCTAssertEqual(model.ledger.samples.count, 1)
    XCTAssertEqual(model.ledger.samples.first?.source, "demo")
    XCTAssertEqual(model.ledger.samples.first?.sessionID, model.session?.id)
    XCTAssertEqual(model.pendingCount, 2)
    model.recording = false
  }
  @MainActor func testSharedSimulationRequiresBothRolesRunning() {
    let model = simulationModel()
    model.participants[0].state = "paused"
    model.recording = true
    model.gps.onFix?(GPSFix(point: model.center!, accuracy: 5, time: Date()))
    XCTAssertTrue(model.ledger.samples.isEmpty)
    XCTAssertEqual(model.pendingCount, 0)
    model.recording = false
  }
  @MainActor func testRealBLECannotPolluteSharedSimulation() {
    let model = simulationModel()
    model.recording = true
    model.ble.onPacket?(RangePacket(sender: 123, sequence: 1, receivedAt: Date(), rssi: -90))
    XCTAssertTrue(model.ledger.samples.isEmpty)
    XCTAssertEqual(model.pendingCount, 0)
    XCTAssertFalse(model.canRecord)
    model.recording = false
  }
  @MainActor func testSharedRoleCannotBeChangedByLocalPicker() {
    let model = simulationModel()
    model.chooseRole(.tester)
    XCTAssertEqual(model.role, .walker)
    XCTAssertNotNil(model.error)
  }
  @MainActor func testSharedModeChangeDoesNotEraseStoredPackets() {
    let model = simulationModel()
    model.recording = true
    model.gps.onFix?(GPSFix(point: model.center!, accuracy: 5, time: Date()))
    model.recording = false
    model.chooseSimulationMode(.automatic)
    XCTAssertEqual(model.ledger.samples.count, 1)
    XCTAssertEqual(model.pendingCount, 2)
    XCTAssertFalse(model.canSwitchTest)
  }
  @MainActor func testOfflinePauseRetainsDurableControlCommand() async throws {
    let model = simulationModel()
    model.recording = true
    model.pause()
    try await Task.sleep(for: .milliseconds(100))
    XCTAssertFalse(model.recording)
    XCTAssertEqual(model.pendingCount, 1)
    XCTAssertFalse(model.canSwitchTest)
    XCTAssertTrue(model.syncStatus.contains("Sync unterbrochen"))
  }
  func testDraftDTOAllowsMissingSenderWithoutInventingCoordinates() throws {
    let raw = try JSONSerialization.data(withJSONObject: [
      "id": UUID().uuidString, "project_id": UUID().uuidString, "owner_id": UUID().uuidString,
      "name": "New test", "status": "draft", "recording_kind": "simulation", "workflow_version": 2,
      "sender_node_id": NSNull(), "latitude": NSNull(), "longitude": NSNull(),
    ])
    let session = try JSONDecoder().decode(SessionRow.self, from: raw)
    XCTAssertTrue(session.sharedWorkflow)
    XCTAssertTrue(session.isSimulation)
    XCTAssertNil(session.senderNodeID)
    XCTAssertNil(session.center)
  }
}
