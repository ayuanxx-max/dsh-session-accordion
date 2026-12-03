# dsh-session-accordion · 自检契约（从 harness.html 提取）

来源：`verify/harness.html`（2396 行）+ `verify/scenarios/*.json` + `docs/feature-map.md`（仅对照场景-检查项）。
用途：不看自检页也能照此重写插件。所有阈值照源码复述；无法确定即标 `UNKNOWN`。

> 计数口径以命令为准，每个数字都有独立命令；不能复算的数字不写。
> - `grep -oE 'checks\.[A-Za-z0-9_]+ *= *function' verify/harness.html | sort -u | wc -l` → **18**（`checks.*` 赋值）
> - `grep -oE '^  [A-Za-z0-9_]+: function' verify/harness.html | wc -l` → **73**（`var checks` 对象内的函数属性命中数；其中混有 mock ctx、探针等非检查项方法，**不能**直接当检查项数）
> - 场景直接引用去重：**73** 个不同名字（读 `verify/scenarios/*.json` 里的 `__check.<name>(`）
> - `wc -l verify/harness.html` → **2396** 行；`ls verify/scenarios/*.json | wc -l` → **19** 个场景（含 `batch2.json` 的 6 项、`pin-fresh.json` 的 22 项、`b8.json` 的 1 项）
> - 正文分节：`grep -cE '^### [0-9]+\.' docs/spec-check-contracts.md` → **61** 个标题 = 检查项 **56** 条（编号 1–56）+ 契约小节 **5** 条（3.1/3.2/3.3/4.1/4.2）；未单列的检查项以场景 JSON 与第一条命令为准。

---

## 0. 运行模型（读检查项前必须知道）

- 页面结构：`#scroll > [data-slot="conversation.chat.flow"]#flow > 每轮两个兄弟节点`：
  过程节点 `[data-chat-turn=id][data-chat-flow-kind="turn-process"] > button[aria-expanded]`，
  消息节点 `[data-chat-turn=id].msg > ._bubble_h + ._timeStart_h`。
  同一 id 两行**是兄弟**，不是 wrapper（注释明确要求）。
- `helpers.seed(n)`：先调 `window.__acForget()`，再清空 flow，用 `t1..tn` 重建。
- `helpers.replaceSession(ids)`：先调 `__acForget()` 再重建。
  `helpers.rerender(ids)`：清空 flow 并用**同一批 id** 重建，**不调** `__acForget`。
- `env`：`window.__ModuleLoader__.load` 直接执行 `client.js` 的 factory 并 `apply(__mockCtx)`。
- 判分：每个 check 返回 `{ok, detail}` 或 Promise；`ok===true` 才算过。
- 帧时序：DOM 变更由 MutationObserver + rAF 收尾 → 凡"新增/重建后再读"的检查项，都要等 ≥2 帧或等 ms 延时（逐条注明）。
- 启动：轮询 `#dsh-auto-collapse-style`，最多 40 次 ×25ms，然后 `seed(6)`；插件必须在该窗口内装上样式表。

---

## 1. 逐 check 契约（源码顺序）

### 1. prependHold
- setup：`seed(4,3)`；wait **600**；`#scroll.scrollTop=0`；wait **140**；记 `linesBefore`；`prependTurns(3)`；wait **320** 记 `linesEarly/yEarly`；wait **1100** 记 `linesAfter/yAfter`。
- pass：`linesBefore > 0 && linesAfter >= linesEarly && yEarly <= 6 && yAfter <= 6 && open.length===1 && open[0]===want`（`want` = 最后一个 group 的 id；`open` = 过程节点未 `data-ac-hidden="1"` 的 group）。
- 时序：纯 `wait(ms)`，不数 rAF。

### 2. onlyNewestExpanded
- setup：**无**（用调用时 DOM）。空 flow 直接 `{ok:false}`。
- pass：`expanded.length===1 && expanded[0]===want`，`want` = 最后一个 group 的 id。

### 3. lineContract
- setup：无。`expanded` = 过程节点可见的 group。
- pass（`bad.length===0`）：每个 group 必须有含 `[class*="_bubble"]` 的用户行；
  - 展开 group：用户行**不得**有 `data-ac-line="1"`；
  - 折叠 group：`data-ac-line==="1"` 且 `data-ac-time` 非空 且 `data-ac-text` 非空。

### 4. clickToggle
- setup：取第一个 group；`userRow.click()` 读一次，再 `click()` 读一次。
- pass：`opened && closed && isHidden(p)`（两次 click 同步生效，无等待）。

### 5. newTurnFoldsPrevious
- setup：`click()` 第一个用户行；rAF×2；未展开即 `manual expand failed`；`addTurn('t-new')`；rAF×2。
- pass：`!stillOpen && newestOpen`。
- 时序：依赖 **2+2 个 requestAnimationFrame**，无 ms 等待。

### 6. noScrollWrites
- setup：改写 `Element.prototype.scrollTop` 的 setter 记录所有写入；`seed(20,6)`；wait **420**；
  `scroll = (scrollHeight-clientHeight)/2`；wait **260**；清空记录；`userRow(gs[2]).click()`；wait **340**；`addTurn('t-extra')`；wait **340**；恢复原型。
- pass：`writes.length === 0`（全页任何元素写 scrollTop 即失败）。

### 7. identityStable
- setup：`seed(8,3)`；wait **520**；click `gs[3]`；wait **420**；`flow.innerHTML=''`；wait **180**；用 `buildTurn('t1..t8')` 原样重建；wait **420**；删掉尾部两行；wait **420**。
- pass：`open.length===1 && open[0]==='t4'`（`open` = 无 `data-ac-line="1"` 的用户行）。

### 8. scrollUpKeepsExpansion
- setup：`seed(12,2)`；wait **700**；click `gs[5]`；wait **260**（须已展开）；`prependTurns(3)`；wait **260**；`prependTurns(2)`；wait **320**。
- pass：`open.length===1 && open[0]===target.id && !isHidden(targetProc)`。

