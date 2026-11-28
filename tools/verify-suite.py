#!/usr/bin/env python3
"""跑 verify/scenarios 下全部场景，汇总成一份可被 CodeGate 绑定的运行报告。

适用范围：本仓库（dsh-session-accordion）的本地回归。
前置条件：`~/.dsh/tools/verify-page.py` 在位；`verify/harness.html` 与 `verify/scenarios/*.json` 未被改动。
后置条件：`--out` 目录下每个场景一个子目录（各自 report.json），外加汇总 report.json 与 checks-index.json。
不变量：汇总 `ok` 仅当每个场景 ok、无失败检查项、无 pageErrors；子报告 mtime 早于本次开跑时刻 2 秒以上视为缺报告（宽限 2 秒，吸收时间戳粒度）。
失效模式与检测：某场景崩溃（无新报告）→ 汇总里该 `suite-<stem>` 为 false、`failed` 列出 stem，退出码 1。
"""

import argparse
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOOL = os.path.join(os.path.expanduser("~"), ".dsh", "tools", "verify-page.py")


def sha256_file(path):
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def refuse_out(out, root):
    """输出目录落在仓库内才合法；等于仓库根、其父目录或任一祖先都拒绝。"""
    def norm(p):
        return os.path.normcase(os.path.realpath(os.path.abspath(p)))

    out_key, root_key = norm(out), norm(root)
    if out_key == root_key:
        return True
    try:
        return os.path.commonpath([root_key, out_key]) == out_key
    except ValueError:
        return True


def self_check(root):
    """守卫自测：祖先、盘根、大小写变体必须拒绝，仓库内的输出目录必须放行。"""
    root = os.path.abspath(root)
    drive = os.path.splitdrive(root)[0] + os.sep
    cases = [
        (os.path.join(root, "reports", "suite"), False),
        (os.path.join(root, "reports", "suite", "..", ".."), True),
        (root, True),
        (os.path.join(root, ".."), True),
        (os.path.join(root, "..", ".."), True),
        (drive, True),
        (root.swapcase(), True),
    ]
    bad = 0
    for path, expect in cases:
        got = refuse_out(path, root)
        ok = got == expect
        bad += 0 if ok else 1
        print("%-4s refuse=%-5s expect=%-5s %s" % ("ok" if ok else "FAIL", got, expect, path))
    return 0 if bad == 0 else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=HERE, help="仓库根，默认本脚本上一级")
    ap.add_argument("--out", default="reports/suite", help="输出目录（相对仓库根）")
    ap.add_argument("--page", default="verify/harness.html")
    ap.add_argument("--timeout", type=int, default=300)
    ap.add_argument("--self-check", action="store_true", help="只跑输出目录守卫自测")
    ap.add_argument("--keep", action="store_true", help="保留输出目录里已有的其它场景报告")
    args = ap.parse_args()

    root = os.path.abspath(args.root)
    if args.self_check:
        return self_check(root)
    out = args.out if os.path.isabs(args.out) else os.path.join(root, args.out)
    scenarios = sorted(glob.glob(os.path.join(root, "verify", "scenarios", "*.json")))
    if not scenarios:
        print("no scenarios under verify/scenarios", file=sys.stderr)
        return 2
    if refuse_out(out, root):
        print("refuse to use %s as output: it would delete repository content" % os.path.abspath(out), file=sys.stderr)
        return 2
    if os.path.isdir(out) and not args.keep:
        shutil.rmtree(out)
    os.makedirs(out, exist_ok=True)

    checks, failed, index = [], [], {}
    for path in scenarios:
        stem = os.path.splitext(os.path.basename(path))[0]
        sub = os.path.join(out, stem)
        started = time.time()
        subprocess.run([sys.executable, TOOL, "--root", root, "--page", args.page,
                        "--scenario", path, "--out", sub], cwd=root, timeout=args.timeout,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        report = os.path.join(sub, "report.json")
        if not os.path.exists(report) or os.path.getmtime(report) < started - 2:
            checks.append({"name": "suite-" + stem, "ok": False, "detail": {"reason": "no report"}})
            failed.append(stem)
            continue
        with open(report, encoding="utf-8-sig") as fh:
            data = json.load(fh)
        items = data.get("checks") or []
        bad = [c.get("name") for c in items if not c.get("ok")]
        ok = data.get("ok") is True and not bad and not data.get("pageErrors")
        index[stem] = [c.get("name") for c in items]
        checks.append({"name": "suite-" + stem, "ok": bool(ok),
                       "detail": {"checks": len(items), "failed": bad, "reportSha256": sha256_file(report)}})
        if not ok:
            failed.append(stem)
        print("%-22s %2d %s" % (stem, len(items), "ok" if ok else "FAIL " + ",".join(bad)))

    summary = {
        "ok": not failed,
        "scenarioCount": len(scenarios),
        "totalChecks": sum(c["detail"].get("checks", 0) for c in checks),
        "failed": failed,
        "command": "python tools/verify-suite.py --root . --out " + args.out,
        "checks": checks,
    }
    with open(os.path.join(out, "report.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    with open(os.path.join(out, "checks-index.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(index, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    print("SUITE ok=%s scenarios=%d checks=%d failed=%s"
          % (summary["ok"], summary["scenarioCount"], summary["totalChecks"], failed or "[]"))
    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
