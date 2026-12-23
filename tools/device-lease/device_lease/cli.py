"""device-lease v1 命令行和 JSON 输出。"""

import argparse
import json
import sqlite3
import uuid

from .leases import execute
from .models import EXIT_CODES, PLATFORMS, SOURCES, LeaseError, invalid
from .pool import configure


class Parser(argparse.ArgumentParser):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, allow_abbrev=False, **kwargs)
        self.add_argument("--json", action="store_true", help="兼容参数，默认输出 JSON")

    def error(self, message):
        invalid(message)

    def print_help(self, file=None):
        print(json.dumps({"ok": True, "help": self.format_help()}, ensure_ascii=False), file=file)


def nonempty(value):
    if not value.strip():
        raise argparse.ArgumentTypeError("参数不能为空")
    return value


def positive(value):
    number = int(value)
    if not 1 <= number <= 2147483647:
        raise argparse.ArgumentTypeError("需指定正的 32 位整数")
    return number


def platform(parser, required=False):
    parser.add_argument("--platform", choices=PLATFORMS, required=required)


def lifetime(parser):
    parser.add_argument("--ttl", type=int)
    parser.add_argument("--pid", type=int)
    parser.add_argument("--label")


def parser():
    root = Parser(prog="device-lease", description="管理本机共享设备租约")
    commands = root.add_subparsers(dest="command", required=True)
    acquire = commands.add_parser("acquire")
    platform(acquire, required=True)
    acquire.add_argument("--kind", choices=("any", "usb", "emulator", "simulator"), default="any")
    acquire.add_argument("--selector", type=nonempty)
    acquire.add_argument("--prefer-selector", type=nonempty)
    acquire.add_argument("--allow-excluded", action="store_true")
    acquire.add_argument("--no-reuse", action="store_true")
    lifetime(acquire)
    status = commands.add_parser("status", aliases=["list"])
    platform(status)
    status.add_argument("--include-candidates", action="store_true")
    for command in (acquire, status):
        command.add_argument("--source", choices=SOURCES)
        command.add_argument("--owner", type=nonempty)
        command.add_argument("--work-id", type=nonempty)
        command.add_argument("--workspace-id", type=nonempty)

    renew = commands.add_parser("renew")
    lifetime(renew)
    release = commands.add_parser("release")
    for command in (renew, release):
        platform(command)
        command.add_argument("--owner", type=nonempty)
        target = command.add_mutually_exclusive_group(required=command is renew)
        target.add_argument("--lease-id", type=nonempty)
        target.add_argument("--selector", type=nonempty)
        if command is release:
            target.add_argument("--work-id", type=nonempty)
            target.add_argument("--workspace-id", type=nonempty)
    release.add_argument("--force", action="store_true")
    reclaim = commands.add_parser("reclaim")
    platform(reclaim)
    reclaim.add_argument("--selector", type=nonempty)
    reclaim.add_argument("--force", action="store_true")

    actions = commands.add_parser("pool").add_subparsers(dest="action", required=True)
    actions.add_parser("get")
    actions.add_parser("set").add_argument("--file", type=nonempty, required=True)
    physical = actions.add_parser("set-physical")
    physical.add_argument("--name", required=True, type=nonempty)
    physical.add_argument("--serial", required=True, type=nonempty)
    remove = actions.add_parser("remove-physical").add_mutually_exclusive_group(required=True)
    remove.add_argument("--name", type=nonempty)
    remove.add_argument("--serial", type=nonempty)
    emulators = actions.add_parser("set-emulators")
    platform(emulators, required=True)
    emulators.add_argument("--devices", default="")
    actions.add_parser("sync-from-orca").add_argument("--orca-config", type=nonempty)

    idle = commands.add_parser("idle").add_subparsers(dest="action", required=True)
    sweep = idle.add_parser("sweep")
    sweep.add_argument("--dry-run", action="store_true")
    idle.add_parser("status")
    install = idle.add_parser("install")
    install.add_argument("--interval-seconds", type=positive, default=120)
    for command in (sweep, install):
        command.add_argument("--pool-idle-minutes", type=positive, default=30)
        command.add_argument("--manual-idle-minutes", type=positive, default=60)
    idle.add_parser("uninstall")
    return root


def validate(args):
    if args.command in ("renew", "acquire"):
        if args.ttl is not None and not 30 <= args.ttl <= 86400:
            invalid("--ttl 应在 30 到 86400 秒之间")
        if args.pid is not None and not 0 <= args.pid <= 2147483647:
            invalid("--pid 应为非负 32 位整数")
    if args.command == "acquire":
        if args.kind != "any" and (args.platform == "ios") != (args.kind == "simulator"):
            invalid("--kind 与 --platform 不匹配")
        args.source = args.source or "cli"
        args.owner = args.owner or f"cli-{uuid.uuid4()}"
    if args.command in ("renew", "release") and args.selector and not args.platform:
        invalid("使用 --selector 时还需指定 --platform")
    if args.command == "renew" and args.lease_id and args.platform:
        invalid("--lease-id 和 --platform 不能同时用于续租")
    if args.command == "release":
        if not any((args.lease_id, args.selector, args.work_id, args.workspace_id, args.owner)):
            invalid("必须指定释放目标")
        if args.owner and (args.work_id or args.workspace_id):
            invalid("--owner 不能与 --work-id 或 --workspace-id 同时用于释放")


def main(argv=None):
    try:
        args = parser().parse_args(argv)
        validate(args)
        if args.command == "idle":
            from .idle import run
            result = run(args)
        else:
            result = configure(args) if args.command == "pool" else execute(args)
        print(json.dumps(dict(ok=True, **result), ensure_ascii=False))
        return 0
    except LeaseError as exc:
        code, message, details = exc.code, str(exc), exc.details
    except (OSError, sqlite3.Error, ValueError, OverflowError) as exc:
        code, message, details = "INTERNAL_ERROR", str(exc), {}
    error = {"code": code, "message": message, "details": details}
    print(json.dumps({"ok": False, "error": error}, ensure_ascii=False))
    return EXIT_CODES[code]
