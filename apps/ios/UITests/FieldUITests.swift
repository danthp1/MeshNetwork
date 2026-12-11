import XCTest

final class FieldUITests: XCTestCase {
  func testDemoHasHonestMetricsAndNoBluetoothOrRecordingClaim() {
    let app = XCUIApplication()
    app.launchArguments = ["--demo", "--no-mapbox"]
    app.launch()
    XCTAssertTrue(app.staticTexts["DEMO · keine Feldmessung"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["16 Pakete"].exists)
    XCTAssertFalse(app.buttons["record"].isEnabled)
    XCTAssertTrue(app.staticTexts["2 × 2 km · Karte noch nicht konfiguriert"].exists)
    XCTAssertTrue(app.buttons["nav-settings"].exists)
    app.buttons["nav-measurements"].tap()
    XCTAssertTrue(app.staticTexts["Empfangene Range-Test-Pakete"].exists)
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
