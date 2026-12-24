import ExpoModulesCore
import Mtorrent
import UIKit

private func mCacheDir() -> String {
  FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("torrents").path
}
private func nativeCrashPath() -> String { (mCacheDir() as NSString).appendingPathComponent(".crash-native.log") }

public class MTorrentModule: Module {
  public func definition() -> ModuleDefinition {
    Name("MTorrent")

    // Record uncaught Objective-C/Swift exceptions so the next crash shows a reason in Settings.
    OnCreate {
      try? FileManager.default.createDirectory(atPath: mCacheDir(), withIntermediateDirectories: true)
      NSSetUncaughtExceptionHandler { e in
        let line = "\n=== \(Date()) \(e.name.rawValue): \(e.reason ?? "")\n\(e.callStackSymbols.prefix(25).joined(separator: "\n"))\n"
        let p = (FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("torrents").path as NSString).appendingPathComponent(".crash-native.log")
        if let h = FileHandle(forWritingAtPath: p) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); h.closeFile() }
        else { try? line.write(toFile: p, atomically: true, encoding: .utf8) }
      }
    }

    Function("cacheDir") { () -> String in
      let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      return base.appendingPathComponent("torrents").path
    }
    Function("token") { () -> String in MtorrentToken() }
    AsyncFunction("addAsync") { (magnet: String) throws -> String in
      var err: NSError?
      let r = MtorrentAddAsync(magnet, &err)
      if let err = err { throw err }
      return r as String? ?? ""
    }
    AsyncFunction("info") { (ih: String) -> String in MtorrentInfo(ih) }
    AsyncFunction("dhtNodes") { () -> Int in MtorrentDhtNodes() }
    AsyncFunction("start") { (dir: String, uploadKBps: Int) throws -> Int in
      var port: Int = 0
      var err: NSError?
      MtorrentStart(dir, uploadKBps, &port, &err)
      if let err = err { throw err }
      return port
    }
    AsyncFunction("add") { (magnet: String, timeoutSec: Int) throws -> String in
      var err: NSError?
      let r = MtorrentAdd(magnet, timeoutSec, &err)
      if let err = err { throw err }
      return r as String? ?? ""
    }
    AsyncFunction("addTorrentUrl") { (url: String) throws -> String in
      var err: NSError?
      let r = MtorrentAddTorrentURL(url, &err)
      if let err = err { throw err }
      return r as String? ?? ""
    }
    AsyncFunction("stats") { (ih: String) -> String in (MtorrentStats(ih) as String?) ?? "{}" }
    AsyncFunction("drop") { (ih: String) in MtorrentDrop(ih) }
    AsyncFunction("dropAll") { MtorrentDropAll() }
    AsyncFunction("stop") { MtorrentStop() }
    // Background: stop the engine cleanly inside a background task so iOS doesn't suspend it mid-shutdown.
    AsyncFunction("pause") { () -> Bool in
      let task = UIApplication.shared.beginBackgroundTask(withName: "m.engine.pause", expirationHandler: nil)
      let r = MtorrentPause()
      if task != .invalid { UIApplication.shared.endBackgroundTask(task) }
      return r
    }
    AsyncFunction("crashLog") { () -> String in
      let go = (MtorrentCrashLog(mCacheDir()) as String?) ?? ""
      let nat = (try? String(contentsOfFile: nativeCrashPath(), encoding: .utf8)) ?? ""
      return [go, nat].filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.joined(separator: "\n")
    }
    AsyncFunction("clearCrashLog") { () -> Void in
      MtorrentClearCrashLog(mCacheDir())
      try? FileManager.default.removeItem(atPath: nativeCrashPath())
    }
    AsyncFunction("cacheSize") { () -> Double in Double(MtorrentCacheSize()) }
    AsyncFunction("trimCache") { (maxMB: Int) -> String in (MtorrentTrimCache(maxMB) as String?) ?? "" }
    Function("downloadsDir") { () -> String in
      let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
      return docs.appendingPathComponent("downloads/torrents").path
    }
    AsyncFunction("downloadStart") { (magnet: String, fileIdx: Int, dir: String) throws -> String in
      var err: NSError?
      let r = MtorrentDownloadStart(magnet, fileIdx, dir, &err)
      if let err = err { throw err }
      return r as String? ?? ""
    }
    AsyncFunction("downloadStatus") { (ih: String, fileIdx: Int) -> String in (MtorrentDownloadStatus(ih, fileIdx) as String?) ?? "{}" }
    AsyncFunction("downloadStop") { (ih: String, fileIdx: Int) in MtorrentDownloadStop(ih, fileIdx) }
    // Keep downloads out of iCloud/iTunes backups: marks the folder and everything under it (no entitlement needed).
    AsyncFunction("excludeFromBackup") { (path: String) -> Int in
      let fm = FileManager.default
      let root = URL(fileURLWithPath: path.hasPrefix("file://") ? (URL(string: path)?.path ?? path) : path)
      var n = 0
      func mark(_ u: URL) {
        var url = u
        var v = URLResourceValues()
        v.isExcludedFromBackup = true
        if (try? url.setResourceValues(v)) != nil { n += 1 }
      }
      guard fm.fileExists(atPath: root.path) else { return 0 }
      mark(root)
      if let e = fm.enumerator(at: root, includingPropertiesForKeys: nil) {
        for case let u as URL in e { mark(u) }
      }
      return n
    }
  }
}