### 9. sameLengthSummary
- setup：首个用户行气泡 `textContent='abc'`；wait **150**；改 `'xyz'`；wait **150**。
- pass：`row.getAttribute('data-ac-text') === 'xyz'`（等长文本变更也必须刷新）。

### 10. expandSurvivesRerender
- setup：`replaceSession(['s1','s2','s3'],'same ')`；wait **220**；click `gs[0]`；wait **140**；`rerender(['s1','s2','s3'])`；wait **220**。
- pass：`firstOpen && newestFolded`（`firstOpen` = gs[0] 过程节点可见；`newestFolded` = gs[2] 隐藏）。

### 11. sessionSwitchCollidingIds
- setup：`replaceSession(['1','2','3','4','5'],'会话A ')`；wait **180**；click `gs[1]`；wait **120**；`replaceSession(['1','2','3'],'会话B ')`；wait **200**。
- pass：`open.length===1 && open[0]==='3'`（id 撞车也必须判成换会话）。

### 12. stampFromNativeClock
- setup：`replaceSession(['a1'])`；`bareTurn('a2','2026-11-04 10:00')`；`bareTurn('a3','09:41')`；`addTurn('a4')`；wait **220**。
- pass：`a2` 行 `data-ac-time === '2026-11-04 10:00'`；`a3` 行 `=== '09:41'`（只有时分，不补日期）；`a5` 行（原生文本 `11-04 10:00`）补当前年（比今天靠后则退一年），且 `a5` 的 `data-ac-text` 不含 `10:00`/`11-04`（时间已从摘要剥离）。

### 13. keyboardToggle
- setup：`replaceSession(['k1','k2'])`；wait **200**；读 `role`/`tabindex`；对该行派发 `keydown Enter`（bubbles）；wait **120**。
- pass：`role==='button' && tab==='0' && open`。

### 14. fmtOldMilliseconds
- setup：无 DOM。`__acDebug.fmtTime(946684800000)`。
- pass：`got === want`，`want` = 页面本地时区下 `MM-DD HH:MM`（`getMonth+1/getDate/getHours/getMinutes` 两位数补零）。

### 15. switchFromOneTurn
- setup：`replaceSession(['b1'],'B ')`；wait **240**；记 `openB`（须 `['b1']`）；改 `document.title`；`flow.innerHTML=''`；`addTurn a1/a2/a3`；wait **300**；调 `__acDebug.apply(true)`；wait **140**。
- pass：`openB===['b1'] && open===['a3'] && String(__acReport().expandedId)==='a3' && memWithB1 <= 1`；
  `memWithB1` = `localStorage` 中 key 以 `dsh-ac-mem:` 开头且 value 含 `'"expanded":"b1"'` 的条数。

### 16. searchStale
- setup：`__acSearch(true)`；`prev = __acReport().expandedId`；`#dsh-ac-search .dsh-ac-q` 输入 `问题` 派发 `input`；wait **220**；改 `zzzz-命中不了`；wait **240**；`__acSearch(true)`；`__acSearch(false)`；wait **240**。
- pass：`stale===0 && unfiltered===0 && String(after)===String(prev)`；
  `stale` = 带 `data-ac-filtered="0"` 的 `[data-chat-turn]` 数；`unfiltered` = 仍有 `data-ac-filtered` 属性的行数（关闭搜索后属性必须移除）；`after` = 关闭后的 `expandedId`。

### 17. stopRestores
- setup：`seed(3)`；wait **280**；`__acStop()`；wait **180**；读状态；`__acStart()`；wait **320**。
- pass（停后）：`hidden===0`（无 `data-ac-hidden="1"`）且 `attrs===0`（无 `data-ac-line|data-ac-user|data-ac-time` 任一）且 `#dsh-auto-collapse-style===null` 且 `pinCount()===0` 且 `#dsh-ac-search===null` 且 `#dsh-ac-find===null`；重启后 `lastOpen`（最后一轮过程节点可见）。

### 18. idleSkip
- setup：清掉同 origin 里键名含 `dsh-ac` 的持久化键（`dsh-ac-config` / `dsh-ac-mem:` / `dsh-ac-debug`）并 `__acForget()`（钉住/展开是跨场景的，不清会假红）；`seed(40)`；等静止（连续两次间隔 400ms 的采样 passes 不变且折叠到位，首次采样 + 最多 10 次重采样，最坏多等约 4.4s）；`p0 = __acReport().passes`、`f0 = folded`、`t0 = turns`；wait **3200**。
- pass：`delta === 0 && folded === f0 && turns === t0`（静止窗口内三量都不变）**且** `f0 === t0 - 1 && t0 >= 2`（静止点本身已折叠到位）。末态不单独要求 `folded === turns-1`（该式由「静止点已折叠」与「三量不变」合取蕴含，写出来只为让 detail 可直读）；`folded` = 除最后一条外隐藏的过程节点数。
- 基准点：`seed(40)` 后等静止——连续两次间隔 400ms 的采样 passes 不变且折叠到位，首次采样 + 最多 10 次重采样（400ms 间隔，最坏多等约 4.4s）；静止后取 `p0`，再等 3200ms 取 `p1`，`delta = p1 - p0`。

### 19. poisonRow
- setup：`seed(4)`；wait **320**；`before=passes`；插入 `[data-chat-turn="poison1"]` 且 `getAttribute` 抛异常的节点；`try{__acDebug.apply(true)}`；读 `[data-chat-turn][data-ac-hidden="1"]` 数；移除毒行；wait **240**。
- pass：`!threw && after > before && hidden === 3`（毒行可跳过，其余 3 行照折；apply 不得抛）。

### 20. stopClearsChrome
- setup：`seed(3)`；wait **300**；`__acConfig({search:true,pin:true})`；wait **260**；`__acStop()`；`dispatchEvent(resize)`；wait **320**；读状态；`__acStart()`；wait **300**。
- pass（停后）：`pinCount()===0` 且 `['--ac-find-left','--ac-find-top','--ac-find-size','--ac-q-left','--ac-q-top']` 在 `documentElement.style` 上**全部为空**、`#dsh-ac-find===null`；重启后 `#dsh-ac-find` 回来，且**仍然没有任何 `--ac-find-*` 变量**（位置来自 CSS 锚定，不再写行内变量）。

