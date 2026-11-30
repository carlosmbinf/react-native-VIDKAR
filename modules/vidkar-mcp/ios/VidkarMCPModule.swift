import AppIntents
import ExpoModulesCore
import Foundation
import OSLog
import Security
import SwiftUI
import WidgetKit
#if canImport(UIKit)
import UIKit
#endif

private struct MCPToolDefinition: Codable, Sendable {
  let name: String
  let description: String?
  let inputSchema: [String: JSONValue]
  let annotations: [String: JSONValue]?
  let meta: [String: JSONValue]?

  enum CodingKeys: String, CodingKey {
    case name
    case description
    case inputSchema
    case annotations
    case meta = "_meta"
  }
}

private enum JSONValue: Codable, Sendable {
  case string(String)
  case number(Double)
  case bool(Bool)
  case object([String: JSONValue])
  case array([JSONValue])
  case null

  init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    if let value = try? container.decode(String.self) { self = .string(value); return }
    if let value = try? container.decode(Double.self) { self = .number(value); return }
    if let value = try? container.decode(Bool.self) { self = .bool(value); return }
    if let value = try? container.decode([String: JSONValue].self) { self = .object(value); return }
    if let value = try? container.decode([JSONValue].self) { self = .array(value); return }
    self = .null
  }

  func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .string(let value): try container.encode(value)
    case .number(let value): try container.encode(value)
    case .bool(let value): try container.encode(value)
    case .object(let value): try container.encode(value)
    case .array(let value): try container.encode(value)
    case .null: try container.encodeNil()
    }
  }
}

struct VIDKARCatalogEntityPayload: Decodable, Sendable {
  struct CardData: Decodable, Sendable {
    let clasificacion: [String]?
  }

  let id: String
  let type: String
  let title: String
  let subtitle: String?
  let description: String?
  let imageUrl: String?
  let deepLink: String
  let cardData: CardData?

  init(id: String, type: String, title: String, subtitle: String? = nil, description: String? = nil, imageUrl: String? = nil, deepLink: String) {
    self.id = id
    self.type = type
    self.title = title
    self.subtitle = subtitle
    self.description = description
    self.imageUrl = imageUrl
    self.deepLink = deepLink
    self.cardData = nil
  }
}

private struct VIDKARCatalogEntityEnvelope: Decodable {
  let success: Bool?
  let error: MCPErrorPayload?
  let results: [VIDKARCatalogEntityPayload]?
}

private struct MCPErrorPayload: Decodable {
  let code: String?
}

#if VIDKAR_LEGACY_INTENTS
struct MCPSearchEntityPayload: Codable, Sendable {
  let id: String
  let type: String
  let title: String
  let subtitle: String?
  let description: String?
  let imageUrl: String?
  let deepLink: String
}

private struct MCPSearchEntityEnvelope: Codable, Sendable {
  let results: [MCPSearchEntityPayload]
}
#endif

private struct PlaybackAuthorizationRecord: Codable, Sendable {
  let entityType: String
  let entityId: String
  let ownerId: String
  let expiresAt: Date
}

private extension JSONValue {
  var object: [String: JSONValue]? {
    guard case .object(let value) = self else { return nil }
    return value
  }

  var array: [JSONValue]? {
    guard case .array(let value) = self else { return nil }
    return value
  }
}

private enum MCPError: LocalizedError {
  case notConfigured
  case invalidResponse
  case toolNotAllowed
  case confirmationRequired
  case ownerMismatch
  case network
  case http(status: Int, body: String?)
  case server(String)

  var errorDescription: String? {
    switch self {
    case .notConfigured: return "Configura primero el endpoint y token MCP de VIDKAR."
    case .invalidResponse: return "El servidor MCP devolvió una respuesta inválida."
    case .toolNotAllowed: return "No tienes permisos para realizar esa acción en VIDKAR."
    case .confirmationRequired: return "Esta consulta requiere confirmación explícita en VIDKAR."
    case .ownerMismatch: return "El token MCP no pertenece a la sesión actual de VIDKAR."
    case .network: return "No se pudo conectar con VIDKAR MCP. Comprueba la conexión e inténtalo de nuevo."
    case .http(let status, _):
      return "MCP HTTP \(status). Verifica el token MCP y la conexión."
    case .server(let message): return message
    }
  }
}

private final class KeychainStore {
  static let shared = KeychainStore()
  private let service = "com.vidkar.mcp"
  private var sharedAccessGroup: String? {
    Bundle.main.infoDictionary?["VIDKAR_MCP_WIDGET_KEYCHAIN_ACCESS_GROUP"] as? String
  }
  private var legacyAccessGroup: String? {
    guard Bundle.main.bundleIdentifier == "com.vidkar" else { return nil }
    return Bundle.main.infoDictionary?["VIDKAR_MCP_LEGACY_KEYCHAIN_ACCESS_GROUP"] as? String
  }

  private func query(for key: String, shared: Bool) -> [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: key,
    ]
    if shared, let sharedAccessGroup {
      query[kSecAttrAccessGroup as String] = sharedAccessGroup
    } else if !shared, let legacyAccessGroup {
      query[kSecAttrAccessGroup as String] = legacyAccessGroup
    }
    return query
  }

  func set(_ value: String, for key: String) throws {
    let data = Data(value.utf8)
    let query = self.query(for: key, shared: true)
    SecItemDelete(query as CFDictionary)
    var item = query
    item[kSecValueData as String] = data
    item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw MCPError.server("No se pudo guardar la configuración MCP de forma segura.") }
  }

  func get(_ key: String) -> String? {
    func read(shared: Bool) -> String? {
      var query = self.query(for: key, shared: shared)
      query[kSecReturnData as String] = true
      query[kSecMatchLimit as String] = kSecMatchLimitOne
      var result: AnyObject?
      guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
            let data = result as? Data else { return nil }
      return String(data: data, encoding: .utf8)
    }

    if let sharedValue = read(shared: true) { return sharedValue }
    guard let legacyValue = read(shared: false) else { return nil }
    // Migrate existing app-only credentials the next time the app reads them.
    // The widget extension can then use the same credential without launching the app.
    if sharedAccessGroup != nil, (try? set(legacyValue, for: key)) != nil {
      SecItemDelete(query(for: key, shared: false) as CFDictionary)
    }
    return legacyValue
  }

  func clear(_ key: String) {
    SecItemDelete(query(for: key, shared: true) as CFDictionary)
    SecItemDelete(query(for: key, shared: false) as CFDictionary)
  }
}

private actor MCPTransport {
  static let shared = MCPTransport()
  private let urlKey = "endpoint"
  private let tokenKey = "token"
  fileprivate static let sessionOwnerKey = "ownerId"
  private let ownerKey = MCPTransport.sessionOwnerKey
  private let playbackAuthorizationKey = "playbackAuthorization"
  private let cacheKey = "tools.v2"
  private var cachedTools: [MCPToolDefinition] = []
  private var cacheLoaded = false
  private var queryRevision = UUID()
  private var naturalLanguageResults = MCPQueryResultStore()

  private func validatedEndpoint(_ value: String) -> URL? {
    guard let components = URLComponents(string: value),
          components.scheme?.lowercased() == "https",
          ["www.vidkar.com", "vidkar.com"].contains(components.host?.lowercased() ?? ""),
          components.port == nil || components.port == 443,
          components.path == "/mcp",
          components.query == nil,
          components.fragment == nil,
          components.user == nil,
          components.password == nil,
          let url = components.url else { return nil }
    return url
  }

  func configure(url: String, token: String, ownerId: String) async throws {
    let normalizedURL = url.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    guard let endpoint = validatedEndpoint(normalizedURL), token.count >= 20, !ownerId.isEmpty else { throw MCPError.notConfigured }
    try await verifyTokenOwner(endpoint: endpoint, token: token, expectedOwnerId: ownerId)
    let previousURL = KeychainStore.shared.get(urlKey)
    let previousToken = KeychainStore.shared.get(tokenKey)
    let previousOwnerId = KeychainStore.shared.get(ownerKey)
    do {
      try KeychainStore.shared.set(normalizedURL, for: urlKey)
      try KeychainStore.shared.set(token, for: tokenKey)
      try KeychainStore.shared.set(ownerId, for: ownerKey)
    } catch {
      if let previousURL, let previousToken, let previousOwnerId {
        try? KeychainStore.shared.set(previousURL, for: urlKey)
        try? KeychainStore.shared.set(previousToken, for: tokenKey)
        try? KeychainStore.shared.set(previousOwnerId, for: ownerKey)
      } else {
        clearConfiguration()
      }
      throw error
    }
    UserDefaults.standard.removeObject(forKey: cacheKey)
    cachedTools = []
    cacheLoaded = false
    queryRevision = UUID()
    naturalLanguageResults = MCPQueryResultStore()
    KeychainStore.shared.clear(playbackAuthorizationKey)
  }

  func clearConfiguration() {
    queryRevision = UUID()
    naturalLanguageResults = MCPQueryResultStore()
    KeychainStore.shared.clear(urlKey)
    KeychainStore.shared.clear(tokenKey)
    KeychainStore.shared.clear(ownerKey)
    KeychainStore.shared.clear(playbackAuthorizationKey)
    cachedTools = []
    cacheLoaded = false
    UserDefaults.standard.removeObject(forKey: cacheKey)
    UserDefaults.standard.removeObject(forKey: "\(cacheKey).updatedAt")
  }

  func authorizePlayback(entityType: String, entityId: String) throws {
    let allowedTypes: Set<String> = ["movie", "episode", "lesson"]
      guard allowedTypes.contains(entityType), !entityId.isEmpty,
        let ownerId = KeychainStore.shared.get(ownerKey) else { throw MCPError.toolNotAllowed }
      let record = PlaybackAuthorizationRecord(entityType: entityType, entityId: entityId, ownerId: ownerId, expiresAt: Date().addingTimeInterval(60))
    let data = try JSONEncoder().encode(record)
    guard let value = String(data: data, encoding: .utf8) else { throw MCPError.invalidResponse }
    try KeychainStore.shared.set(value, for: playbackAuthorizationKey)
  }

  func consumePlaybackAuthorization(entityType: String, entityId: String) -> Bool {
    defer { KeychainStore.shared.clear(playbackAuthorizationKey) }
      guard let ownerId = KeychainStore.shared.get(ownerKey),
        let rawValue = KeychainStore.shared.get(playbackAuthorizationKey),
          let data = rawValue.data(using: .utf8),
          let record = try? JSONDecoder().decode(PlaybackAuthorizationRecord.self, from: data) else { return false }
      return record.entityType == entityType && record.entityId == entityId && record.ownerId == ownerId && record.expiresAt > Date()
  }

  func configuration() -> (url: String?, ownerId: String?, configured: Bool, revision: String) {
    let url = KeychainStore.shared.get(urlKey)
    let configured = url != nil && KeychainStore.shared.get(tokenKey) != nil
    return (url, KeychainStore.shared.get(ownerKey), configured, queryRevision.uuidString)
  }

  func refreshWidgetUsage() async throws {
    let session = try querySession()
    let current = try widgetTimelineState()
    guard current.props["authenticated"] as? Bool == true,
          current.props["isAdmin"] as? Bool == true,
          current.props["mcpRefreshAvailable"] as? Bool == true,
          current.props["mcpOwnerId"] as? String == session.ownerId else {
      throw MCPError.ownerMismatch
    }

    let output = try await executeForSession(
      name: "get_service_usage",
      arguments: ["userId": session.ownerId],
      ownerId: session.ownerId,
      revision: session.revision.uuidString
    )
    guard output.utf8.count <= 200_000,
          let outputData = output.data(using: .utf8),
          let payload = try? JSONSerialization.jsonObject(with: outputData) as? [String: Any],
          payload["success"] as? Bool == true else {
      throw MCPError.invalidResponse
    }
    guard payload["id"] as? String == session.ownerId,
          let services = payload["serviceUsage"] as? [String: Any],
          let proxy = services["proxy"] as? [String: Any],
          let vpn = services["vpn"] as? [String: Any] else {
      throw MCPError.invalidResponse
    }

    func number(_ value: Any?) -> Double? {
      guard let value = value as? NSNumber else { return nil }
      let result = value.doubleValue
      return result.isFinite && result >= 0 ? result : nil
    }

    func formatMegas(_ megas: Double) -> String {
      megas >= 1024
        ? String(format: "%.2f GB", megas / 1024)
        : String(format: "%.2f MB", megas)
    }

    func apply(_ service: [String: Any], prefix: String, into props: inout [String: Any]) throws {
      guard let active = service["active"] as? Bool,
            let usedBytes = number(service["usedBytes"]) else {
        throw MCPError.invalidResponse
      }
      let usedMB = usedBytes / 1_048_576
      let unlimited = service["unlimited"] as? Bool == true
      let limitMB = number(service["limitMB"]) ?? 0
      let hasQuota = !unlimited && limitMB > 0
      props["\(prefix)Enabled"] = active
      props["\(prefix)Used"] = formatMegas(usedMB)
      props["\(prefix)Progress"] = hasQuota ? min(1, usedMB / limitMB) : 0
      if hasQuota {
        props["\(prefix)Quota"] = ["limit": formatMegas(limitMB), "exceeded": usedMB > limitMB] as [String: Any]
      } else {
        props["\(prefix)Quota"] = false
      }
      props["\(prefix)Status"] = unlimited ? "Ilimitado" : (active ? "Activo" : "Inactivo")
    }

    var refreshedProps = current.props
    try apply(proxy, prefix: "proxy", into: &refreshedProps)
    try apply(vpn, prefix: "vpn", into: &refreshedProps)
    try assertQuerySession(session)
    refreshedProps["updatedAt"] = Self.widgetUpdateTime()
    refreshedProps["refreshMessage"] = ""
    try writeWidgetTimeline(props: refreshedProps, expectedOwnerId: session.ownerId)
  }

  func setWidgetRefreshFailure() {
    guard let current = try? widgetTimelineState(),
          let ownerId = current.props["mcpOwnerId"] as? String else { return }
    var props = current.props
    props["refreshMessage"] = "No se pudo consultar el MCP. Inténtalo de nuevo."
    try? writeWidgetTimeline(props: props, expectedOwnerId: ownerId)
  }

  private func widgetTimelineState() throws -> (props: [String: Any], defaults: UserDefaults) {
    guard let defaults = UserDefaults(suiteName: "group.com.vidkar"),
          let timeline = defaults.array(forKey: "__expo_widgets_ProxyVpnUsageWidget_timeline") as? [[String: Any]],
          let entry = timeline.last,
          let props = entry["props"] as? [String: Any] else {
      throw MCPError.invalidResponse
    }
    return (props, defaults)
  }

  private func writeWidgetTimeline(props: [String: Any], expectedOwnerId: String) throws {
    let current = try widgetTimelineState()
    guard current.props["authenticated"] as? Bool == true,
          current.props["isAdmin"] as? Bool == true,
          current.props["mcpRefreshAvailable"] as? Bool == true,
          current.props["mcpOwnerId"] as? String == expectedOwnerId else {
      throw MCPError.ownerMismatch
    }
    let entry: [String: Any] = [
      "timestamp": Int(Date().timeIntervalSince1970 * 1000),
      "props": props,
    ]
    current.defaults.set([entry], forKey: "__expo_widgets_ProxyVpnUsageWidget_timeline")
    WidgetCenter.shared.reloadTimelines(ofKind: "ProxyVpnUsageWidget")
  }

  private static func widgetUpdateTime() -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "es_CU")
    formatter.dateFormat = "HH:mm"
    return formatter.string(from: Date())
  }

  private func verifyTokenOwner(endpoint: URL, token: String, expectedOwnerId: String) async throws {
    let response = try await request(
      method: "tools/call",
      params: ["name": "get_current_user", "arguments": [:]],
      endpoint: endpoint,
      token: token
    )
    guard let content = response["content"] as? [[String: Any]],
          let text = content.first(where: { $0["type"] as? String == "text" })?["text"] as? String,
          let data = text.data(using: .utf8),
          let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          payload["success"] as? Bool == true,
          let ownerId = payload["userId"] as? String,
          ownerId == expectedOwnerId else { throw MCPError.ownerMismatch }
  }

  func discover(force: Bool, expectedRevision: UUID? = nil) async throws -> [MCPToolDefinition] {
    let session = try querySession()
    let revision = expectedRevision ?? session.revision
    try assertQueryRevision(revision)
    if !force {
      if !cacheLoaded { loadCache() }
      if !cachedTools.isEmpty,
         let updatedAt = UserDefaults.standard.object(forKey: "\(cacheKey).updatedAt") as? Date,
         Date().timeIntervalSince(updatedAt) < 300 {
        try assertQuerySession(session)
        return cachedTools
      }
    }
    let result = try await request(method: "tools/list", params: [:], expectedRevision: revision)
    try assertQuerySession(session)
    guard let tools = result["tools"] as? [[String: Any]] else { throw MCPError.invalidResponse }
    let data = try JSONSerialization.data(withJSONObject: tools)
    let decodedTools = try JSONDecoder().decode([MCPToolDefinition].self, from: data)
    try assertQuerySession(session)
    cachedTools = decodedTools
    cacheLoaded = true
    if let cacheData = try? JSONEncoder().encode(cachedTools) {
      UserDefaults.standard.set(cacheData, forKey: cacheKey)
      UserDefaults.standard.set(Date(), forKey: "\(cacheKey).updatedAt")
    }
    return decodedTools
  }

  func execute(name: String, arguments: [String: Any], expectedRevision: UUID? = nil) async throws -> String {
    guard !IOSCourseVisibility.blocksTool(name: name, arguments: arguments) else { throw MCPError.toolNotAllowed }
    let revision = try expectedRevision ?? querySession().revision
    try assertQueryRevision(revision)
    var safeArguments = arguments
    safeArguments.removeValue(forKey: "confirmed")
    _ = try await validatedTool(name: name, arguments: safeArguments, forceRefresh: true, expectedRevision: revision)
    try assertQueryRevision(revision)
    let result = try await request(method: "tools/call", params: ["name": name, "arguments": safeArguments], expectedRevision: revision)
    try assertQueryRevision(revision)
    if let isError = result["isError"] as? Bool, isError {
      let errorText = (result["content"] as? [[String: Any]])?
        .compactMap { $0["text"] as? String }
        .joined(separator: "\n")
      throw MCPError.server(errorText?.isEmpty == false ? errorText! : "La herramienta MCP devolvió un error.")
    }
    if let content = result["content"] as? [[String: Any]], let text = content.first(where: { $0["type"] as? String == "text" })?["text"] as? String {
      if name.lowercased() == "search_entities" && !IOSCourseVisibility.isEnabled {
        guard let filtered = IOSCourseVisibility.filterSearchOutput(text) else { throw MCPError.invalidResponse }
        return filtered
      }
      return text
    }
    let data = try JSONSerialization.data(withJSONObject: result)
    let output = String(data: data, encoding: .utf8) ?? "{}"
    if name.lowercased() == "search_entities" && !IOSCourseVisibility.isEnabled {
      guard let filtered = IOSCourseVisibility.filterSearchOutput(output) else { throw MCPError.invalidResponse }
      return filtered
    }
    return output
  }

  func confirmationRequired(name: String, arguments: [String: Any], forceRefresh: Bool = false) async throws -> Bool {
    let session = try querySession()
    var safeArguments = arguments
    safeArguments.removeValue(forKey: "confirmed")
    _ = try await validatedTool(name: name, arguments: safeArguments, forceRefresh: forceRefresh, expectedRevision: session.revision)
    try assertQuerySession(session)
    return false
  }

  func executeForSession(name: String, arguments: [String: Any], ownerId: String, revision: String) async throws -> String {
    let session = try querySession()
    guard session.ownerId == ownerId else { throw MCPError.ownerMismatch }
    guard let expectedRevision = UUID(uuidString: revision) else { throw MCPQueryError.expired }
    try assertQueryRevision(expectedRevision)
    return try await execute(name: name, arguments: arguments, expectedRevision: expectedRevision)
  }

  func executeIntent(name: String, arguments: [String: Any], session: (revision: UUID, ownerId: String), forceConfirmation: Bool = false, confirm: () async throws -> Void) async throws -> String {
    // Compatibilidad con callers antiguos: las tools MCP expuestas son de solo lectura y no piden confirmación.
    _ = forceConfirmation
    _ = confirm
    try assertQuerySession(session)
    var safeArguments = arguments
    safeArguments.removeValue(forKey: "confirmed")
    try Task.checkCancellation()
    let output = try await executeForSession(name: name, arguments: safeArguments,
      ownerId: session.ownerId, revision: session.revision.uuidString)
    try assertQuerySession(session)
    return output
  }

  private func validatedTool(name: String, arguments: [String: Any], forceRefresh: Bool = false, expectedRevision: UUID? = nil) async throws -> MCPToolDefinition {
    guard let tool = try await discover(force: forceRefresh, expectedRevision: expectedRevision).first(where: { $0.name == name }),
          case .bool(true)? = tool.annotations?["readOnlyHint"] else { throw MCPError.toolNotAllowed }
    let properties = tool.inputSchema["properties"]?.object ?? [:]
    if let required = tool.inputSchema["required"]?.array {
      for value in required {
        guard case .string(let key) = value, arguments[key] != nil else { throw MCPError.invalidResponse }
      }
    }
    for key in arguments.keys where properties[key] == nil { throw MCPCatalogQuery.Failure.incompatibleSchema }
    return tool
  }

  func catalog(forceRefresh: Bool = false) async throws -> String {
    let tools = try await discover(force: forceRefresh)
    let entries = try tools.map { tool -> [String: Any] in
      let schemaData = try JSONEncoder().encode(tool.inputSchema)
      let schema = try JSONSerialization.jsonObject(with: schemaData)
      let security = tool.meta?["vidkar/security"]?.object ?? [:]
      let annotationsData = try JSONEncoder().encode(tool.annotations ?? [:])
      let annotations = try JSONSerialization.jsonObject(with: annotationsData)
      let securityData = try JSONEncoder().encode(security)
      var securityMetadata = try JSONSerialization.jsonObject(with: securityData) as? [String: Any] ?? [:]
      let readOnly = boolValue(tool.annotations?["readOnlyHint"]) ?? false
      let requiresConfirmation = readOnly ? false : (boolValue(security["requiresConfirmation"]) ?? true)
      if readOnly {
        securityMetadata["requiresConfirmation"] = false
        securityMetadata["confirmationFor"] = []
      }
      return [
        "name": tool.name,
        "description": tool.description ?? "",
        "inputSchema": schema,
        "annotations": annotations,
        "permissions": (security["permissions"]?.array ?? []).compactMap { value in
          if case .string(let permission) = value { return permission }
          return nil
        },
        "dataClass": stringValue(security["dataClass"]) ?? "unclassified",
        "readOnly": readOnly,
        "requiresConfirmation": requiresConfirmation,
        "security": securityMetadata,
      ]
    }
    let data = try JSONSerialization.data(withJSONObject: entries, options: [.prettyPrinted, .sortedKeys])
    guard let output = String(data: data, encoding: .utf8) else { throw MCPError.invalidResponse }
    return output
  }

  func readOnlyToolNames(forceRefresh: Bool = false) async throws -> [String] {
    try await discover(force: forceRefresh)
      .filter { boolValue($0.annotations?["readOnlyHint"]) == true }
      .map(\.name)
  }

  func searchCatalogEntities(entity: String, query: String = "", id: String? = nil, category: String? = nil,
    limit: Int = 20, expectedRevision: UUID? = nil) async throws -> [VIDKARCatalogEntityPayload] {
    guard IOSCourseVisibility.allows(entityType: entity) else { return [] }
    var arguments: [String: Any] = ["entity": entity, "limit": limit, "offset": 0]
    if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { arguments["query"] = query }
    if let id, !id.isEmpty { arguments["id"] = id }
    if let category { arguments["category"] = category }
    let output = try await execute(name: "search_entities", arguments: arguments, expectedRevision: expectedRevision)
    guard let data = output.data(using: .utf8),
          let envelope = try? JSONDecoder().decode(VIDKARCatalogEntityEnvelope.self, from: data) else { throw MCPError.invalidResponse }
    if envelope.success == false { throw MCPCatalogQuery.failure(code: envelope.error?.code) }
    guard let results = envelope.results else { throw MCPError.invalidResponse }
    return results.filter { IOSCourseVisibility.allows(entityType: $0.type) }
  }

  func queryCatalog(_ rawQuery: String, session: (revision: UUID, ownerId: String)) async throws -> [MCPCatalogQuery.Record] {
    let query = try MCPCatalogQuery.query(rawQuery)
    try assertQuerySession(session)
    let output = try await execute(name: "search_entities",
      arguments: ["entity": "all", "query": query, "limit": MCPCatalogQuery.limit, "offset": 0],
      expectedRevision: session.revision)
    try assertQuerySession(session)
    return try MCPCatalogQuery.decode(output).filter { IOSCourseVisibility.allows(entityType: $0.type) }
  }

  func querySession() throws -> (revision: UUID, ownerId: String) {
    let current = configuration()
    guard current.configured, let ownerId = current.ownerId else { throw MCPError.notConfigured }
    return (queryRevision, ownerId)
  }

  func assertQueryRevision(_ expected: UUID?) throws {
    if let expected, expected != queryRevision { throw MCPQueryError.expired }
  }

  func assertQuerySession(_ session: (revision: UUID, ownerId: String)) throws {
    try Task.checkCancellation()
    try assertQueryRevision(session.revision)
    guard try querySession().ownerId == session.ownerId else { throw MCPError.ownerMismatch }
  }

  func saveNaturalLanguageResult(query: String, tool: String, output: String, summary: String, revision: UUID) throws -> String {
    let session = try querySession()
    try assertQueryRevision(revision)
    let decoded = (try? JSONSerialization.jsonObject(with: Data(output.utf8), options: [.fragmentsAllowed])) ?? output
    let data: Any
    if tool == "get_user", let profile = decoded as? [String: Any] {
      let allowedFields = ["id", "username", "name", "role", "createdAt", "picture", "emailCount", "serviceState", "serviceUsage", "banned"]
      data = profile.filter { allowedFields.contains($0.key) }
    } else {
      data = decoded
    }
    let payload: [String: Any] = [
      "query": query,
      "tool": tool,
      "data": data,
      "summary": summary,
      "expiresAt": Date().addingTimeInterval(120).timeIntervalSince1970 * 1000,
    ]
    let json = String(decoding: try JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]), as: UTF8.self)
    return try naturalLanguageResults.save(json, ownerId: session.ownerId, revision: revision)
  }

  func getNaturalLanguageResult(resultId: String, ownerId: String) throws -> String {
    let session = try querySession()
    guard session.ownerId == ownerId else { throw MCPQueryError.expired }
    return try naturalLanguageResults.read(resultId, ownerId: ownerId, revision: session.revision)
  }

