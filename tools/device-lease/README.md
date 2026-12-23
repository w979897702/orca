# device-lease

Orca、device-manager、botmux 和命令行在本机共用一个设备池。**同一平台的同一台设备只能有一份活跃租约。** 调用方负责启动模拟器，空闲自动关机需单独启用。

## 安装和首次使用

在 macOS 上使用 `/usr/bin/python3` 3.9.6 和标准库。首次安装时执行下列命令，已有软链时可直接运行最后两行。

```sh
cd /Users/guihuajiu/Desktop/my-code/orca/tools/device-lease
chmod +x device-lease
mkdir -p "$HOME/.local/bin"
ln -s "$PWD/device-lease" "$HOME/.local/bin/device-lease"
~/.local/bin/device-lease pool get --json
env -i HOME="$HOME" PATH="/usr/bin:/bin:/usr/sbin:/sbin" ~/.local/bin/device-lease status --include-candidates --json
```

入口通过 `os.path.realpath(__file__)` 找到同目录的包。从 `ANDROID_HOME`、`ANDROID_SDK_ROOT` 到 `~/Library/Android/sdk` 依次查找 `platform-tools/adb` 和 `emulator/emulator`，最后查 PATH。iOS 固定使用 `/usr/bin/xcrun`。

默认状态目录为 `~/.local/share/device-lease/`，可用 `DEVICE_LEASE_HOME` 覆盖。首次读取缺失的 `pool.json` 时，工具从 `~/Library/Application Support/orca/work-board/local-config.json` 导入设备，可用 `DEVICE_LEASE_ORCA_CONFIG` 指向其他源文件。源文件缺失时创建空池，两个排除列表仍保留 `test-me`。

## 设备池

`blackSharkDevices` 对应 `android.physical`。从 `simulatorPool.android` 和 `simulatorPool.ios` 剔除 `test-me` 后，分别写入 `android.emulators` 和 `ios.simulators`。工具不会改写 Orca 配置，`simulatorColors` 和 `favoriteDevices` 仍由 Orca 管理。

```json
{
  "schemaVersion": 1,
  "android": {
    "physical": { "黑鲨一": "11d820e", "黑鲨二": "910c57e", "黑鲨三": "dfe4e5b1" },
    "emulators": ["test1", "test2", "test3"],
    "excludedEmulators": ["test-me"]
  },
  "ios": {
    "simulators": ["ios-test1", "ios-test2", "ios-test3"],
    "excludedSimulators": ["test-me"]
  }
}
```

```text
device-lease pool get
device-lease pool set --file <path|->
device-lease pool set-physical --name <alias> --serial <serial>
device-lease pool remove-physical (--name <alias> | --serial <serial>)
device-lease pool set-emulators --platform android|ios [--devices a,b,c]
device-lease pool sync-from-orca [--orca-config <path>]
```

`set` 接受完整配置，`-` 表示从标准输入读取。工具校验后在同目录写临时文件，再用 `os.replace` 原子替换。自动池不能包含排除项。`set-emulators` 省略 `--devices` 或传空串会清空该平台的模拟器池。`sync-from-orca` 用 Orca 配置重新生成设备池。成功返回 `{"ok":true,"pool":{...},"path":"...","migrated":true}`，`migrated` 表示本次是否从 Orca 导入。

## 如何选机

| 平台及 kind        | device 展示名           | selector 稳定标识 | runtimeSerial                         |
| ------------------ | ----------------------- | ----------------- | ------------------------------------- |
| android / usb      | 别名，未登记时用 serial | USB serial        | 同 serial                             |
| android / emulator | AVD 名                  | AVD 名            | 运行时如 emulator-5554，关机时为 null |
| ios / simulator    | 模拟器名称              | UDID              | 同 UDID                               |

`--selector` 和 `--prefer-selector` 可传表中任一标识。工具用 `adb -s <serial> emu avd name` 查询运行中的 AVD 名称，开关机不会改变锁的主键。遇到离线实例、查询失败或同名重复，工具把原因写入 `warnings` 并继续扫描。

