import Foundation

/// Do not feed a large backup through a data URL, and do not advance the
/// "last backup" timestamp when the document picker was cancelled.
final class OutgoingFile {
    private static let base = FileManager.default.temporaryDirectory.appendingPathComponent("StudyExports",isDirectory:true)
    static func cleanup() { try? FileManager.default.removeItem(at:base) }
    static func destination(_ name:String) throws -> URL {
        let folder=base.appendingPathComponent(UUID().uuidString,isDirectory:true)
        try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
        return folder.appendingPathComponent(name)
    }
    private let url: URL
    private let file: FileHandle
    private let length: Int
    private var offset = 0
    private var sent = false
    private static let error = StudyError("파일을 저장하지 못했어요. 기기의 남은 공간을 확인해 주세요.")
    init(_ meta: [String:Any]) throws {
        guard let n = meta["size"] as? Int, n > 0, n < 8589934592, let name = meta["name"] as? String,
              !name.isEmpty, !name.hasPrefix("."), !name.contains("/"), !name.contains("\\"),
              !name.contains("\0"), name.utf8.count < 252 else { throw Self.error }
        length = n
        url = try Self.destination(name)
        guard FileManager.default.createFile(atPath:url.path, contents:nil, attributes: [.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication]) else { throw Self.error }
        file = try FileHandle(forWritingTo:url)
    }
    func append(_ body: [String:Any]) throws {
        guard body["offset"] as? Int == offset, let encoded = body["data"] as? String, encoded.utf8.count < 2_000_000,
              let bytes = Data(base64Encoded:encoded), bytes.count > 0, bytes.count + offset <= length else { throw Self.error }
        try file.write(contentsOf:bytes)
        offset += bytes.count
    }
    func finish() throws -> URL {
        guard offset == length else { throw Self.error }
        try file.close()
        sent = true
        return url
    }
    deinit {
        if !sent { try? file.close(); try? FileManager.default.removeItem(at:url.deletingLastPathComponent()) }
    }
}
