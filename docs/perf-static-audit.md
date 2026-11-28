# 性能静态性复核：守护进程与实时实现

适用范围：`dsh-session-accordion` 的交付物（Client 半 `client.js`、Host 半 `index.js`）以及随包文档。复核对象是一切可能持续占用主线程的机制——周期性定时器、动画帧循环、空闲回调、常驻观察器、订阅与被动监听。

## 判据（静态性不变量）

| 编号 | 不变量 | 检出方式 |
| --- | --- | --- |
| S1 | 交付物中不存在 `setInterval` / `requestAnimationFrame` / `requestIdleCallback` / `setImmediate` | `no-daemons` 检查项对源码文本计数，四者必须全为 0 |
| S2 | `MutationObserver` 恰 2 个（流内观察器、body 侧栏观察器），均在 `stop()` 里 `disconnect` | 同上计数 + `mem-sweep`、`guard-teardown` 检查项 |
| S3 | `setTimeout` 站点恰 3 处，全部一次性且由用户事件触发，不是自调度链 | 同上计数（3），站点清单见下表 |
| S4 | 常驻动画恰 1 处，时长 0.16 s 且一次性，`prefers-reduced-motion` 下关闭 | 同上计数 `@keyframes`（1） |
| S5 | Host 半不注册任何服务、定时器、观察器 | 同上对 `index.js` 计数（全 0） |
| S6 | 交付物不引用 `ref/` 下的历史副本 | 计数 `ref/client-`（0） |
| S7 | 静止状态下渲染趟不再增长 | `idle-skip`（静止点起 3 200 ms 内 `delta === 0`）、`idle-no-work` |

S1–S6 是绊线：源码计数能挡住「新加机制」，但挡不住「在既有站点里改成轮询」（间接调用、字符串取方法等都能保持计数不变）。无自调度的语义由 S7 的 `idle-skip`（静止 3 200 ms 内 `delta === 0`）与 `idle-no-work`（静置期间无诊断写入）兜底，两层一起才算复核完成。

S1–S6 由 `verify/scenarios/basic.json` 的 `no-daemons` 检查项在一次运行内验证（放在无帧预算的 basic 场景：该检查要 `fetch` 整个 `client.js`，会扰动相邻的帧指标）；S7 由 `phase3`、`pin-fresh` 两个场景的运行时检查项验证。

## 清单（按触发方式）

| 机制 | 站点 | 触发 | 生命周期 | 结论 |
| --- | --- | --- | --- | --- |
| 合并调度 `schedule(delay)` | `rewrite/p6-life.js:5` | DOM 变更、滚动意图、按键、配置变更 | 一次性 `setTimeout`，`stop()` 清；已有挂起任务时按延迟合并（>0 直接返回，0 覆盖） | 静态 |
| 流内观察器 | `rewrite/p6-life.js:126` | `childList` + `subtree`，属性只看 `data-chat-turn` | `stop()` 内 `disconnect()` | 静态，事件驱动 |
| body 侧栏观察器 | `rewrite/p6-life.js:85` | body 结构变化，记录落在 `S.flow` 内的直接跳过 | 重建宿主时先 `disconnect()` 再观察 | 静态，事件驱动 |
| 滚动 / 手势监听 | `rewrite/p3-core.js:430-434` | `scroll`、`wheel`、`touchmove`、`pointerdown`，全部 `passive: true` | 宿主换代时 `unbindHost` 摘旧绑新；`keydown` 只绑一次 | 静态；上溯解析由 `T.adoptThrottle` 限频 |
| 预览显示计时 | `rewrite/p5-ui.js:489` | `mouseover` 进入折叠行 | 一次性，`mouseout`/再次进入时 `clearTimeout` | 静态 |
| 预览关闭计时 | `rewrite/p5-ui.js:455` | `mouseout` 离开折叠行 | 一次性，回到行上即取消 | 静态 |
| 内核兜底订阅 | `rewrite/p7-guard.js:117` | `conversation.events` 的 refresh 通知 | `stop()` 时逐个退订 | 静态，事件驱动 |
| 淡入动画 | `rewrite/p2-style.js:67` | 新行打上 `data-ac-fresh` | 0.16 s 一次性，`reduced-motion` 下 `animation: none` | 静态 |
| Host 半 | `index.js` | 无 | `export function apply() {}` | 无服务、无定时器、无状态 |

不存在：`setInterval`、`requestAnimationFrame` 循环、`requestIdleCallback`、`setImmediate`、`Worker`、`WebSocket`、`EventSource`、`ResizeObserver`、`IntersectionObserver`。

## 运行证据

- `reports/suite-b6-1/basic/report.json`：`no-daemons` 的计数为 `setInterval 0 / raf 0 / ric 0 / immediate 0 / observer 2 / timeout 3 / keyframes 1 / refs 0`，Host 半全 0。
- 同一次套件的 `reports/suite-b6-1/perf-scroll-stream/report.json`（帧预算 `maxWorstFrameMs 60`；basic 场景本身无帧预算）：60 轮种子、40 次滚动加流式并发下 `worstFrameMs` 16.8 ms、`p95FrameMs` 16.7–16.8 ms（逐次运行 ±0.1 抖动）、长任务 0。
- `reports/suite-b6-1/phase3/report.json`：`idle-skip` 的 detail 为 `passesAtRest 4 / passesAfter 4 / delta 0`，静止后不再有新渲染趟。
- `reports/suite-b6-1/pin-fresh/report.json`：`idle-no-work` 绿，静置期间无诊断记录写入。

## 非目标

- 验证页 `verify/harness.html` 自身的 `requestAnimationFrame` 帧间隔采样与个别检查项里的 `setInterval` 属于测量脚手架，不随包分发，不在 S1–S6 的计数范围内；它们在每个检查结束时自行清理。
- `ref/client-3.1.2.js` 是历史副本，仅作对照阅读，不参与打包（`package.json` 的 `exports` 只指向 `index.js` / `client.js`），S6 保证交付物不引用它。
- 不承诺「任何机器上零掉帧」；帧预算只承诺上面报告里的实测值与环境（2026-11-28，本机 CDP 常驻浏览器）。

## 失效模式与检测

| 失效 | 表现 | 检测 |
| --- | --- | --- |
| 有人加回自调度 | 静止后 `passes` 继续增长，CPU 空转 | `no-daemons` 直接红（计数变化）+ `idle-skip` 的 `delta !== 0` |
| 观察器泄漏 | 会话切换后回调数增长、内存不回落 | `mem-sweep`（`localStorage` 键数与当前 pinned 保留）、`guard-teardown` |
| 定时器未清 | 预览气泡滞留或重复出现 | `preview-after-toggle`、`hover-preview` |
| 滚动监听写成非 passive | 滚动卡顿、帧预算超 60 ms | `no-scroll-writes`、`line-contract`、帧预算 |
| 交付物误引 `ref/` | 两个实现的观察器同时存在 | `no-daemons` 的 `refs` 计数非 0 |