### 21. findOnComposer
- setup：`seed(6)`；wait **420**；需 `#dsh-ac-find`、`#composer[data-composer-card]` 与底行模型选择按钮 `#mock-model`（内含 `[data-model-id]`，CSS 锚点）。滚 `#scroll` +240；wait **240**；把卡片高度 60→120px；wait **260**；click 入口；wait **260**；点 `.dsh-ac-close`；wait **200**。
- pass：`sizeOk && gapOk && sameRow && leftOfModel && noInlineGeom && !movedOnScroll && heldOnGrow && searchVisible && searchLeftOfBtn && searchSameRow`
  - `sizeOk`：`|find.height - 32| <= 1`
  - `gapOk`：`|(model.left - find.right) - ch2| <= 1.5`；`ch2` 用与模型按钮同 `font` 的探针 `width:2ch` 量得
  - `sameRow`：`|find中心y - model中心y| <= 1.5`（与模型选择同一条水平中线）
  - `leftOfModel`：`model.left - find.right >= 0`
  - `noInlineGeom`：按钮 `style` 里没有 `left:` / `top:`
  - `movedOnScroll`：滚动后 `|Δtop| > 1 || |Δleft| > 1`（须为 false）
  - `heldOnGrow`：卡片长到 120px 后 `gapOk` 与 `sameRow` 仍成立
  - `searchVisible`：`#dsh-ac-search` 存在且 **inline** `style.display === 'flex'`
  - `searchLeftOfBtn`：`q.right <= find.left+1`
  - `searchSameRow`：`|Δ(中心 y)| <= 2`

### 22. findOnlyOnSession
- setup：`seed(3)`；wait **420**；`seed(0)`；wait **340**；`seed(2)`；wait **380**。
- pass：`onSession && varsOn && gone && vars==='' && back`（`varsOn` 表示活跃时 `--ac-find-left` 仍为空；空会话时入口消失，变量始终不存在）。

### 23. configApi
- setup：同步调用 `__acConfig({guard:false})`、`__acConfig({guard:true})`。
- pass：返回值 `off.guard === false && on.guard === true`（`__acConfig` 必须回显生效配置）。

### 24. lifecycle
- setup：`replaceSession(['l1','l2'])`；wait **220**；`__acStop()`；`addTurn('l3')`；wait **260**；`__acStart()`；wait **280**。
- pass：`!stoppedHidden && lastOpen && firstFolded`（停用期间新轮不折；重启后只剩最新展开、首轮折）。

### 25. multiFlow
- setup：临时造第二个 `[data-slot="conversation.chat.flow"]`，内含 12 行 `[data-chat-turn="m0..m11"]`（各含 `._bubble_h`）；挂 body；wait **300**；统计后移除。
- pass：`folded >= rows.length-1`（即 ≥11 行折叠）。

### 26. incrementalSkip
- setup：`replaceSession(['i1'..'i4'])`；wait **400**；需 `__acDebug.stats`；`before=stats.skipped`；wait **1700**。
- pass：`stats.skipped > before && stats.passes > 1`。

### 27. dbg2
- setup：`replaceSession(['i1'..'i4'])`；wait **420**；`__acDebug.apply()`；wait **1700**。
- pass：**恒 `ok:true`**（纯诊断：记 `manualSkip` / `intervalSkip` / `passes` / `writes`）。

### 28. dayGroups
- setup：`replaceSession([])`；加 4 轮，时间 `2026-11-01 10:00 / 2026-11-01 18:20 / 2026-11-02 09:05 / 2026-11-02 20:00`；wait **300**。
- pass：`[data-ac-day]` 数 `=== 2`，且 `labels[0]` 含 `11-01`、`labels[1]` 含 `11-02`。

### 29. hoverPreview
- setup：无 reset；对 `userOf(groups()[0])` 派发 `mouseover`；wait **260**；`mouseout`；wait **80**。
- pass：`shown && text.length > 0 && (after===null || after.style.display==='none')`，`shown` = `#dsh-ac-preview` 存在且 inline `display==='block'`。
  （页面**不**校验预览文本等于问题原文，只要求非空。）

### 30. pinGeometry
- setup：无 reset；`u = userOf(groups()[0])`；`pinOf(u)` 非空；wait **150**。
- pass：`br.width>0 && painted && |gotY-rowY| < 2 && |br.width-22| <= 1 && |br.height-22| <= 1 && gap>=3 && gap<=14 && (br.left-row.left) >= 96`
  - `painted` = `getComputedStyle(pinRowOf(u)).backgroundImage !== 'none'`
  - `gap = row.left + parseFloat(getComputedStyle(u,'::after').left) - br.right`（`::after.left` 被当作摘要文字左内缩）
  - 合成图钉几何模型：折叠行 `left = row.left + (has data-ac-time ? 100 : 12)`，`22×22`，纵向居中。

### 31. pinGeometryOpen
- setup：`seed(6,2)`；wait **420**（需 ≥3 轮）；对折叠首行 `pin.click()`；wait **380**。
- pass：`br.width>0 && |br.width-16| <= 1 && br.left >= bbr.left-0.5 && br.right <= bbr.left+pad+0.5 && br.top >= bbr.top-1 && br.bottom <= bbr.top+40 && pad >= 18`
  （`pad` = 气泡 `padding-left`；`bbr` = 气泡矩形；钉住会把该轮打开，展开态图钉画在气泡左缘、16px。）

