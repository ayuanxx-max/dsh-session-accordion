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