**已安装的模拟器即使关机也可领取。** 如果设备池列了 `test3`，但本机没有这个 AVD，工具会在 `warnings` 中提示缺失，跳过该设备。安装后再次查询即可发现。

- 默认先复用同一 `(platform, owner, workId)` 下符合 kind 和指定 selector 的活跃租约，续期并返回原 leaseId。`--no-reuse` 可跳过复用。
- 自动选机遵循池内顺序，Android 的 `any` 优先选在线 USB 真机。`--prefer-selector` 优先选在线且空闲的池内设备，选不到就回到默认顺序。
- `--selector` 只领取指定设备，可以指定池外设备。排除项还须加 `--allow-excluded`。

## 领取、续租和释放

建议把会话 ID 传给 `--owner`，保存返回的 `leaseId` 供后续操作。省略 owner 时每次领取使用独立标识。默认 source 为 `cli`，另可选 `orca-work`、`orca-session`、`botmux` 或 `device-manager`。

```sh
device-lease acquire --platform android --owner session-1 --prefer-selector 黑鲨一 --json
device-lease acquire --platform ios --selector ios-test1 --source orca-work --work-id WORK-188 --owner session-2
device-lease list --work-id WORK-188
device-lease renew --platform ios --selector ios-test1 --owner session-2
device-lease release --work-id WORK-188
device-lease release --owner session-1
```

```text
device-lease acquire --platform android|ios [--kind any|usb|emulator|simulator] [--selector <id>] [--prefer-selector <id>] [--allow-excluded] [--source <src>] [--owner <owner>] [--pid <int>] [--work-id <id>] [--workspace-id <id>] [--label <text>] [--ttl <sec>] [--no-reuse]
device-lease renew (--lease-id <id> | --platform <p> --selector <s>) [--owner <owner>] [--ttl <sec>] [--pid <int>] [--label <text>]
device-lease release (--lease-id <id> | --platform <p> --selector <s> | --work-id <w> | --workspace-id <ws> | --owner <o>) [--platform <p>] [--force]
device-lease reclaim [--platform android|ios] [--selector <s>] [--force]
device-lease status|list [--platform android|ios] [--work-id <w>] [--workspace-id <ws>] [--owner <o>] [--source <s>] [--include-candidates]
```

按租约 ID 或 selector 续租和释放时，若传入 owner 则必须匹配。释放可用 `--force` 跳过这项检查。目标已不存在时释放成功，`released` 为空数组。`reclaim` 默认只清理过期或持有人进程已退出的租约。**不加筛选条件的 `reclaim --force` 会释放全部活跃租约。**

## 模拟器空闲自动关机

```sh
device-lease idle sweep --dry-run --json
device-lease idle status --json
device-lease idle install --interval-seconds 120 --pool-idle-minutes 30 --manual-idle-minutes 60
device-lease idle uninstall
```

先用 `--dry-run` 预览每台模拟器的分组、活跃原因和空闲秒数。预览不推进计时，也不清理租约。**去掉 `--dry-run` 会执行一次实际巡检**，可传入与 `install` 相同的两个空闲阈值。真机始终排除。

首次发现运行中的模拟器时开始计时。测试池默认连续空闲 30 分钟后关机，池外和排除项（含两端的 `test-me`）默认 60 分钟。活跃租约、前台应用、调试或测试进程都会重置计时。Android 还会核对设备上的最后触控时间，同一次触控只重置一次计时。关机前再次核对，关键探测失败则跳过。离线 AVD 只向对应的 QEMU 进程发送 SIGTERM，等待保存快照。

`install` 将入口脚本和 Python 模块复制到 `~/.local/share/device-lease/runtime/`，让后台任务无需读取桌面上的仓库。**源码更新后需重新执行 `device-lease idle install` 刷新副本。** 如果设置了 `DEVICE_LEASE_HOME`，请将状态目录放在后台任务可访问的位置。

安装后，当前用户的 `local.device-lease.idle-shutdown` 立即巡检一次，之后默认每 120 秒巡检。`status` 显示计时记录、任务状态和上次退出码 `launchAgent.lastExitCode`。没有退出记录时该值为 `null`，非零时可查看状态目录下的 `idle-shutdown.log`。`uninstall` 卸载任务并删除 plist 和 `runtime/`，保留 `idle-state.json` 和日志。