### 32. scrollStability
- setup：`seed(12,2)`；wait **700**；`snap()` = `{lines:[data-ac-line="1"]数, days:[data-ac-day]数, h:flow.scrollHeight}`；8 次：`wheel(deltaY 140)` + `scrollTop -= 45`，每步比 3 个值；然后取首个折叠行 wheel + `mouseover`；wait **420** 查预览（滚动中不得 `block`）；再 `mouseout`+`mouseover`；`pollPreview(3000)`（150ms 步进，仅当前折叠行节点身份变化时补发 hover）。
- pass（`bad` 空）：8 步中 `lines/days/h` **任一变化即失败**（容差 0）；滚动中 `#dsh-ac-preview` 不得 `display:block`；第二次悬停后必须 `block`；末态 `h`、`lines` 与初始完全相等。

### 33. pinContainment
- setup：`seed(6,2)`；wait **300**（需 ≥4 轮）；`mid = userOf(gs[floor(len/2)])`；若 `mid` 折叠则 `mid.click()` 并 wait **320**；否则直接采样。
- pass：`bad.length===0 && checked>0`；对每个 `[data-ac-pinable="1"]` 行：`br.left >= bb.left-0.5 && br.right <= bb.right+0.5`；折叠行再加 `br.top >= bb.top-0.5 && br.bottom <= bb.bottom+0.5`。

### 34. pinScrollGeometry
- setup：`seed(120,8)`；wait **400**；`steps=[100,140,220,-180,-300,260,60]`，每步 `scrollStep` 后 wait **140**。
- pass：`offenders.length===0 && samples 非空`；对同一 id 连续采样 `dy = pinCenterY-row.top`、`dx = pinCenterX-row.left`，
  `delta = max(|dy-prev.dy|, |dx-prev.dx|)`；`delta > 1.2` 记 offender。

### 35. pinToggle
- setup：`replaceSession(['q1','q2','q3'])`；`waitPins(14)`（每 **120ms** 轮询，共 14 次，等出现 `[data-ac-pinable="1"]`）；`ensure(true,2)`（不同则点 📌，每次 wait **220**，最多 3 次）；`addTurn('q4')`；wait **340**；`ensure(false,2)`；wait **300**。
- pass：`didPin && open && stillOpen && threeFolded && didUnpin && foldedAfter`
  （`open`/`stillOpen` = q1 过程节点可见；`threeFolded` = `gs[2]`（q3）已折；`foldedAfter` = 取消钉住后 q1 收起）。

### 36. memoryRestore
- setup：`replaceSession(['q1','q2','q3'])`；wait **280**；点 `gs[0]` 的 📌；wait **220**；`replaceSession(['r1','r2'])`；wait **260**；再 `replaceSession(['q1','q2','q3'])`；wait **320**。
- pass：`g[0]` 过程节点可见 且 `gs[0]` 用户行 `data-ac-pinned === '1'`。
- 隐含（由 `replaceSession` 会调 `__acForget()` 推出）：钉住状态必须持久化在 localStorage 并能回读。

### 37. onlyNewestFresh
- setup：`replaceSession(['n1','n2','n3'])`；wait **300**。
- pass：`open.length===1 && open[0]==='n3'`。

### 38. searchFilter
- setup：`replaceSession([])`；加 4 轮文本 `alpha 记录 / beta 记录 / gamma 记录 / delta 记录`；wait **320**；`__acSearch(true)`；`.dsh-ac-q` 填 `gamma` + `input`；wait **320**；`__acSearch(false)`；wait **300**。
- pass：`hidden===2 && hit===1 && count==='1/1' && restored===0`
  （`hidden` = `[data-ac-filtered="1"]` 数；`hit` = `[data-ac-hit="1"]` 数；`count` = `.dsh-ac-count` 精确等于 `1/1`；`restored` = 关闭后 `[data-ac-filtered="1"]` 数）。

### 39. forkChip
- setup：造 `#fake-sidebar`，含 `[data-ft-session="s1"][data-ft-depth="0"][aria-current="false"]` 与 `[data-ft-session="s2"][data-ft-depth="2"][aria-current="true"]`；`replaceSession(['f1','f2'])`；wait **360**；移除 sidebar；wait **280**。
- pass：`.dsh-ac-fork` 存在 且 `/L2/.test(text)`（显示深度 L2）且移除后消失。

### 40. a11yAndI18n
- setup：`replaceSession(['g1','g2','g3'])`；wait **320**；读 `gs[0]` 行 `aria-label`；`__acConfig({i18n:'en'})` 后读 📌 的 `aria-label`；`__acConfig({i18n:'zh'})`；`__acConfig({theme:'light'})` 读 `documentElement` 的 `data-ac-theme`；`__acConfig({theme:'auto'})`。
- pass：`label.length > 3 && en === 'Pin' && zh === '钉住' && theme === 'light'`（三次 `__acConfig` 后**同步**读取，不得等帧）。
- 注：`en`/`zh` 取的是 `pinOf()` 合成的 `aria-label`，其值来自行上的 `data-ac-pinlabel`。

### 41. keyboardEsc
- setup：`replaceSession(['g1','g2','g3'])`；wait **320**；`gs[0]` 焦点；派发 `keydown 'j'`；再对 `body` 派发 `keydown Escape`；wait **260**。
- pass：`movedTo && open===0 && live!==null && live.textContent.length>0`
  （`movedTo` = `document.activeElement === userOf(gs[1])`；`open` = 展开数须为 0；`live` = `#dsh-ac-live`；**未检查项 `role="status"`**）。

### 42. guardInstalled
- setup：读 `window.__acWithdrawGuard`。
- pass：`g.active === true && g.installed.includes('system-message') && g.installed.includes('request-prompt')`。

### 43. reportApi
- setup：`__acReport()`。
- pass：`r.flow === true && Array.isArray(r.turns) && r.turns.length > 0`。

### 44. noHarnessErrors
- pass：`window.__acErrors.length === 0 && __ModuleLoader__.loaded.indexOf('dsh-session-accordion') >= 0`。

