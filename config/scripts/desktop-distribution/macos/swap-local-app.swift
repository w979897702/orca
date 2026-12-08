import AppKit
import Darwin

// 两个目录在同一个卷上，交换后旧包仍在暂存路径，可原子回滚。
let staged = CommandLine.arguments[1]
let installed = CommandLine.arguments[2]
if CommandLine.arguments.dropFirst(3).first == "--quit" {
    let target = URL(fileURLWithPath: installed).resolvingSymlinksInPath()
    let running = NSWorkspace.shared.runningApplications.filter {
        $0.bundleURL?.resolvingSymlinksInPath() == target
    }
    for app in running where !app.isTerminated {
        guard app.terminate() else {
            fputs("Orca 未接受退出请求，已保留当前安装。\n", stderr)
            exit(1)
        }
    }
    let deadline = Date().addingTimeInterval(30)
    while running.contains(where: { !$0.isTerminated }) {
        guard Date() < deadline else {
            fputs("等待 Orca 退出超时，已保留当前安装。\n", stderr)
            exit(1)
        }
        RunLoop.current.run(until: Date().addingTimeInterval(0.1))
    }
}
guard renamex_np(staged, installed, UInt32(RENAME_SWAP)) == 0 else {
    perror("renamex_np")
    exit(1)
}