#if VIDKAR_LEGACY_INTENTS
  func searchEntities(entity: String, query: String) async throws -> [VIDKARSearchResultEntity] {
    let payloads = try await searchEntityPayloads(entity: entity, query: query)
    return payloads.compactMap(VIDKARSearchResultEntity.init(payload:))
  }

  func searchEntities(arguments: [String: Any]) async throws -> [VIDKARSearchResultEntity] {
    let output = try await execute(name: "search_entities", arguments: arguments)
    return try decodeSearchPayloads(output)
      .filter { IOSCourseVisibility.allows(entityType: $0.type) }
      .compactMap(VIDKARSearchResultEntity.init(payload:))
  }

  func searchEntityPayloads(entity: String, query: String, id: String? = nil) async throws -> [MCPSearchEntityPayload] {
    guard IOSCourseVisibility.allows(entityType: entity) else { return [] }
    var arguments: [String: Any] = ["entity": entity, "limit": 20, "offset": 0]
    if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { arguments["query"] = query }
    if let id, !id.isEmpty { arguments["id"] = id }
    let output = try await execute(name: "search_entities", arguments: arguments)
    let payloads = try decodeSearchPayloads(output)
      .filter { IOSCourseVisibility.allows(entityType: $0.type) }
    if #available(iOS 27.0, *) {
      await VIDKARSpotlightIndex.index(payloads)
    }
    return payloads
  }

  func validatePlayableEntity(entityType: String, entityId: String) async throws {
    guard ["movie", "episode", "lesson"].contains(entityType), !entityId.isEmpty else { throw MCPError.toolNotAllowed }
    let payloads = try await searchEntityPayloads(entity: entityType, query: "", id: entityId)
    guard payloads.contains(where: { $0.type == entityType && $0.id == entityId }) else { throw MCPError.toolNotAllowed }
  }

  private func decodeSearchPayloads(_ output: String) throws -> [MCPSearchEntityPayload] {
    guard let data = output.data(using: .utf8),
          let envelope = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw MCPError.invalidResponse }
    if envelope["success"] as? Bool == false,
       let error = envelope["error"] as? [String: Any],
       let message = error["message"] as? String { throw MCPError.server(message) }
    guard let data = output.data(using: .utf8),
          let response = try? JSONDecoder().decode(MCPSearchEntityEnvelope.self, from: data) else { throw MCPError.invalidResponse }
    return response.results
  }
#endif

  private func loadCache() {
    cacheLoaded = true
    guard let data = UserDefaults.standard.data(forKey: cacheKey), let tools = try? JSONDecoder().decode([MCPToolDefinition].self, from: data) else { return }
    cachedTools = tools
  }

  private func request(method: String, params: [String: Any], expectedRevision: UUID? = nil) async throws -> [String: Any] {
    guard let urlString = KeychainStore.shared.get(urlKey), let token = KeychainStore.shared.get(tokenKey), let url = validatedEndpoint(urlString) else { throw MCPError.notConfigured }
    return try await request(method: method, params: params, endpoint: url, token: token, expectedRevision: expectedRevision)
  }

  private func request(method: String, params: [String: Any], endpoint url: URL, token: String, expectedRevision: UUID? = nil) async throws -> [String: Any] {
    let initializeID = UUID().uuidString
    let initializeResponse = try await send(url: url, token: token, id: initializeID, method: "initialize", params: ["protocolVersion": "2025-06-18", "capabilities": [:], "clientInfo": ["name": "vidkar-ios", "version": "1.0.0"]])
    try assertQueryRevision(expectedRevision)
    try throwJSONRPCError(in: initializeResponse)
    let response = try await send(url: url, token: token, id: UUID().uuidString, method: method, params: params)
    try assertQueryRevision(expectedRevision)
    try throwJSONRPCError(in: response)
    return (response["result"] as? [String: Any]) ?? response
  }

  private func throwJSONRPCError(in response: [String: Any]) throws {
    guard let error = response["error"] as? [String: Any] else { return }
    let code = error["code"].map { String(describing: $0) } ?? "MCP_JSONRPC_ERROR"
    let message = error["message"] as? String ?? "La solicitud MCP falló."
    throw MCPError.server("MCP JSON-RPC \(code): \(message)")
  }

  private func stringValue(_ value: JSONValue?) -> String? {
    guard case .string(let string)? = value else { return nil }
    return string
  }

  private func boolValue(_ value: JSONValue?) -> Bool? {
    guard case .bool(let boolean)? = value else { return nil }
    return boolean
  }

  private func send(url: URL, token: String, id: String, method: String, params: [String: Any]) async throws -> [String: Any] {
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.timeoutInterval = 30
    request.setValue("application/json, text/event-stream", forHTTPHeaderField: "Accept")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    request.httpBody = try JSONSerialization.data(withJSONObject: ["jsonrpc": "2.0", "id": id, "method": method, "params": params])
    let (data, response): (Data, URLResponse)
    do {
      (data, response) = try await URLSession.shared.data(for: request)
    } catch {
      if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }
      if let failure = error as? URLError {
        Logger(subsystem: "com.vidkar.mcp", category: "Transport")
          .error("Falló una solicitud MCP (URLError \(failure.code.rawValue, privacy: .public)).")
      }
      throw MCPError.network
    }
    guard let http = response as? HTTPURLResponse else { throw MCPError.invalidResponse }
    guard (200..<300).contains(http.statusCode) else {
      let body = String(data: data, encoding: .utf8)
      throw MCPError.http(status: http.statusCode, body: body)
    }
    if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] { return json }
    let lines = String(data: data, encoding: .utf8)?.split(separator: "\n") ?? []
    for line in lines where line.hasPrefix("data:") {
      if let json = try? JSONSerialization.jsonObject(with: Data(line.dropFirst(5).trimmingCharacters(in: .whitespaces).utf8)) as? [String: Any] { return json }
    }
    throw MCPError.invalidResponse
  }
}

func iosCourseVisibilityOwnerID() -> String? {
  KeychainStore.shared.get(MCPTransport.sessionOwnerKey)
}

public enum VIDKARWidgetUsageRefresh {
  public static func perform() async {
    do {
      try await MCPTransport.shared.refreshWidgetUsage()
    } catch {
      await MCPTransport.shared.setWidgetRefreshFailure()
    }
  }
}

#if VIDKAR_LEGACY_INTENTS
enum VIDKAREntityType: String, AppEnum {
  case all
  case movie
  case series
  case episode
  case course
  case lesson
  case user
  case purchase
  case sale
  case order
  case product
  case message
  case download
  case subscription

  static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Tipo de contenido VIDKAR")
  static var caseDisplayRepresentations: [VIDKAREntityType: DisplayRepresentation] = [
    .all: "Todo",
    .movie: "Película",
    .series: "Serie",
    .episode: "Capítulo",
    .course: "Curso",
    .lesson: "Lección",
    .user: "Usuario",
    .purchase: "Compra",
    .sale: "Venta",
    .order: "Orden",
    .product: "Producto",
    .message: "Mensaje",
    .download: "Descarga",
    .subscription: "Suscripción",
  ]
}

@available(iOS 16.0, *)
enum VIDKARPeriod: String, AppEnum {
  case unspecified
  case today
  case yesterday
  case thisWeek = "this_week"
  case lastWeek = "last_week"
  case thisMonth = "this_month"
  case lastMonth = "last_month"
  case thisYear = "this_year"
  case lastYear = "last_year"

  static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Período")
  static var caseDisplayRepresentations: [VIDKARPeriod: DisplayRepresentation] = [
    .unspecified: "Cualquier período",
    .today: "Hoy",
    .yesterday: "Ayer",
    .thisWeek: "Esta semana",
    .lastWeek: "La semana pasada",
    .thisMonth: "Este mes",
    .lastMonth: "El mes pasado",
    .thisYear: "Este año",
    .lastYear: "El año pasado",
  ]
}

struct VIDKARSearchResultEntity: AppEntity, Sendable {
  static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Resultado de VIDKAR")
  static let defaultQuery = VIDKARSearchResultEntityQuery()

  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Tipo") var entityType: VIDKAREntityType
  @Property(title: "Enlace VIDKAR") var deepLink: String
  @Property(title: "Imagen opcional") var imageURL: String?

  var displayRepresentation: DisplayRepresentation {
    let symbolName: String
    switch entityType {
    case .movie: symbolName = "film"
    case .series: symbolName = "tv"
    case .episode: symbolName = "play.rectangle"
    case .course, .lesson: symbolName = "book.closed"
    case .user: symbolName = "person.crop.circle"
    case .purchase, .sale, .order: symbolName = "creditcard"
    case .product: symbolName = "shippingbox"
    case .message: symbolName = "message"
    case .download: symbolName = "arrow.down.circle"
    case .subscription: symbolName = "checkmark.seal"
    case .all: symbolName = "magnifyingglass"
    }
    return DisplayRepresentation(
      title: "\(title)",
      subtitle: "\(subtitle)",
      image: DisplayRepresentation.Image(systemName: symbolName, isTemplate: true)
    )
  }

  init(id: String, title: String, subtitle: String, summary: String, entityType: VIDKAREntityType, deepLink: String, imageURL: String? = nil) {
    self.id = id
    self.title = title
    self.subtitle = subtitle
    self.summary = summary
    self.entityType = entityType
    self.deepLink = deepLink
    self.imageURL = imageURL
  }

  init?(payload: MCPSearchEntityPayload) {
    guard let entityType = VIDKAREntityType(rawValue: payload.type),
          let url = URL(string: payload.deepLink), url.scheme?.lowercased() == "vidkar" else { return nil }
    self.init(
      id: "\(payload.type):\(payload.id)",
      title: payload.title,
      subtitle: payload.subtitle ?? "",
      summary: payload.description ?? "",
      entityType: entityType,
      deepLink: payload.deepLink,
      imageURL: payload.imageUrl
    )
  }

  init?(persistentIdentifier: String) {
    let components = persistentIdentifier.split(separator: ":", maxSplits: 1).map(String.init)
    guard components.count == 2,
          let entityType = VIDKAREntityType(rawValue: components[0]),
          let url = vidkarDeepLink(type: entityType, id: components[1]) else { return nil }
    self.init(id: persistentIdentifier, title: components[1], subtitle: components[0], summary: "", entityType: entityType, deepLink: url.absoluteString)
  }
}

struct VIDKARSearchResultEntityQuery: EntityStringQuery {
  func entities(matching string: String) async throws -> [VIDKARSearchResultEntity] {
    try await MCPTransport.shared.searchEntities(entity: "all", query: string)
  }

  func entities(for identifiers: [String]) async throws -> [VIDKARSearchResultEntity] {
    identifiers.compactMap { identifier in
      guard let entity = VIDKARSearchResultEntity(persistentIdentifier: identifier),
            ![.user, .purchase, .sale, .order, .message, .subscription, .lesson].contains(entity.entityType) else { return nil }
      return entity
    }
  }

  func suggestedEntities() async throws -> [VIDKARSearchResultEntity] { [] }
}

protocol VIDKARTypedAppEntity: AppEntity where ID == String {
  static var mcpType: String { get }
  static var requiresConfirmation: Bool { get }
  static var isSupported: Bool { get }
  var title: String { get }
  var subtitle: String { get }
  var summary: String { get }
  var deepLink: String { get }
  var imageURL: String? { get }
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String)
  init?(payload: MCPSearchEntityPayload)
  init?(persistentIdentifier: String)
}

extension VIDKARTypedAppEntity {
  static var requiresConfirmation: Bool { false }
  static var isSupported: Bool { true }
  var imageURL: String? { nil }
  static var typeDisplayRepresentation: TypeDisplayRepresentation {
    TypeDisplayRepresentation(name: LocalizedStringResource(stringLiteral: mcpType))
  }
  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(title)", subtitle: "\(subtitle)")
  }

  init?(payload: MCPSearchEntityPayload) {
    guard payload.type == Self.mcpType,
          URL(string: payload.deepLink)?.scheme?.lowercased() == "vidkar" else { return nil }
    self.init(
      id: "\(Self.mcpType):\(payload.id)",
      title: payload.title,
      subtitle: payload.subtitle ?? "",
      summary: payload.description ?? "",
      deepLink: payload.deepLink
    )
  }

  init?(persistentIdentifier: String) {
    let components = persistentIdentifier.split(separator: ":", maxSplits: 1).map(String.init)
    guard components.count == 2, components[0] == Self.mcpType,
          let entityType = VIDKAREntityType(rawValue: Self.mcpType),
          let url = vidkarDeepLink(type: entityType, id: components[1]) else { return nil }
    self.init(id: persistentIdentifier, title: components[1], subtitle: Self.mcpType, summary: "", deepLink: url.absoluteString)
  }
}

protocol VIDKARTypedEntityQuery: EntityStringQuery where Entity: VIDKARTypedAppEntity {}

extension VIDKARTypedEntityQuery {
  func entities(matching string: String) async throws -> [Entity] {
    guard Entity.isSupported, !Entity.requiresConfirmation,
          IOSCourseVisibility.allows(entityType: Entity.mcpType) else { return [] }
    let payloads = try await MCPTransport.shared.searchEntityPayloads(entity: Entity.mcpType, query: string)
    return payloads.compactMap(Entity.init(payload:))
  }

  func entities(for identifiers: [Entity.ID]) async throws -> [Entity] {
    guard Entity.isSupported, !Entity.requiresConfirmation,
          IOSCourseVisibility.allows(entityType: Entity.mcpType) else { return [] }
    return identifiers.compactMap(Entity.init(persistentIdentifier:))
  }

  func suggestedEntities() async throws -> [Entity] { [] }
}

