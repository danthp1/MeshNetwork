import Foundation

public enum RangeAdmin {
  private static func varint(_ v: UInt64) -> Data {
    var value = v
    var result = Data()
    while value > 127 {
      result.append(UInt8(value & 127) | 128)
      value >>= 7
    }
    result.append(UInt8(value))
    return result
  }
  private static func scalar(_ field: Int, _ value: UInt64) -> Data {
    varint(UInt64(field << 3)) + varint(value)
  }
  private static func bytes(_ field: Int, _ value: Data) -> Data {
    varint(UInt64(field << 3 | 2)) + varint(UInt64(value.count)) + value
  }
  private static func fixed(_ field: Int, _ value: UInt32) -> Data {
    varint(UInt64(field << 3 | 5)) + withUnsafeBytes(of: value.littleEndian) { Data($0) }
  }
  public static var getRange: Data { scalar(7, 4) }
  public static func setRange(interval: UInt32, save: Bool, clearOnReboot: Bool, passkey: Data)
    throws -> Data
  {
    guard !passkey.isEmpty, passkey.count <= 64, [0, 60].contains(interval) else {
      throw FieldError.invalid
    }
    let range =
      scalar(1, 1) + scalar(2, UInt64(interval)) + scalar(3, save ? 1 : 0)
      + scalar(4, clearOnReboot ? 1 : 0)
    return bytes(35, bytes(5, range)) + bytes(101, passkey)
  }
  public static func localPacket(admin: Data, node: UInt32, id: UInt32) throws -> Data {
    guard node > 0, id > 0, admin.count <= 256 else { throw FieldError.invalid }
    let data = scalar(1, 6) + bytes(2, admin) + scalar(3, 1)
    let packet =
      fixed(1, node) + fixed(2, node) + bytes(4, data) + fixed(6, id) + scalar(9, 0) + scalar(10, 1)
    return bytes(1, packet)
  }
}