### 45. pinFreshStable
- setup：`seed(3,3)`；wait **340**；`addTurn('fresh')`；随后 rAF 循环 **48 帧**（`i<48`），`setInterval 40ms` 轮询收尾。
- 每帧：取第一个 `[data-ac-pinable="1"]` 且合成图钉 `width>0` 的行，记 `seenAt`（首次出现的帧号，1 起）、
  `maxDelta = max(相邻帧 |Δdx|, |Δdy|)`（`dx=bb.left-rb.left, dy=bb.top-rb.top`）、`visible`（`bb.top >= rb.top-2 && bb.bottom <= rb.bottom+2`）。
- pass：`seenAt > 0 && seenAt <= 3 && maxDelta <= 1.5 && visible`（3 帧内出现；48 帧内抖动 ≤1.5px）。

### 46. pinScrollReads
- setup：`seed(120,6)`；wait **700**；`run(false)` 与 `run(true)` 各做两趟（`__acConfig({pin:x})` → `scrollTop=0` → wait **260** → measure → `scrollTop=0` → wait **200** → measure，取两次 `min`）。
- measure：全局代理 `Element.prototype.getBoundingClientRect` 与 `window.getComputedStyle` 计数（**全页所有元素**）；
  `steps=[120,160,240,-180,-320,260]`，每步 `scrollStep` 后 wait **90**。
- pass：`on - off <= 20`（开钉住不得给滚动路径增加 >20 次布局读）。

### 47. zzProbe
- setup：`seed(60,6)`；同一套代理，但只统计"节点在 flow 内且 `closest('[data-chat-turn]')` 非空"的读取，并按 `kind:className | 栈2行` 聚合；wait **700**；`__acConfig({pin:true})`；wait **300**；`steps=[150,220,260]`，每步 wait **100**。
- pass：**恒 `ok:true`**；detail 给计数前 8 名（定位热点的探针，不是检查项）。

### 48. pinSyncReads
- setup：`seed(40,4)`；wait **600**；`run(false)`/`run(true)` 各两趟取 `min`；每趟 measure 内做 **3** 次 `lastBubble.appendChild(' · tokenN')`，每次 wait **120**。
- 计数口径：与 zzProbe 相同的"轮次行内部"计数。
- pass：`on - off <= 8`（流式重排路径上，钉住不得增加 >8 次行内布局读）。

### 49. pinUnderComposer
- setup：`seed(18,3)`；wait **420**；对末 3 个 group 各点一次 📌；wait **400**；`k=0..10`：`scrollTop = max(0, (scrollHeight-clientHeight) - k*18)`，每步 wait **90**。
- 每步：`#composer` 矩形；对每个 `.dsh-ac-pin`（尺寸非零、中心 `cy > composer.top`）：`elementFromPoint(pinCenterX, cy)`；
  若 `top !== null && pin.contains(top)`（图钉压住输入框上方）记 offender。
- pass：`pinnedCount >= 1 && offenders.length === 0`。

### 50. findNoDrift
- setup：`seed(24,3)`；wait **420**；`geom()` = 按钮 `getBoundingClientRect()` 取整 `left|top|width` 再拼 `style` 属性；`steps=[0,0.25,0.5,0.75,1]`，`scrollTop = round(scrollHeight*step)`，每步 wait **140**。
- pass：`before !== '' && before === after`（矩形与行内样式串在整段滚动中**逐字符相等**，说明没有任何逐帧重定位写回）。

### 51. pinOnePerTurn
- setup：`seed(8,2)`；wait **520**；在末轮用户行内插入嵌套 `div[data-chat-turn="nested-proc"] > .msg > ._bubble_h`；wait **520**。
- pass：`dup.length===0 && nested.length===0 && orphan.length===0`，遍历 `.dsh-ac-pin`：
  同一 `data-ac-for` 不得出现 >1 次；不得有 `data-ac-for==='nested-proc'`；不得有 `closest('[data-chat-turn]')===null`。

### 52. pinRowCentered
- setup：`seed(6,2)`；wait **520**；`row = userOf(gs[1])`；`row.style.paddingTop='9px'`、`paddingBottom='0px'`；气泡追加 `' · bump'`；wait **420**。
- pass：`|pinCenterY - rowCenterY| <= 2`（上下 padding 不对称也必须相对行盒子居中）。

### 53. pinBubbleCentered
- setup：`seed(6,2)`；wait **560**。
- pass：最新展开行**必须没有**图钉（`pinOf(newest) !== null` 直接失败）；每条折叠行（`i < len-1`）必须有图钉、
  `|pinCenterY - rowCenterY| <= 2`、且 `getComputedStyle(pinRowOf(row)).backgroundImage !== 'none'`。

### 54. motionHold
- setup：`helpers.clear()`；`seed(4,2)`；wait **560**（末轮须展开）；`scroller.style.overflowAnchor='none'`（应用动画窗口）；`addTurn('m5')`；wait **400**；清 `overflowAnchor`；wait **700**。
- pass：`held && after`（`held` = 末轮仍未折且 `isConnected`；`after` = 末轮已 `data-ac-line="1"`）。

### 55. olderNoJump
- setup：`seed(18,3)`；wait **620**；`marker=userOf(gs[9])`；`scrollTop = max(0, marker.offsetTop-40)`；派发 `scroll`；wait **60**；`y0 = marker.getBoundingClientRect().top`；`days0`；
  在 flow 头插 3 个 `buildTurn` 片段（`2026-10-18 09:00`、`2026-10-18 09:20`、`2026-10-17 21:00`）；wait **780**。
- pass：`days1 > days0 && round(|y1-y0|) <= 2`（更早日期的日期头必须立即补上，且视口漂移 ≤2px）。

---

### 56. noDaemons
- setup：以页面 URL 为基准解析 `client.js` / `index.js` 的地址（`new URL('../', location.href)` 拼出，仓库根即站点根；`verify-page.py` 满足该前置条件），`fetch` 取源码文本，按正则计数（不依赖运行时长与页面状态）。
- pass：`client.js` 的 `setInterval` / `requestAnimationFrame` / `requestIdleCallback` / `setImmediate` 全 0，`new MutationObserver` = 2，`setTimeout` = 3，`@keyframes` = 1，`ref/client-` = 0；`index.js` 的六类计数全 0。
- 说明：计数是**绊线**，不是「无自调度」的语义证明（间接调用或在既有 `setTimeout` 站点内改成轮询都能保持计数）；语义由 §18 `idleSkip`（静止 3 200 ms 内 `delta === 0`）与 `idle-no-work` 兜底。计数漂移即说明新增了异步机制，必须重新做一次静态性复核；清单与失效模式见 `docs/perf-static-audit.md`。

