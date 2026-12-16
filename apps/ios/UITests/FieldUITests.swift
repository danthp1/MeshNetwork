import XCTest

final class FieldUITests: XCTestCase {
  func testVisibleCreateTestFormWithoutBluetooth() {
    let app = XCUIApplication()
    app.launchArguments = ["--lobby-preview", "--no-mapbox"]
    app.launch()
    let create = app.buttons["new-test"]
    XCTAssertTrue(create.waitForExistence(timeout: 10))
    XCTAssertTrue(create.isEnabled)
    XCTAssertTrue(app.buttons["join-test"].isEnabled)
    create.tap()
    XCTAssertTrue(app.textFields["test-name"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["create-test-submit"].isEnabled)
    XCTAssertTrue(app.buttons["Abbrechen"].exists)
  }
  func testAutomaticSimulationStartPauseAndReset() {
    let app = XCUIApplication()
    app.launchArguments = ["--demo", "--no-mapbox"]
    app.launch()
    let record = app.buttons["record"]
    XCTAssertTrue(record.waitForExistence(timeout: 10))
    record.tap()
    XCTAssertTrue(app.staticTexts["Simulation läuft"].waitForExistence(timeout: 5))
    XCTAssertFalse(app.buttons["simulation-reset"].isEnabled)
    record.tap()
    XCTAssertTrue(app.staticTexts["Simulation bereit / pausiert"].waitForExistence(timeout: 5))
    XCTAssertEqual(record.label, "Simulation fortsetzen")
    app.buttons["simulation-reset"].tap()
    XCTAssertTrue(app.staticTexts["0 Pakete"].exists)
    XCTAssertEqual(record.label, "Simulation starten")
  }

  func testDemoHasHonestMetricsAndNoBluetoothOrRecordingClaim() {
    let app = XCUIApplication()
    app.launchArguments = ["--demo", "--no-mapbox"]
    app.launch()
    XCTAssertTrue(app.staticTexts["DEMO · keine Feldmessung"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["16 Pakete"].exists)
    XCTAssertTrue(app.buttons["record"].isEnabled)
    XCTAssertTrue(app.staticTexts["2 × 2 km · Karte noch nicht konfiguriert"].exists)
    XCTAssertTrue(app.buttons["nav-settings"].exists)
    app.buttons["nav-measurements"].tap()
    XCTAssertTrue(app.staticTexts["Simulierte Pakete"].exists)
  }
  func testFloatingNavigationAndRoleSettings() {
    let app = XCUIApplication()
    app.launchArguments = ["--demo", "--no-mapbox"]
    app.launch()
    XCTAssertTrue(app.buttons["nav-settings"].waitForExistence(timeout: 10))
    app.buttons["nav-settings"].tap()
    XCTAssertTrue(app.staticTexts["Meine Rolle"].exists)
    app.segmentedControls["role-picker"].buttons["Fester Tester"].tap()
    app.buttons["nav-test"].tap()
    XCTAssertTrue(app.staticTexts["Fester Tester"].exists)
    app.buttons["nav-settings"].tap()
    app.buttons["Bluetooth und GPS"].tap()
    XCTAssertTrue(app.staticTexts["Dein Meshtastic-Gerät"].exists)
  }
  func testLoginDoesNotInventConnection() {
    let app = XCUIApplication()
    app.launch()
    XCTAssertTrue(app.buttons["demo"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.secureTextFields["password"].exists)
    XCTAssertFalse(app.buttons["auth-submit"].isEnabled)
  }
  func testRegistrationUsesLabeledSecureFields() {
    let app = XCUIApplication()
    app.launch()
    XCTAssertTrue(app.buttons["demo"].waitForExistence(timeout: 10))
    app.segmentedControls.buttons["Registrieren"].tap()
    XCTAssertTrue(app.secureTextFields["confirm-password"].exists)
    XCTAssertFalse(app.buttons["auth-submit"].isEnabled)
  }
}