struct MovieEntityQuery: VIDKARTypedEntityQuery { typealias Entity = MovieEntity }
struct MovieEntity: VIDKARTypedAppEntity {
  static let mcpType = "movie"
  static var defaultQuery: MovieEntityQuery { MovieEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct SeriesEntityQuery: VIDKARTypedEntityQuery { typealias Entity = SeriesEntity }
struct SeriesEntity: VIDKARTypedAppEntity {
  static let mcpType = "series"
  static var defaultQuery: SeriesEntityQuery { SeriesEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct EpisodeEntityQuery: VIDKARTypedEntityQuery { typealias Entity = EpisodeEntity }
struct EpisodeEntity: VIDKARTypedAppEntity {
  static let mcpType = "episode"
  static var defaultQuery: EpisodeEntityQuery { EpisodeEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct CourseEntityQuery: VIDKARTypedEntityQuery { typealias Entity = CourseEntity }
struct CourseEntity: VIDKARTypedAppEntity {
  static let mcpType = "course"
  static var defaultQuery: CourseEntityQuery { CourseEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct LessonEntityQuery: VIDKARTypedEntityQuery { typealias Entity = LessonEntity }
struct LessonEntity: VIDKARTypedAppEntity {
  static let mcpType = "lesson"
  static let requiresConfirmation = true
  static var defaultQuery: LessonEntityQuery { LessonEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct UserEntityQuery: VIDKARTypedEntityQuery { typealias Entity = UserEntity }
struct UserEntity: VIDKARTypedAppEntity {
  static let mcpType = "user"
  static let requiresConfirmation = true
  static var defaultQuery: UserEntityQuery { UserEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct PurchaseEntityQuery: VIDKARTypedEntityQuery { typealias Entity = PurchaseEntity }
struct PurchaseEntity: VIDKARTypedAppEntity {
  static let mcpType = "purchase"
  static let requiresConfirmation = true
  static var defaultQuery: PurchaseEntityQuery { PurchaseEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct SaleEntityQuery: VIDKARTypedEntityQuery { typealias Entity = SaleEntity }
struct SaleEntity: VIDKARTypedAppEntity {
  static let mcpType = "sale"
  static let requiresConfirmation = true
  static var defaultQuery: SaleEntityQuery { SaleEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct ProductEntityQuery: VIDKARTypedEntityQuery { typealias Entity = ProductEntity }
struct ProductEntity: VIDKARTypedAppEntity {
  static let mcpType = "product"
  static var defaultQuery: ProductEntityQuery { ProductEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct MessageEntityQuery: VIDKARTypedEntityQuery { typealias Entity = MessageEntity }
struct MessageEntity: VIDKARTypedAppEntity {
  static let mcpType = "message"
  static let requiresConfirmation = true
  static var defaultQuery: MessageEntityQuery { MessageEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct DownloadEntityQuery: VIDKARTypedEntityQuery { typealias Entity = DownloadEntity }
struct DownloadEntity: VIDKARTypedAppEntity {
  static let mcpType = "download"
  static let isSupported = false
  static var defaultQuery: DownloadEntityQuery { DownloadEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

struct SubscriptionEntityQuery: VIDKARTypedEntityQuery { typealias Entity = SubscriptionEntity }
struct SubscriptionEntity: VIDKARTypedAppEntity {
  static let mcpType = "subscription"
  static let requiresConfirmation = true
  static var defaultQuery: SubscriptionEntityQuery { SubscriptionEntityQuery() }
  let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String) { self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink }
}

private func vidkarDeepLink(type: VIDKAREntityType, id: String?, query: String? = nil, extra: [String: String] = [:]) -> URL? {
  var components = URLComponents()
  components.scheme = "vidkar"
  components.host = type == .all ? "search" : type.rawValue
  if let id, type != .all {
    let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
    components.path = "/\(id.addingPercentEncoding(withAllowedCharacters: allowed) ?? id)"
  }
  var items = extra.map { URLQueryItem(name: $0.key, value: $0.value) }
  if let query, !query.isEmpty { items.append(URLQueryItem(name: "q", value: query)) }
  if !items.isEmpty { components.queryItems = items }
  return components.url
}
#endif

protocol VIDKARCatalogAppEntity: AppEntity where ID == String {
  static var mcpType: String { get }
  static var mcpCategory: String? { get }
  static var symbolName: String { get }
  static func backendID(from entityID: String) -> String?
  var title: String { get }
  var subtitle: String { get }
  var summary: String { get }
  var deepLink: String { get }
  var thumbnailImageURL: URL? { get }
  var thumbnailImageData: Data? { get }
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String, thumbnailURL: String?, thumbnailData: Data?)
  init?(payload: VIDKARCatalogEntityPayload)
}

extension VIDKARCatalogAppEntity {
  static var mcpCategory: String? { nil }
  public static var typeDisplayRepresentation: TypeDisplayRepresentation {
    TypeDisplayRepresentation(name: LocalizedStringResource(stringLiteral: "VIDKAR \(mcpType)"))
  }

  public var displayRepresentation: DisplayRepresentation {
    let image: DisplayRepresentation.Image
    if let data = thumbnailImageData {
      image = DisplayRepresentation.Image(data: data)
    } else if let url = thumbnailImageURL {
      image = DisplayRepresentation.Image(url: url)
    } else {
      image = DisplayRepresentation.Image(systemName: Self.symbolName, isTemplate: true)
    }
    return DisplayRepresentation(
      title: "\(title)",
      subtitle: "\(subtitle)",
      image: image
    )
  }

  init?(payload: VIDKARCatalogEntityPayload) {
    guard payload.type == Self.mcpType,
          Self.isValidDeepLink(payload.deepLink) else { return nil }
    self.init(
      id: "\(Self.mcpType):\(payload.id)",
      title: payload.title,
      subtitle: payload.subtitle ?? "",
      summary: payload.description ?? "",
      deepLink: payload.deepLink,
      thumbnailURL: payload.imageUrl,
      thumbnailData: nil
    )
  }

  static func backendID(from entityID: String) -> String? {
    let entityPrefix = "\(mcpType):"
    guard entityID.hasPrefix(entityPrefix) else { return nil }
    let value = String(entityID.dropFirst(entityPrefix.count))
    guard let mcpCategory else { return value.isEmpty ? nil : value }
    let categoryPrefix = "\(mcpCategory):"
    guard value.hasPrefix(categoryPrefix) else { return nil }
    let backendID = String(value.dropFirst(categoryPrefix.count))
    return backendID.isEmpty ? nil : backendID
  }

  static func isValidDeepLink(_ value: String) -> Bool {
    guard let components = URLComponents(string: value),
          components.scheme?.lowercased() == "vidkar",
          components.host?.lowercased() == mcpType,
          components.path.split(separator: "/").count == 1 else { return false }
    if let mcpCategory {
      return components.queryItems?.first(where: { $0.name == "source" })?.value == mcpCategory
    }
    return true
  }
}

private func searchVIDKARCatalogWithImages<Entity: VIDKARCatalogAppEntity>(_ type: Entity.Type, query: String) async throws -> ([Entity], [VIDKARSnippetItem]) {
  guard IOSCourseVisibility.allows(entityType: Entity.mcpType) else { return ([], []) }
  let normalizedQuery = Entity.mcpType == "course" && query.isEmpty ? "" : try MCPCatalogQuery.query(query)
  let session = try await MCPTransport.shared.querySession()
  let payloads = try await MCPTransport.shared.searchCatalogEntities(
    entity: Entity.mcpType,
    query: normalizedQuery,
    category: Entity.mcpCategory
  )
  var entities: [Entity] = []
  var items: [VIDKARSnippetItem] = []
  for payload in payloads.prefix(5) {
    guard let parsed = Entity(payload: payload) else { throw MCPError.invalidResponse }
    let (loadedImage, _) = try await loadVIDKARProfileAvatar(payload.imageUrl)
    let cleanTitle = MCPCatalogQuery.text(parsed.title, limit: 160)
    let cleanSubtitle = MCPCatalogQuery.text(parsed.subtitle, limit: 120)
    let cleanSummary = MCPCatalogQuery.text(parsed.summary, limit: 240)
    let entity = Entity(
      id: parsed.id,
      title: cleanTitle,
      subtitle: cleanSubtitle,
      summary: cleanSummary,
      deepLink: parsed.deepLink,
      thumbnailURL: payload.imageUrl,
      thumbnailData: loadedImage?.data
    )
    entities.append(entity)
    items.append(VIDKARSnippetItem(
      id: entity.id,
      title: cleanTitle,
      subtitle: cleanSubtitle,
      detail: cleanSummary,
      badge: nil,
      symbolName: Entity.symbolName,
      image: loadedImage?.image,
      circularImage: false,
      openURL: validatedVIDKAROpenLink(entity.deepLink)
    ))
  }
  try await MCPTransport.shared.assertQuerySession(session)
  return (entities, items)
}

private func searchVIDKARCatalog<Entity: VIDKARCatalogAppEntity>(_ type: Entity.Type, query: String) async throws -> [Entity] {
  try await searchVIDKARCatalogWithImages(type, query: query).0
}

private func resolveVIDKARCatalog<Entity: VIDKARCatalogAppEntity>(_ type: Entity.Type, identifiers: [String]) async throws -> [Entity] {
  guard IOSCourseVisibility.allows(entityType: Entity.mcpType) else { return [] }
  var resolved: [Entity] = []
  for identifier in identifiers.prefix(20) {
    guard let backendID = Entity.backendID(from: identifier) else { continue }
    let payloads = try await MCPTransport.shared.searchCatalogEntities(
      entity: Entity.mcpType,
      id: backendID,
      category: Entity.mcpCategory
    )
    resolved.append(contentsOf: payloads.compactMap(Entity.init(payload:)))
  }
  return resolved
}

public struct VIDKARMovieEntityQuery: EntityStringQuery {
  public init() {}
  public typealias Entity = VIDKARMovieAppEntity
  public func entities(matching string: String) async throws -> [Entity] {
    try await VIDKARSiriContentCatalog.search(.movie, matching: string).map(Entity.init(item:))
  }
  public func entities(for identifiers: [Entity.ID]) async throws -> [Entity] {
    var results: [Entity] = []
    for identifier in identifiers.prefix(5) {
      guard let id = Entity.backendID(from: identifier) else { continue }
      let items = try await VIDKARSiriContentCatalog.search(.movie, matching: nil, resultID: id)
      results.append(contentsOf: items.map(Entity.init(item:)))
    }
    return results
  }
  public func suggestedEntities() async throws -> [Entity] { [] }
}

public struct VIDKARMovieAppEntity: VIDKARCatalogAppEntity {
  static let mcpType = "movie"
  static let symbolName = "film"
  public static var defaultQuery: VIDKARMovieEntityQuery { VIDKARMovieEntityQuery() }
  public let id: String
  @Property(title: "Título") public var title: String
  @Property(title: "Subtítulo") public var subtitle: String
  @Property(title: "Descripción") public var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  let thumbnailImageURL: URL?
  public let thumbnailImageData: Data?
  public var detailURL: URL? {
    Self.backendID(from: id).flatMap { vidkarSiriDetailLink(type: "movie", id: $0) }
  }
  init(item: VIDKARSiriContentCatalog.Item) {
    self.init(id: "movie:\(item.id)", title: item.title, subtitle: item.subtitle, summary: item.detail,
      deepLink: item.detailURL?.absoluteString ?? "", thumbnailData: item.imageData)
  }
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String, thumbnailURL: String? = nil, thumbnailData: Data? = nil) {
    self.thumbnailImageURL = thumbnailURL.flatMap(validatedVIDKARUserAvatarURL)
    self.thumbnailImageData = thumbnailData
    self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink
  }
}

public struct VIDKARSeriesEntityQuery: EntityStringQuery {
  public init() {}
  public typealias Entity = VIDKARSeriesAppEntity
  public func entities(matching string: String) async throws -> [Entity] { try await searchVIDKARCatalog(Entity.self, query: string) }
  public func entities(for identifiers: [Entity.ID]) async throws -> [Entity] { try await resolveVIDKARCatalog(Entity.self, identifiers: identifiers) }
  public func suggestedEntities() async throws -> [Entity] { [] }
}

public struct VIDKARSeriesAppEntity: VIDKARCatalogAppEntity {
  static let mcpType = "series"
  static let symbolName = "tv"
  public static var defaultQuery: VIDKARSeriesEntityQuery { VIDKARSeriesEntityQuery() }
  public let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  let thumbnailImageURL: URL?
  let thumbnailImageData: Data?
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String, thumbnailURL: String? = nil, thumbnailData: Data? = nil) {
    self.thumbnailImageURL = thumbnailURL.flatMap(validatedVIDKARUserAvatarURL)
    self.thumbnailImageData = thumbnailData
    self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink
  }
}

public struct VIDKARCourseEntityQuery: EntityStringQuery {
  public init() {}
  public typealias Entity = VIDKARCourseAppEntity
  public func entities(matching string: String) async throws -> [Entity] { try await searchVIDKARCatalog(Entity.self, query: string) }
  public func entities(for identifiers: [Entity.ID]) async throws -> [Entity] { try await resolveVIDKARCatalog(Entity.self, identifiers: identifiers) }
  public func suggestedEntities() async throws -> [Entity] { [] }
}

public struct VIDKARCourseAppEntity: VIDKARCatalogAppEntity {
  static let mcpType = "course"
  static let symbolName = "book.closed"
  public static var defaultQuery: VIDKARCourseEntityQuery { VIDKARCourseEntityQuery() }
  public let id: String
  @Property(title: "Título") var title: String
  @Property(title: "Subtítulo") var subtitle: String
  @Property(title: "Descripción") var summary: String
  @Property(title: "Enlace VIDKAR") var deepLink: String
  let thumbnailImageURL: URL?
  let thumbnailImageData: Data?
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String, thumbnailURL: String? = nil, thumbnailData: Data? = nil) {
    self.thumbnailImageURL = thumbnailURL.flatMap(validatedVIDKARUserAvatarURL)
    self.thumbnailImageData = thumbnailData
    self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink
  }
}

public struct VIDKARCommerceProductEntityQuery: EntityStringQuery {
  public init() {}
  public typealias Entity = VIDKARCommerceProductAppEntity
  public func entities(matching string: String) async throws -> [Entity] { try await search(matching: string) }
  public func search(matching query: String?) async throws -> [Entity] {
    try await VIDKARCommerceCatalog.products(matching: query, includeThumbnails: true).map(Entity.init(product:))
  }
  public func entities(for identifiers: [Entity.ID]) async throws -> [Entity] {
    var results: [Entity] = []
    for identifier in identifiers.prefix(5) {
      guard let id = Entity.backendID(from: identifier) else { continue }
      let products = try await VIDKARCommerceCatalog.products(matching: nil, includeThumbnails: true, productID: id)
      results.append(contentsOf: products.map(Entity.init(product:)))
    }
    return results
  }
  public func suggestedEntities() async throws -> [Entity] { [] }
}

public enum VIDKARCommerceCatalog {
  public struct Product: Decodable, Sendable {
    public let id: String
    public let name: String
    public let storeName: String?
    public let price: Double?
    public let currency: String?
    public let description: String?
    let imageUrls: [String]?
    public fileprivate(set) var thumbnailData: Data? = nil
    public var detailURL: URL? { vidkarSiriDetailLink(type: "product", id: id, source: "COMERCIO") }

    private enum CodingKeys: String, CodingKey {
      case id, name, storeName, price, currency, description, imageUrls
    }
  }

  private struct Response: Decodable {
    let success: Bool?
    let products: [Product]
  }

  public static func products(matching query: String?, includeThumbnails: Bool = false, productID: String? = nil) async throws -> [Product] {
    let term = query?.trimmingCharacters(in: .whitespaces) ?? ""
    var arguments: [String: Any] = ["limit": MCPCatalogQuery.limit]
    if !term.isEmpty { arguments["query"] = try MCPCatalogQuery.query(term) }
    if let productID { arguments["productId"] = try MCPCatalogQuery.query(productID) }

    let transport = MCPTransport.shared
    let session = try await transport.querySession()
    let output = try await transport.execute(name: "list_commerce_products", arguments: arguments,
      expectedRevision: session.revision)
    guard let response = try? JSONDecoder().decode(Response.self, from: Data(output.utf8)),
          response.success != false else { throw MCPError.invalidResponse }
    var seen = Set<String>()
    let products = response.products.compactMap { product -> Product? in
      let name = MCPCatalogQuery.text(product.name, limit: 160)
      guard !name.isEmpty, !product.id.isEmpty, productID == nil || product.id == productID,
            seen.insert(product.id).inserted else { return nil }
      return Product(id: product.id, name: name,
        storeName: product.storeName.map { MCPCatalogQuery.text($0, limit: 100) },
        price: product.price, currency: product.currency,
        description: product.description.map { MCPCatalogQuery.text($0, limit: 180) },
        imageUrls: product.imageUrls)
    }
    var results = Array(products.prefix(MCPCatalogQuery.limit))
    if includeThumbnails {
      let images = try await vidkarCatalogThumbnails(results.map { product in
        product.imageUrls?.first(where: { validatedVIDKARUserAvatarURL($0) != nil })
      })
      for (index, image) in images { results[index].thumbnailData = image }
    }
    try await transport.assertQuerySession(session)
    return results
  }
}

public enum VIDKARPlanCatalog {
  public enum Kind: String, Sendable { case cubacel, proxy, vpn }

  public struct Offer: Sendable {
    public let id: String
    public let title: String
    public let subtitle: String
    public let detail: String
    public let price: Double
    public let currency: String
  }

  private struct Row: Decodable {
    let productId: String?
    let packageId: String?
    let name: String
    let label: String?
    let operatorName: String?
    let description: String?
    let price: Double?
    let unitPrice: Double?
    let currency: String

    private enum CodingKeys: String, CodingKey {
      case productId, packageId, name, label, description, price, unitPrice, currency
      case operatorName = "operator"
    }
  }

  private struct Response: Decodable {
    let success: Bool?
    let products: [Row]?
    let packages: [Row]?
  }

  public static func list(_ kind: Kind, matching query: String?) async throws -> [Offer] {
    let term = query?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let isRecharge = kind == .cubacel
    var arguments: [String: Any] = ["limit": MCPCatalogQuery.limit]
    if !term.isEmpty { arguments["query"] = try MCPCatalogQuery.query(term) }
    else if isRecharge { arguments["query"] = "Cubacel" }
    if !isRecharge { arguments["type"] = kind.rawValue.uppercased() }
    let transport = MCPTransport.shared
    let session = try await transport.querySession()
    let output = try await transport.execute(name: isRecharge ? "list_recharge_products" : "list_proxyvpn_packages",
      arguments: arguments, expectedRevision: session.revision)
    guard let response = try? JSONDecoder().decode(Response.self, from: Data(output.utf8)),
          response.success != false,
          let rows = isRecharge ? response.products : response.packages else { throw MCPError.invalidResponse }
    try await transport.assertQuerySession(session)
    var seen = Set<String>()
    return rows.prefix(MCPCatalogQuery.limit).compactMap { row in
      if isRecharge && ![row.operatorName ?? "", row.name].contains(where: { $0.localizedCaseInsensitiveContains("Cubacel") }) {
        return nil
      }
      let title = MCPCatalogQuery.cardText(row.name, limit: 160)
      guard let id = isRecharge ? row.productId : row.packageId, !id.isEmpty,
            let price = isRecharge ? row.price : row.unitPrice, price.isFinite, price > 0,
            !title.isEmpty, row.currency.range(of: "^[A-Z]{3}$", options: .regularExpression) != nil,
            seen.insert(id).inserted else { return nil }
      return Offer(id: id, title: title, subtitle: MCPCatalogQuery.cardText(row.operatorName ?? row.label, limit: 120),
        detail: MCPCatalogQuery.cardText(row.description, limit: 240), price: price, currency: row.currency)
    }
  }
}

private func vidkarCatalogThumbnails(_ urls: [String?]) async throws -> [Int: Data] {
  try await withThrowingTaskGroup(of: (Int, Data?).self) { group in
    for (index, url) in urls.enumerated() {
      guard let url else { continue }
      group.addTask {
        let (image, _) = try await loadVIDKARProfileAvatar(url)
        return (index, image?.data)
      }
    }
    var images: [Int: Data] = [:]
    for try await (index, image) in group { images[index] = image }
    return images
  }
}

public enum VIDKARSiriContentCatalog {
  public enum Kind: String, Sendable {
    case movie, series, episode, course, lesson, product
  }

  public struct Item: Sendable {
    public let id: String
    public let title: String
    public let subtitle: String
    public let detail: String
    public let imageData: Data?
    public let detailURL: URL?
  }

  public static func search(_ kind: Kind, matching query: String?, resultID: String? = nil) async throws -> [Item] {
    guard IOSCourseVisibility.allows(entityType: kind.rawValue) else { return [] }
    let productParts = kind == .product ? resultID?.split(separator: ":", maxSplits: 1) : nil
    let category = productParts?.count == 2 ? productParts?.first.map { String($0) } : nil
    let backendID = productParts?.count == 2 ? productParts?.last.map { String($0) } : resultID
    if let backendID { _ = try MCPCatalogQuery.query(backendID) }
    let term: String
    if resultID != nil || (kind == .course && (query ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
      term = ""
    } else {
      term = try MCPCatalogQuery.query(query ?? "")
    }
    let transport = MCPTransport.shared
    let session = try await transport.querySession()
    let payloads = try await transport.searchCatalogEntities(entity: kind.rawValue, query: term, id: backendID, category: category,
      limit: MCPCatalogQuery.limit, expectedRevision: session.revision)
    guard payloads.count <= MCPCatalogQuery.limit,
          payloads.allSatisfy({ $0.type == kind.rawValue && !$0.id.isEmpty }) else {
      throw MCPError.invalidResponse
    }

    var seen = Set<String>()
    let matches = payloads.filter {
      (resultID == nil || $0.id == resultID) && seen.insert($0.id).inserted && !MCPCatalogQuery.text($0.title, limit: 160).isEmpty
    }
    let images = try await vidkarCatalogThumbnails(matches.map(\.imageUrl))
    let results = matches.enumerated().map { index, item in
      let productID = kind == .product ? item.id.split(separator: ":", maxSplits: 1) : []
      let source = productID.count == 2 ? String(productID[0]) : nil
      let id = productID.count == 2 ? String(productID[1]) : item.id
      let genres = (item.cardData?.clasificacion ?? []).prefix(3)
        .map { MCPCatalogQuery.cardText($0, limit: 40) }
      let subtitle = ([MCPCatalogQuery.cardText(item.subtitle, limit: 80)] + genres)
        .filter { !$0.isEmpty }.joined(separator: " · ")
      return Item(id: item.id, title: MCPCatalogQuery.text(item.title, limit: 160), subtitle: subtitle,
        detail: MCPCatalogQuery.cardText(item.description, limit: 240), imageData: images[index],
        detailURL: vidkarSiriDetailLink(type: item.type, id: id, originalLink: item.deepLink, source: source))
    }
    try await transport.assertQuerySession(session)
    return results
  }
}

public struct VIDKARCommerceProductAppEntity: VIDKARCatalogAppEntity {
  static let mcpType = "product"
  static let mcpCategory = "COMERCIO"
  static let symbolName = "shippingbox"
  public static var defaultQuery: VIDKARCommerceProductEntityQuery { VIDKARCommerceProductEntityQuery() }
  public let id: String
  @Property(title: "Título") public var title: String
  @Property(title: "Tienda") public var subtitle: String
  @Property(title: "Descripción") public var summary: String
  @Property(title: "Precio") public var price: String?
  @Property(title: "Enlace VIDKAR") var deepLink: String
  let thumbnailImageURL: URL?
  public let thumbnailImageData: Data?
  public var detailURL: URL? {
    Self.backendID(from: id).flatMap { vidkarSiriDetailLink(type: "product", id: $0, source: "COMERCIO") }
  }
  init(product: VIDKARCommerceCatalog.Product) {
    self.init(id: "product:COMERCIO:\(product.id)", title: product.name, subtitle: product.storeName ?? "",
      summary: product.description ?? "", deepLink: product.detailURL?.absoluteString ?? "", thumbnailData: product.thumbnailData)
    if let amount = product.price, amount.isFinite, amount >= 0,
       let currency = product.currency, currency.range(of: "^[A-Z]{3}$", options: .regularExpression) != nil {
      price = "\(amount.formatted(.number.precision(.fractionLength(2)))) \(currency)"
    }
  }
  init(id: String, title: String, subtitle: String, summary: String, deepLink: String, thumbnailURL: String? = nil, thumbnailData: Data? = nil) {
    self.thumbnailImageURL = thumbnailURL.flatMap(validatedVIDKARUserAvatarURL)
    self.thumbnailImageData = thumbnailData
    self.id = id; self.title = title; self.subtitle = subtitle; self.summary = summary; self.deepLink = deepLink
    self.price = nil
  }
}

// Siri responde en segundo plano; solo si no hay coincidencias pregunta antes de abrir la búsqueda en la app.
@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
@available(*, deprecated, message: "ForegroundContinuableIntent es el único mecanismo de continuación disponible desde iOS 16.4")
private func offerVIDKARInAppSearch(
  _ intent: some ForegroundContinuableIntent,
  query: String,
  entityType: String
) async -> Bool {
  guard let url = validatedVIDKARInAppSearchLink(query: query, entityType: entityType) else { return false }
  let prompt = String(localized: "No encontré coincidencias en VIDKAR. ¿Quieres buscarlo dentro de la app?")
  do {
    // El sistema trae la app al frente; SiriSearchNavigation consume la entrega pendiente.
    return try await intent.requestToContinueInForeground(IntentDialog(stringLiteral: prompt)) {
      MCPInAppSearchDelivery.shared.enqueue(url)
      return true
    }
  } catch {
    return false
  }
}

@available(iOS 16.4, *)
private func catalogDialogAfterInAppOffer(opened: Bool) -> IntentDialog {
  IntentDialog(stringLiteral: opened
    ? String(localized: "Abriendo la búsqueda en VIDKAR.")
    : String(localized: "No encontré coincidencias en el catálogo autorizado de VIDKAR."))
}

@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
@available(*, deprecated)
extension VIDKARSearchMoviesIntent: ForegroundContinuableIntent {}
@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
@available(*, deprecated)
extension VIDKARSearchSeriesIntent: ForegroundContinuableIntent {}
@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
@available(*, deprecated)
extension VIDKARSearchCoursesIntent: ForegroundContinuableIntent {}
@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
@available(*, deprecated)
extension VIDKARSearchCommerceProductsIntent: ForegroundContinuableIntent {}
@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
@available(*, deprecated)
extension VIDKARSearchUserByUsernameIntent: ForegroundContinuableIntent {}

@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
public struct VIDKARSearchMoviesIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Busca películas"
  public static let description = IntentDescription(
    "Busca películas visibles en el catálogo de VIDKAR y devuelve resultados tipados sin abrir la app. Si no hay coincidencias, pregunta antes de abrir la búsqueda dentro de VIDKAR.",
    categoryName: "Catálogo",
    searchKeywords: ["película", "film", "cine", "ver", "catálogo"])
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Título o búsqueda", default: "") public var query: String
  public static var parameterSummary: some ParameterSummary { Summary("Busca películas: \(\.$query)") }

  public func perform() async throws -> some IntentResult & ReturnsValue<[VIDKARMovieAppEntity]> & ProvidesDialog & ShowsSnippetView {
    let term = query.isEmpty ? try await $query.requestValue("¿Qué película quieres buscar?") : query
    let (entities, items) = try await searchVIDKARCatalogWithImages(VIDKARMovieAppEntity.self, query: term)
    let view = catalogSnippet(entities, items: items, title: "Películas VIDKAR", query: term, entityType: "movie")
    if entities.isEmpty {
      let opened = await offerVIDKARInAppSearch(self, query: term, entityType: "movie")
      return .result(value: entities, dialog: catalogDialogAfterInAppOffer(opened: opened), view: view)
    }
    return .result(value: entities, dialog: catalogDialog(entities), view: view)
  }
}

@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
public struct VIDKARSearchSeriesIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Busca series"
  public static let description = IntentDescription(
    "Busca series visibles del catálogo VIDKAR con autorización actual, sin abrir la app. Si no hay coincidencias, pregunta antes de abrir la búsqueda dentro de VIDKAR.",
    categoryName: "Catálogo",
    searchKeywords: ["serie", "temporada", "episodio", "ver", "catálogo"])
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Título o búsqueda", default: "") public var query: String
  public static var parameterSummary: some ParameterSummary { Summary("Busca series: \(\.$query)") }

  public func perform() async throws -> some IntentResult & ReturnsValue<[VIDKARSeriesAppEntity]> & ProvidesDialog & ShowsSnippetView {
    let term = query.isEmpty ? try await $query.requestValue("¿Qué serie quieres buscar?") : query
    let (entities, items) = try await searchVIDKARCatalogWithImages(VIDKARSeriesAppEntity.self, query: term)
    let view = catalogSnippet(entities, items: items, title: "Series VIDKAR", query: term, entityType: "series")
    if entities.isEmpty {
      let opened = await offerVIDKARInAppSearch(self, query: term, entityType: "series")
      return .result(value: entities, dialog: catalogDialogAfterInAppOffer(opened: opened), view: view)
    }
    return .result(value: entities, dialog: catalogDialog(entities), view: view)
  }
}

@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
public struct VIDKARSearchCoursesIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Busca cursos"
  public static let description = IntentDescription(
    "Busca cursos publicados y autorizados para el usuario en VIDKAR sin abrir la app. Si no hay coincidencias, pregunta antes de abrir la búsqueda dentro de VIDKAR.",
    categoryName: "Catálogo",
    searchKeywords: ["curso", "clase", "lección", "profesor", "aprender"])
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Nombre o búsqueda", default: "") public var query: String
  public static var parameterSummary: some ParameterSummary { Summary("Busca cursos: \(\.$query)") }

  public func perform() async throws -> some IntentResult & ReturnsValue<[VIDKARCourseAppEntity]> & ProvidesDialog & ShowsSnippetView {
    let term = query.isEmpty ? try await $query.requestValue("¿Qué curso quieres buscar?") : query
    let (entities, items) = try await searchVIDKARCatalogWithImages(VIDKARCourseAppEntity.self, query: term)
    let view = catalogSnippet(entities, items: items, title: "Cursos VIDKAR", query: term, entityType: "course")
    if entities.isEmpty {
      let opened = await offerVIDKARInAppSearch(self, query: term, entityType: "course")
      return .result(value: entities, dialog: catalogDialogAfterInAppOffer(opened: opened), view: view)
    }
    return .result(value: entities, dialog: catalogDialog(entities), view: view)
  }
}

@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
public struct VIDKARSearchCommerceProductsIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Busca productos de Comercio"
  public static let description = IntentDescription(
    "Busca productos únicamente en el catálogo COMERCIO de VIDKAR sin abrir la app. Si no hay coincidencias, pregunta antes de abrir la búsqueda dentro de VIDKAR.",
    categoryName: "Catálogo",
    searchKeywords: ["producto", "comercio", "tienda", "comprar", "precio"])
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Producto o búsqueda", default: "") public var query: String
  public static var parameterSummary: some ParameterSummary { Summary("Busca en Comercio: \(\.$query)") }

  public func perform() async throws -> some IntentResult & ReturnsValue<[VIDKARCommerceProductAppEntity]> & ProvidesDialog & ShowsSnippetView {
    let term = query.isEmpty ? try await $query.requestValue("¿Qué producto quieres buscar?") : query
    let (entities, items) = try await searchVIDKARCatalogWithImages(VIDKARCommerceProductAppEntity.self, query: term)
    let view = catalogSnippet(entities, items: items, title: "Comercio VIDKAR", query: term, entityType: "product")
    if entities.isEmpty {
      let opened = await offerVIDKARInAppSearch(self, query: term, entityType: "product")
      return .result(value: entities, dialog: catalogDialogAfterInAppOffer(opened: opened), view: view)
    }
    return .result(value: entities, dialog: catalogDialog(entities), view: view)
  }
}

@available(iOS 16.0, *)
public enum VIDKARAccountService: String, AppEnum {
  case proxy
  case vpn

  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Servicio de cuenta")
  public static let caseDisplayRepresentations: [VIDKARAccountService: DisplayRepresentation] = [
    .proxy: "Proxy",
    .vpn: "VPN",
  ]
}

public struct VIDKARServiceUsageAppEntity: TransientAppEntity {
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Uso de Proxy o VPN")
  public static let defaultQuery = VIDKARServiceUsageEntityQuery()
  public var id: String
  @Property(title: "Servicio") var service: VIDKARAccountService
  @Property(title: "Activo") var active: Bool
  @Property(title: "Conectado") var connected: Bool?
  @Property(title: "Bytes usados") var usedBytes: Double
  @Property(title: "Límite en MB") var limitMB: Double
  @Property(title: "Ilimitado") var unlimited: Bool
  @Property(title: "Vencimiento") var expiresAt: Date?
  @Property(title: "Estado") var summary: String

  public var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "Uso de \(service.rawValue.uppercased()) VIDKAR",
      subtitle: "\(summary)",
      image: DisplayRepresentation.Image(systemName: "shield.lefthalf.filled", isTemplate: true)
    )
  }

  public init() {
    id = ""
    service = .proxy
    active = false
    connected = nil
    usedBytes = 0
    limitMB = 0
    unlimited = false
    expiresAt = nil
    summary = ""
  }

  init(service: VIDKARAccountService, active: Bool, connected: Bool?, usedBytes: Double, limitMB: Double, unlimited: Bool, expiresAt: Date?, summary: String) {
    id = UUID().uuidString
    self.service = service
    self.active = active
    self.connected = connected
    self.usedBytes = usedBytes
    self.limitMB = limitMB
    self.unlimited = unlimited
    self.expiresAt = expiresAt
    self.summary = summary
  }
}

@available(iOS 16.0, *)
public struct VIDKARServiceUsageEntityQuery: EntityQuery {
  public init() {}
  public func entities(for identifiers: [VIDKARServiceUsageAppEntity.ID]) async throws -> [VIDKARServiceUsageAppEntity] { [] }
  public func suggestedEntities() async throws -> [VIDKARServiceUsageAppEntity] { [] }
}

@available(iOS 16.0, *)
public struct VIDKARGetServiceUsageIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta mi Proxy o VPN"
  public static let description = IntentDescription("Consulta el uso del servicio seleccionado y solo devuelve estado y consumo, nunca credenciales ni servidores.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Servicio", default: .proxy) public var service: VIDKARAccountService
  public static var parameterSummary: some ParameterSummary { Summary("Consulta mi \(\.$service) en VIDKAR") }

  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARServiceUsageAppEntity> & ProvidesDialog & ShowsSnippetView {
    let session = try await MCPTransport.shared.querySession()
    let output = try await MCPTransport.shared.executeForSession(
      name: "get_service_usage",
      arguments: ["userId": session.ownerId],
      ownerId: session.ownerId,
      revision: session.revision.uuidString
    )
    guard let data = output.data(using: .utf8),
          let payload = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          payload["success"] as? Bool == true,
          let services = payload["serviceUsage"] as? [String: Any],
          let usage = services[service.rawValue] as? [String: Any] else { throw MCPError.invalidResponse }

    let active = usage["active"] as? Bool ?? false
    let connected = (usage["connected"] as? Bool)
    let usedBytes = (usage["usedBytes"] as? NSNumber)?.doubleValue ?? 0
    let limitMB = (usage["limitMB"] as? NSNumber)?.doubleValue ?? 0
    let unlimited = usage["unlimited"] as? Bool ?? false
    let expiresAt = (usage["expiresAt"] as? String).flatMap { ISO8601DateFormatter().date(from: $0) }
    let state = active ? "Activo" : "Inactivo"
    let connection = service == .vpn
      ? (connected.map { $0 ? "conectado" : "sin conexión" } ?? "conexión no disponible")
      : ""
    let limit = unlimited ? "sin límite" : "límite \(String(format: "%.0f", limitMB)) MB"
    let subtitle = [state, connection, "\(String(format: "%.0f", usedBytes)) bytes usados", limit].filter { !$0.isEmpty }.joined(separator: " · ")
    let entity = VIDKARServiceUsageAppEntity(
      service: service,
      active: active,
      connected: connected,
      usedBytes: usedBytes,
      limitMB: limitMB,
      unlimited: unlimited,
      expiresAt: expiresAt,
      summary: subtitle
    )
    try await MCPTransport.shared.assertQuerySession(session)
    return .result(value: entity, dialog: "El consumo está disponible en la tarjeta.",
      view: VIDKARReadSnippetView(title: "Mi \(service.rawValue.uppercased())", subtitle: "VIDKAR", lines: [subtitle]))
  }
}

private func catalogFailure(_ error: Error) -> MCPCatalogQuery.Failure {
  if let failure = error as? MCPCatalogQuery.Failure { return failure }
  if error is MCPQueryError { return .expired }
  guard let error = error as? MCPError else { return .unavailable }
  switch error {
  case .notConfigured: return .notConfigured
  case .ownerMismatch: return .authentication
  case .toolNotAllowed: return .forbidden
  case .confirmationRequired: return .confirmationRequired
  case .invalidResponse: return .invalidResponse
  case .network: return .network
  case .http(let status, _):
    if status == 401 { return .authentication }
    if status == 403 { return .forbidden }
    return .unavailable
  case .server(let message):
    let payload = (try? JSONSerialization.jsonObject(with: Data(message.utf8))) as? [String: Any]
    return MCPCatalogQuery.failure(code: (payload?["error"] as? [String: Any])?["code"] as? String)
  }
}

private func catalogDialog<Entity: VIDKARCatalogAppEntity>(_ entities: [Entity]) -> IntentDialog {
  IntentDialog(stringLiteral: MCPCatalogQuery.summary(entities.map { ($0.title, $0.subtitle, $0.summary) }))
}

private func catalogSnippet<Entity: VIDKARCatalogAppEntity>(
  _ entities: [Entity],
  items: [VIDKARSnippetItem] = [],
  title: String,
  query: String = "",
  entityType: String = "all"
) -> VIDKARReadSnippetView {
  VIDKARReadSnippetView(
    title: title,
    subtitle: "Primeros \(entities.count) resultados",
    lines: entities.isEmpty ? ["No encontré resultados."] : entities.prefix(5).map {
      [$0.title, $0.subtitle, $0.summary].filter { !$0.isEmpty }.joined(separator: " · ")
    },
    items: items,
    searchURL: validatedVIDKARInAppSearchLink(query: query, entityType: entityType)
  )
}

public struct VIDKARCatalogResultEntity: TransientAppEntity {
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Coincidencia del catálogo")
  public static let defaultQuery = VIDKARCatalogResultEntityQuery()
  public var id: String
  @Property(title: "Tipo") public var type: String
  @Property(title: "Identificador de origen") public var sourceId: String
  @Property(title: "Título") public var title: String
  @Property(title: "Subtítulo") public var subtitle: String
  @Property(title: "Descripción") public var description: String

  public init() {
    id = UUID().uuidString
    type = ""
    sourceId = ""
    title = ""
    subtitle = ""
    description = ""
  }

  init(_ record: MCPCatalogQuery.Record) {
    self.init()
    type = record.type
    sourceId = record.id
    title = MCPCatalogQuery.text(record.title, limit: 160)
    subtitle = MCPCatalogQuery.text(record.subtitle ?? "", limit: 120)
    description = MCPCatalogQuery.text(record.description ?? "", limit: 240)
  }

  public var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(title)", subtitle: "\(subtitle)",
      image: DisplayRepresentation.Image(systemName: "magnifyingglass", isTemplate: true))
  }
}

public struct VIDKARCatalogResultEntityQuery: EntityQuery {
  public init() {}
  public func entities(for identifiers: [String]) async throws -> [VIDKARCatalogResultEntity] { [] }
  public func suggestedEntities() async throws -> [VIDKARCatalogResultEntity] { [] }
}

public struct VIDKARUserSearchAppEntity: AppEntity {
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Usuario VIDKAR")
  public static let defaultQuery = VIDKARUserSearchAppEntityQuery()
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication

  public var id: String
  @Property(title: "Nombre y apellido") public var fullName: String
  @Property(title: "Username") public var username: String
  @Property(title: "Cuenta de usuario") public var account: VIDKARAccountUserAppEntity?
  @Property(title: "Rol") public var role: String?
  @Property(title: "Miembro desde") public var memberSince: Date?
  @Property(title: "Correos registrados") public var registeredEmailCount: Int?
  @Property(title: "Usuario bloqueado") public var isBanned: Bool?
  @Property(title: "Proxy activo") public var proxyActive: Bool?
  @Property(title: "Consumo Proxy en bytes") public var proxyUsedBytes: Double?
  @Property(title: "Límite Proxy en MB") public var proxyLimitMB: Double?
  @Property(title: "Proxy ilimitado") public var proxyUnlimited: Bool?
  @Property(title: "Vencimiento Proxy") public var proxyExpiresAt: Date?
  @Property(title: "VPN activa") public var vpnActive: Bool?
  @Property(title: "VPN conectada") public var vpnConnected: Bool?
  @Property(title: "Consumo VPN en bytes") public var vpnUsedBytes: Double?
  @Property(title: "Límite VPN en MB") public var vpnLimitMB: Double?
  @Property(title: "VPN ilimitada") public var vpnUnlimited: Bool?
  @Property(title: "Vencimiento VPN") public var vpnExpiresAt: Date?
  private let avatarImageURL: URL?
  public let avatarImageData: Data?
  public var detailURL: URL? {
    guard let userID = profileURL?.lastPathComponent else { return nil }
    return vidkarSiriDetailLink(type: "user", id: userID)
  }
  public var profileURL: URL? { account?.profileURL }

  public init() {
    avatarImageURL = nil
    avatarImageData = nil
    id = UUID().uuidString
    fullName = ""
    username = ""
    account = nil
    role = nil
    memberSince = nil
    registeredEmailCount = nil
    isBanned = nil
    proxyActive = nil
    proxyUsedBytes = nil
    proxyLimitMB = nil
    proxyUnlimited = nil
    proxyExpiresAt = nil
    vpnActive = nil
    vpnConnected = nil
    vpnUsedBytes = nil
    vpnLimitMB = nil
    vpnUnlimited = nil
    vpnExpiresAt = nil
  }

  init(fullName: String, username: String, avatarURL: String?, avatarData: Data? = nil,
       account: VIDKARAccountUserAppEntity? = nil, details: VIDKARUserProfileDetails? = nil) {
    id = account?.id ?? UUID().uuidString
    avatarImageURL = avatarURL.flatMap(validatedVIDKARUserAvatarURL)
    avatarImageData = avatarData
    self.fullName = fullName
    self.username = username
    self.account = account
    role = details?.role.map { MCPCatalogQuery.text($0, limit: 60) }
    memberSince = details?.memberSince
    registeredEmailCount = details?.emailCount
    isBanned = details?.banned
    proxyActive = details?.serviceUsage?.proxy?.active
    proxyUsedBytes = details?.serviceUsage?.proxy?.usedBytes
    proxyLimitMB = details?.serviceUsage?.proxy?.limitMB
    proxyUnlimited = details?.serviceUsage?.proxy?.unlimited
    proxyExpiresAt = details?.serviceUsage?.proxy?.expirationDate
    vpnActive = details?.serviceUsage?.vpn?.active
    vpnConnected = details?.serviceUsage?.vpn?.connected
    vpnUsedBytes = details?.serviceUsage?.vpn?.usedBytes
    vpnLimitMB = details?.serviceUsage?.vpn?.limitMB
    vpnUnlimited = details?.serviceUsage?.vpn?.unlimited
    vpnExpiresAt = details?.serviceUsage?.vpn?.expirationDate
  }

  init(profile: [String: Any], ownerId: String, avatarData: Data? = nil) throws {
    let account = try VIDKARAccountUserAppEntity(profile: profile, ownerId: ownerId)
    self.init(fullName: account.fullName, username: account.username, avatarURL: profile["picture"] as? String,
      avatarData: avatarData, account: account, details: try VIDKARUserProfileDetails.decode(profile))
  }

  public var displayRepresentation: DisplayRepresentation {
    let image: DisplayRepresentation.Image
    if let data = avatarImageData {
      if #available(iOS 17.0, *) {
        image = DisplayRepresentation.Image(data: data, displayStyle: .circular)
      } else {
        image = DisplayRepresentation.Image(data: data)
      }
    } else if let url = avatarImageURL {
      if #available(iOS 17.0, *) {
        image = DisplayRepresentation.Image(url: url, displayStyle: .circular)
      } else {
        image = DisplayRepresentation.Image(url: url)
      }
    } else {
      image = DisplayRepresentation.Image(systemName: "person.crop.circle", isTemplate: true)
    }
    let subtitle = ["@\(username)", role ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")
    return DisplayRepresentation(title: "\(fullName)", subtitle: "\(subtitle)", image: image)
  }
}

public struct VIDKARUserSearchAppEntityQuery: EntityStringQuery {
  public init() {}
  public func entities(for identifiers: [String]) async throws -> [VIDKARUserSearchAppEntity] {
    guard identifiers.count <= 5 else { throw MCPError.invalidResponse }
    // Los UUID de las fichas transitorias anteriores no identifican una cuenta.
    let resolvable = identifiers.filter { $0.contains("|") }
    guard !resolvable.isEmpty else { return [] }
    let session = try await MCPTransport.shared.querySession()
    var entities: [VIDKARUserSearchAppEntity] = []
    for identifier in resolvable {
      do {
        let profile = try await queryVIDKARUserProfile(identifier: identifier, session: session)
        let (avatar, _) = try await loadVIDKARProfileAvatar(profile["picture"] as? String)
        try await MCPTransport.shared.assertQuerySession(session)
        entities.append(try VIDKARUserSearchAppEntity(profile: profile, ownerId: session.ownerId, avatarData: avatar?.data))
      } catch MCPCatalogQuery.Failure.userNotFound {
        continue
      }
    }
    try await MCPTransport.shared.assertQuerySession(session)
    return entities
  }
  public func entities(matching string: String) async throws -> [VIDKARUserSearchAppEntity] {
    let session = try await MCPTransport.shared.querySession()
    let outcome = try await queryVIDKARUserByUsername(string)
    if case .found(_, _, _, let resultId) = outcome {
      let profile = try await readVIDKARStoredUserProfile(resultId: resultId, session: session)
      return [try VIDKARUserSearchAppEntity(profile: profile, ownerId: session.ownerId)]
    }
    if case .ambiguous = outcome { throw VIDKARUserSearchFailure.ambiguous }
    let matches = try await queryVIDKARUsersByText(string, session: session)
    return matches.map(\.entity)
  }
  public func suggestedEntities() async throws -> [VIDKARUserSearchAppEntity] { [] }
}

@available(iOS 16.0, *)
public struct VIDKARQueryCatalogIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta el catálogo"
  public static let description = IntentDescription("Consulta información de los catálogos disponibles en VIDKAR sin abrir la app ni reproducir contenido.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Qué quieres consultar") public var query: String
  public static var parameterSummary: some ParameterSummary { Summary("Consulta el catálogo: \(\.$query)") }

  public func perform() async throws -> some IntentResult & ReturnsValue<[VIDKARCatalogResultEntity]> & ProvidesDialog {
    do {
      let term = try MCPCatalogQuery.query(query)
      let session = try await MCPTransport.shared.querySession()
      let records = try await MCPTransport.shared.queryCatalog(term, session: session)
      let entities = records
        .filter { IOSCourseVisibility.allows(entityType: $0.type) }
        .map(VIDKARCatalogResultEntity.init)
      let summary = MCPCatalogQuery.summary(entities.map { ($0.title, $0.subtitle, $0.description) })
      try await MCPTransport.shared.assertQuerySession(session)
      return .result(value: entities, dialog: IntentDialog(stringLiteral: summary))
    } catch {
      if error is CancellationError { throw error }
      throw catalogFailure(error)
    }
  }
}

@available(iOSApplicationExtension, unavailable)
@available(iOS 16.4, *)
public struct VIDKARSearchUserByUsernameIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Busca usuario por username"
  public static let description = IntentDescription(
    "Busca un username exacto dentro del alcance autorizado. Devuelve foto, nombre, rol, alta, estado y consumo de Proxy y VPN en una ficha resoluble sin abrir VIDKAR ni verbalizar datos privados. Si no lo encuentra, pregunta antes de abrir la búsqueda dentro de la app.",
    categoryName: "Usuarios",
    searchKeywords: ["usuario", "username", "cliente", "perfil", "ficha"])
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Nombre de usuario") public var username: String
  public static var parameterSummary: some ParameterSummary { Summary("Busca el usuario \(\.$username) en VIDKAR") }

  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARUserSearchAppEntity> & ProvidesDialog & ShowsSnippetView {
    do {
      let session = try await MCPTransport.shared.querySession()
      let outcome = try await queryVIDKARUserByUsername(username)
      switch outcome {
      case .notFound:
        let multiMatches = try await queryVIDKARUsersByText(username, session: session)
        guard let first = multiMatches.first else {
          if await offerVIDKARInAppSearch(self, query: username, entityType: "user") {
            throw VIDKARUserSearchFailure.openedInApp
          }
          throw VIDKARUserSearchFailure.notFound
        }
        try await MCPTransport.shared.assertQuerySession(session)
        let dialog = String(localized: "Encontré el usuario en VIDKAR. Su ficha está disponible en el resultado.")
        let additionalRows = Array(multiMatches.dropFirst().map(\.row))
        return .result(
          value: first.entity,
          dialog: IntentDialog(stringLiteral: dialog),
          view: vidkarUserProfileSnippet(
            entity: first.entity,
            details: first.details,
            avatar: first.row.avatar,
            avatarUnavailable: first.row.avatarUnavailable,
            openURL: first.row.openURL,
            additionalRows: additionalRows,
            searchURL: validatedVIDKARInAppSearchLink(query: username, entityType: "user")
          )
        )
      case .ambiguous:
        throw VIDKARUserSearchFailure.ambiguous
      case .found(let displayName, let foundUsername, let avatarURL, let resultId):
        let profile = try await readVIDKARStoredUserProfile(resultId: resultId, session: session)
        let account = try VIDKARAccountUserAppEntity(profile: profile, ownerId: session.ownerId)
        let details = try VIDKARUserProfileDetails.decode(profile)
        let (avatar, avatarUnavailable) = try await loadVIDKARProfileAvatar(avatarURL)
        try await MCPTransport.shared.assertQuerySession(session)
        let entity = VIDKARUserSearchAppEntity(fullName: displayName, username: foundUsername,
          avatarURL: nil, avatarData: avatar?.data, account: account, details: details)
        let userId = (profile["id"] as? String) ?? ""
        let openURL = validatedVIDKAROpenLink("vidkar://user/\(userId)")
        let dialog = String(localized: "Encontré el usuario en VIDKAR. Su ficha está disponible en el resultado.")
        return .result(value: entity, dialog: IntentDialog(stringLiteral: dialog),
          view: vidkarUserProfileSnippet(entity: entity, details: details,
            avatar: avatar?.image, avatarUnavailable: avatarUnavailable,
            openURL: openURL,
            searchURL: validatedVIDKARInAppSearchLink(query: foundUsername, entityType: "user")))
      }
    } catch {
      if error is CancellationError { throw error }
      if let searchFailure = error as? VIDKARUserSearchFailure { throw searchFailure }
      throw catalogFailure(error)
    }
  }
}

@ViewBuilder
private func vidkarUserProfileSnippet(
  entity: VIDKARUserSearchAppEntity,
  details: VIDKARUserProfileDetails,
  avatar: CGImage?,
  avatarUnavailable: Bool,
  openURL: URL? = nil,
  additionalRows: [VIDKARUserSnippetRow] = [],
  searchURL: URL? = nil
) -> some View {
  let resolvedOpenURL = openURL ?? entity.id.split(separator: "|", omittingEmptySubsequences: false).last.flatMap {
    validatedVIDKAROpenLink("vidkar://user/\($0)")
  }
  let view = VIDKARUserSnippetView(
    fullName: entity.fullName,
    username: entity.username,
    avatar: avatar,
    avatarUnavailable: avatarUnavailable,
    details: details,
    openURL: resolvedOpenURL,
    additionalRows: additionalRows,
    searchURL: searchURL
  )
  if #available(iOS 18.4, macOS 15.4, *) {
    view.appEntityIdentifier(EntityIdentifier(for: entity))
  } else {
    view
  }
}

private struct VIDKARMatchedUserCandidate {
  let entity: VIDKARUserSearchAppEntity
  let details: VIDKARUserProfileDetails
  let row: VIDKARUserSnippetRow
}

private func queryVIDKARUsersByText(
  _ rawQuery: String,
  session: (revision: UUID, ownerId: String),
  includeAvatars: Bool = true,
  allowSingleWord: Bool = false,
  hydrateSingleProfile: Bool = false
) async throws -> [VIDKARMatchedUserCandidate] {
  let term = try MCPCatalogQuery.query(rawQuery)
  guard allowSingleWord || term.contains(where: \.isWhitespace) else { return [] }
  let tools = try await MCPTransport.shared.discover(force: true, expectedRevision: session.revision)
  try await MCPTransport.shared.assertQuerySession(session)
  guard let tool = tools.first(where: { $0.name == "search_entities" }),
        case .bool(true)? = tool.annotations?["readOnlyHint"],
        tool.inputSchema["properties"]?.object?["query"] != nil else {
    throw MCPCatalogQuery.Failure.incompatibleSchema
  }
  let response = try await queryVIDKARReadTool("search_entities",
    arguments: ["entity": "user", "query": term, "limit": 5, "offset": 0], session: session)
  let hasMore = (response["pagination"] as? [String: Any])?["hasMore"] as? Bool ?? false
  guard let rows = response["results"] as? [[String: Any]], rows.count <= 5,
        !hasMore || rows.count == 5 else { throw MCPError.invalidResponse }
  var candidates: [VIDKARMatchedUserCandidate] = []
  for row in rows {
    guard row["type"] as? String == "user",
          let id = row["id"] as? String, !id.isEmpty,
          let rawSub = row["subtitle"] as? String, rawSub != "Usuario VIDKAR" else { continue }
    let uname = MCPCatalogQuery.text(rawSub.hasPrefix("@") ? String(rawSub.dropFirst()) : rawSub, limit: 120)
    guard !uname.isEmpty else { continue }
    let displayName = MCPCatalogQuery.text(row["title"] as? String ?? uname, limit: 120)
    var profilePayload: [String: Any] = [
      "id": id,
      "username": uname,
      "name": displayName,
    ]
    if let role = row["role"] as? String ?? row["description"] as? String {
      profilePayload["role"] = role
    }
    if let usage = row["serviceUsage"] as? [String: Any] {
      profilePayload["serviceUsage"] = usage
    }
    if hydrateSingleProfile && rows.count == 1 {
      let identity = try VIDKARAccountUserAppEntity(profile: profilePayload, ownerId: session.ownerId)
      profilePayload = try await queryVIDKARUserProfile(identifier: identity.id, session: session)
    }
    guard let account = try? VIDKARAccountUserAppEntity(profile: profilePayload, ownerId: session.ownerId),
          let details = try? VIDKARUserProfileDetails.decode(profilePayload) else { continue }
    let rawAvatar = validatedVIDKARUserAvatarURL(profilePayload["picture"] as? String)?.absoluteString
      ?? row["imageUrl"] as? String
    let (avatar, avatarUnavailable) = includeAvatars ? try await loadVIDKARProfileAvatar(rawAvatar) : (nil, false)
    try await MCPTransport.shared.assertQuerySession(session)
    let entity = VIDKARUserSearchAppEntity(
      fullName: account.fullName,
      username: account.username,
      avatarURL: nil,
      avatarData: avatar?.data,
      account: account,
      details: details
    )
    let snippetRow = VIDKARUserSnippetRow(
      fullName: account.fullName,
      username: account.username,
      avatar: avatar?.image,
      avatarUnavailable: avatarUnavailable,
      details: details,
      openURL: entity.detailURL
    )
    candidates.append(VIDKARMatchedUserCandidate(entity: entity, details: details, row: snippetRow))
  }
  if allowSingleWord && candidates.count != rows.count { throw MCPError.invalidResponse }
  try await MCPTransport.shared.assertQuerySession(session)
  return candidates
}

private func loadVIDKARProfileAvatar(_ rawURL: String?) async throws -> (VIDKARUserAvatar.LoadedImage?, Bool) {
  guard let url = validatedVIDKARUserAvatarURL(rawURL) else { return (nil, false) }
  do { return (try await VIDKARUserAvatar.load(from: url), false) }
  catch {
    if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }
    Logger(subsystem: "com.vidkar.mcp", category: "SiriUserAvatar")
      .error("No se pudo cargar la foto para la ficha de usuario.")
    return (nil, true)
  }
}

private func readVIDKARStoredUserProfile(resultId: String, session: (revision: UUID, ownerId: String)) async throws -> [String: Any] {
  let stored = try await MCPTransport.shared.getNaturalLanguageResult(resultId: resultId, ownerId: session.ownerId)
  guard let envelope = try JSONSerialization.jsonObject(with: Data(stored.utf8)) as? [String: Any],
        let profile = envelope["data"] as? [String: Any] else { throw MCPError.invalidResponse }
  try await MCPTransport.shared.assertQuerySession(session)
  return profile
}

private func queryVIDKARUserProfile(identifier: String, session: (revision: UUID, ownerId: String)) async throws -> [String: Any] {
  let parts = identifier.split(separator: "|", omittingEmptySubsequences: false)
  guard parts.count == 2, !parts[1].isEmpty else { throw MCPCatalogQuery.Failure.userNotFound }
  guard parts[0] == Substring(session.ownerId) else { throw MCPError.ownerMismatch }
  let profile = try await queryVIDKARReadTool("get_user", arguments: ["userId": String(parts[1])], session: session)
  guard profile["id"] as? String == String(parts[1]) else { throw MCPError.invalidResponse }
  return profile
}

public struct VIDKARGetUserProfileIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Más datos de este usuario"
  public static let description = IntentDescription("Actualiza la ficha del usuario recibido: identidad, rol, alta, estado, consumo, límites y vencimientos de Proxy y VPN. Revalida el acceso; no abre VIDKAR ni cambia datos.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Usuario VIDKAR") public var user: VIDKARUserSearchAppEntity
  public static var parameterSummary: some ParameterSummary { Summary("Consulta la ficha completa de \(\.$user)") }

  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARUserSearchAppEntity> & ProvidesDialog & ShowsSnippetView {
    do {
      let (entity, details, avatar, avatarUnavailable) = try await readVIDKARUserProfile(for: user)
      return .result(value: entity, dialog: "La ficha actualizada está disponible en la tarjeta.",
        view: vidkarUserProfileSnippet(entity: entity, details: details,
          avatar: avatar?.image, avatarUnavailable: avatarUnavailable))
    } catch {
      if error is CancellationError { throw error }
      throw catalogFailure(error)
    }
  }
}

private func readVIDKARUserProfile(for user: VIDKARUserSearchAppEntity?) async throws
  -> (VIDKARUserSearchAppEntity, VIDKARUserProfileDetails, VIDKARUserAvatar.LoadedImage?, Bool) {
  let session = try await MCPTransport.shared.querySession()
  let profile = try await queryVIDKARUserProfile(identifier: user?.id ?? "\(session.ownerId)|\(session.ownerId)", session: session)
  let details = try VIDKARUserProfileDetails.decode(profile)
  let account = try VIDKARAccountUserAppEntity(profile: profile, ownerId: session.ownerId)
  let (avatar, avatarUnavailable) = try await loadVIDKARProfileAvatar(profile["picture"] as? String)
  try await MCPTransport.shared.assertQuerySession(session)
  let entity = VIDKARUserSearchAppEntity(fullName: account.fullName, username: account.username,
    avatarURL: nil, avatarData: avatar?.data, account: account, details: details)
  return (entity, details, avatar, avatarUnavailable)
}

public enum VIDKARSiriUserDirectory {
  public static func search(_ query: String?) async throws -> [VIDKARUserSearchAppEntity] {
    guard let query else { return [try await readVIDKARUserProfile(for: nil).0] }
    return try await candidates(matching: query, includeAvatars: true)
  }

  public static func account(matching query: String?) async throws -> VIDKARAccountUserAppEntity? {
    guard let query else { return nil }
    let candidates = try await candidates(matching: query, includeAvatars: false)
    guard !candidates.isEmpty else { throw VIDKARUserSearchFailure.notFound }
    guard candidates.count == 1, let account = candidates.first?.account else { throw VIDKARUserSearchFailure.ambiguous }
    return account
  }

  private static func candidates(matching query: String, includeAvatars: Bool) async throws -> [VIDKARUserSearchAppEntity] {
    let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
    let exact = term.hasPrefix("@")
    let name = try MCPCatalogQuery.query(exact ? String(term.dropFirst()) : term)
    let session = try await MCPTransport.shared.querySession()
    if !exact {
      return try await queryVIDKARUsersByText(name, session: session, includeAvatars: includeAvatars,
        allowSingleWord: true, hydrateSingleProfile: includeAvatars).map(\.entity)
    }
    let outcome = try await queryVIDKARUserByUsername(name)
    switch outcome {
    case .found(let displayName, let username, let avatarURL, let resultId):
      let profile = try await readVIDKARStoredUserProfile(resultId: resultId, session: session)
      let account = try VIDKARAccountUserAppEntity(profile: profile, ownerId: session.ownerId)
      let details = try VIDKARUserProfileDetails.decode(profile)
      let avatar = includeAvatars ? try await loadVIDKARProfileAvatar(avatarURL).0?.data : nil
      try await MCPTransport.shared.assertQuerySession(session)
      return [VIDKARUserSearchAppEntity(fullName: displayName, username: username, avatarURL: nil,
        avatarData: avatar, account: account, details: details)]
    case .notFound:
      return []
    case .ambiguous:
      throw VIDKARUserSearchFailure.ambiguous
    }
  }
}

public func vidkarSiriFailureMessage(for error: Error) -> String {
  if let failure = error as? VIDKARUserSearchFailure { return failure.localizedDescription }
  let failure = catalogFailure(error)
  switch failure {
  case .notConfigured: return String(localized: "Configura MCP en VIDKAR para hacer consultas.")
  case .forbidden: return String(localized: "Tu cuenta de VIDKAR no tiene permiso para esta consulta.")
  case .invalidResponse, .unavailable: return String(localized: "VIDKAR no pudo responder la consulta. Inténtalo de nuevo.")
  default: return failure.localizedDescription
  }
}

public struct VIDKARGetCapabilitiesIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Qué puedo consultar en VIDKAR"
  public static let description = IntentDescription("Describe las consultas de solo lectura disponibles en VIDKAR y sus límites. No abre la app ni obtiene datos privados.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false

  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARReadReportEntity> & ProvidesDialog & ShowsSnippetView {
    try Task.checkCancellation()
    let lines = [
      "Usuarios: ficha, estado, Proxy y VPN. Busca por username exacto.",
      "Cuenta autorizada: consumo actual; ventas asociadas, compras y órdenes por período.",
      "Catálogos: películas, series, cursos y productos por título.",
      "Tu cuenta: mensajes sin marcarlos leídos y suscripciones.",
      "Negocio: resúmenes y pagos disponibles según tu rol.",
      "Solo consultas: no envío mensajes ni compro, modifico o reproduzco contenido. No sumo monedas diferentes."
    ]
    let title = "Consultas VIDKAR"
    return .result(value: VIDKARReadReportEntity(title: title, lines: lines),
      dialog: "Puedes consultar usuarios, consumo, ventas y catálogos. Los detalles y límites están en la tarjeta.",
      view: VIDKARReadSnippetView(title: title, subtitle: "Sin abrir la app · acceso según permisos", lines: lines))
  }
}

private enum VIDKARUserSearchFailure: LocalizedError {
  case notFound
  case ambiguous
  case openedInApp

  var errorDescription: String? {
    switch self {
    case .notFound: return String(localized: "No encontré el username dentro de tu alcance autorizado de VIDKAR.")
    case .ambiguous: return String(localized: "Encontré más de un usuario con ese username. No seleccioné ninguno.")
    case .openedInApp: return String(localized: "Abriendo la búsqueda en VIDKAR.")
    }
  }
}

private enum VIDKARUserSearchOutcome: Sendable {
  case found(displayName: String, username: String, avatarURL: String?, resultId: String)
  case notFound
  case ambiguous
}

private func queryVIDKARUserByUsername(
  _ rawUsername: String
) async throws -> VIDKARUserSearchOutcome {
  let username = try MCPCatalogQuery.query(rawUsername)
  let session = try await MCPTransport.shared.querySession()
  let tools = try await MCPTransport.shared.discover(force: true)
  try await MCPTransport.shared.assertQuerySession(session)
  guard let tool = tools.first(where: { $0.name == "search_entities" }),
      case .bool(true)? = tool.annotations?["readOnlyHint"] else { throw MCPError.toolNotAllowed }
  let properties = tool.inputSchema["properties"]?.object ?? [:]
  let exactSearch = properties["username"] != nil
  guard exactSearch || properties["query"] != nil else { throw MCPCatalogQuery.Failure.incompatibleSchema }
  let pageSize = exactSearch ? 2 : 50
  var results: [[String: Any]] = []
  for page in 0..<4 {
    let arguments: [String: Any] = ["entity": "user", exactSearch ? "username" : "query": username,
      "limit": pageSize, "offset": page * pageSize]
    let output = try await MCPTransport.shared.executeForSession(name: "search_entities", arguments: arguments,
      ownerId: session.ownerId, revision: session.revision.uuidString)
    try await MCPTransport.shared.assertQuerySession(session)
    guard let data = output.data(using: .utf8),
          let response = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      throw MCPCatalogQuery.Failure.invalidResponse
    }
    guard response["success"] as? Bool == true else {
      throw MCPCatalogQuery.failure(code: (response["error"] as? [String: Any])?["code"] as? String)
    }
    guard let rows = response["results"] as? [[String: Any]], rows.count <= pageSize else {
      throw MCPCatalogQuery.Failure.invalidResponse
    }
    results.append(contentsOf: rows)
    if exactSearch { break }
    let hasMore = (response["pagination"] as? [String: Any])?["hasMore"] as? Bool
    if hasMore == false || (hasMore == nil && rows.count < pageSize) { break }
    guard hasMore == true, !rows.isEmpty else { throw MCPCatalogQuery.Failure.invalidResponse }
    if page == 3 { throw MCPCatalogQuery.Failure.incompatibleSchema }
  }

  let matches = results.compactMap { result -> (id: String, displayName: String, username: String, avatarURL: String?)? in
    guard result["type"] as? String == "user",
          let id = result["id"] as? String, !id.isEmpty,
          let rawUsername = result["subtitle"] as? String else { return nil }
    let returnedUsername = rawUsername.hasPrefix("@") ? String(rawUsername.dropFirst()) : rawUsername
    guard returnedUsername.compare(username, options: [.caseInsensitive]) == .orderedSame else { return nil }
    return (id, MCPCatalogQuery.text(result["title"] as? String ?? "", limit: 120),
      MCPCatalogQuery.text(returnedUsername, limit: 120),
      validatedVIDKARUserAvatarURL(result["imageUrl"] as? String)?.absoluteString)
  }
  guard !matches.isEmpty else { return .notFound }
  guard matches.count == 1, let match = matches.first else { return .ambiguous }

  let profileTools = try await MCPTransport.shared.discover(force: true)
  try await MCPTransport.shared.assertQuerySession(session)
  guard let profileTool = profileTools.first(where: { $0.name == "get_user" }),
      case .bool(true)? = profileTool.annotations?["readOnlyHint"],
        profileTool.inputSchema["properties"]?.object?["userId"] != nil else {
    throw MCPCatalogQuery.Failure.incompatibleSchema
  }
  let profileOutput = try await MCPTransport.shared.executeForSession(name: "get_user", arguments: ["userId": match.id],
    ownerId: session.ownerId, revision: session.revision.uuidString)
  try await MCPTransport.shared.assertQuerySession(session)
  guard let profileData = profileOutput.data(using: .utf8),
        let profile = try? JSONSerialization.jsonObject(with: profileData) as? [String: Any] else {
    throw MCPCatalogQuery.Failure.invalidResponse
  }
  if profile["success"] as? Bool == false {
    throw MCPCatalogQuery.failure(code: (profile["error"] as? [String: Any])?["code"] as? String)
  }
  guard profile["success"] as? Bool == true,
        profile["id"] as? String == match.id,
        let profileUsername = profile["username"] as? String,
        profileUsername.compare(match.username, options: [.caseInsensitive]) == .orderedSame else {
    throw MCPCatalogQuery.Failure.invalidResponse
  }
  let resultId = try await MCPTransport.shared.saveNaturalLanguageResult(
    query: "Perfil de usuario @\(match.username)", tool: "get_user", output: profileOutput,
    summary: "Perfil completo autorizado de @\(match.username)", revision: session.revision)
  try await MCPTransport.shared.assertQuerySession(session)
  let profileName = MCPCatalogQuery.text(profile["name"] as? String ?? match.displayName, limit: 120)
  let profileAvatar = validatedVIDKARUserAvatarURL(profile["picture"] as? String)?.absoluteString
  return .found(displayName: profileName, username: match.username,
    avatarURL: profileAvatar ?? match.avatarURL, resultId: resultId)
}

public struct VIDKARAccountUserAppEntity: AppEntity {
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Cuenta de usuario VIDKAR")
  public static let defaultQuery = VIDKARAccountUserEntityQuery()
  public let id: String
  @Property(title: "Nombre y apellido") public var fullName: String
  @Property(title: "Username") public var username: String
  public var profileURL: URL? {
    guard let userID = id.split(separator: "|", maxSplits: 1).dropFirst().first,
          let path = vidkarSiriDetailLink(type: "user", id: String(userID))?.path else { return nil }
    return URL(string: "https://www.vidkar.com/users\(path)")
  }

  init(profile: [String: Any], ownerId: String) throws {
    guard let userId = profile["id"] as? String, !userId.isEmpty, userId.count <= 120,
          !userId.contains("|"), !ownerId.contains("|"),
          let username = profile["username"] as? String, !username.isEmpty else { throw MCPError.invalidResponse }
    id = "\(ownerId)|\(userId)"
    self.username = MCPCatalogQuery.text(username, limit: 120)
    fullName = MCPCatalogQuery.text(profile["name"] as? String ?? username, limit: 120)
  }

  public var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(fullName)", subtitle: "@\(username)",
      image: .init(systemName: "person.crop.circle", isTemplate: true))
  }
}

