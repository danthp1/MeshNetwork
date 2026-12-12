import Combine
import CoreLocation
import FieldCore

@MainActor final class LocationTracker: NSObject, ObservableObject {
  @Published var fix: GPSFix?
  @Published var status = "GPS nicht gestartet"
  var onFix: ((GPSFix) -> Void)?
  var onUnavailable: (() -> Void)?
  private let manager = CLLocationManager()
  private var requested = false
  override init() {
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyBest
    manager.distanceFilter = 5
  }
  func start() {
    requested = true
    guard manager.authorizationStatus != .denied && manager.authorizationStatus != .restricted
    else {
      status = "GPS-Zugriff nicht erlaubt · iPhone-Einstellungen prüfen"
      onUnavailable?()
      return
    }
    manager.requestWhenInUseAuthorization()
    if manager.authorizationStatus == .authorizedWhenInUse
      || manager.authorizationStatus == .authorizedAlways
    {
      manager.startUpdatingLocation()
      status = "GPS suchen …"
    }
  }
  func stop() {
    requested = false
    manager.stopUpdatingLocation()
    fix = nil
    status = "GPS pausiert"
  }
}
extension LocationTracker: @preconcurrency CLLocationManagerDelegate {
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    if requested
      && (manager.authorizationStatus == .authorizedWhenInUse
        || manager.authorizationStatus == .authorizedAlways)
    {
      manager.startUpdatingLocation()
    } else if manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted {
      status = "GPS-Zugriff nicht erlaubt"
      fix = nil
      if requested { onUnavailable?() }
    }
  }
  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    guard requested, let location = locations.last,
      abs(location.timestamp.timeIntervalSinceNow) <= 10
    else { return }
    let f = GPSFix(
      point: GeoPoint(
        latitude: location.coordinate.latitude, longitude: location.coordinate.longitude),
      accuracy: location.horizontalAccuracy, time: location.timestamp)
    guard f.valid else {
      fix = nil
      status = "GPS noch zu ungenau (>50 m)"
      return
    }
    fix = f
    status = "GPS ±\(Int(location.horizontalAccuracy)) m"
    onFix?(f)
  }
  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    status = "GPS derzeit nicht verfügbar"
    fix = nil
  }
}
