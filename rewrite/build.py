#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""把 rewrite/p1..p7 拼成 client.js（唯一产物）。

用法：
    python rewrite/build.py            # 写入 ../client.js
    python rewrite/build.py --check    # 只校验 client.js 是否与分片一致，不一致退出码 1

分片顺序固定，改名/插片都要改 ORDER。
"""
import io
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ORDER = [
    "p1-head.js",      # 头、常量、状态、配置、i18n、主题
    "p2-style.js",     # CSS 与样式表装卸
    "p3-core.js",      # 时间/摘要/会话键、记忆、扫描、滚动宿主
    "p4-render.js",    # 展开判定、渲染、图钉、日期分隔
    "p5-ui.js",        # 分叉徽标、搜索、入口按钮、预览、点击/键盘、滚动
    "p5b-chrome.js",   # 收尾相（新轮淡入、入口、搜索框显隐）
    "p6-life.js",      # 调度、观察者、生命周期、诊断、全局
    "p7-guard.js",     # 内核兜底 + 模块导出
]


def build():
    parts = []
    for name in ORDER:
        path = os.path.join(HERE, name)
        with io.open(path, encoding="utf-8") as fh:
            parts.append(fh.read().rstrip("\n"))
    return "\n".join(parts) + "\n"


def main(argv):
    out = os.path.join(os.path.dirname(HERE), "client.js")
    text = build()
    if "--check" in argv:
        if not os.path.exists(out):
            print("MISSING client.js")
            return 1
        with io.open(out, encoding="utf-8") as fh:
            current = fh.read()
        if current != text:
            print("STALE: client.js 与 rewrite/ 分片不一致，请跑 python rewrite/build.py")
            return 1
        print("OK: client.js 与分片一致（%d 行 / %d 字节）" % (text.count("\n"), len(text.encode("utf-8"))))
        return 0
    with io.open(out, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    print("WROTE client.js（%d 行 / %d 字节）" % (text.count("\n"), len(text.encode("utf-8"))))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