public struct VIDKARAccountUserEntityQuery: EntityStringQuery {
  public init() {}
  public func suggestedEntities() async throws -> [VIDKARAccountUserAppEntity] { [] }
  public func entities(for identifiers: [String]) async throws -> [VIDKARAccountUserAppEntity] {
    guard identifiers.count <= 5 else { throw MCPError.invalidResponse }
    let session = try await MCPTransport.shared.querySession()
    var entities: [VIDKARAccountUserAppEntity] = []
    for identifier in identifiers {
      let parts = identifier.split(separator: "|", omittingEmptySubsequences: false)
      guard parts.count == 2, parts[0] == Substring(session.ownerId), !parts[1].isEmpty else {
        throw MCPError.ownerMismatch
      }
      let profile = try await queryVIDKARReadTool("get_user", arguments: ["userId": String(parts[1])], session: session)
      guard profile["id"] as? String == String(parts[1]) else { throw MCPError.invalidResponse }
      entities.append(try VIDKARAccountUserAppEntity(profile: profile, ownerId: session.ownerId))
    }
    try await MCPTransport.shared.assertQuerySession(session)
    return entities
  }
  public func entities(matching string: String) async throws -> [VIDKARAccountUserAppEntity] {
    let session = try await MCPTransport.shared.querySession()
    let outcome = try await queryVIDKARUserByUsername(string)
    guard case .found(_, _, _, let resultId) = outcome else {
      if case .ambiguous = outcome { throw VIDKARUserSearchFailure.ambiguous }
      return []
    }
    let stored = try await MCPTransport.shared.getNaturalLanguageResult(resultId: resultId, ownerId: session.ownerId)
    guard let envelope = try JSONSerialization.jsonObject(with: Data(stored.utf8)) as? [String: Any],
          let profile = envelope["data"] as? [String: Any] else { throw MCPError.invalidResponse }
    try await MCPTransport.shared.assertQuerySession(session)
    return [try VIDKARAccountUserAppEntity(profile: profile, ownerId: session.ownerId)]
  }
}

