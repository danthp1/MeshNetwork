import FieldCore
import XCTest

@testable import MeshNetworkField

final class FieldSimulationTests: XCTestCase {
  @MainActor func testSimulationCannotOverwritePendingGenuineMeasurements() {
    let model = FieldModel()
    let session = SessionRow(
      id: UUID(), projectID: UUID(), ownerID: UUID(), name: "Echter Test", status: "running",
      senderNodeID: 123, latitude: 52.51, longitude: 13.4, recordingKind: "live")
    model.session = session
    model.role = .walker
    model.recording = true
    model.ble.onPacket?(RangePacket(sender: 123, sequence: 1, receivedAt: Date(), rssi: -80))
    model.pause()
    XCTAssertEqual(model.pendingCount, 1)
    model.startDemo()
    XCTAssertFalse(model.demo)
    XCTAssertEqual(model.session?.id, session.id)
    XCTAssertEqual(model.ledger.samples.first?.source, "ble")
    XCTAssertEqual(model.pendingCount, 1)
    XCTAssertNotNil(model.error)
  }

  @MainActor func testBackendRejectsSyntheticSamplesBeforeNetworkWrite() async {
    let model = FieldModel()
    model.startDemo()
    do {
      try await model.backend.save(model.ledger.samples, user: UUID())
      XCTFail("Demo samples must never reach a real Supabase write")
    } catch {
      XCTAssertEqual(model.pendingCount, 0)
    }
  }

  @MainActor func testAutomaticSimulationPausesAndResumesWithoutRealOutbox() async throws {
    let model = FieldModel()
    model.startDemo()
    model.startSimulation()
    defer { model.pause() }
    try await Task.sleep(for: .milliseconds(150))
    XCTAssertTrue(model.recording)
    XCTAssertFalse(model.ledger.samples.isEmpty)
    XCTAssertTrue(model.ledger.samples.allSatisfy { $0.source == "demo" && $0.position != nil })
    XCTAssertEqual(model.pendingCount, 0)
    XCTAssertFalse(model.canRecord)
    model.pause()
    let count = model.ledger.samples.count
    let sequence = model.ledger.samples.last?.sequence
    try await Task.sleep(for: .milliseconds(1100))
    XCTAssertEqual(model.ledger.samples.count, count)
    model.startSimulation()
    try await Task.sleep(for: .milliseconds(150))
    XCTAssertGreaterThan(model.ledger.samples.count, count)
    XCTAssertGreaterThan(model.ledger.samples.last?.sequence ?? 0, sequence ?? 0)
    XCTAssertEqual(model.pendingCount, 0)
  }

  @MainActor func testGPSAnchorsAtFirstFixAndRejectsStaleFixes() {
    let model = FieldModel()
    model.startDemo()
    model.chooseSimulationMode(.gps)
    // Exercise the same location callback without requesting test-runner GPS permission.
    model.simulationWaitingForGPS = true
    let point = GeoPoint(latitude: 48.137, longitude: 11.575)
    model.gps.onFix?(GPSFix(point: point, accuracy: 5, time: Date().addingTimeInterval(-60)))
    XCTAssertTrue(model.simulationWaitingForGPS)
    XCTAssertTrue(model.ledger.samples.isEmpty)
    model.gps.onFix?(GPSFix(point: point, accuracy: 5, time: Date()))
    defer { model.pause() }
    XCTAssertEqual(model.center, point)
    XCTAssertTrue(model.recording)
    XCTAssertFalse(model.simulationWaitingForGPS)
    XCTAssertEqual(model.ledger.samples.first?.source, "demo")
    XCTAssertEqual(model.pendingCount, 0)
    let second = point.offset(east: 20, north: 0)
    model.gps.onFix?(GPSFix(point: second, accuracy: 5, time: Date()))
    XCTAssertEqual(model.center, point)
    model.pause()
    let count = model.ledger.samples.count
    model.gps.onFix?(GPSFix(point: second, accuracy: 5, time: Date()))
    XCTAssertEqual(model.ledger.samples.count, count)
  }

  @MainActor func testGPSDenialCancelsWaitingAndModeSwitchIsBlockedWhileWaiting() {
    let model = FieldModel()
    model.startDemo()
    model.chooseSimulationMode(.gps)
    model.simulationWaitingForGPS = true
    model.chooseSimulationMode(.automatic)
    XCTAssertEqual(model.simulationMode, .gps)
    model.gps.onUnavailable?()
    XCTAssertFalse(model.simulationWaitingForGPS)
    XCTAssertFalse(model.recording)
    XCTAssertNotNil(model.error)
    model.chooseSimulationMode(.automatic)
    XCTAssertEqual(model.simulationMode, .automatic)
    XCTAssertTrue(model.ledger.samples.isEmpty)
  }

  @MainActor func testDemoExitCancelsTimerAndRestoresRole() async throws {
    let model = FieldModel()
    model.chooseRole(.tester)
    model.startDemo()
    model.startSimulation()
    try await Task.sleep(for: .milliseconds(150))
    model.leaveDemo()
    XCTAssertFalse(model.demo)
    XCTAssertFalse(model.recording)
    XCTAssertEqual(model.role, .tester)
    XCTAssertNil(model.session)
    try await Task.sleep(for: .milliseconds(1100))
    XCTAssertTrue(model.ledger.samples.isEmpty)
    XCTAssertTrue(model.track.isEmpty)
    XCTAssertEqual(model.pendingCount, 0)
  }

  @MainActor func testSimulationCapacityPausesWithoutAnOutboxWrite() {
    let model = FieldModel()
    model.startDemo()
    model.chooseSimulationMode(.gps)
    model.simulationWaitingForGPS = true
    let fix = GPSFix(point: GeoPoint(latitude: 52.51, longitude: 13.4), accuracy: 5, time: Date())
    model.gps.onFix?(fix)
    let sample = model.ledger.samples[0]
    model.ledger.samples = Array(repeating: sample, count: 4096)
    model.gps.onFix?(GPSFix(point: fix.point, accuracy: 5, time: Date()))
    XCTAssertFalse(model.recording)
    XCTAssertNotNil(model.error)
    XCTAssertEqual(model.ledger.samples.count, 4096)
    XCTAssertEqual(model.pendingCount, 0)
  }
}
