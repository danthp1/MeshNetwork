import Foundation

public enum SimulationMode: String, CaseIterable { case automatic, gps }
public enum SignalSimulation {
  public static func point(step: Int, center: GeoPoint) -> GeoPoint {
    let n = step % 520
    let row = n / 40
    let column = n % 40
    let east = Double(row % 2 == 0 ? column : 39 - column) * 45 - 875
    return center.offset(east: east, north: Double(row) * 140 - 875)
  }
  public static func rssi(distance: Double, step: Int) -> Int {
    // Synthetic UI exercise only, NOT a calibrated propagation model.
    Int(max(-125, min(-45, -55 - distance / 27 + 6 * sin(Double(step) * 0.7))))
  }
}