private func readVIDKARPayload(_ output: String) throws -> [String: Any] {
  guard output.utf8.count <= 200_000,
        let payload = try JSONSerialization.jsonObject(with: Data(output.utf8)) as? [String: Any] else {
    throw MCPError.invalidResponse
  }
  guard payload["success"] as? Bool == true else {
    throw MCPCatalogQuery.failure(code: (payload["error"] as? [String: Any])?["code"] as? String)
  }
  return payload
}

private func queryVIDKARReadTool(_ name: String, arguments: [String: Any],
  session: (revision: UUID, ownerId: String)) async throws -> [String: Any] {
  let output = try await MCPTransport.shared.executeForSession(name: name, arguments: arguments,
    ownerId: session.ownerId, revision: session.revision.uuidString)
  let payload = try readVIDKARPayload(output)
  try await MCPTransport.shared.assertQuerySession(session)
  return payload
}

private func vidkarReadUserID(_ user: VIDKARAccountUserAppEntity?,
  session: (revision: UUID, ownerId: String)) throws -> String {
  guard let user else { return session.ownerId }
  let parts = user.id.split(separator: "|", omittingEmptySubsequences: false)
  guard parts.count == 2, parts[0] == Substring(session.ownerId), !parts[1].isEmpty,
        parts[1].count <= 120 else { throw MCPError.ownerMismatch }
  return String(parts[1])
}

