# CodeGate（本仓库接线）

适用范围：`E:\DSH.Jack.01\dsh-session-accordion` 的代码改动。判定层不在本仓库实现，由**独立只读 agent** 产出。

## 流程

```powershell
node "$env:USERPROFILE\.dsh\tools\code-review-facts.js" --dir . --packet   # 事实层（提交前跑，diff 才是本次改动）
node "$env:USERPROFILE\.dsh\tools\codegate-requirements.js" --dir . --write # 需求账本
# 独立只读审核者（新 agent，只读，只喂 .review/packet.md）产出 .review/verdict.json
git commit -F msg.txt   # pre-commit 校验 verdict 钉在当前 factsSha256；commit-msg 要求 CodeGate-Pass: <factsSha256>
```

## 闸门强制什么

`.git/hooks/pre-commit` → `tools/codegate-check.mjs`：暂存区有代码改动时必须满足

1. `.review/verdict.json` 的 `verdict === "pass"`；
2. `verdict.factsSha256` 等于**当前**事实摘要（防止拿旧判定过关）；
3. `blocking` 为空；
4. 九条准则（quality/goal/completeness/performance/compatibility/version_conflict/language_efficiency/simplicity/evidence）逐条 `pass`；
5. `.review/requirements.json` 每个 id 都在 `goal_coverage` 里 `met=true` 且 `how` 带文件/命令证据；
6. `verdict.requirementsSha256` 等于 `requirements.sha256`。

`.git/hooks/commit-msg`：提交说明必须含 `CodeGate-Pass: <facts.sha256 全文>`。

## 越过闸门（留痕）

```powershell
$env:CODEGATE_ALLOW_UNREVIEWED='1'; git commit ...
```

写入 `.review/overrides.log`，一行一次。

## 失效模式与检测

| 失效模式 | 检测方式 |
| --- | --- |
| 读不到暂存区（git diff 失败） | `codegate-check.mjs` 返回 `FAIL 读不到暂存区`，exit 1（不静默 SKIP） |
| facts 采集失败或崩溃 | 先删旧 `facts.sha256/facts.json`，子进程非 0 退出即 `FAIL 事实层跑不起来` |
| 用旧判定过关 | `verdict.factsSha256` 与当前摘要比对，不一致即 FAIL |
| 越权放行 | 只有 `CODEGATE_ALLOW_UNREVIEWED=1` 生效，写 `.review/overrides.log` |

## 不保证

- 判定质量：pass 只代表某个只读 agent 按九条准则判过，不代表没有缺陷（本轮曾两次判 fail）。
- `evidenceIn` 只做子串匹配，`how` 写「见 .json」也能过，证据把关偏弱。
- 事实层覆盖面：通用采集器不替代 `verify/harness.html` 的行为用例。
- `.review/` 已被 `.gitignore` 忽略，判定摘要不随仓库存档，跨机复核需重跑。

## 运行证据绑定（behavior / invariant 条目）

账本条目分三类：`static`（可省略 `kind`）、`behavior`、`invariant`。后两类必须写 `runtime`，闸门会实际读取报告：

```json
{
  "id": "REQ-22",
  "kind": "behavior",
  "statement": "…",
  "acceptance": ["…"],
  "evidence": ["rewrite/p3-core.js 的 adoptScroller", "reports/b8-2/report.json"],
  "runtime": {
    "report": "reports/b8-2/report.json",
    "checks": ["intent-rebind-css-only"],
    "command": "python %USERPROFILE%\\.dsh\\tools\\verify-page.py --root . --page verify/harness.html --scenario verify/scenarios/b8.json --out reports/b8-2"
  }
}
```

硬性约束：

