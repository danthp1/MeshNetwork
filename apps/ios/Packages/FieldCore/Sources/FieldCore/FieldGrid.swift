import Foundation

public struct FieldGrid: Sendable {
  public static let extent = 2000.0
  public static let cellSize = 15.0
  public static let count = 134
  public let center: GeoPoint
  public init(center: GeoPoint) { self.center = center }
  public struct Cell: Equatable, Hashable, Sendable {
    public let row: Int
    public let column: Int
    public var id: String { "\(row)-\(column)" }
  }
  public func cell(at point: GeoPoint) -> Cell? {
    guard center.valid, point.valid else { return nil }
    let p = center.latitude * .pi / 180
    let q = point.latitude * .pi / 180
    let l = (point.longitude - center.longitude) * .pi / 180
    let bearing = atan2(sin(l) * cos(q), cos(p) * sin(q) - sin(p) * cos(q) * cos(l))
    let d = center.distance(to: point)
    let east = d * sin(bearing)
    let north = d * cos(bearing)
    guard east >= (-1000), east < 1000, north >= (-1000), north < 1000 else { return nil }
    return Cell(
      row: Int(floor((north + 1000) / Self.cellSize)),
      column: Int(floor((east + 1000) / Self.cellSize)))
  }
  public func polygon(_ cell: Cell) -> [GeoPoint] {
    guard (0..<Self.count).contains(cell.row), (0..<Self.count).contains(cell.column) else {
      return []
    }
    let x = Double(cell.column) * Self.cellSize - 1000
    let y = Double(cell.row) * Self.cellSize - 1000
    let right = min(x + Self.cellSize, 1000)
    let top = min(y + Self.cellSize, 1000)
    return [(x, y), (right, y), (right, top), (x, top), (x, y)].map {
      center.offset(east: $0.0, north: $0.1)
    }
  }
  public var lines: [[GeoPoint]] {
    (0...Self.count).flatMap { i -> [[GeoPoint]] in
      let offset = min(Double(i) * Self.cellSize, Self.extent) - 1000
      return [
        [center.offset(east: offset, north: -1000), center.offset(east: offset, north: 1000)],
        [center.offset(east: -1000, north: offset), center.offset(east: 1000, north: offset)],
      ]
    }
  }
  public struct Measurement: Sendable {
    public let cell: Cell
    public let sample: FieldSample
  }
  public func measurements(_ samples: [FieldSample]) -> [Measurement] {
    var cells = [Cell: FieldSample]()
    for sample in samples {
      guard sample.valid, sample.rssi != nil, let fix = sample.position,
        let accuracy = fix.accuracy, accuracy <= 15,
        let cell = cell(at: fix.point)
      else { continue }
      if cells[cell].map({ $0.observedAt <= sample.observedAt }) ?? true { cells[cell] = sample }
    }
    return cells.map { Measurement(cell: $0.key, sample: $0.value) }.sorted {
      $0.cell.id < $1.cell.id
    }
  }
  public static func rssiColor(_ rssi: Int) -> String {
    if rssi >= (-80) { return "#43b581" }
    if rssi >= (-100) { return "#d9aa50" }
    return "#ce747a"
  }
}