public enum VIDKARReadPeriod: String, AppEnum {
  case today, yesterday, this_week, last_week, this_month, last_month, this_year
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Período de consulta")
  public static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .today: "Hoy", .yesterday: "Ayer", .this_week: "Esta semana", .last_week: "La semana pasada",
    .this_month: "Este mes", .last_month: "El mes pasado", .this_year: "Este año",
  ]
}

public struct VIDKARReadReportEntity: TransientAppEntity {
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Consulta VIDKAR")
  public static let defaultQuery = VIDKARReadReportQuery()
  public var id: String
  public let subtitle: String
  public let usageMetrics: [VIDKARServiceUsageMetric]
  @Property(title: "Título") public var title: String
  @Property(title: "Resultado de consulta") public var summary: String

  public init() {
    self.init(title: "", lines: [])
  }

  init(title: String, subtitle: String = "", lines: [String], usageMetrics: [VIDKARServiceUsageMetric] = []) {
    id = UUID().uuidString
    self.subtitle = subtitle
    self.usageMetrics = usageMetrics
    self.title = title
    summary = lines.joined(separator: "\n")
  }
  public var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(title)", subtitle: "\(summary)") }
}

public struct VIDKARReadReportQuery: EntityQuery {
  public init() {}
  public func entities(for identifiers: [String]) async throws -> [VIDKARReadReportEntity] { [] }
  public func suggestedEntities() async throws -> [VIDKARReadReportEntity] { [] }
}

public struct VIDKARGetUserServiceUsageIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta consumo de un usuario"
  public static let description = IntentDescription("Consulta Proxy o VPN de la cuenta indicada por username o por una entidad de usuario devuelta antes. Si omites usuario, consulta tu cuenta. Solo lectura autorizada; no muestra contraseñas ni servidores.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Usuario") public var user: VIDKARAccountUserAppEntity?
  @Parameter(title: "Servicio", default: .proxy) public var service: VIDKARAccountService
  public static var parameterSummary: some ParameterSummary { Summary("Consulta consumo de \(\.$service) de \(\.$user)") }
  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARReadReportEntity> & ProvidesDialog & ShowsSnippetView {
    let report = try await Self.read(user: user, service: service)
    return .result(value: report, dialog: "El consumo está disponible en la tarjeta.",
      view: VStack(alignment: .leading, spacing: 8) {
        Text(verbatim: report.subtitle).font(.caption).foregroundStyle(.secondary)
        ForEach(report.usageMetrics.indices, id: \.self) { index in
          VIDKARServiceUsageChart(metric: report.usageMetrics[index])
        }
      }
      .padding(12))
  }

  public static func read(user: VIDKARAccountUserAppEntity?, service: VIDKARAccountService?) async throws -> VIDKARReadReportEntity {
    let session = try await MCPTransport.shared.querySession()
    let userId = try vidkarReadUserID(user, session: session)
    let payload = try await queryVIDKARReadTool("get_service_usage", arguments: ["userId": userId], session: session)
    guard payload["id"] as? String == userId,
          let username = payload["username"] as? String,
          let rawServices = payload["serviceUsage"] as? [String: Any] else { throw MCPError.invalidResponse }

    let requestedServices: [VIDKARAccountService] = service.map { [$0] } ?? [.proxy, .vpn]
    let selectedServices = rawServices.filter { key, _ in requestedServices.contains { $0.rawValue == key } }
    let services = try VIDKARUserProfileDetails.decode(["serviceUsage": selectedServices]).serviceUsage
    let metrics = requestedServices.map { requested in
      VIDKARServiceUsageMetric(isVPN: requested == .vpn, usage: requested == .vpn ? services?.vpn : services?.proxy)
    }
    let title = service.map { $0 == .proxy ? "Consumo Proxy" : "Consumo VPN" } ?? "Consumo Proxy y VPN"
    return VIDKARReadReportEntity(title: title, subtitle: "@\(MCPCatalogQuery.text(username, limit: 120))",
      lines: metrics.map(\.summary), usageMetrics: metrics)
  }
}

public struct VIDKARGetUserSalesIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta ventas de un usuario"
  public static let description = IntentDescription("Muestra las primeras cinco ventas asociadas a la cuenta y el total de registros del período. No son necesariamente ventas generadas por el usuario. Omite usuario para consultar tu cuenta. No suma importes de monedas diferentes.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Usuario") public var user: VIDKARAccountUserAppEntity?
  @Parameter(title: "Período", default: .this_month) public var period: VIDKARReadPeriod
  public static var parameterSummary: some ParameterSummary { Summary("Consulta ventas de \(\.$user) en \(\.$period)") }
  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARReadReportEntity> & ProvidesDialog & ShowsSnippetView {
    let session = try await MCPTransport.shared.querySession()
    let payload = try await queryVIDKARReadTool("get_sales", arguments: [
      "userId": try vidkarReadUserID(user, session: session), "period": period.rawValue, "limit": 5, "offset": 0, "sort": "newest",
    ], session: session)
    let (lines, items) = try vidkarFinancialRowsAndItems(payload, key: "sales", totalKey: "total", linkType: "sale")
    let title = "Ventas asociadas a la cuenta"
    return .result(value: VIDKARReadReportEntity(title: title, subtitle: vidkarReportPeriod(payload), lines: lines), dialog: "Las ventas están disponibles en la tarjeta.",
      view: VIDKARReadSnippetView(title: title, subtitle: vidkarReportPeriod(payload), lines: lines, items: items,
        searchURL: validatedVIDKARInAppSearchLink(query: "", entityType: "sale")))
  }
}

public enum VIDKARUserRecordKind: String, AppEnum {
  case purchases, orders, profile
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Datos de usuario")
  public static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .purchases: "Compras", .orders: "Órdenes", .profile: "Datos del perfil",
  ]
}

public struct VIDKARGetUserRecordsIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta datos de un usuario"
  public static let description = IntentDescription("Consulta compras, órdenes o más datos del perfil autorizado. Usuario se resuelve por username; sin usuario consulta tu cuenta. Solo devuelve campos mínimos, sin correos, teléfonos, referencias de pago ni credenciales.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Usuario") public var user: VIDKARAccountUserAppEntity?
  @Parameter(title: "Datos", default: .purchases) public var records: VIDKARUserRecordKind
  @Parameter(title: "Período", default: .this_month) public var period: VIDKARReadPeriod
  public static var parameterSummary: some ParameterSummary { Summary("Consulta \(\.$records) de \(\.$user) en \(\.$period)") }
  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARReadReportEntity> & ProvidesDialog & ShowsSnippetView {
    let session = try await MCPTransport.shared.querySession()
    let userId = try vidkarReadUserID(user, session: session)
    let tool = records == .profile ? "get_user" : records == .purchases ? "get_user_purchase_history" : "get_orders"
    var arguments: [String: Any] = ["userId": userId]
    if records != .profile { arguments.merge(["period": period.rawValue, "limit": 5, "offset": 0, "sort": "newest"]) { _, new in new } }
    let payload = try await queryVIDKARReadTool(tool, arguments: arguments, session: session)
    let lines: [String]
    var items: [VIDKARSnippetItem] = []
    let searchEntityType: String
    if records == .profile {
      guard payload["id"] as? String == userId,
            let username = payload["username"] as? String, let banned = payload["banned"] as? Bool else { throw MCPError.invalidResponse }
      let fullName = MCPCatalogQuery.text(payload["name"] as? String ?? username, limit: 120)
      let cleanUsername = MCPCatalogQuery.text(username, limit: 120)
      let roleText = MCPCatalogQuery.text(payload["role"] as? String ?? "No disponible", limit: 60)
      lines = [
        fullName, "@\(cleanUsername)",
        "Rol: \(roleText)",
        banned ? "Cuenta bloqueada" : "Cuenta no bloqueada",
      ]
      items = [VIDKARSnippetItem(
        id: userId,
        title: fullName,
        subtitle: "@\(cleanUsername) · \(roleText)",
        detail: banned ? "Cuenta bloqueada" : "Cuenta no bloqueada",
        badge: banned ? "Bloqueado" : "Sin bloqueo",
        symbolName: "person.crop.circle",
        circularImage: true,
        openURL: validatedVIDKAROpenLink("vidkar://user/\(userId)")
      )]
      searchEntityType = "user"
    } else if records == .purchases {
      guard payload["userId"] as? String == userId else { throw MCPError.invalidResponse }
      let parsed = try vidkarFinancialRowsAndItems(payload, key: "sales", totalKey: "totalSales", linkType: "purchase")
      lines = parsed.0
      items = parsed.1
      searchEntityType = "purchase"
    } else {
      guard let rows = payload["orders"] as? [[String: Any]], rows.count <= 5,
            let pagination = payload["pagination"] as? [String: Any],
            let total = pagination["total"] as? Int, total >= rows.count else { throw MCPError.invalidResponse }
      lines = ["\(total) órdenes; primeras \(rows.count)."] + (rows.isEmpty ? ["No hay registros en este período."] : try rows.map {
        guard let status = $0["status"] as? String else { throw MCPError.invalidResponse }
        return "Estado: \(MCPCatalogQuery.text(status, limit: 40)) · \(MCPCatalogQuery.text($0["createdAt"] as? String ?? "", limit: 40))"
      })
      items = rows.enumerated().map { index, row in
        let orderId = (row["id"] as? String) ?? ""
        let status = MCPCatalogQuery.text((row["status"] as? String) ?? "", limit: 40)
        let createdAt = MCPCatalogQuery.text((row["createdAt"] as? String) ?? "", limit: 40)
        return VIDKARSnippetItem(
          id: orderId.isEmpty ? "order-\(index)" : orderId,
          title: orderId.isEmpty ? "Orden VIDKAR" : "Orden \(MCPCatalogQuery.text(orderId, limit: 40))",
          subtitle: createdAt,
          detail: "",
          badge: status,
          symbolName: "shippingbox",
          openURL: orderId.isEmpty ? nil : validatedVIDKAROpenLink("vidkar://order/\(orderId)")
        )
      }
      searchEntityType = "order"
    }
    let title = records == .profile ? "Perfil VIDKAR" : records == .purchases ? "Compras VIDKAR" : "Órdenes VIDKAR"
    return .result(value: VIDKARReadReportEntity(title: title, subtitle: records == .profile ? "" : vidkarReportPeriod(payload), lines: lines), dialog: "Los datos están disponibles en la tarjeta.",
      view: VIDKARReadSnippetView(title: title, subtitle: records == .profile ? "" : vidkarReportPeriod(payload), lines: lines,
        items: items, searchURL: validatedVIDKARInAppSearchLink(query: "", entityType: searchEntityType)))
  }
}