## 2. 场景映射（`verify/scenarios/*.json`，按文件名排序）

`steps` = 场景预置脚本条数；`maxWorstFrameMs（metrics）` = 场景 `metrics.maxWorstFrameMs` 的最差帧预算（仅 3 个场景有）。

| 文件 | name | steps | 有序 check 列表 | maxWorstFrameMs（metrics）|
| --- | --- | --- | --- | --- |
| `a.json` | accordion-a | 0 | day-groups, hover-preview, only-newest-fresh, line-contract | — |
| `b.json` | accordion-b | 0 | pin-toggle-keeps-open, memory-restore, only-newest-fresh, pin-geometry, pin-geometry-open, pin-containment | — |
| `b8.json` | accordion-b8 | 1 | intent-rebind-css-only | — |
| `basic.json` | accordion-basic | 1 | no-harness-errors, guard-installed, line-contract, only-newest-expanded, click-toggle, new-turn-folds-previous, pin-row-centered, pin-bubble-centered, report-api, no-daemons | — |
| `batch2.json` | accordion-batch2 | 0 | day-header-expanded, search-keeps-expanded-hit, pin-skips-selection, audit-read-only, mem-sweep, guard-teardown | — |
| `c.json` | accordion-c | 0 | search-filter, only-newest-fresh | — |
| `e.json` | accordion-e | 0 | fork-chip, only-newest-fresh | — |
| `f.json` | accordion-f | 0 | incremental-skip, only-newest-fresh | — |
| `find-entry.json` | accordion-find-entry | 1 | find-on-composer, find-only-on-session, stop-clears-chrome | — |
| `g.json` | accordion-g | 0 | a11y-i18n-theme, keyboard-j-esc, only-newest-fresh | — |
| `p0.json` | accordion-p0 | 0 | config-api, lifecycle-stop-start, multi-flow-select, only-newest-fresh | — |
| `perf-scroll-stream.json` | perf-scroll-stream | 4 | line-contract, only-newest-expanded, no-scroll-writes, no-harness-errors | 60 |
| `phase2.json` | accordion-phase2 | 1 | search-stale, stop-restores | — |
| `phase3.json` | accordion-phase3 | 1 | idle-skip, poison-row, stop-clears-chrome | — |
| `pin-fresh.json` | accordion-pin-fresh | 1 | pin-fresh-stable, start-before-mount, flow-swap, pin-scroll-reads, pin-sync-reads, pin-under-composer, find-no-drift, pin-one-per-turn, pin-row-centered, motion-hold, prepend-hold, older-no-jump, older-app-bottom-jump, no-pullback-on-user-scroll, diag-records-jump, diag-short-jump, idle-no-work, scroller-rebind, preview-after-toggle, hidden-stale-flow, search-closes-on-empty, scroller-rebind-fast | — |
| `regression.json` | accordion-regression | 0 | same-length-summary, expand-survives-rerender, session-switch-colliding-ids, stamp-from-native-clock, keyboard-toggle, fmt-old-ms | — |
| `scroll-jank.json` | scroll-jank | 5 | no-scroll-writes, only-newest-expanded, line-contract, pin-scroll-geometry, scroll-stability, scroll-up-keeps-expansion, identity-stable | 250 |
| `session-switch.json` | accordion-session-switch | 1 | switch-from-1-turn, only-newest-expanded | — |
| `stream-storm.json` | stream-storm | 3 | line-contract, only-newest-expanded, no-harness-errors | 250 |

## 3. DOM/global 契约（检查项实际读取的东西）

### 3.1 行级属性（写在 `[data-chat-turn]` 节点上）

| 选择器/属性 | 期望值 | 读取处 |
| --- | --- | --- |
| `data-chat-turn` | 轮次 id，插件不得改写；同 id 允许 2 个兄弟节点 | 全局分组 |
| `data-chat-flow-kind="turn-process"` | 过程节点的唯一标记；折叠 = 该节点带 `data-ac-hidden="1"` | `procOf` |
| `data-ac-hidden="1"` | 过程节点隐藏；**只有精确 `"1"` 算隐藏**，缺失/null 都算可见 | `isHidden` |
| `data-ac-line="1"` | 该轮已折成一行（写在**消息行**上）；展开行必须**没有**此属性 | 21 处 |
| `data-ac-time` | 折叠行必备、非空；`2026-11-04 10:00` 原样，`11-04 10:00` 补当前年，`09:41` 原样 | `lineContract`, `stampFromNativeClock`, `pinOf` |
| `data-ac-text` | 折叠行必备、非空；等长文本改动后必须等于最新文本（`'xyz'`） | `lineContract`, `sameLengthSummary` |
| `data-ac-user` | 停用后必须消失；`stopRestores` 之外不校验值 | `stopRestores` |
| `data-ac-pinned="1"` | 已钉住；`'1'` 才算 | `pinOf`, `pinToggle`, `memoryRestore` |
| `data-ac-pinable="1"` | 可钉住（折叠）行的标记，图钉只画在这些行上 | `pinCount`, `pinToggle`, `pinFreshStable`, `pinScrollGeometry`, `pinContainment` |
| `data-ac-pinlabel` | 📌 的本地化标签，经合成 `aria-label`/`title` 读出：en `'Pin'`，zh `'钉住'` | `pinOf`, `a11yAndI18n` |
| `data-ac-day` | 日期头元素，每个跨日分组一个；`textContent` 必须含 `MM-DD` | `dayGroups`, `scrollStability`, `olderNoJump` |
| `data-ac-filtered="1"` | 搜索时被过滤掉的行；**永不出现 `"0"`**；关闭搜索后属性需整体移除 | `searchStale`, `searchFilter` |
| `data-ac-hit="1"` | 搜索命中行 | `searchFilter` |
| `role="button"` + `tabindex="0"` | 折叠行的可交互语义 | `keyboardToggle` |
| `aria-label`（行） | 折叠行自身标签，长度 > 3 | `a11yAndI18n` |

