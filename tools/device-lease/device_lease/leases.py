"""选机、复用及按调用方条件查找租约。"""

from .discovery import discover, excluded, resolve
from .models import LeaseError, PLATFORMS, invalid
from .pool import configure, home
from .store import transaction


def candidates(devices, leases):
    owners = {(r["platform"], r["selector"]): r["owner"] for r in leases}
    return {
        platform: [c.as_json(owners.get((platform, c.selector))) for c in items if not c.excluded]
        for platform, items in devices.items()
    }


def acquire(args, store, pool, devices, warnings):
    platform = args.platform
    active = {r["selector"]: r for r in store.active if r["platform"] == platform}
    current = {c.selector: c for c in devices[platform]}
    selector = resolve(args.selector, platform, devices, pool, store.active) if args.selector else None
    target = current.get(selector)
    if selector and not args.allow_excluded:
        if (target and target.excluded) or excluded(pool, platform, args.selector):
            invalid(f"设备 {args.selector} 已排除，需显式指定 --allow-excluded")

    def matches(kind):
        return args.kind in ("any", kind)

    if not args.no_reuse:
        for key, lease in active.items():
            if (lease["owner"] == args.owner and lease["workId"] == args.work_id
                    and matches(lease["kind"]) and (selector is None or selector == key)):
                renewed = store.renew(lease, args, current.get(key))
                return {"reused": True, "lease": renewed, "warnings": warnings}

    if selector:
        if not target or not matches(target.kind) or not target.available:
            raise LeaseError("DEVICE_NOT_FOUND", f"设备 {platform}/{args.selector} 不可用",
                             warnings=warnings)
        if selector in active:
            lease = active[selector]
            raise LeaseError("DEVICE_BUSY", f"设备 {platform}/{selector} 由 {lease['owner']} 持有",
                             lease=lease, warnings=warnings)
    else:
        free = [c for c in devices[platform] if c.in_pool and not c.excluded and c.available
                and c.selector not in active and matches(c.kind)]
        if not free:
            raise LeaseError("NO_AVAILABLE_DEVICE", f"{platform} 池中没有可用设备",
                             leases=list(active.values()),
                             candidates=candidates(devices, store.active)[platform],
                             warnings=warnings)
        target = free[0]
        if args.prefer_selector:
            preferred = resolve(args.prefer_selector, platform, devices, pool, store.active)
            target = next((c for c in free if c.selector == preferred and c.online), target)
    return {"reused": False, "lease": store.create(target, args), "warnings": warnings}


def filter_leases(args, store, pool, devices):
    filters = {
        "platform": args.platform, "leaseId": getattr(args, "lease_id", None),
        "workId": getattr(args, "work_id", None), "workspaceId": getattr(args, "workspace_id", None),
        "source": getattr(args, "source", None),
    }
    by_owner = args.command == "release" and not args.lease_id and not args.selector
    if args.command in ("status", "list") or by_owner:
        filters["owner"] = args.owner
    selectors = {}
    if getattr(args, "selector", None):
        for platform in ([args.platform] if args.platform else PLATFORMS):
            selectors[platform] = resolve(args.selector, platform, devices, pool,
                                          store.active + store.pruned)

    def matches(row):
        if selectors and selectors.get(row["platform"]) != row["selector"]:
            return False
        return all(v is None or row[k] == v for k, v in filters.items())

    return matches


def execute(args):
    pool = None
    devices, warnings = {}, []
    if (args.command == "acquire" or getattr(args, "selector", None)
            or getattr(args, "include_candidates", False)):
        pool = configure()["pool"]
        devices, warnings = discover(pool, args.platform)
    with transaction(home()) as store:
        result = {"pruned": store.pruned}
        if args.command == "acquire":
            result.update(acquire(args, store, pool, devices, warnings))
            return result

        matches = filter_leases(args, store, pool, devices)
        active = [r for r in store.active if matches(r)]
        if args.command in ("status", "list"):
            result.update(leases=active, warnings=warnings)
            if args.include_candidates:
                result["candidates"] = candidates(devices, store.active)
        elif args.command == "reclaim":
            reclaimed = [r for r in store.pruned if matches(r)]
            if args.force:
                for r in active:
                    store.remove(r)
                    reclaimed.append(dict(r, reason="forced"))
            return {"reclaimed": reclaimed}
        else:
            if (not getattr(args, "force", False) and args.owner
                    and any(r["owner"] != args.owner for r in active)):
                raise LeaseError("PERMISSION_DENIED", "owner 与租约持有人不匹配")
            if args.command == "renew":
                if not active:
                    raise LeaseError("LEASE_NOT_FOUND", "租约不存在或已过期")
                lease = active[0]
                current = next((c for c in devices.get(lease["platform"], [])
                                if c.selector == lease["selector"]), None)
                result["lease"] = store.renew(lease, args, current)
            elif args.command == "release":
                for r in active:
                    store.remove(r)
                result["released"] = active
        return result