private func vidkarFinancialRowsAndItems(_ payload: [String: Any], key: String, totalKey: String, linkType: String) throws -> ([String], [VIDKARSnippetItem]) {
  guard let rows = payload[key] as? [[String: Any]], rows.count <= 5,
        let total = payload[totalKey] as? Int, total >= rows.count else { throw MCPError.invalidResponse }
  var rowLines: [String] = []
  var items: [VIDKARSnippetItem] = []
  for (index, row) in rows.enumerated() {
    guard let amount = row["amount"] as? Double, amount.isFinite,
          let currency = row["currency"] as? String, !currency.isEmpty,
          let service = row["service"] as? String,
          let status = row["status"] as? String else { throw MCPError.invalidResponse }
    let cleanService = MCPCatalogQuery.text(service, limit: 40)
    let cleanCurrency = MCPCatalogQuery.text(currency, limit: 12)
    let cleanStatus = MCPCatalogQuery.text(status, limit: 40)
    let amountFormatted = "\(String(format: "%.2f", amount)) \(cleanCurrency)"
    rowLines.append("\(cleanService) · \(amountFormatted) · \(cleanStatus)")
    let rowId = (row["id"] as? String) ?? ""
    let createdAt = MCPCatalogQuery.text((row["createdAt"] as? String) ?? "", limit: 40)
    items.append(VIDKARSnippetItem(
      id: rowId.isEmpty ? "\(linkType)-\(index)" : rowId,
      title: "\(cleanService) · \(amountFormatted)",
      subtitle: createdAt.isEmpty ? cleanStatus : createdAt,
      detail: "",
      badge: cleanStatus,
      symbolName: linkType == "sale" ? "chart.bar" : "creditcard",
      openURL: rowId.isEmpty ? nil : validatedVIDKAROpenLink("vidkar://\(linkType)/\(rowId)")
    ))
  }
  let lines = ["\(total) registros; primeros \(rows.count)."] + (rowLines.isEmpty ? ["No hay registros en este período."] : rowLines)
  return (lines, items)
}

private func vidkarReportPeriod(_ payload: [String: Any]) -> String {
  guard let period = payload["period"] as? [String: Any],
        let from = VIDKARUserProfileDetails.date(period["from"] as? String),
        let to = VIDKARUserProfileDetails.date(period["to"] as? String), from <= to else { return "" }
  let formatter = DateIntervalFormatter()
  formatter.locale = Locale(identifier: "es")
  formatter.timeZone = TimeZone(secondsFromGMT: 0)
  formatter.dateStyle = .medium
  formatter.timeStyle = .none
  return formatter.string(from: from, to: to)
}

public enum VIDKARPersonalRecordKind: String, AppEnum {
  case message, subscription
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Datos de mi cuenta")
  public static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .message: "Mensajes", .subscription: "Suscripciones",
  ]
}

public struct VIDKARGetMyRecordsIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta mis mensajes o suscripciones"
  public static let description = IntentDescription("Consulta mensajes enviados o recibidos y suscripciones de tu propia cuenta. No permite consultar los de otro usuario ni marca mensajes como leídos. Devuelve los primeros cinco resultados sin abrir VIDKAR.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Datos", default: .subscription) public var records: VIDKARPersonalRecordKind
  @Parameter(title: "Texto de búsqueda", default: "") public var query: String
  @Parameter(title: "Período") public var period: VIDKARReadPeriod?
  public static var parameterSummary: some ParameterSummary { Summary("Consulta mis \(\.$records)") }
  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARReadReportEntity> & ProvidesDialog & ShowsSnippetView {
    let session = try await MCPTransport.shared.querySession()
    var arguments: [String: Any] = ["entity": records.rawValue, "limit": 5, "offset": 0, "sort": "newest"]
    if !query.isEmpty { arguments["query"] = try MCPCatalogQuery.query(query) }
    if let period { arguments["period"] = period.rawValue }
    let payload = try await queryVIDKARReadTool("search_entities", arguments: arguments, session: session)
    guard let rows = payload["results"] as? [[String: Any]], rows.count <= 5,
          let pagination = payload["pagination"] as? [String: Any],
          let total = pagination["total"] as? Int, total >= rows.count else { throw MCPError.invalidResponse }
    let lines = ["\(total) registros; primeros \(rows.count)."] + (rows.isEmpty ? ["No hay resultados."] : try rows.map { row in
      guard row["type"] as? String == records.rawValue, let title = row["title"] as? String else { throw MCPError.invalidResponse }
      return [MCPCatalogQuery.text(title, limit: 120), MCPCatalogQuery.text(row["subtitle"] as? String ?? "", limit: 100),
        MCPCatalogQuery.text(row["description"] as? String ?? "", limit: 160)].filter { !$0.isEmpty }.joined(separator: " · ")
    })
    let title = records == .message ? "Mis mensajes VIDKAR" : "Mis suscripciones VIDKAR"
    return .result(value: VIDKARReadReportEntity(title: title, lines: lines), dialog: "Los datos están disponibles en la tarjeta.",
      view: VIDKARReadSnippetView(title: title, subtitle: "Solo tu cuenta", lines: lines))
  }
}

public enum VIDKARBusinessReportKind: String, AppEnum {
  case summary, payments, costs, profitability
  public static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Informe del negocio")
  public static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
    .summary: "Resumen de ventas", .payments: "Pagos", .costs: "Costos registrados", .profitability: "Rentabilidad registrada",
  ]
}

public struct VIDKARGetBusinessReportIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta el negocio"
  public static let description = IntentDescription("Consulta resumen de ventas, pagos, costos o rentabilidad dentro del alcance del token. Solo lectura. No presenta los totales sin moneda del backend como un saldo monetario ni estima costos ausentes.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false
  @Parameter(title: "Informe", default: .summary) public var report: VIDKARBusinessReportKind
  @Parameter(title: "Período", default: .this_month) public var period: VIDKARReadPeriod
  public static var parameterSummary: some ParameterSummary { Summary("Consulta \(\.$report) en \(\.$period)") }
  public func perform() async throws -> some IntentResult & ReturnsValue<VIDKARReadReportEntity> & ProvidesDialog & ShowsSnippetView {
    let session = try await MCPTransport.shared.querySession()
    let tool = report == .summary ? "get_business_summary" : report == .payments ? "get_payments" : report == .costs ? "get_costs" : "get_profitability"
    var arguments: [String: Any] = ["period": period.rawValue]
    if report == .payments { arguments["limit"] = 5; arguments["offset"] = 0; arguments["sort"] = "newest" }
    let payload = try await queryVIDKARReadTool(tool, arguments: arguments, session: session)
    var lines: [String] = []
    if report == .summary {
      for (key, label) in [("totalSales", "Ventas"), ("completedSales", "Completadas"), ("cancelledSales", "Canceladas"), ("failedSales", "Fallidas")] {
        guard let count = payload[key] as? Int, count >= 0 else { throw MCPError.invalidResponse }
        lines.append("\(label): \(count)")
      }
      lines.append("No se suman importes de monedas diferentes.")
    } else if report == .payments {
      guard let rows = payload["payments"] as? [[String: Any]], rows.count <= 5 else { throw MCPError.invalidResponse }
      lines = rows.isEmpty ? ["No hay pagos en este período."] : try rows.map {
        guard let amount = $0["amount"] as? Double, amount.isFinite,
              let currency = $0["currency"] as? String, let status = $0["status"] as? String else { throw MCPError.invalidResponse }
        return "\(String(format: "%.2f", amount)) \(MCPCatalogQuery.text(currency, limit: 12)) · \(MCPCatalogQuery.text(status, limit: 40))"
      }
      if !rows.isEmpty { lines.insert("Primeros \(rows.count) pagos; no es el total del período.", at: 0) }
    } else {
      guard let limitations = payload["limitations"] as? [String], !limitations.isEmpty else { throw MCPError.invalidResponse }
      lines = ["El backend no identifica la moneda de estos agregados; no se muestran como importes financieros."]
        + limitations.prefix(3).map { MCPCatalogQuery.text($0, limit: 240) }
    }
    let title = "Informe VIDKAR"
    return .result(value: VIDKARReadReportEntity(title: title, subtitle: vidkarReportPeriod(payload), lines: lines), dialog: "El informe está disponible en la tarjeta.",
      view: VIDKARReadSnippetView(title: title, subtitle: vidkarReportPeriod(payload), lines: lines))
  }
}

@available(iOS 27.0, *)
@AppIntent(schema: .system.searchInApp)
public struct VIDKARSearchInAppIntent: ShowInAppSearchResultsIntent {
  public init() {}
  public static let isDiscoverable = false
  public static let searchScopes: [StringSearchScope] = [.general, .movies, .tv]
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
  public var criteria: StringSearchCriteria

  public func perform() async throws -> some IntentResult & OpensIntent {
    try Task.checkCancellation()
    let url = try MCPInAppSearch.url(term: criteria.term)
    MCPInAppSearchDelivery.shared.enqueue(url)
    return .result(opensIntent: OpenURLIntent(url))
  }
}

public final class VidkarMCPModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VidkarMCP")
    Events("onInAppSearch")

    OnStartObserving {
      MCPInAppSearchDelivery.shared.setListener { [weak self] in
        self?.sendEvent("onInAppSearch", [:])
      }
    }
    OnStopObserving {
      MCPInAppSearchDelivery.shared.setListener(nil)
    }
    Function("getPendingInAppSearch") {
      MCPInAppSearchDelivery.shared.getPending()
    }
    Function("acknowledgeInAppSearch") { (id: String) in
      MCPInAppSearchDelivery.shared.acknowledge(id)
    }

    AsyncFunction("configure") { (url: String, token: String, ownerId: String) async throws in
      try await MCPTransport.shared.configure(url: url, token: token, ownerId: ownerId)
    }
    AsyncFunction("setCourseCatalogVisibilityForUser") { (userId: String, enabled: Bool) throws in
      try IOSCourseVisibility.setEnabled(enabled, for: userId)
      #if VIDKAR_LEGACY_INTENTS
      if #available(iOS 16.0, *) {
        VIDKARAppShortcuts.updateAppShortcutParameters()
      }
      #endif
    }
    AsyncFunction("clearConfiguration") { () async in await MCPTransport.shared.clearConfiguration() }
    AsyncFunction("getConfiguration") { () async -> [String: Any] in
      let configuration = await MCPTransport.shared.configuration()
      return ["url": configuration.url as Any, "ownerId": configuration.ownerId as Any, "configured": configuration.configured, "revision": configuration.revision]
    }
    AsyncFunction("discoverTools") { (forceRefresh: Bool) async throws -> [[String: Any]] in
      let tools = try await MCPTransport.shared.discover(force: forceRefresh)
      return tools.compactMap { tool -> [String: Any]? in
        guard let schemaData = try? JSONEncoder().encode(tool.inputSchema), let schema = try? JSONSerialization.jsonObject(with: schemaData) as? [String: Any] else { return nil }
        let security = tool.meta?["vidkar/security"]?.object ?? [:]
        let securityData = try? JSONEncoder().encode(security)
        let securityMetadata = securityData.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        let annotationsData = try? JSONEncoder().encode(tool.annotations ?? [:])
        let annotations = annotationsData.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        let permissions = security["permissions"]?.array?.compactMap { value -> String? in
          guard case .string(let permission) = value else { return nil }
          return permission
        } ?? []
        let dataClass: String
        if case .string(let value)? = security["dataClass"] { dataClass = value } else { dataClass = "unclassified" }
        let readOnly: Bool
        if case .bool(let value)? = tool.annotations?["readOnlyHint"] { readOnly = value } else { readOnly = false }
        let requiresConfirmation: Bool
        if readOnly {
          requiresConfirmation = false
        } else if case .bool(let value)? = security["requiresConfirmation"] {
          requiresConfirmation = value
        } else {
          requiresConfirmation = true
        }
        var normalizedSecurity = securityMetadata
        if readOnly {
          normalizedSecurity["requiresConfirmation"] = false
          normalizedSecurity["confirmationFor"] = []
        }
        return [
          "name": tool.name,
          "description": tool.description as Any,
          "inputSchema": schema,
          "annotations": annotations,
          "permissions": permissions,
          "dataClass": dataClass,
          "readOnly": readOnly,
          "requiresConfirmation": requiresConfirmation,
          "security": normalizedSecurity,
        ]
      }
    }
    AsyncFunction("executeTool") { (name: String, arguments: [String: Any]) async throws -> String in
      try await MCPTransport.shared.execute(name: name, arguments: arguments)
    }
    AsyncFunction("executeToolForSession") { (name: String, arguments: [String: Any], ownerId: String, revision: String) async throws -> String in
      try await MCPTransport.shared.executeForSession(name: name, arguments: arguments, ownerId: ownerId, revision: revision)
    }
    AsyncFunction("authorizePlayback") { (entityType: String, entityId: String) async throws in
      try await MCPTransport.shared.authorizePlayback(entityType: entityType, entityId: entityId)
    }
    AsyncFunction("consumePlaybackAuthorization") { (entityType: String, entityId: String) async -> Bool in
      await MCPTransport.shared.consumePlaybackAuthorization(entityType: entityType, entityId: entityId)
    }
    AsyncFunction("getToolCatalog") { () async throws -> String in
      try await MCPTransport.shared.catalog()
    }
    AsyncFunction("getNaturalLanguageResult") { (resultId: String, ownerId: String) async throws -> String in
      try await MCPTransport.shared.getNaturalLanguageResult(resultId: resultId, ownerId: ownerId)
    }
  }
}

@available(iOS 17.0, *)
public struct VidkarMCPAppIntentsPackage: AppIntentsPackage {}

@available(iOS 16.0, *)
private struct VIDKARMCPToolNameOptionsProvider: DynamicOptionsProvider {
  func results() async throws -> [String] {
    try await MCPTransport.shared.readOnlyToolNames(forceRefresh: true)
  }
}

@available(iOS 16.0, *)
public struct VIDKARQueryMCPIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Consulta MCP"
  public static let description = IntentDescription("Descubre las herramientas MCP disponibles de VIDKAR y devuelve su nombre, descripción, datos de entrada y permisos en JSON.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false

  @Parameter(title: "Nombre de herramienta (opcional)", default: "") public var toolName: String

  public static var parameterSummary: some ParameterSummary {
    Summary("Consulta MCP: \(\.$toolName)")
  }

  public func perform() async throws -> some IntentResult & ReturnsValue<String> {
    do {
      let rawCatalog = try await MCPTransport.shared.catalog(forceRefresh: true)
      let catalogData = Data(rawCatalog.utf8)
      let allTools = (try JSONSerialization.jsonObject(with: catalogData) as? [[String: Any]]) ?? []
      let requestedName = toolName.trimmingCharacters(in: .whitespacesAndNewlines)
      let tools = requestedName.isEmpty
        ? allTools
        : allTools.filter { ($0["name"] as? String) == requestedName }
      var payload: [String: Any] = [
        "success": requestedName.isEmpty || !tools.isEmpty,
        "count": tools.count,
        "tools": tools,
      ]
      if !requestedName.isEmpty {
        payload["requestedTool"] = requestedName
        if tools.isEmpty {
          payload["error"] = [
            "code": "MCP_TOOL_NOT_FOUND",
            "message": "La herramienta solicitada no está disponible en el catálogo MCP actual.",
          ]
        }
      }
      let output = VIDKARMCPIntentJSON.encode(payload)
      let dialog = tools.isEmpty
        ? "No encontré herramientas MCP con ese nombre."
        : "Encontré \(tools.count) herramienta\(tools.count == 1 ? "" : "s") MCP. El catálogo JSON está disponible."
      return .result(value: output, dialog: IntentDialog(stringLiteral: dialog))
    } catch {
      let output = VIDKARMCPIntentJSON.failure(error, toolName: nil)
      return .result(value: output, dialog: "No se pudo consultar el catálogo MCP de VIDKAR.")
    }
  }
}

@available(iOS 16.0, *)
public struct VIDKARExecuteMCPIntent: AppIntent {
  public init() {}
  public static let title: LocalizedStringResource = "Ejecuta MCP"
  public static let description = IntentDescription("Ejecuta una herramienta MCP de solo lectura con los parámetros JSON indicados y devuelve el resultado estructurado en JSON.")
  public static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  public static let openAppWhenRun = false

  @Parameter(title: "Herramienta MCP", optionsProvider: VIDKARMCPToolNameOptionsProvider()) public var toolName: String
  @Parameter(title: "Datos de entrada (JSON)", default: "{}") public var argumentsJSON: String

  public static var parameterSummary: some ParameterSummary {
    Summary("Ejecuta MCP: \(\.$toolName) con \(\.$argumentsJSON)")
  }

  public func perform() async throws -> some IntentResult & ReturnsValue<String> {
    let name = toolName.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty else {
      let output = VIDKARMCPIntentJSON.failure(
        MCPError.server("Indica el nombre de la herramienta MCP."),
        toolName: name
      )
      return .result(value: output, dialog: "Indica qué herramienta MCP quieres ejecutar.")
    }

    guard let argumentsData = argumentsJSON.data(using: .utf8),
          let arguments = try? JSONSerialization.jsonObject(with: argumentsData) as? [String: Any] else {
      let output = VIDKARMCPIntentJSON.failure(
        MCPError.server("Los datos de entrada deben ser un objeto JSON válido."),
        toolName: name
      )
      return .result(value: output, dialog: "Los datos de entrada no son un objeto JSON válido.")
    }

    do {
      var safeArguments = arguments
      // Elimina el campo legado; la autorización la valida la sesión y el servidor.
      safeArguments.removeValue(forKey: "confirmed")
      let session = try await MCPTransport.shared.querySession()
      let rawOutput = try await MCPTransport.shared.executeForSession(
        name: name,
        arguments: safeArguments,
        ownerId: session.ownerId,
        revision: session.revision.uuidString
      )
      let result = VIDKARMCPIntentJSON.toolResult(rawOutput, toolName: name)
      let dialog = result.success
        ? "La herramienta MCP se ejecutó correctamente. El resultado JSON está disponible."
        : "La herramienta MCP devolvió un error. El detalle está disponible en JSON."
      return .result(value: result.json, dialog: IntentDialog(stringLiteral: dialog))
    } catch {
      let output = VIDKARMCPIntentJSON.failure(error, toolName: name)
      return .result(value: output, dialog: "No se pudo ejecutar la herramienta MCP. El detalle está disponible en JSON.")
    }
  }
}

@available(iOSApplicationExtension, unavailable)
@available(iOS 16.0, *)
public enum VIDKARMCPSiriShortcutDefinitions {
  public static var queryMCP: AppShortcut {
    AppShortcut(
      intent: VIDKARQueryMCPIntent(),
      phrases: [
        "Consulta MCP en \\(.applicationName)",
        "Consulta herramientas MCP en \\(.applicationName)",
      ],
      shortTitle: "Consulta MCP",
      systemImageName: "list.bullet.rectangle"
    )
  }

  public static var executeMCP: AppShortcut {
    AppShortcut(
      intent: VIDKARExecuteMCPIntent(),
      phrases: [
        "Ejecuta MCP en \\(.applicationName)",
        "Ejecuta una herramienta MCP en \\(.applicationName)",
      ],
      shortTitle: "Ejecuta MCP",
      systemImageName: "play.fill"
    )
  }