### 3.2 文档级属性 / CSS 变量 / 关键选择器

| 目标 | 期望 |
| --- | --- |
| `documentElement[data-ac-theme]` | `__acConfig({theme:'light'})` 后为 `'light'` |
| `--ac-find-*` / `--ac-q-*` | **不再写入**：位置由 `p2-style.js` 的 `anchor-name` / `position-anchor` / `anchor()` 声明；`documentElement.style` 上任何时刻都必须为空，`__acStop()` 后同样为空 |
| `#dsh-auto-collapse-style` | 插件样式表；页面启动等它 ≤1000ms；`__acStop()` 后必须为 `null` |
| `#dsh-ac-find` | 搜索入口，只在有轮次时存在；`position:fixed` 且命中锚定规则，`|card.top - btn.bottom - 6| <= 1.5px`、`|card.right - btn.right - 10| <= 1.5px`，行内样式不含 `left`/`top` |
| `#dsh-ac-search` | 搜索框；打开时 inline `style.display==='flex'`，位于入口左侧 ≤40px、同一行 ±3；内含 `.dsh-ac-q`（输入）、`.dsh-ac-count`（文本 `1/1`）、`.dsh-ac-close` |
| `#dsh-ac-preview` | 悬停预览；`display:'block'` 显示、`'none'` 或不存在为隐藏；文本非空 |
| `#dsh-ac-live` | 必须存在且 `textContent` 非空（Escape 之后）；**未检查项 `role="status"`** |
| `.dsh-ac-pin` | 每个可钉行 ≤1 个；带 `data-ac-for=<turn id>`；必须在某个 `[data-chat-turn]` 内；不得为嵌套行 `nested-proc` 生成；`__acStop()` 后为 0 |
| `.dsh-ac-fork` | 分叉 chip，文本匹配 `/L2/`；sidebar 撤掉后必须消失 |
| `[class*="_bubble"]` | 消息气泡，用户行内必须有；文本/几何/`padding-left` 都从它读 |
| 行 `::after` 的 `left` | 被当作摘要文字左内缩（px），与图钉 `right` 的间隙须在 `3..14px` |
| `backgroundImage`（折叠行） | 必须 `!== 'none'` —— 图钉是画在行上的背景图，不是 DOM 按钮 |
| `localStorage['dsh-ac-mem:*']` | value 里含 `"expanded":"<id>"`；换会话后旧会话 id 的残留条目 `<= 1` |
| `#fake-sidebar` / `data-ft-session` / `data-ft-depth` / `aria-current` | harness 造的分叉树节点，插件需据此产 `.dsh-ac-fork` |

### 3.3 页面全局

| 全局 | 契约 |
| --- | --- |
| `__acReport()` | 返回 `{flow:true, turns:[], expandedId}`；`turns` 是数组且非空 |
| `__acConfig(obj)` | 回显生效值（`{guard:false}→.guard===false`）；接受键 `guard` / `pin` / `search` / `i18n`(`'en'` 或 `'zh'`) / `theme`(`'light'` 或 `'auto'`)；改动**同步生效** |
| `__acStop()` / `__acStart()` | 停止后 DOM/样式/图钉/搜索/定位变量全清，重启恢复折叠 |
| `__acSearch(bool)` | 开关搜索；返回对象含 `query`；关闭后 `data-ac-filtered` 全部移除 |
| `__acForget()` | 清身份/展开记忆（被 `seed`/`replaceSession` 调用），但不得清掉持久化的钉住记忆（见 §1.36） |
| `__acDebug` | 函数，且 `__acDebug.apply(bool)` 同步跑一趟；`.stats = {passes, skipped, writes}`；`.fmtTime(ms) → 'YYYY-MM-DD HH:MM'` |
| `__acWithdrawGuard` | `{active:true, installed:['system-message','request-prompt',...], hits}` |
| `__acErrors` | 必须为空数组（插件装载不得抛） |
| `__acWarns` | 只进 detail，不检查项（允许 warn） |
| `__ModuleLoader__.loaded` | 必须含 `'dsh-session-accordion'` |
| `window.__check` / `__h` / `__bar` | harness 暴露给 runner 的入口，插件不涉及 |

---

## 4. perf / read-count 契约

### 4.1 是否允许写 `scrollTop`：**完全禁止**

`noScrollWrites`把 `Element.prototype.scrollTop` 的 setter 全局替换后统计，检查项原文：

```js
return { ok: writes.length === 0, detail: { writes: writes.slice(0, 6), n: writes.length } };
```

- 计数对象：窗口内**全页任何元素**的 `scrollTop` 赋值。
- 基线：先 `seed(20,6)` 并自己把 scroller 滚到中间，再 `writes.length = 0` 抹掉"测试自己写的"，之后只覆盖两个动作（点开视口上方一行 → 追加一轮）。
- 两个动作合计允许写入次数：**0**。插件因此不得用 `scrollTop` 补偿、也不得 `scrollIntoView`（后者不在计数内，但它会触发滚动，仍属未测行为）。
- 该检查同时出现在 `perf-scroll-stream` 与 `scroll-jank`（两次运行）。

### 4.2 读次数/遍历面预算

