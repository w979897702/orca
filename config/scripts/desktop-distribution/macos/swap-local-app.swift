import AppKit
import Darwin

// 两个目录在同一个卷上，交换后旧包仍在暂存路径，可原子回滚。
let staged = CommandLine.arguments[1]
let installed = CommandLine.arguments[2]
if CommandLine.arguments.dropFirst(3).first == "--quit" {
    let target = URL(fileURLWithPath: installed).resolvingSymlinksInPath().path
    let prefix = target + "/"

    // 外部子进程可能让 LaunchServices 在主进程退出后仍报告 App 正在运行。
    func isRunningInBundle(_ pid: pid_t) -> Bool {
        var path = [CChar](repeating: 0, count: 4 * Int(MAXPATHLEN))
        guard proc_pidpath(pid, &path, UInt32(path.count)) > 0 else {
            return kill(pid, 0) == 0 || errno != ESRCH
        }
        let executable = URL(fileURLWithPath: String(cString: path)).resolvingSymlinksInPath()
        return executable.path.hasPrefix(prefix)
    }

    let running: [(app: NSRunningApplication, pid: pid_t)] = NSWorkspace.shared.runningApplications.compactMap { app in
        let pid = app.processIdentifier
        guard let path = app.bundleURL?.resolvingSymlinksInPath().path,
              path == target || path.hasPrefix(prefix), pid > 0 else { return nil }
        return (app, pid)
    }
    var remaining = Set(running.map(\.pid))
    for (app, pid) in running where isRunningInBundle(pid) {
        if !app.terminate() && isRunningInBundle(pid) {
            fputs("Orca 未接受退出请求（PID \(pid)），已保留当前安装。\n", stderr)
            exit(1)
        }
    }
    let deadline = Date().addingTimeInterval(30)
    while true {
        remaining = remaining.filter(isRunningInBundle)
        if remaining.isEmpty { break }
        guard Date() < deadline else {
            fputs("等待 Orca 退出超时，仍存活的 PID：\(remaining.sorted())，已保留当前安装。\n", stderr)
            exit(1)
        }
        RunLoop.current.run(until: Date().addingTimeInterval(0.1))
    }
}
guard renamex_np(staged, installed, UInt32(RENAME_SWAP)) == 0 else {
    perror("renamex_np")
    exit(1)
}