  public static var searchMovies: AppShortcut {
    AppShortcut(
      intent: VIDKARSearchMoviesIntent(),
      phrases: ["Busca películas en \\(.applicationName)"],
      shortTitle: "Busca película",
      systemImageName: "film"
    )
  }

  public static var searchSeries: AppShortcut {
    AppShortcut(
      intent: VIDKARSearchSeriesIntent(),
      phrases: ["Busca series en \\(.applicationName)"],
      shortTitle: "Busca serie",
      systemImageName: "tv"
    )
  }

  public static var searchCourses: AppShortcut {
    AppShortcut(
      intent: VIDKARSearchCoursesIntent(),
      phrases: ["Busca cursos en \\(.applicationName)"],
      shortTitle: "Busca curso",
      systemImageName: "book.closed"
    )
  }

  public static var searchCommerceProducts: AppShortcut {
    AppShortcut(
      intent: VIDKARSearchCommerceProductsIntent(),
      phrases: ["Busca productos en \\(.applicationName)"],
      shortTitle: "Busca en Comercio",
      systemImageName: "shippingbox"
    )
  }

  public static var getServiceUsage: AppShortcut {
    AppShortcut(
      intent: VIDKARGetServiceUsageIntent(),
      phrases: ["Consulta mi \\(\\.$service) en \\(.applicationName)"],
      shortTitle: "Uso de Proxy o VPN",
      systemImageName: "shield.lefthalf.filled"
    )
  }
}

private enum VIDKARMCPIntentJSON {
  static func encode(_ value: [String: Any]) -> String {
    guard JSONSerialization.isValidJSONObject(value),
          let data = try? JSONSerialization.data(withJSONObject: value, options: [.prettyPrinted, .sortedKeys]),
          let json = String(data: data, encoding: .utf8) else {
      return "{\"success\":false,\"error\":{\"code\":\"MCP_JSON_ENCODING_FAILED\",\"message\":\"No se pudo serializar la respuesta MCP.\"}}"
    }
    return json
  }

  static func toolResult(_ output: String, toolName: String) -> (json: String, success: Bool) {
    let data = Data(output.utf8)
    let decoded = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    let toolPayload = decoded as? [String: Any]
    let success = toolPayload?["success"] as? Bool != false
    var payload: [String: Any] = [
      "success": success,
      "tool": toolName,
      "data": decoded ?? output,
    ]
    if let error = toolPayload?["error"] { payload["error"] = error }
    return (encode(payload), success)
  }

  static func failure(_ error: Error, toolName: String?) -> String {
    let isCancelled = error is CancellationError
    var payload: [String: Any] = [
      "success": false,
      "error": [
        "code": isCancelled ? "MCP_CANCELLED" : errorCode(error),
        "message": isCancelled ? "La ejecución se canceló." : error.localizedDescription,
      ],
    ]
    if let toolName, !toolName.isEmpty { payload["tool"] = toolName }
    return encode(payload)
  }

  private static func errorCode(_ error: Error) -> String {
    guard let error = error as? MCPError else { return "MCP_EXECUTION_FAILED" }
    switch error {
    case .notConfigured: return "MCP_NOT_CONFIGURED"
    case .invalidResponse: return "MCP_INVALID_RESPONSE"
    case .toolNotAllowed: return "MCP_TOOL_NOT_ALLOWED"
    case .confirmationRequired: return "MCP_CONFIRMATION_REQUIRED"
    case .ownerMismatch: return "MCP_OWNER_MISMATCH"
    case .network: return "MCP_NETWORK_ERROR"
    case .http(let status, _): return "MCP_HTTP_\(status)"
    case .server: return "MCP_SERVER_ERROR"
    }
  }
}

#if VIDKAR_LEGACY_INTENTS
@available(iOS 16.0, *)
private struct VIDKARToolNameOptionsProvider: DynamicOptionsProvider {
  func results() async throws -> [String] {
    try await MCPTransport.shared.discover(force: false).map(\.name)
  }
}

@available(iOS 16.0, *)
enum VIDKARIntentAction: String, AppEnum {
  case search
  case open
  case play

  static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Acción de VIDKAR")
  static var caseDisplayRepresentations: [VIDKARIntentAction: DisplayRepresentation] = [
    .search: "Buscar o consultar",
    .open: "Abrir",
    .play: "Reproducir",
  ]
}

@available(iOS 16.0, *)
struct VIDKARGeneralQueryIntent: AppIntent {
  static var title: LocalizedStringResource = "Consultar VIDKAR"
  static var description = IntentDescription("Busca contenido o ejecuta una consulta MCP de solo lectura con los permisos de tu cuenta.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  static var openAppWhenRun = true

  @Parameter(title: "Consulta en lenguaje natural", default: "") var query: String
  @Parameter(title: "Herramienta MCP opcional", default: "") var toolName: String
  @Parameter(title: "Argumentos JSON", default: "{}") var argumentsJSON: String
  @Parameter(title: "Tipo de entidad", default: .all) var entityType: VIDKAREntityType
  @Parameter(title: "Identificador opcional", default: "") var entityID: String
  @Parameter(title: "Acción", default: .search) var action: VIDKARIntentAction

  static var parameterSummary: some ParameterSummary {
    Summary("\(\.$action) en VIDKAR: \(\.$query)")
  }

  func perform() async throws -> some IntentResult & ReturnsValue<String> {
    if action == .open || action == .play {
      if action == .play {
        guard [.movie, .episode, .lesson].contains(entityType), !entityID.isEmpty else { throw MCPError.toolNotAllowed }
      }
      guard let url = vidkarDeepLink(
        type: entityType,
        id: entityID.isEmpty ? nil : entityID,
        query: entityType == .all ? query : nil,
        extra: action == .play ? ["play": "true"] : [:]
      ) else { throw MCPError.invalidResponse }
      if action == .play {
        try await requestConfirmation()
        try await MCPTransport.shared.validatePlayableEntity(entityType: entityType.rawValue, entityId: entityID)
        try await MCPTransport.shared.authorizePlayback(entityType: entityType.rawValue, entityId: entityID)
      }
      await openVIDKARURL(url)
      let response = action == .play ? "Iniciando la reproducción en VIDKAR." : "Abriendo el contenido en VIDKAR."
      return .result(value: response, dialog: IntentDialog(stringLiteral: response))
    }

    let name = toolName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "search_entities" : toolName
    guard let data = argumentsJSON.data(using: .utf8), var arguments = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      throw MCPError.server("Los argumentos deben ser un objeto JSON válido.")
    }
    normalizeIntentPeriod(&arguments)
    if name == "search_entities" {
      arguments["entity"] = entityType.rawValue
      if !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { arguments["query"] = query }
    } else if arguments["query"] == nil, !query.isEmpty {
      arguments["query"] = query
    }
    arguments.removeValue(forKey: "confirmed")
    let output = try await MCPTransport.shared.execute(name: name, arguments: arguments)
    let summary = summarizeForSiri(output)
    return .result(value: summary, dialog: IntentDialog(stringLiteral: summary))
  }
}

@available(iOS 16.0, *)
public struct VIDKARSearchContentIntent: AppIntent {
  public init() {}
  public static var title: LocalizedStringResource = "Buscar en VIDKAR"
  public static var description = IntentDescription("Busca información de los catálogos y servicios disponibles para tu cuenta en VIDKAR.")
  public static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Qué quieres buscar") public var query: String
  @Parameter(title: "Filtros y paginación JSON", default: "{}") public var filtersJSON: String

  public static var parameterSummary: some ParameterSummary { Summary("Buscar \(\.$query) en VIDKAR") }

  public func perform() async throws -> some IntentResult & ReturnsValue<String> {
    let arguments = try makeSearchArguments(entity: "all", query: query, filtersJSON: filtersJSON)
    let entities = try await confirmedVIDKARSearch(arguments)
    let summary = summarizeEntityResults(entities)
    let structuredResults = entities.map { entity in
      ["id": entity.id, "type": entity.entityType.rawValue, "title": entity.title, "subtitle": entity.subtitle, "description": entity.summary]
    }
    let jsonData = try JSONSerialization.data(withJSONObject: structuredResults, options: [.sortedKeys])
    return .result(value: String(decoding: jsonData, as: UTF8.self), dialog: IntentDialog(stringLiteral: summary))
  }
}

@available(iOS 16.0, *)
private func makeSearchArguments(entity: String, query: String, filtersJSON: String = "{}") throws -> [String: Any] {
  guard let data = filtersJSON.data(using: .utf8), var arguments = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
    throw MCPError.server("Los filtros deben ser un objeto JSON válido.")
  }
  normalizeIntentPeriod(&arguments)
  arguments["entity"] = entity
  let normalizedQuery = query.trimmingCharacters(in: .whitespacesAndNewlines)
  if !normalizedQuery.isEmpty { arguments["query"] = normalizedQuery }
  return arguments
}

@available(iOS 16.0, *)
private extension AppIntent {
  func confirmedVIDKARSearch(_ originalArguments: [String: Any], forceConfirmation: Bool = false) async throws -> [VIDKARSearchResultEntity] {
    _ = forceConfirmation
    var arguments = originalArguments
    arguments.removeValue(forKey: "confirmed")
    let results = try await MCPTransport.shared.searchEntities(arguments: arguments)
    return results.filter { IOSCourseVisibility.allows(entityType: $0.entityType.rawValue) }
  }

  func listPrivateVIDKARData(entity: String, query: String, period: String = "") async throws -> [VIDKARSearchResultEntity] {
    var arguments = try makeSearchArguments(entity: entity, query: query)
    if !period.isEmpty { arguments["period"] = period }
    normalizeIntentPeriod(&arguments)
    return try await confirmedVIDKARSearch(arguments)
  }

  func confirmedVIDKARTypedSearch<Entity: VIDKARTypedAppEntity>(
    _ originalArguments: [String: Any],
    as entityType: Entity.Type,
    forceConfirmation: Bool = false
  ) async throws -> [Entity] {
    let results = try await confirmedVIDKARSearch(originalArguments, forceConfirmation: forceConfirmation)
    return results.map { result in
      Entity(
        id: result.id,
        title: result.title,
        subtitle: result.subtitle,
        summary: result.summary,
        deepLink: result.deepLink
      )
    }
  }
}

@available(iOS 16.0, *)
struct VIDKAROpenEntityIntent: AppIntent {
  static var title: LocalizedStringResource = "Abrir contenido de VIDKAR"
  static var description = IntentDescription("Abre un resultado permitido de VIDKAR en la pantalla correspondiente.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  static var openAppWhenRun = true

  @Parameter(title: "Contenido") var entity: VIDKARSearchResultEntity

  static var parameterSummary: some ParameterSummary { Summary("Abrir \(\.$entity) en VIDKAR") }

  func perform() async throws -> some IntentResult & ReturnsValue<String> {
    guard let url = URL(string: entity.deepLink), url.scheme?.lowercased() == "vidkar" else { throw MCPError.invalidResponse }
    await openVIDKARURL(url)
    let response = "Abriendo \(entity.title) en VIDKAR."
    return .result(value: response, dialog: IntentDialog(stringLiteral: response))
  }
}

@available(iOS 16.0, *)
struct VIDKARPlayContentIntent: AppIntent {
  static var title: LocalizedStringResource = "Reproducir contenido de VIDKAR"
  static var description = IntentDescription("Abre una película, capítulo o lección autorizada. Siempre pide confirmación antes de iniciar reproducción.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
  static var openAppWhenRun = true

  @Parameter(title: "Contenido") var entity: VIDKARSearchResultEntity

  static var parameterSummary: some ParameterSummary { Summary("Reproducir \(\.$entity) en VIDKAR") }

  func perform() async throws -> some IntentResult & ReturnsValue<String> {
    guard [.movie, .episode, .lesson].contains(entity.entityType),
          IOSCourseVisibility.allows(entityType: entity.entityType.rawValue),
          let baseURL = URL(string: entity.deepLink), baseURL.scheme?.lowercased() == "vidkar",
          var components = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else { throw MCPError.toolNotAllowed }
    try await requestConfirmation()
        let entityId = entity.id.split(separator: ":", maxSplits: 1).last.map(String.init) ?? entity.id
        try await MCPTransport.shared.validatePlayableEntity(entityType: entity.entityType.rawValue, entityId: entityId)
    try await MCPTransport.shared.authorizePlayback(entityType: entity.entityType.rawValue, entityId: entityId)
    var queryItems = components.queryItems ?? []
    queryItems.removeAll(where: { $0.name == "play" })
    queryItems.append(URLQueryItem(name: "play", value: "true"))
    components.queryItems = queryItems
    guard let url = components.url else { throw MCPError.invalidResponse }
    await openVIDKARURL(url)
    let response = "Iniciando \(entity.title) en VIDKAR."
    return .result(value: response, dialog: IntentDialog(stringLiteral: response))
  }
}

@available(iOS 16.0, *)
struct VIDKARListUserDataIntent: AppIntent {
  static var title: LocalizedStringResource = "Consultar mis datos en VIDKAR"
  static var description = IntentDescription("Consulta compras, ventas, órdenes o mensajes dentro del alcance de tu cuenta.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  init() {
    self.entityType = .purchase
    self.query = ""
    self.period = .unspecified
  }

  init(entityType: VIDKAREntityType) {
    self.entityType = entityType
    self.query = ""
    self.period = .unspecified
  }

  @Parameter(title: "Tipo de datos", default: .purchase) var entityType: VIDKAREntityType
  @Parameter(title: "Texto opcional", default: "") var query: String
  @Parameter(title: "Período opcional", default: .unspecified) var period: VIDKARPeriod

  static var parameterSummary: some ParameterSummary { Summary("Consultar mis \(\.$entityType) en VIDKAR") }

  func perform() async throws -> some IntentResult & ReturnsValue<[VIDKARSearchResultEntity]> {
    guard [.user, .purchase, .sale, .order, .message, .subscription].contains(entityType) else { throw MCPError.toolNotAllowed }
    let periodValue = period == .unspecified ? "" : period.rawValue
    let entities = try await listPrivateVIDKARData(entity: entityType.rawValue, query: query, period: periodValue)
    let summary = summarizeEntityResults(entities)
    return .result(value: entities, dialog: IntentDialog(stringLiteral: summary))
  }
}

@available(iOS 16.0, *)
struct VIDKARExecuteActionIntent: AppIntent {
  static var title: LocalizedStringResource = "Ejecutar consulta VIDKAR"
  static var description = IntentDescription("Ejecuta una herramienta MCP permitida de solo lectura con los permisos de tu cuenta.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Herramienta MCP") var toolName: String
  @Parameter(title: "Argumentos JSON", default: "{}") var argumentsJSON: String
  @Parameter(title: "Acción solicitada", default: "consultar") var requestedAction: String

  static var parameterSummary: some ParameterSummary { Summary("\(\.$requestedAction) con \(\.$toolName) en VIDKAR") }

  func perform() async throws -> some IntentResult & ReturnsValue<String> {
    guard let data = argumentsJSON.data(using: .utf8), var arguments = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      throw MCPError.server("Los argumentos deben ser un objeto JSON válido.")
    }
    normalizeIntentPeriod(&arguments)
    arguments.removeValue(forKey: "confirmed")
    let output = try await MCPTransport.shared.execute(name: toolName, arguments: arguments)
    let summary = summarizeForSiri(output)
    return .result(value: summary, dialog: IntentDialog(stringLiteral: summary))
  }
}

@available(iOS 16.0, *)
struct VIDKARToolCatalogIntent: AppIntent {
  static var title: LocalizedStringResource = "Ver herramientas de VIDKAR"
  static var description = IntentDescription("Consulta las herramientas MCP, sus esquemas, permisos, tipo de datos y requisitos de confirmación.")
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  func perform() async throws -> some IntentResult & ReturnsValue<String> {
    let output = try await MCPTransport.shared.catalog()
    let count = (try? JSONSerialization.jsonObject(with: Data(output.utf8)) as? [[String: Any]])?.count ?? 0
    let response = "Encontré \(count) herramientas en el catálogo de VIDKAR."
    return .result(value: output, dialog: IntentDialog(stringLiteral: response))
  }
}

@available(iOS 16.0, *)
public struct VIDKARAppShortcuts: AppShortcutsProvider {
  public static var appShortcuts: [AppShortcut] {
    return [
    AppShortcut(intent: VIDKARSearchContentIntent(), phrases: ["Buscar en \(.applicationName)", "Consultar \(.applicationName)"], shortTitle: "Buscar VIDKAR", systemImageName: "magnifyingglass"),
    AppShortcut(intent: VIDKARListUserDataIntent(entityType: .purchase), phrases: ["Consultar mis compras en \(.applicationName)"], shortTitle: "Mis compras", systemImageName: "creditcard"),
    AppShortcut(intent: VIDKARListUserDataIntent(entityType: .sale), phrases: ["Consultar mis ventas en \(.applicationName)"], shortTitle: "Mis ventas", systemImageName: "chart.bar"),
    AppShortcut(intent: VIDKAROpenEntityIntent(), phrases: ["Abrir contenido en \(.applicationName)"], shortTitle: "Abrir contenido", systemImageName: "arrow.up.forward.app"),
    AppShortcut(intent: VIDKARPlayContentIntent(), phrases: ["Reproducir contenido en \(.applicationName)"], shortTitle: "Reproducir", systemImageName: "play.fill"),
    AppShortcut(intent: VIDKARListUserDataIntent(entityType: .subscription), phrases: ["Consultar el estado de mi suscripción en \(.applicationName)"], shortTitle: "Mi suscripción", systemImageName: "checkmark.seal")
    ]
  }
}

@MainActor
private func openVIDKARURL(_ url: URL) {
  guard url.scheme?.lowercased() == "vidkar" else { return }
  UIApplication.shared.open(url, options: [:], completionHandler: nil)
}

private func normalizeIntentPeriod(_ arguments: inout [String: Any]) {
  guard let value = arguments["period"] as? String else { return }
  let normalized = value.trimmingCharacters(in: .whitespacesAndNewlines)
    .folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es"))
    .lowercased()
  let periods = [
    "hoy": "today", "today": "today",
    "ayer": "yesterday", "yesterday": "yesterday",
    "esta semana": "this_week", "this week": "this_week",
    "semana pasada": "last_week", "last week": "last_week",
    "este mes": "this_month", "this month": "this_month",
    "mes pasado": "last_month", "last month": "last_month",
    "este ano": "this_year", "this year": "this_year",
  ]
  if let period = periods[normalized] { arguments["period"] = period }
}

private func summarizeEntityResults(_ entities: [VIDKARSearchResultEntity]) -> String {
  guard !entities.isEmpty else { return "No encontré resultados para esa búsqueda en VIDKAR." }
  let titles = entities.prefix(3).map(\.title)
  let lead = "Encontré \(entities.count) resultado\(entities.count == 1 ? "" : "s") en VIDKAR."
  return "\(lead) \(titles.isEmpty ? "" : "Los primeros son \(titles.joined(separator: ", ")).")"
}

private func summarizeTypedEntityResults<Entity: VIDKARTypedAppEntity>(_ entities: [Entity]) -> String {
  guard !entities.isEmpty else { return "No encontré resultados para esa búsqueda en VIDKAR." }
  let titles = entities.prefix(3).map(\.title)
  let lead = "Encontré \(entities.count) resultado\(entities.count == 1 ? "" : "s") en VIDKAR."
  return "\(lead) \(titles.isEmpty ? "" : "Los primeros son \(titles.joined(separator: ", ")).")"
}

private func summarizeForSiri(_ output: String) -> String {
  guard let data = output.data(using: .utf8), let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
    return String(output.prefix(320))
  }
  if let error = object["error"] as? [String: Any], let message = error["message"] as? String { return message }
  if let success = object["success"] as? Bool, !success,
     let error = object["error"] as? [String: Any], let message = error["message"] as? String { return message }
  if let results = object["results"] as? [[String: Any]] {
    let total = (object["pagination"] as? [String: Any])?["total"] as? Int ?? results.count
    let titles = results.prefix(3).compactMap { $0["title"] as? String }
    if total == 0 { return "No encontré resultados para esa búsqueda en VIDKAR." }
    let lead = "Encontré \(total) resultado\(total == 1 ? "" : "s") en VIDKAR."
    return titles.isEmpty ? lead : "\(lead) Los primeros son \(titles.joined(separator: ", "))."
  }
  for key in ["users", "sales", "orders", "products", "payments"] {
    if let rows = object[key] as? [[String: Any]] {
      return rows.isEmpty ? "No encontré resultados para esa búsqueda en VIDKAR." : "Encontré \(rows.count) resultados en VIDKAR."
    }
  }
  return "La consulta se completó en VIDKAR."
}
#endif