| check | 计数对象 | 基线 | 预算（原文） |
| --- | --- | --- | --- |
| `pinScrollReads`| 全页 `Element.prototype.getBoundingClientRect` + `window.getComputedStyle` 调用次数 | `pin:false` vs `pin:true`，各自跑两趟取 `Math.min`（淘汰首屏残余）；6 次 scrollStep，间隔 90ms | `ok: on - off <= 20` |
| `pinSyncReads`| 仅"在 `#flow` 内且 `closest('[data-chat-turn]')` 非空"的 GBCR + getComputedStyle | `pin:false` vs `pin:true`，各两趟取 min；3 次 `appendChild(' · tokenN')`，间隔 120ms | `ok: on - off <= 8` |
| `zzProbe`| 同上"行内"计数，另按 `kind:class` + 栈的 2 行聚合前 8 | 无基线比较 | 恒 `ok:true`（探针） |
| `idleSkip`| `__acReport().passes` 增量（另比 folded / turns） | 清 `dsh-ac` 前缀持久化 + `__acForget()`，`seed(40)` 后等静止再取 `p0/f0/t0` | 3200ms 内 `delta === 0 && folded === f0 && turns === t0`，且 `f0 === t0-1 && t0 >= 2` |
| `noDaemons`| `client.js` / `index.js` 源码文本 | 各 `fetch` 一次 | 计数等于 §56 的定值（0/0/0/0/2/3/1/0，Host 全 0） |
| `incrementalSkip`| `__acDebug.stats.skipped` 增量 + `stats.passes` | `replaceSession(4)` 后 400ms 取 `before` | `stats.skipped > before && stats.passes > 1`（1700ms 内） |
| `pinScrollGeometry`| 每行 📌 相对行的 `(dx,dy)` 漂移 | 同 id 相邻采样；7 步滚动，间隔 140ms；seed(120,8) | 无固定阈值，逐样本 `delta > 1.2` 即 offender，要求 `offenders.length === 0` |
| `pinFreshStable`| rAF 帧号 + 相邻帧 `(dx,dy)` 抖动 | 新轮到达为第 1 帧，共 48 帧 | `seenAt <= 3` 帧、`maxDelta <= 1.5`、`visible`（纵向在行内 ±2） |
| `scrollStability`| `[data-ac-line="1"]` 数、`[data-ac-day]` 数、`flow.scrollHeight` | 8 次 `wheel(140)` + `scrollTop -= 45`，以及收尾 `pollPreview(3000)`（150ms 步进，仅折叠行节点身份变化时重发 hover） | 三项**必须逐次完全相等**（容差 0）；`bad` 必须空 |
| `pinOnePerTurn`| `.dsh-ac-pin` 的 `data-ac-for` 分组 | 8 轮 + 1 个嵌套行 | 重复 0、嵌套 0、孤儿 0 |
| `findNoDrift`| 按钮 `getBoundingClientRect()` 取整 `left|top|width` + `style` 属性 | 5 个滚动位置（0/25/50/75/100%），间隔 140ms | 首尾字符串**完全相等**且非空（无逐帧重定位写回） |
| `pinUnderComposer`| `elementFromPoint` 命中测试次数 | 末 3 轮钉住，11 个滚动位置，间隔 90ms | 图钉中心被输入框覆盖时，顶层元素不得是该图钉 → `offenders.length === 0` |
| `motionHold`| 动画窗口内的 DOM 写入（间接） | `overflowAnchor='none'` 期间 | 末轮 400ms 内**不得**被折叠，窗口结束后 700ms 内必须折叠 |

- 读计数口径的共同点：`getBoundingClientRect` 与 `getComputedStyle` 都被代理并计数，**任何**监听/其它组件产生的读取都会计入，因此插件开/关同一特性的差值才是被约束量。
- `pinScrollReads` 的 20 次余量原文：`// 钉住特性不该给滚动这条路加布局读取；留 20 次余量给其它监听`。

---

## 5. 未确定 / 陷阱清单

- **UNKNOWN**：`maxWorstFrameMs` / `maxLongTaskWorstMs` 的比较代码不在本页（harness 只提供 `window.__metrics`）。
- **未检查项**：`#dsh-ac-live` 的 `role="status"`（`keyboardEsc` 只查存在 + 文本非空）。
- **未检查项**：`data-ac-fresh`、`data-ac-pinbox`、`data-ac-pos`、`data-ac-on` —— `data-ac-on` 只由 `pinOf()` 合成返回（来自 `data-ac-pinned`），**不是** DOM 契约。
- **恒真**：`dbg2`、`zzProbe` 永远 `ok:true`；只产出 detail。
- `hoverPreview` 只要求预览文本非空，**不**比对问题原文。
- `stopRestores` 与 `stopClearsChrome` 都在 `__acStop()` 后立刻 `dispatchEvent(resize)`，即**停用后不得有延迟任务把 UI 复活**。
- 折叠行 📌 是"画"出来的（行背景图 + `::after` 内缩），没有按钮节点；所有图钉几何阈值基于该模型（折叠行 22×22 @ `row.left+100`，展开行 16×16 贴气泡左缘）。
- 需要 `data-ac-time` 才能让合成图钉落到 `row.left+100`（`pinGeometry` 要求 `br.left-row.left >= 96`），故"折叠行必须带时间戳"是几何前提而非仅展示需求。
- `motionHold` 用 `overflowAnchor='none'` 作为"应用动画窗口"的信号——插件必须据此暂停折叠，而不是只看 MutationObserver。

## 附录 B · v4 实现变化（契约本身未改）

- 🔍 入口在「无轮次（首页 / 空会话）」时被**移除**而不是隐藏：`find-only-on-session` 检查项
  `document.getElementById('dsh-ac-find') === null`，且全程 `documentElement.style` 上没有 `--ac-find-*` / `--ac-q-*`。
- 空闲扫描 1 000 ms；仍走签名快速返回，`idle-skip` 改为先清跨场景持久化、等状态静止（连续两次采样 passes 不变且折叠到位），再从静止点起测 3 200 ms：`delta` 必须为 0、folded/turns 不变，且静止点须满足 `f0 === t0-1 && t0 >= 2`。
- 滚动静默窗口内不改判展开目标（`scroll-jank` / `scroll-up-keeps-expansion` 依赖此条）；
  该窗口只由 `scroll` / `wheel` 事件续期，最多 160 ms。
- `pinScrollReads` / `pinSyncReads` / `noScrollWrites` 口径与 v3 相同；重写后全量跑两遍无预算告警。

