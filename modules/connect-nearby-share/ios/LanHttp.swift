import Foundation

/**
 * The little HTTP/1.1 both phones speak on the local network, the same as
 * android/.../nearby/LanHttp.kt. Port 53317 (or any free port), paths under
 * /cs/v1:
 *   GET  hello?k=KEY                         who is there (probe)
 *   POST offer        JSON {k, tid, from, files: [{name,size,mime}], total, nfc}
 *                     -> {accept, token} once the receiver answers (up to 80 s)
 *   PUT  file?tid=&i=&t=TOKEN  body = the file (Content-Length = its size)
 *   GET  state?tid=&t=TOKEN    -> {state}
 *   POST cancel?tid=&t=TOKEN|&k=KEY
 */
enum LanHttp {
  static let port = 53317
  static let prefix = "/cs/v1/"
  static let app = "connect-share"

  struct Head {
    let method: String
    let path: String
    let query: [String: String]
    let headers: [String: String]

    var contentLength: Int64 {
      Int64(headers["content-length"] ?? "") ?? -1
    }
  }

  struct Response {
    let code: Int
    let body: String
  }

  /// The request or response head; nil when the stream ends first or it is too big.
  static func readHead(_ reader: SocketReader) throws -> (String, [String: String])? {
    var bytes = [UInt8]()
    bytes.reserveCapacity(512)
    var last: UInt32 = 0
    while true {
      let byte = try reader.readByte()
      if byte < 0 { return nil }
      bytes.append(UInt8(byte))
      last = (last << 8) | UInt32(byte)
      if last == 0x0d0a_0d0a { break }
      if bytes.count > 16 * 1024 { return nil }
    }
    let text = String(bytes: bytes, encoding: .isoLatin1) ?? ""
    let lines = text.components(separatedBy: "\r\n")
    var headers: [String: String] = [:]
    for line in lines.dropFirst() {
      guard let colon = line.firstIndex(of: ":"), colon != line.startIndex else { continue }
      let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
      let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
      headers[name] = value
    }
    return (lines.first ?? "", headers)
  }

  static func parseRequest(_ reader: SocketReader) throws -> Head? {
    guard let head = try readHead(reader) else { return nil }
    let parts = head.0.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
    if parts.count < 2 { return nil }
    let target = parts[1]
    var path = target
    var query: [String: String] = [:]
    if let mark = target.firstIndex(of: "?") {
      path = String(target[..<mark])
      for pair in target[target.index(after: mark)...].split(separator: "&") where !pair.isEmpty {
        if let equals = pair.firstIndex(of: "=") {
          query[decode(String(pair[..<equals]))] = decode(String(pair[pair.index(after: equals)...]))
        } else {
          query[decode(String(pair))] = ""
        }
      }
    }
    return Head(method: parts[0].uppercased(), path: path, query: query, headers: head.1)
  }

  static func readBody(_ reader: SocketReader, length: Int64, max: Int) throws -> String? {
    if length < 0 || length > Int64(max) { return nil }
    var data = Data(count: Int(length))
    var filled = 0
    while filled < data.count {
      let n = try data.withUnsafeMutableBytes { raw in
        try reader.read(into: raw.baseAddress! + filled, max: raw.count - filled)
      }
      if n <= 0 { return nil }
      filled += n
    }
    return String(data: data, encoding: .utf8) ?? ""
  }

  static func readToEnd(_ reader: SocketReader, max: Int) throws -> String {
    var data = Data()
    let chunk = UnsafeMutableRawPointer.allocate(byteCount: 16 * 1024, alignment: 8)
    defer { chunk.deallocate() }
    while data.count < max {
      let n = try reader.read(into: chunk, max: 16 * 1024)
      if n <= 0 { break }
      data.append(chunk.assumingMemoryBound(to: UInt8.self), count: n)
    }
    return String(data: data, encoding: .utf8) ?? ""
  }

  static func respond(_ socket: ShareSocket, _ code: Int, _ json: String) {
    let body = Data(json.utf8)
    let text: String
    switch code {
    case 200: text = "OK"
    case 400: text = "Bad Request"
    case 403: text = "Forbidden"
    case 404: text = "Not Found"
    case 409: text = "Conflict"
    case 410: text = "Gone"
    case 413: text = "Too Large"
    default: text = "Error"
    }
    let head = "HTTP/1.1 \(code) \(text)\r\nContent-Type: application/json; charset=utf-8\r\n" +
      "Content-Length: \(body.count)\r\nConnection: close\r\n\r\n"
    try? socket.write(Data(head.utf8))
    try? socket.write(body)
  }

  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
  )

  static func encode(_ value: String) -> String {
    value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? value
  }

  static func decode(_ value: String) -> String {
    let spaced = value.replacingOccurrences(of: "+", with: " ")
    return spaced.removingPercentEncoding ?? spaced
  }

  /// A JSON request/response exchange on a fresh socket.
  static func call(
    ip: String,
    port: Int,
    method: String,
    pathAndQuery: String,
    json: String?,
    connectTimeoutMs: Int,
    readTimeoutMs: Int,
    onSocket: ((ShareSocket?) -> Void)? = nil
  ) throws -> Response {
    let socket = try ShareSocket.connect(ip: ip, port: port, timeoutMs: connectTimeoutMs, readTimeoutMs: readTimeoutMs)
    onSocket?(socket)
    defer {
      onSocket?(nil)
      socket.close()
    }
    let body = Data((json ?? "").utf8)
    let head = "\(method) \(prefix)\(pathAndQuery) HTTP/1.1\r\nHost: \(ip):\(port)\r\n" +
      "Content-Type: application/json\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
    try socket.write(Data(head.utf8))
    try socket.write(body)
    return try readResponse(SocketReader(socket))
  }

  static func readResponse(_ reader: SocketReader) throws -> Response {
    guard let head = try readHead(reader) else { throw ShareError.io("No answer") }
    let parts = head.0.split(separator: " ")
    guard parts.count > 1, let code = Int(parts[1]) else { throw ShareError.io("Bad answer") }
    let length = Int64(head.1["content-length"] ?? "") ?? -1
    let text: String
    if length >= 0 {
      text = try readBody(reader, length: length, max: 1024 * 1024) ?? ""
    } else {
      text = try readToEnd(reader, max: 1024 * 1024)
    }
    return Response(code: code, body: text)
  }
}