## 存储与回收

`leases.db` 使用 SQLite WAL，`busy_timeout=5000` 毫秒。除只读预览外，每次访问租约表都在同一个 `BEGIN IMMEDIATE` 事务内先清理再读写，包括查询租约状态。时间为 UTC 毫秒。到达 `expires_at` 即过期，清理原因是 `expired`。对正数 PID 执行 `os.kill(pid, 0)`，仅 `ESRCH` 判为 `dead_pid`，`EPERM` 视为进程存活。

`orca-work` 默认不绑定 PID，租期 10800 秒，Work 结单、归档或删除时由调用方释放。其他来源默认 1800 秒。领取和续租均可用 `--ttl` 覆盖，允许 30 到 86400 秒，含两端。

```sql
CREATE TABLE leases (
    lease_id TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL,
    device TEXT NOT NULL,
    selector TEXT NOT NULL,
    kind TEXT NOT NULL,
    runtime_serial TEXT,
    source TEXT NOT NULL,
    owner TEXT NOT NULL,
    owner_pid INTEGER,
    work_id TEXT,
    workspace_id TEXT,
    label TEXT,
    created_at INTEGER NOT NULL,
    renewed_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (platform, selector)
);
```

## JSON 与退出码

所有命令都向标准输出写一个 JSON 对象，可附加 `--json`。成功退出码为 0，`ok` 为 true。租约 ID 为 UUID v4。租约对象示例如下。

```json
{
  "leaseId": "3c14ac6a-2a7a-4a08-a701-b0d634de647b",
  "platform": "android",
  "device": "黑鲨一",
  "selector": "11d820e",
  "kind": "usb",
  "runtimeSerial": "11d820e",
  "source": "orca-work",
  "owner": "session-xxx",
  "ownerPid": null,
  "workId": "WORK-188",
  "workspaceId": "ws-xxx",
  "label": "WORK-188",
  "createdAt": 1797845000000,
  "renewedAt": 1797845000000,
  "expiresAt": 1797855800000
}
```

| 命令          | 除 ok 外的返回字段                                                    |
| ------------- | --------------------------------------------------------------------- |
| acquire       | reused 布尔值、lease、pruned、warnings                                |
| renew         | lease、pruned                                                         |
| release       | released、pruned                                                      |
| reclaim       | reclaimed                                                             |
| status / list | leases、pruned、warnings，加 `--include-candidates` 时还有 candidates |

`pruned` 和 `reclaimed` 中的租约附带 `reason`，强制回收记为 `forced`。`candidates` 按 android 和 ios 分组，每项含 `platform, device, selector, kind, runtimeSerial, state, inPool, leasedBy`。排除项不出现在候选列表里。池外设备的 `inPool` 为 false，`leasedBy` 是持有人标识，空闲时为 null。

失败时输出 `{"ok":false,"error":{"code":"DEVICE_BUSY","message":"...","details":{}}}`。

| 退出码 | code                | 含义                                          |
| ------ | ------------------- | --------------------------------------------- |
| 1      | INTERNAL_ERROR      | 内部错误                                      |
| 2      | INVALID_ARGUMENT    | 参数或配置错误，或指定了未获准使用的排除项    |
| 3      | NO_AVAILABLE_DEVICE | 无空闲候选，details 中附 leases 和 candidates |
| 4      | DEVICE_BUSY         | 指定设备已占用                                |
| 5      | DEVICE_NOT_FOUND    | 指定设备不可用或不存在                        |
| 6      | LEASE_NOT_FOUND     | 续租目标不存在                                |
| 7      | PERMISSION_DENIED   | owner 不匹配                                  |

## 测试

在源码目录执行 `/usr/bin/python3 -m unittest`。测试用临时 `DEVICE_LEASE_HOME` 和模拟设备数据。手动试验强释或并发时也要先将 `DEVICE_LEASE_HOME` 指向独立临时目录。