1. `runtime.report` 必须是仓库相对路径，且**逐字**作为独立条目出现在同一 `evidence` 数组里——写成「运行报告：`路径`」会被闸门判 FAIL（`must also be listed in evidence`）。
2. `runtime.checks` 里的名字必须出现在报告的 `checks` 集合里且 `ok===true`；报告顶层必须是 `ok:true`。
3. `verdict.verification[]` 每条对应一个带 runtime 的需求，字段为 `requirementId` / `command` / `exitCode` / `report` / `checks` / `reportSha256`（`requirementId` 必填，写成 `id` 会被判 `has no requirementId`）；`reportSha256` 是报告文件的 sha256，报告被覆盖后必须重写 verdict。
4. `verdict.goal_coverage[]` 必须覆盖账本里**每个** id；有 runtime 的条目另需 `verification[]`，缺一条闸门 FAIL。
5. 静态条目的 `goal_coverage[].how` 也必须引用账本里的某条 evidence（工具只做子串比对），写成「无运行报告」会被判 `cites no ledger evidence`。

当前绑定（2026-11-28）：

| 需求 | 类别 | 报告 | 报告 sha256（前 16 位） |
| --- | --- | --- | --- |
| REQ-1/2/3/4/6/7/8/10/11/12/13/14 | behavior / invariant | `reports/pin-fresh-b8-3/report.json` | `63bdcb3af1e88db3` |
| REQ-16/17/18/19/20/21 | behavior / invariant | `reports/batch2-b8-3/report.json` | `a2ec60221355fdc0` |
| REQ-22 | behavior | `reports/b8-2/report.json` | `a4ad38d58552ef6a` |

仍未绑定运行报告的条目：只剩 REQ-5（闸门接线，静态项）。REQ-9 绑 `reports/hover-b6-1/report.json`，REQ-15 绑汇总 `reports/suite-b6-1/report.json`，REQ-23 绑其 `perf-scroll-stream` 子报告，三条都由 `--check` 逐条验。

## 全量套件运行

`python tools/verify-suite.py --root . --out reports/suite-b6-1` 逐个跑 `verify/scenarios/*.json`，写汇总 `report.json`（每个场景一个 `suite-<stem>` 检查项）与 `checks-index.json`；任一场景无报告、`ok` 非真、检查项失败或 `pageErrors` 非空即失败并退出 1。REQ-15 绑定该汇总，REQ-23 绑定其 `perf-scroll-stream` 子报告。退出码：0 全绿、1 有失败、2 无场景或拒绝输出目录（输出目录 `normcase(realpath(abspath()))` 后等于仓库根、或 `commonpath([root, out]) == out` 即为根或其祖先，一律拒绝；`--self-check` 跑七条守卫用例：仓库内放行、`reports/../..`、仓库根、父目录、祖父目录、盘根、大小写变体全部拒绝）。`--keep` 不增量执行，且报告 mtime 早于本次开跑时刻 2 秒以上同样判失败（宽限 2 秒，吸收文件系统时间戳粒度），避免读到上一轮陈旧绿。

### 抖动归因（2026-11-28）

- `phase3 idle-skip`：原检查从固定 700 ms 起点开始数 passes，种子后尚未落地的那一趟会落进窗口，约每 4 次误红一次。改为先等状态静止（连续两次间隔 400 ms 的采样 passes 不变且折叠到位），再从静止点起测 3 200 ms，窗口内 delta 必须为 0；detail 记录 `passesAtRest` / `passesAfter`。
- `scroll-jank scroll-stability`：长帧期间整表重渲染后，检查持有的行引用已脱离文档，鼠标事件打在游离节点上，预览不会出现。改为每轮重新取 `[data-ac-line="1"]`，只有节点身份变化时才重新 hover（持续重发会不断重起 hover 意图计时），预算 3 000 ms。
- `scroll-jank worstFrameMs`：种子 150 轮的首次全表扫描（冷启动一趟）被计进了滚动帧窗口。场景改为 seed 之后先显式跑一次 `apply(true)` 预热，再调用 `__metrics.start()` 重置帧窗口。

修正后各 10 次重复：`phase3` 10/10 绿（delta 0），`scroll-jank` 10/10 绿（worstFrameMs 稳定 16.8 ms，p95 16.7 ms）。这三条都是检查装置的时间假设问题，不改插件代码（`client.js` 相对 `adb400d` 无改动）。
