import FieldCore
import Foundation
import Supabase

struct ProjectRow: Codable, Identifiable {
  var id: UUID
  var name: String
}
struct CreatedFieldTest: Decodable {
  var session: SessionRow
  var code: String
}
struct JoinedFieldTest: Decodable {
  var session: SessionRow?
  var error: String?
}
struct AccountAppearance: Codable {
  var themeMode: String
  var accentColor: String
  enum CodingKeys: String, CodingKey {
    case themeMode = "theme_mode"
    case accentColor = "accent_color"
  }
}
struct SessionRow: Codable, Identifiable {
  var id: UUID
  var projectID: UUID
  var ownerID: UUID
  var name: String
  var status: String
  var senderNodeID: UInt32?
  var latitude: Double?
  var longitude: Double?
  var recordingKind: String
  var workflowVersion: Int? = nil
  enum CodingKeys: String, CodingKey {
    case id, name, status, latitude, longitude
    case projectID = "project_id"
    case ownerID = "owner_id"
    case senderNodeID = "sender_node_id"
    case recordingKind = "recording_kind"
    case workflowVersion = "workflow_version"
  }
  var center: GeoPoint? {
    guard let latitude, let longitude else { return nil }
    return GeoPoint(latitude: latitude, longitude: longitude)
  }
  var sharedWorkflow: Bool { workflowVersion == 2 }
  var isSimulation: Bool { recordingKind == "simulation" }
}
struct ParticipantRow: Codable, Identifiable {
  var sessionID: UUID
  var userID: UUID
  var role: FieldRole
  var nodeID: UInt32?
  var state: String
  var revision: Int64
  var updatedAt: Date
  var id: UUID { userID }
  enum CodingKeys: String, CodingKey {
    case role, state, revision
    case sessionID = "session_id"
    case userID = "user_id"
    case nodeID = "node_id"
    case updatedAt = "updated_at"
  }
}
struct FieldActionRow: Decodable, Identifiable {
  var id: UUID
  var userID: UUID
  var state: String
  var createdAt: Date
  enum CodingKeys: String, CodingKey {
    case id, state
    case userID = "user_id"
    case createdAt = "created_at"
  }
}
struct FieldControlCommand: Codable, Identifiable {
  var id = UUID()
  var state: String
  var nodeID: UInt32?
  var requestedAt = Date()
}
struct SampleRow: Codable {
  var serverOrder: Int64?
  var userID: UUID?
  var id: UUID
  var sessionID: UUID
  var segmentID: UUID
  var senderNodeID: UInt32
  var packetID: UInt32
  var sequence: UInt32
  var observedAt: Date
  var radioTime: Date?
  var latitude: Double?
  var longitude: Double?
  var accuracyM: Double?
  var rssiDBM: Int?
  var snrDB: Double?
  var source: String
  enum CodingKeys: String, CodingKey {
    case id, sequence, latitude, longitude, source
    case serverOrder = "server_order"
    case userID = "user_id"
    case sessionID = "session_id"
    case segmentID = "segment_id"
    case senderNodeID = "sender_node_id"
    case packetID = "packet_id"
    case observedAt = "observed_at"
    case radioTime = "radio_time"
    case accuracyM = "accuracy_m"
    case rssiDBM = "rssi_dbm"
    case snrDB = "snr_db"
  }
  init(_ s: FieldSample, user: UUID? = nil) {
    serverOrder = nil
    userID = user
    id = s.id
    sessionID = s.sessionID
    segmentID = s.segmentID
    senderNodeID = s.sender
    packetID = s.packetID
    sequence = s.sequence
    observedAt = s.observedAt
    radioTime = s.radioTime
    latitude = s.position?.point.latitude
    longitude = s.position?.point.longitude
    accuracyM = s.position?.accuracy
    rssiDBM = s.rssi
    snrDB = s.snr
    source = s.source
  }
  var sample: FieldSample {
    var s = FieldSample(
      sessionID: sessionID, segmentID: segmentID,
      packet: RangePacket(
        sender: senderNodeID, packetID: packetID, sequence: sequence, receivedAt: radioTime,
        rssi: rssiDBM, snr: snrDB), observedAt: observedAt, fix: nil, source: source)
    s.id = id
    if let latitude, let longitude {
      s.position = GPSFix(
        point: GeoPoint(latitude: latitude, longitude: longitude), accuracy: accuracyM,
        time: radioTime ?? observedAt)
    }
    return s
  }
}
@MainActor final class FieldBackend {
  let client: SupabaseClient?
  init(client: SupabaseClient?) { self.client = client }
  init() {
    let url = Bundle.main.object(forInfoDictionaryKey: "SupabaseURL") as? String ?? ""
    let key = Bundle.main.object(forInfoDictionaryKey: "SupabasePublishableKey") as? String ?? ""
    if let u = URL(string: url), u.scheme == "https", u.host == "ovybozhraazgetqdmezz.supabase.co",
      key.hasPrefix("sb_publishable_")
    {
      client = SupabaseClient(
        supabaseURL: u, supabaseKey: key,
        options: .init(auth: .init(emitLocalSessionAsInitialSession: true)))
    } else {
      client = nil
    }
  }
  func signIn(email: String, password: String) async throws -> UUID {
    guard let client else { throw FieldError.invalid }
    return try await client.auth.signIn(email: email, password: password).user.id
  }
  func signUp(email: String, password: String) async throws -> UUID? {
    guard let client else { throw FieldError.invalid }
    let response = try await client.auth.signUp(email: email, password: password)
    return response.session?.user.id
  }
  func restore() async -> UUID? {
    guard let client else { return nil }
    guard let session = try? await client.auth.session, !session.isExpired else { return nil }
    return session.user.id
  }
  func signOut() async throws { try await client?.auth.signOut(scope: .local) }
  func projects() async throws -> [ProjectRow] {
    guard let client else { throw FieldError.invalid }
    return try await client.from("projects").select("id,name").order("created_at", ascending: false)
      .limit(100).execute().value
  }
  func appearance(_ user: UUID) async throws -> AccountAppearance {
    guard let client else { throw FieldError.invalid }
    return try await client.from("user_preferences").select("theme_mode,accent_color").eq(
      "user_id", value: user.uuidString
    ).single().execute().value
  }
  func saveAppearance(_ mode: String, user: UUID) async throws -> AccountAppearance {
    guard let client, ["system", "dark", "light"].contains(mode) else { throw FieldError.invalid }
    return try await client.from("user_preferences").update(["theme_mode": mode]).eq(
      "user_id", value: user.uuidString
    ).select("theme_mode,accent_color").single().execute().value
  }
  func sessions() async throws -> [SessionRow] {
    guard let client else { throw FieldError.invalid }
    return try await client.from("field_test_sessions").select().order(
      "created_at", ascending: false
    ).limit(30).execute().value
  }
  func create(project: UUID, center: GeoPoint, node: UInt32, kind: String) async throws
    -> SessionRow
  {
    struct Params: Encodable {
      var pProjectID: UUID
      var pLatitude: Double
      var pLongitude: Double
      var pSenderNodeID: UInt32
      var pRecordingKind: String
      enum CodingKeys: String, CodingKey {
        case pProjectID = "p_project_id"
        case pLatitude = "p_latitude"
        case pLongitude = "p_longitude"
        case pSenderNodeID = "p_sender_node_id"
        case pRecordingKind = "p_recording_kind"
      }
    }
    guard let client else { throw FieldError.invalid }
    return try await client.rpc(
      "create_field_test_session",
      params: Params(
        pProjectID: project, pLatitude: center.latitude, pLongitude: center.longitude,
        pSenderNodeID: node, pRecordingKind: kind)
    ).execute().value
  }
  func invite(_ session: UUID) async throws -> String {
    guard let client else { throw FieldError.invalid }
    let code: String = try await client.rpc(
      "create_field_test_share_code", params: ["p_session_id": session.uuidString]
    ).execute().value
    guard code.replacingOccurrences(of: "-", with: "").count == 8 else { throw FieldError.invalid }
    return code
  }
  func join(_ code: String) async throws -> SessionRow {
    guard let client else { throw FieldError.invalid }
    if code.count < 64 {
      let result: JoinedFieldTest = try await client.rpc(
        "join_field_test_by_code", params: ["p_code": code]
      ).execute().value
      guard let session = result.session else { throw FieldError.invalid }
      return session
    }
    return try await client.rpc("join_field_test_session", params: ["p_code": code]).execute().value
  }
  func createWithInvite(project: UUID?, center: GeoPoint, node: UInt32) async throws
    -> CreatedFieldTest
  {
    struct Params: Encodable {
      var project: UUID?
      var latitude: Double
      var longitude: Double
      var node: UInt32
      enum CodingKeys: String, CodingKey {
        case project = "p_project_id"
        case latitude = "p_latitude"
        case longitude = "p_longitude"
        case node = "p_sender_node_id"
      }
      func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        if let project {
          try c.encode(project, forKey: .project)
        } else {
          try c.encodeNil(forKey: .project)
        }
        try c.encode(latitude, forKey: .latitude)
        try c.encode(longitude, forKey: .longitude)
        try c.encode(node, forKey: .node)
      }
    }
    guard let client else { throw FieldError.invalid }
    return try await client.rpc(
      "create_field_test_with_invite",
      params: Params(
        project: project, latitude: center.latitude, longitude: center.longitude, node: node)
    ).execute().value
  }
  func samples(_ session: UUID, after cursor: Int64) async throws -> (
    samples: [FieldSample], cursor: Int64
  ) {
    guard let client else { throw FieldError.invalid }
    var result: [FieldSample] = []
    var next = cursor
    for page in 0..<9 {
      let rows: [SampleRow] = try await client.from("field_test_samples").select().eq(
        "session_id", value: session.uuidString
      ).gt("server_order", value: String(cursor)).order("server_order").range(
        from: page * 500, to: page * 500 + 499
      ).execute()
        .value
      guard rows.allSatisfy({ $0.sessionID == session && ($0.serverOrder ?? 0) > cursor }) else {
        throw FieldError.invalid
      }
      next = max(next, rows.last?.serverOrder ?? cursor)
      result += rows.map(\.sample)
      if rows.count < 500 { break }
    }
    guard result.count <= 4096, result.allSatisfy(\.valid) else { throw FieldError.capacity }
    return (result, next)
  }
  func save(_ samples: [FieldSample], user: UUID, simulation: Bool = false) async throws {
    guard let client, !samples.isEmpty, samples.count <= 64, samples.allSatisfy(\.valid),
      samples.allSatisfy({ simulation ? $0.source == "demo" : $0.source != "demo" })
    else { throw FieldError.invalid }
    try await client.from("field_test_samples").upsert(
      samples.map { SampleRow($0, user: user) }, onConflict: "id", ignoreDuplicates: true
    ).execute()
  }
  func createDraft(project: UUID?, name: String, kind: String) async throws -> CreatedFieldTest {
    struct Params: Encodable {
      var project: UUID?
      var name: String
      var kind: String
      enum CodingKeys: String, CodingKey {
        case project = "p_project_id"
        case name = "p_name"
        case kind = "p_recording_kind"
      }
      func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        if let project {
          try c.encode(project, forKey: .project)
        } else {
          try c.encodeNil(forKey: .project)
        }
        try c.encode(name, forKey: .name)
        try c.encode(kind, forKey: .kind)
      }
    }
    guard let client, ["live", "simulation"].contains(kind) else { throw FieldError.invalid }
    return try await client.rpc(
      "create_field_test_draft", params: Params(project: project, name: name, kind: kind)
    ).execute().value
  }
  func configureSender(_ session: UUID, node: UInt32?, center: GeoPoint) async throws -> SessionRow
  {
    struct Params: Encodable {
      var session: UUID
      var node: UInt32?
      var latitude: Double
      var longitude: Double
      enum CodingKeys: String, CodingKey {
        case session = "p_session_id"
        case node = "p_node_id"
        case latitude = "p_latitude"
        case longitude = "p_longitude"
      }
      func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(session, forKey: .session)
        if let node { try c.encode(node, forKey: .node) } else { try c.encodeNil(forKey: .node) }
        try c.encode(latitude, forKey: .latitude)
        try c.encode(longitude, forKey: .longitude)
      }
    }
    guard let client, center.valid else { throw FieldError.invalid }
    return try await client.rpc(
      "configure_field_test_sender",
      params: Params(
        session: session, node: node, latitude: center.latitude, longitude: center.longitude)
    ).execute().value
  }
  func participants(_ session: UUID) async throws -> [ParticipantRow] {
    guard let client else { throw FieldError.invalid }
    return try await client.from("field_test_participants").select().eq(
      "session_id", value: session.uuidString
    ).order("role").execute().value
  }
  func actions(_ session: UUID) async throws -> [FieldActionRow] {
    guard let client else { throw FieldError.invalid }
    return try await client.from("field_test_actions").select("id,user_id,state,created_at").eq(
      "session_id", value: session.uuidString
    ).order("created_at", ascending: false).limit(100).execute().value
  }
  func control(_ command: FieldControlCommand, session: UUID) async throws -> ParticipantRow {
    struct Params: Encodable {
      var session: UUID
      var command: FieldControlCommand
      enum CodingKeys: String, CodingKey {
        case session = "p_session_id"
        case state = "p_state"
        case node = "p_node_id"
        case id = "p_operation_id"
        case time = "p_requested_at"
      }
      func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(session, forKey: .session)
        try c.encode(command.state, forKey: .state)
        if let node = command.nodeID {
          try c.encode(node, forKey: .node)
        } else {
          try c.encodeNil(forKey: .node)
        }
        try c.encode(command.id, forKey: .id)
        try c.encode(ISO8601DateFormatter().string(from: command.requestedAt), forKey: .time)
      }
    }
    guard let client else { throw FieldError.invalid }
    return try await client.rpc(
      "set_field_test_participant_state", params: Params(session: session, command: command)
    ).execute().value
  }
  func finish(_ session: UUID) async throws -> SessionRow {
    guard let client else { throw FieldError.invalid }
    return try await client.rpc(
      "finish_field_test_session", params: ["p_session_id": session.uuidString]
    ).execute().value
  }
}
