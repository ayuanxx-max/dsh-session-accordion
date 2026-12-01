# spec-behaviors — 行为清单（供重写实现，不读原源码）

> [!warning] 适用范围：本文的部分章节记录 1.x–2.x（`@local/auto-collapse` 血统）的内部结构，其中 `startSampler()` 的 rAF 自我续命、`idleTick()` 的 `setInterval(1500)` 在 3.x 已全部移除——3.x 是静态实现（事件驱动 + 单次 `setTimeout(0)` 合帧，无自调度）。当前行为以 `client.js` 与 `docs/feature-map.md` 为准；本文只作历史参考。

对象：`client.js` 3.1.2（2,485 行，单 IIFE，`window.__ModuleLoader__.load({ id: 'dsh-session-accordion', factory() {...} })`）。
导出 `{ inject: [], apply(ctx) }`：`apply` 里 `start()`；若 `ctx.effect` 存在则注册清理回调 `() => stop()`（`disposeHooked` 只注册一次，注册抛错回滚标志）；再 `installWithdrawGuard(ctx)`。`index.js` 只有空的 `apply()`，`cordis.patch.yml` 只负责把 bundle 装进 profile，`dsh.client` = `{ platform: 'web', immediately: true, inject: [] }`。
`client.js` 第 21 行有 `'use strict'`（全文件一处）：`lastPinFlow` / `lastPinRows`（`applyInner` 尾部与 `quietNow` 早退分支各赋一次）是**隐式全局** `window.*`，从未 `let` 声明；重写时声明为模块内 `let` 即可，行为等价。

## 0. 单例与选择器常量

- `window.__acOwner === true` → factory 立即返回 `{ inject: [], apply: function () {} }`，什么都不装；否则立刻 `window.__acOwner = true`。该标记只在 `stop()` 末尾置回 `false`（不是删除）。
- `STYLE_ID = 'dsh-auto-collapse-style'`（`<style>` id）；`FLOW_SEL = '[data-slot="conversation.chat.flow"]'`；`ITEM_SEL = '[data-chat-turn]'`。二者是上游非公开契约。
- `findFlow()`：对每个 `FLOW_SEL` 打分 `visible * 1000 + rows.length`，`visible` 只数前 **8** 行的 `getClientRects().length > 0`，取最高分；一个都没有 → 第一个 `ITEM_SEL` 的 `parentElement`；再没有 → `null`。
- `groups(flow)`：只看顶层行（`el.closest(ITEM_SEL) === el`），按 `data-chat-turn` 首现顺序建 `[{id, items}]`；空 id 跳过；读属性抛错 → `console.warn('[auto-collapse] row unreadable', err)` 后 `continue`。

## 1. 配置与总开关

- 存储键 `dsh-ac-config`（`localStorage`，JSON）。启动 `CFG = Object.assign({}, DEFAULTS, JSON.parse(raw))`，解析失败静默用默认值。
- `DEFAULTS = { timeline: true, pin: true, memory: true, search: true, forkchip: true, guard: true, incremental: true, i18n: 'auto', theme: 'auto' }`。调试开关 `localStorage['dsh-ac-debug'] === '1'` 只在 factory 求值时读一次。
- `window.__acConfig(next)`：非对象入参只读取并返回副本；对象入参 → 浅合并 → `sigGen += 1` → 写回 `localStorage['dsh-ac-config']`（写失败只在本会话生效）→ `ensureStyle()` → `applyTheme()` → `apply(true)`（抛错则 `schedule()`）→ 返回副本。
- 开关效果：`timeline:false` 不插日期头（`applyDays` 删掉已有 `[data-ac-day]`）且不显示预览；`pin:false` 使 `isPinned()` 恒 false、`paintPins` 清空 pin 属性、`togglePin` 直接 return；`memory:false` 使 `loadMem` 不读、`saveMem` 不写（但 `loadMem` 仍会重置 `memKey`/`pinned`/`savedState`）；`search:false` 不建 🔍 与搜索框、快捷键失效；`forkchip:false` → `forkInfo()` 为 null → 徽标移除；`incremental:false` 关掉行级跳过；`i18n` 只认 `'zh'|'en'`（其它走检测）；`theme: 'light'|'dark'` → `<html data-ac-theme>`，其它值移除该属性；`guard:false` 不再安装内核补丁（已装的不会撤销，§19）。
- 总开关 = `window.__acStop()` / `window.__acStart()`。`__acStop`/`__acStart`/`__acForget`/`__acReport`/`__acConfig` 等全局在 `stop()` 后**仍然存在**。

## 2. i18n

- `lang()`：`CFG.i18n` 为 `zh`/`en` → 直接返回；否则依次取 `document.documentElement.lang` → `document.body.lang` → `navigator.language` → `navigator.userLanguage`，首个匹配 `/^zh/i` → `'zh'`，`/^en/i` → `'en'`；全不匹配或取值抛错 → `'zh'`。
- `t(key)`：`STRINGS[lang()][key]`，缺失退回 `STRINGS.zh[key]`，再缺失退回 `key` 本身。
- 字典（`zh` / `en`，按组）：`pin` 钉住/Pin，`unpin` 解除钉住/Unpin，`expand` 已展开/expanded，`collapse` 已收起/collapsed，`turn` 第/turn，`turnUnit` 轮/（空串）。
- `search` 搜索提问/Search prompts，`searchHint` 输入关键词 · Enter 下一个 · Esc 关闭/Type to filter · Enter next · Esc close，`searchLabel` 按提问内容过滤折叠行/Filter folded turns by prompt text，`noMatch` 无匹配/No match。
- `pinLabel` 把这一轮钉住，新消息不再折叠它/Pin this turn so new messages keep it open，`preview` 点击展开/Click to expand，`fork` 分叉/Fork，`turns` 轮/turns，`today` 今天/Today，`yesterday` 昨天/Yesterday，`earlier` 更早/Earlier。
- `searchHint`、`turns`、`turnUnit` 当前**无任何引用**（保留键）。中文判断靠 `t('turn') === '第'` 决定 `第 N 轮` / `turn N` 的拼法。
- `window.addEventListener('languagechange', onLangChange)` → `safeApply(true)`（强制重量一次，否则行缓存签名会挡住按钮/提示文案更新）。

## 3. 时间

`data-ac-time` 只可能是三种形态：`YYYY-MM-DD HH:mm`（16 字符，主路径；月日来自真实时钟文本时按当前年补齐，跨年靠「未来日期退一年」推断）、`HH:mm`（5 字符，原生文本只有时分）、`normalizeClock` 兜底截断串（>24 字符取前 24 + `…`）。空串 = 取不到 → 不写该属性，CSS 用 `:not([data-ac-time])` 让时间胶囊消失并把摘要左移。

- `pad2(v)`：`v < 10` 补 `'0'`。`timeZoneOf()`：读 `window.__dshAccordion.timeZone`（必须非空字符串才生效）。
- `fmtTime(value)`：`undefined`/`null` → `''`；`Date` → `getTime()`；`number` → **`value < 1e11` 视为秒（×1000），否则毫秒**（即“old ms”兜底：≈1973-03 之前的数字按秒解释）；其它 → `new Date(String(value)).getTime()`；`!isFinite(ms)` 或 `isNaN` → `''`。
- `fmtTime` 有时区覆盖时用 `Intl.DateTimeFormat('en-CA', {timeZone, month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false}).formatToParts` 拼 `MM-DD HH:mm`，再用 `/^[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}$/` 校验；不合法或 Intl 抛错 → 回落本地时区。
- `fmtTime` 本地分支：`pad2(month+1) + '-' + pad2(date) + ' ' + pad2(hours) + ':' + pad2(minutes)`。
- **一轮的时间戳怎么来**（`stampOf(user, bubble)`，两参均来自 `pick()`）：① `clock = clockText(user)`——在**提问行**内找第一个非空 `trim()` 文本的 `[class*="_timeStart"],[class*="_timeEnd"]`；② `stampCache.get(user)` 命中且 `cached.clock === clock` 直接返回（避免每帧沿 fiber 回溯）；③ `fromFiber = fmtTime(fiberTime(bubble !== null ? bubble : user))`——**优先用气泡节点**摸 fiber；④ `stamp = fromFiber || normalizeClock(clock)`，写缓存 `{clock, stamp}` 后返回。
- `fiberTime(el)`：在 `Object.keys(el)` 里找以 `__reactFiber$` 或 `__reactInternalInstance$` 开头的键作起点，沿 `.return` 向上最多 **40** 层；每层读 `memoizedProps`：`props.node.data.time !== undefined` → 返回之；否则 `typeof props.time === 'number'` → 返回之。找不到返回 `undefined`。
- `normalizeClock(text)`：`/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2})[:：](\d{2})/` → 原样保留完整年月日；`/(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/` → 补当前年（用 `new Date(2024, mm-1, dd)` 往返校验月日真实存在，非法则原样截断返回；该月日晚于今天则退一年）；`/^(\d{1,2})[:：](\d{2})/` → `HH:mm`（只有时分，不编造日期）；否则 `length > 24 ? slice(0,24) + '…' : value`。
- 时间只用于显示与日期分组，**不参与排序**；顺序永远以 DOM 顺序为准。

## 4. 摘要提取 `summaryOf(bubble, fallback)`

- `source = bubble !== null ? bubble : fallback`；`source === null` → `''`。`raw = source.textContent`；`textCache.get(source)` 命中且 `cached.raw === raw` → 直接返回（流式时最热的一次短路）。
- 否则 `cloneNode(true)`（抛错退化为不克隆），在**克隆体**上删掉 `[class*="_actions"],[class*="_action"],[class*="_toolbar"]`，取 `textContent` → `replace(/\s+/g,' ').trim()` → 超 **180** 字符则 `slice(0,180) + '…'`，写缓存 `{raw, text}`。
- **等长摘要为什么稳定**：摘要只取**提问气泡**，与回答/过程无关；且 180 字符后截断——正文继续变长时 `text` 内容与长度都恒定。行签名 `head` 含 `body`，故流式期间 `head` 不变 → 命中增量跳过，整行零 DOM 写入。这是“流式不卡”的主机制。
- 折叠行正文为空时用字面量 `'（无正文）'`（中文全角括号，**不随语言切换**）。`summaryOf` 也被 `__acReport()` 用来取前 60 字。

## 5. 折叠模型（`applyInner`）

### 5.1 每趟开头的守卫（顺序不可乱）

① `quietNow = force !== true && Date.now() < scrollQuietUntil`；为真时仍做一次 `paintPins(lastPinFlow)`（受 `pinsSyncAllowed()` 门控），`window.setTimeout(schedule, Math.min(400, scrollQuietUntil - Date.now() + 40))`，然后**继续往下跑**。
② `ensureStyle()`；`DBG.counters.pass += 1`。
③ `flow = findFlow()`；`null` 或 `!isConnected` → `rFlow += 1`、`dropSeen()`、`hiddenSince = 0`、返回 0。
④ `list = groups(flow)`；空 → `rEmpty += 1`、`dropSeen()`、返回 0。
⑤ `hasVisibleRow(flow)`（前 **40** 行里任一 `getClientRects().length > 0`）为假 → 记 `hiddenSince` 首次时刻、返回 0（保留状态）。
⑥ `hiddenSince !== 0 && Date.now() - hiddenSince > 1500` → `resetState()`；随后 `hiddenSince = 0`。
⑦ 动效门（§14）挡住 → 返回 0。⑧ `prevFirstId`/`prependAt` 与锚点准备（§15）。⑨ 会话 key 与记忆（§6）、`trackExpanded`（§7）。

### 5.2 展开判定与属性

`expanded = group.id === expandedId || isPinned(group.id)`，`isPinned(id) = CFG.pin === true && pinned.has(id)`。**钉住即展开**，钉住态不需要 `expandedId` 参与——这也是“取消钉住必须把 `expandedId` 一起收掉”的原因（§8）。

| 属性 | 展开态 | 折叠态 |
| --- | --- | --- |
| `data-ac-user` | `"1"` | `"1"` |
| `data-ac-hidden` | 移除 | 提问行从不加 |
| `role` / `tabindex` | `button` / `0` | `button` / `0` |
| `aria-expanded` | `"true"` | `"false"` |
| `data-ac-line` | 移除 | `"1"` |
| `data-ac-text` | 移除 | `body`（摘要串） |
| `data-ac-time` | 移除 | `stamp`；空串则移除该属性 |
| `data-ac-fresh` | 由折叠转展开那一刻短暂 `"1"` | — |

- `aria-label` = `(t('turn') === '第' ? '第 ' + (i+1) + ' 轮' : 'turn ' + (i+1)) + (stamp ? ' · ' + stamp : '') + (body ? ' · ' + body.slice(0,60) : '')`，`i` 为本趟 0 基序号。
- 全部写入走 `setAttr(el, name, value)`：值相同**不写**（`stats.writes` 只在真写时 +1）；要清除直接 `removeAttribute`。
- **折叠**作用于该轮除提问行外的所有节点：`data-ac-hidden="1"` → `display:none!important`。提问行本身靠 CSS 画成一行（`height:2em` + `::before` 时间胶囊 + `::after` 摘要），行内子节点 `visibility:hidden`（**保布局盒**，避免滚动条抖动）。
- 展开恢复：摘掉 `data-ac-hidden` 并对该节点 `markFresh()`（`data-ac-fresh="1"`，`setTimeout` **200ms** 后移除；CSS 动画 `.16s`）。

### 5.3 `rest` 节点与增量跳过

`pick(group)` → `{process, user, rest}`：`process` = 最后一个 `data-chat-flow-kind="turn-process"` 节点且**优先**选内部有 `button[aria-expanded]` 的那个（核心原生折叠开关）；`user` = 第一个非 process、内部有 `[class*="_bubble"]` 的元素 → 退化为第一个非 process → 再退化 `items[0]`；`rest` = 该组所有 `items` 除 `user` 外的全部（**含 process**）。一个 turn 在 DOM 里可能多行（过程节点 + 消息节点），同 `data-chat-turn` 归一组。

- 展开时对 `rest` 逐个移除 `data-ac-hidden`（原本有才 `markFresh` 且 `stats.writes += 1`）；折叠时逐个 `setAttr(el,'data-ac-hidden','1')`。
- `head = (expanded ? '1' : '0') + '|' + stamp + '|' + body + '|' + parts.rest.length + '|' + sigGen`。
- 跳过条件（同时满足）：`CFG.incremental !== false`、`lastRest.get(user) === parts.rest[0]`、`rowState.get(user) === head + '|1'`。跳过时 `stats.skipped += 1; continue;`——该行当趟**一个属性都不碰**。否则 `lastRest.set(user, parts.rest[0])`、`rowState.set(user, head + '|1')` 后正常写。
- `sigGen` 在 `__acConfig()` 时自增，强制全量重绘。单行异常隔离：整段行处理包 `try/catch`，失败 `console.warn('[auto-collapse] row skipped', err)` 后 `continue`，不许中断整趟。

### 5.4 三态语义

**expanded** = 正文可见的轮次（屏幕上一个，或另加被钉住的若干个），`data-ac-line` 不存在。**folded** = `data-ac-line="1"`，整轮只显示 2em 一行。**fresh** = 刚从折叠变展开的那一趟，用于淡入（`prefers-reduced-motion: reduce` 下关闭）。**默认（最新一轮展开）**由 `trackExpanded` 决定。**`userFolded`** = 用户主动把唯一展开的那条也收起来了（点它 / Esc / 取消钉住）；为 `true` 时 `trackExpanded` **不再**自动指向最新一条，只有 `realSwitch`（真换会话）或 `isAppend`（新轮追加）会清掉它。

## 6. 会话身份与记忆

- `sessionIdOf()`：查 `[data-ft-session][aria-current="true"],[data-ft-session][data-active="true"]`，按序试属性 `data-session-id`、`data-session`、`data-ft-session`、`data-id`、`id`，取第一个 `String(v).length >= 6` 的，返回 `'id:' + v`；拿不到返回 `''`。
- `sessionKey(flow)`：① `stable = sessionIdOf()` 非空 → `'ac:' + stable`；② 否则 `title` = 活动侧栏行 `textContent`（`\s+`→空格、`trim()`、`slice(0,60)`），空则 `document.title` 同法；③ 剥掉漂移尾巴 `title.replace(/[\s·|]*(刚刚|\d+\s*(秒|分钟|分|小时|天|周|个月|年|s|m|h|d|min|sec|hr)(\s*(前|ago))?)/gi,' ').replace(/\s+/g,' ').trim()`；④ `seed = title + '|' + location.pathname`；⑤ djb2 `hash = 5381; hash = ((hash << 5) + hash + ch.charCodeAt(i)) | 0`；⑥ 返回 `'ac:' + (hash >>> 0).toString(36)`。
- **绝不能**把“第一行文字”算进 key（上滚 / 虚拟滚动 / 加载更早都会换首行 → key 漂移 → 误判换会话）。
- 存储键 `'dsh-ac-mem:' + key`，实际形如 `dsh-ac-mem:ac:id:<v>` 或 `dsh-ac-mem:ac:<base36>`。值（JSON，**无 version 字段**）：`{"expanded": <turnId|null>, "pinned": ["<turnId>", ...]}`；兼容性只靠形状判断 `typeof data === 'object' && Array.isArray(data.pinned)`，`expanded` 用前必须校验 `ids.indexOf(String(...)) !== -1`。
- `memStore.get/set` 包 `localStorage` try/catch，失败退化为模块内 `Map`（私密模式）；退化**静默**（用户以为记住了，其实只在本页有效）。
- `loadMem(key)`：`memKey = key`；`pinned = new Set()`；`savedState = ''`；`CFG.memory !== true` → 返回 null；否则 `JSON.parse` 并把 `data.pinned` 全部 `String()` 塞进 `pinned`；返回 `data`（解析失败 null）。
- `saveMem()`：① `CFG.memory !== true || !memKey` → 返回；② **`expandedId !== null && seenIds.length > 0 && seenIds.indexOf(expandedId) === -1` → 返回**（目标不在当前列表就不落盘，P0#1 的修复）；③ `snapshot = JSON.stringify({expanded: expandedId, pinned: Array.from(pinned)})`；④ 与 `savedState` 相同 → 返回；⑤ 写存储并更新 `savedState`。
- `window.__acForget()` = `forgetAll()`：清 `expandedId`、`seenIds`、`seenNodes`、`disjointSince`、`userFolded`、`DBG.lastExpanded`、`lastLayoutSig`（模拟一次真·首屏；不动存储、不动 `pinned`）。
- 恢复时机：`key !== memKey` 时 `restored = loadMem(key)`（`keyChange += 1`，`dbg('KEY a -> b')`）；**只有 `switchedNow === true` 且 `restored.expanded` 非空且它在当前 `ids` 里**才 `expandedId = String(restored.expanded)`（`memRestore += 1`）。同会话内 key 抖动一律不恢复。

## 7. `trackExpanded(list)` —— 唯一展开目标的决策

输入按 DOM 顺序的 `[{id, items}]`；记 `ids`、`last = ids[ids.length-1]`、`prev = seenIds`。

1. `ids.length === 0` → 原样返回。
2. `overlap` = 新 id 里任一出现在 `prev` 中。`disjoint = !overlap && prev.length >= 1 && ids.length >= 1`（**两边各 ≥1**，不是 ≥2 —— P0#1 的修复）；`disjoint` 首次为真记 `disjointSince`，否则清零。
3. `awayNow = Math.max(0, sc.scrollHeight - sc.scrollTop - sc.clientHeight)`，`sc = chatScrollerFor(flowRef) || scrollWatchedHost`，取不到按 0。
4. `keyNow = sessionIdOf() || ''`；`keyMoved = keyNow !== '' && lastTrackKey !== '' && keyNow !== lastTrackKey`；随后 `lastTrackKey = keyNow`。
5. `realSwitch = disjoint && Date.now() - disjointSince >= 120 && awayNow <= 48 && (keyNow === '' || keyMoved)`。
6. `realSwitch` → `switchedNow = true`；`userFolded = false`；`expandedId = last`；`seenIds = ids`；`disjointSince = 0`；重建 `seenNodes`；返回 ids。
7. 否则**只允许两种自动改目标**：`expandedId === null && userFolded !== true` → `last`；`isAppend(prev, ids)` → `last`。其余（虚拟卸载、加载更早、整批重建、key 抖动、闪空）一律**保持不动**。
8. `if (!disjoint) seenIds = ids;`（不交集时不覆盖参照系，等时间窗定性）；重建 `seenNodes`（写而从不读，遗留）。

三道时间/位置锁的作用：`120ms`（≈两帧）滤掉首屏与 React 整批重建；`awayNow <= 48` 要求“停在底部”，滤掉“往上滚 + 加载更早”；`keyMoved` 要求侧栏会话 id 真变，滤掉同会话内的整批换批。`isAppend(prev, ids)` = `prev.length > 0 && ids.length > prev.length` 且 `prev` 是 `ids` 的前缀。`applyInner` 在 `trackExpanded` 后再补一刀：若 `force !== true && beforeExpanded !== null && Date.now() < scrollQuietUntil && ids` 仍含 `beforeExpanded` 而目标已变 → **改回** `beforeExpanded`（`keepDuringScroll += 1`）；滚动期间不许换展开目标。`resetState()` 清 `prevFirstId = null`、`prependAt = 0`、`expandedId = null`、`seenIds = []`、`seenNodes = []`、`disjointSince = 0`、`userFolded = false`（`reset += 1`）。`dropSeen()` 只清 `seenNodes`，**绝不清 `seenIds`**（flow 闪空一帧不能丢参照系）。

## 8. 钉住（pins）

- 状态：模块内 `pinned: Set<string>`（turnId），持久化见 §6。
- 视觉**全由 CSS 画，DOM 里零新增节点**：折叠行的图钉是 `background-image`（`100px center`，无 `data-ac-time` 时 `12px center`，`background-size: 22px 22px`）；可钉未钉 → 灰钉（`#9aa0a6`）；已钉 → **红钉（`#e5484d`）且斜置 45°**（斜置写在 SVG 内部的 `rotate(-45 12 12)`，背景图不参与布局）；钉住时该轮**每一行**都带 `data-ac-pinned`，每行一条 `box-shadow: -2px 0 0 0 var(--dsw-alias-brand-primary)` 竖线，所以竖线覆盖提问与回答两端；取消钉住后属性撤掉，折叠行回到灰钉直立。
- 为什么不用真按钮：真机应用是虚拟列表（行元素被回收去显示别的轮次），插进去的按钮会变残影（“一圈两个 📌”就是这么来的）；属性画法没有残影。
- `paintPins(flow)`（**只遍历 `flow.children`**）：① `id = row.getAttribute('data-chat-turn')`，null 跳过，读抛错 `continue`；② `folded = row.getAttribute('data-ac-line') === '1'`（读抛错 `continue`）；③ `isOn = CFG.pin === true && pinned.has(id)`；④ `hasBubble = folded || (isOn && row.querySelector('[class*="_bubble"]') !== null)`；⑤ `(!isOn && !folded) || (isOn && !hasBubble)` → 移除 `data-ac-pinable`/`data-ac-pinned`/`data-ac-pinlabel` 并 `continue`；⑥ 否则 `data-ac-pinable="1"`、`data-ac-pinlabel = isOn ? t('unpin') : t('pin')`，`isOn` 时 `data-ac-pinned="1"` + `aria-pressed="true"`，否则移除两者。
- 一个 turn 有两行时钉只画在“带气泡的那一行”（折叠时带 `data-ac-line`，展开时内部有 `_bubble`）；过程节点两样都不是，不画。
- **命中带** `pinRowAt(target, event)`（只在点击那一刻量一次矩形）：`row = target.closest('[data-ac-pinable="1"]')`，null → 返回；`event.button` 存在且非 `0` → 返回；`x = event.clientX - row.getBoundingClientRect().left`；展开态（无 `data-ac-line`）→ 命中 `0 <= x <= 30`；折叠态 → `left = row.hasAttribute('data-ac-time') ? 100 : 12`，命中 `left - 2 <= x <= left + 24`（22px 图钉两侧各 2px 容差）。
- `togglePin(id)`：① `CFG.pin !== true || !id` → return；② 翻转 Set，`on = pinned.has(id)`；③ **若变为未钉住且 `expandedId === id` → `expandedId = null; userFolded = true;`**（否则该行会一直张着）；④ 对 `document.querySelectorAll('[data-chat-turn="'+id+'"]')` 每行写 `data-ac-pinlabel`（`on ? t('unpin') : t('pin')`），`on` 时加 `data-ac-pinned="1"` + `aria-pressed="true"`，否则移除；⑤ `saveMem()`；`safeApply(false)`（**不是 force**）。
- 点击派发顺序（document capture `click`）：① `.dsh-ac-pin`（读 `data-ac-for` → `togglePin`；遗留节点，当前无代码创建）→ ② `pinRowAt` 命中 → `togglePin` → ③ `target.closest('a,button') !== null` 直接放弃 → ④ `[data-ac-line="1"]` 行 → `toggle()` → ⑤ `[data-ac-user="1"]` 行，若非空选区（`String(window.getSelection()).length > 0`）放弃，否则 `toggle()`。①②④⑤ 都 `preventDefault()` + `stopPropagation()`。
- `toggle(el)`：`id = data-chat-turn`；`isPinned(id)` → **直接 return（钉住的行点不动）**；`expandedId = expandedId === id ? null : id`；`userFolded = expandedId === null`；`apply(true)`；`announce((expandedId === id ? t('expand') : t('collapse')) + ' · ' + id)`。
- `pinsSyncAllowed()`：`now < scrollQuietUntil` 且距上次 pin 同步 `< 90ms` → false；否则记时间返回 true。每趟调用点是 `if (!quietNow || pinsSyncAllowed()) paintPins(flow)`，且**放在日期头与分叉徽标之后**（这两者让所有行下移，先画就整体错位——真机“图标乱放”根因之一）。

## 9. 日期头（day headers）

- 分组键 `dayKeyOf(stamp)`：`/^\d{4}-\d{2}-\d{2}[ ]/` → `'YYYY-MM-DD'`；不匹配（含空串、纯 `HH:mm`、无年旧值）→ `'u'`。
- 标签 `dayLabel(key)`：`'u'` → `t('earlier')`；取 `key.slice(5)`（`MM-DD`）与今天比较 → `t('today')`；与昨天（`Date.now() - 86400000`）比较 → `t('yesterday')`；否则显示 `MM-DD`。
- 节点 `div.dsh-ac-day`，`data-ac-day="<key>"`，`textContent` = 标签；**插入到该天第一轮的 `user` 行之前**，且要求 `before.parentNode === flow && node.nextSibling !== before`（否则 `insertBefore` 抛 `NotFoundError` 会让整趟中断 → 半边折叠 + 视口跳动）。
- 幂等：先按 key 沿用已存在的 `[data-ac-day]`（`used` 数组防重复占用），缺的才新建；文字不同才改 `textContent`。
- 可见性：从该头数到下一个 `[data-ac-day]` 之前的元素子节点，跳过 `data-ac-filtered="1"` 的；`visible === 0` → `node.style.display = 'none'`，否则清空。
- 删除：只删“悬空”的头（其后第一个元素子节点为 `null`、或是另一个日期头、或已不在 `flow` 里）；`rendered` 暂时不完整时**不删**（删了又插 = 上下跳）。
- 触发：`layoutSignature(rendered, pinnedIds)` 变了才调 `applyDays`。签名 = `String(expandedId) + ':' + rendered.length` + 每个“天变化点”`' d' + key` + 每个 `' p' + pinnedId`（`pinnedIds = Array.from(pinned).sort()`）。**签名不含配置位** → `__acConfig({timeline:false})` 后日期头要等下一次签名变化才消失（hazard）。
- 插入量小，直接依赖浏览器原生滚动锚定（`overflow-anchor: auto`），**不延后补**。

## 10. Hover 预览

- 容器 `div#dsh-ac-preview.dsh-ac-preview[role="tooltip"]`，`position:fixed; z-index:9999`，追加到 `body`；`ensurePreview()` 惰性创建，被摘掉则重建。
- 内容（每次重建先 `textContent = ''`）：`div.dsh-ac-pv-head` ← `data-ac-time`；`div.dsh-ac-pv-body` ← `data-ac-text`（**> 300 字符截断 + `…`**，CSS `white-space:pre-wrap; word-break:break-word; max-height:9em`）；`div.dsh-ac-pv-hint` ← `t('preview')`。
- 定位（`fixed`，不跟滚动）：`style.display='block'` → 量 `row.getBoundingClientRect()` 与 `el.offsetHeight` → `left = Math.max(8, rect.left)+'px'`；`top = Math.max(8, rect.top - h - 6)+'px'`（贴行上方 6px）；`maxWidth = Math.max(240, Math.min(520, rect.width * 0.9))+'px'`。
- 时机（`mouseover`，document capture）：① 命中 `[data-ac-line="1"]` 行，否则 `hidePreview()` 返回；② `Date.now() < scrollQuietUntil` → **抑制**（`pvSupp += 1`）+ `hidePreview()` + 返回（滚轮让行从指针下滑过也会触发 mouseover，不能因此弹预览）；③ `previewFor === row` → 返回；④ `previewPending = row`，清旧 timer，`setTimeout(..., 160)`；⑤ 回调再校验 `previewPending === row`、`row.isConnected`、仍不在静默期、`previewFor !== row`，才 `showPreview(row)`。
- 收起（`mouseout`）：目标仍在同一行内（`row.contains(relatedTarget)`）不处理；否则清 `previewPending`、清 timer、`hidePreview()`。任何滚动（`noteScroll`）、`stop()`、`CFG.timeline !== true` 的 `showPreview` 都会隐藏/跳过。`hidePreview` 是模块级 `let` 函数（`noteScroll` 在其之前定义）。

## 11. 分叉徽标

- `forkInfo()`：`CFG.forkchip !== true` → null。遍历 `document.querySelectorAll('[data-ft-session]')` 找活动行：`aria-current="true"` 或 `data-active="true"`，或其**后代**里有其中之一，或 `titleMatches(row)`。
- `titleMatches(row)`：行文本（`\s+`→空格、trim）包含 `document.title` 去掉 `/\s+[—–-]\s+DeepSeek Harness.*$/` 后缀后的标题；标题空则 false。
- 命中后读 `data-ft-depth` = `Number(... || 0)`；**`depth > 0` 才算分叉**，否则 null。返回 `{depth, title: 行文本 slice(0,40), row}`；`title` 若 `forkTitle()`（标题去后缀）非空则改用 `forkTitle()`。
- `applyForkChip(flow)`：`chip = flow.querySelector('.dsh-ac-fork')`；`info === null` → 移除 chip 并返回；无 chip → `createElement('div')`、`className='dsh-ac-fork'`、`role='note'`、`insertBefore(chip, flow.firstChild)`。
- 文本：`'↳ ' + t('fork') + ' · L' + depth + (title ? ' · ' + title : '')`（例 `↳ 分叉 · L2 · 上一轮会话` / `↳ Fork · L2 · …`）；`title` 属性 = `t('fork') + ' · L' + depth + ' · ' + title`。始终保证 chip 是 `flow.firstChild`。
- 独立签名 `forkSig = info === null ? 'none' : 'L' + depth + '|' + String(title)`；变了才 `applyForkChip`，不受 `layoutSame` 影响。`stop()` 后 `.dsh-ac-fork` **不被移除**。

## 12. 搜索

### 12.1 入口按钮 `#dsh-ac-find`

- 节点 `button#dsh-ac-find.dsh-ac-find`，`type="button"`，`textContent='🔍'`，`aria-label = t('searchLabel')`，`aria-pressed = searchOpen ? 'true' : 'false'`，`title = t('search') + ' (Ctrl+Shift+K)'`，追加到 `body`。
- 存在条件：`CFG.search === true` **且** `sessionHasTurns()`（`findFlow()` 存在、`isConnected`、内部有 `[data-chat-turn]`——首页/新建/设置页不给入口）。不满足时：移除按钮；若搜索开着则 `searchOpen=false; query=''` 且 `#dsh-ac-search` 设 `display:none`；再 `clearFindGeom()`。
- 点击：`preventDefault()` + `stopPropagation()`，`searchOpen ? closeSearch() : openSearch()`。`ensureFindButton()` 在每次 `apply()` 末尾都调一次。

### 12.2 几何 `placeFind()`（一次性测量 → 写 5 个 CSS 变量）

- 守门：`CFG.search !== true || sessionHasTurns() !== true` → `clearFindGeom()` 返回（`start()` 的延时调用与 `resize` 都走这条路，非会话页不留任何定位变量）。
- 找箭头 `findSendButton()`：先 `measureSend(sendBtnCache)` 沿用上一趟的箭头；`measureSend` 校验 = 已连接 + `18 <= w <= 64` + `18 <= h <= 64` + `r.top >= innerHeight * 0.6`。全量兜底：遍历所有 `button`（跳过 `#dsh-ac-find`），同样尺寸/位置条件且 `innerWidth - r.right <= 150`；取 `right` 最大者，相同则 `top` 更大者（最靠右下）。
- 找到箭头：`size = Math.round(Math.min(40, Math.max(22, r.height)))`；`center = r.top - 6 - size / 2`（**贴箭头正上方 6px**）；`right` 初值 `Math.round(vw - r.right)`（右缘对齐）；在箭头所在工具条（`sendBtnCache.parentElement`，否则 `document.body`）里扫 `button` 避让，跳过箭头本身、`#dsh-ac-find`、`.dsh-ac-pin`、任何 `closest(ITEM_SEL)` 或 `closest(FLOW_SEL)` 的按钮（会话流里的按钮会随滚动经过输入框那一格，当邻居会让入口左右漂）；只考虑 `w,h >= 12`、`|br.top + br.height/2 - center| <= size`、且与槽位水平重叠（`br.right > slotLeft + 1 && br.left < slotRight - 1`）的，命中则 `right += Math.round(slotRight - br.left) + 6`；**最多 3 轮**（`shift <= 0` 即停）。
- 该扫描缓存：`base = round(r.left)+'|'+round(r.top)+'|'+size+'|'+vw+'|'+vh+'|'+bar 里 button 数`；`base` 未变则 `right = lastFindRight`（“箭头几何 / 工具条按钮数”真变才扫）。
- 写变量（`document.documentElement.style`）：`--ac-find-right: right+'px'`；`--ac-find-bottom: round(vh - center - size/2)+'px'`；`--ac-find-size: size+'px'`；`--ac-q-right: (right + size + 8)+'px'`（搜索框在按钮**左侧**就地展开）；`--ac-q-bottom: round(vh - center - 15)+'px'`。几何串 `[round(r.left), round(r.top), size, right, bottom, qBottom].join('|')` 与 `lastFindGeom` 相同则**一个变量都不写**。
- 找不到箭头（几何串用哨兵 `'d'` 去重）：`--ac-find-right:26px`、`--ac-find-bottom:150px`、`--ac-find-size:28px`、`--ac-q-right:74px`、`--ac-q-bottom:150px`（与 CSS 的 `var(...,26px)` 默认值一致）。
- `clearFindGeom()`：移除上述 5 个变量，清 `lastFindGeom`/`lastFindBase`/`lastFindRight`/`sendBtnCache`。
- 调用时机：`start()` 后 `setTimeout(placeFind, 900)` 与 `2600`；`window resize` → `onResize()`（`placeFind()` + `schedule()`）；每次 `ensureFindButton()`；`__acStop()` 经 `restoreDom()` 全清。

### 12.3 搜索框 `#dsh-ac-search`

- 节点 `div#dsh-ac-search.dsh-ac-search`：`position:fixed`、`right:var(--ac-q-right,74px)`、`bottom:var(--ac-q-bottom,150px)`、`z-index:2147483001`、默认 `display:none`（打开 `flex`）。内联 HTML 逐字：

```html
<input type="search" class="dsh-ac-q" autocomplete="off" spellcheck="false" /><span class="dsh-ac-count"></span><button type="button" class="dsh-ac-close" aria-label="Close">×</button>
```

- `input.dsh-ac-q`：创建时 `aria-label = t('searchLabel')`；每次 `openSearch` 设 `placeholder = t('search')`。`input` 事件 → `query = String(value || '')`、`matchIdx = 0`、`schedule()`。`keydown`：`Enter` → `preventDefault()` + `focusMatch()`；`Escape` → `preventDefault()` + `closeSearch()`；两者 `stopPropagation()`。
- `span.dsh-ac-count`：`query === ''` → 空串；`matches.length === 0` → `t('noMatch')`；否则 `(Math.min(matchIdx, len-1) + 1) + '/' + len`（此元素每趟由 `applyInner` 用 `document.querySelector('#dsh-ac-search .dsh-ac-count')` 更新）。`button.dsh-ac-close` → `closeSearch()`。
- `openSearch()`：① `CFG.search !== true` → return；② `searchReturn === null` 时快照 `{expandedId, top: scrollWatchedHost && scrollWatchedHost.isConnected ? scrollWatchedHost.scrollTop : null}`；③ `display='flex'`、`searchOpen=true`、`ensureFindButton()`、设 placeholder；④ `grab()` 在 **0 / 40ms / 160ms** 各抢一次焦点（`focus({preventScroll:true})`，抛错退回 `focus()`，再 `select()`；真机键盘打开后应用会把焦点抢回输入框）；⑤ `schedule()`。
- `closeSearch()`：① `searchOpen=false`、`query=''`、`ensureFindButton()`；② `display='none'`、清 input 值与计数；③ 取出并清空 `searchReturn`，还原 `expandedId = back.expandedId`；④ `back.top !== null && scrollWatchedHost.isConnected` → `scrollWatchedHost.scrollTop = back.top`（**全插件唯二写 `scrollTop` 处之一**，只发生一次）；⑤ `safeApply(true)`。
- `focusMatch()`：`matches.length === 0` → return；`id = matches[matchIdx % len]`；`matchIdx = (matchIdx + 1) % len`；`expandedId = id`；`safeApply(true)`；`document.querySelector('[data-chat-turn="'+id+'"]').scrollIntoView({block:'center'})`。
- 过滤属性（每趟在提问行重算，走 `setAttr`）：`query !== '' && !expanded` 时 `data-ac-filtered = matched ? '0' : '1'`（`'1'` → `display:none!important`），命中另加 `data-ac-hit="1"`（`box-shadow: inset 0 0 0 1px rgba(255,196,0,.55)`）且 id 进本趟 `hitNow`，未命中移除 `data-ac-hit`；否则两者都移除（**展开行永远不参与过滤**）。
- 匹配判据：`body.toLowerCase().indexOf(query.toLowerCase()) !== -1`——只搜**折叠行的摘要串**，不搜正文、不搜已展开行。
- `matches = query === '' ? [] : hitNow`（**每趟由 `hitNow` 整体重建，绝不做交集**——P1#5 的修复）；`matchIdx >= matches.length` → `0`。
- 快捷键：`(Ctrl|Cmd) + Alt + F` 或 `(Ctrl|Cmd) + Shift + K` → `preventDefault()` 开/关搜索（`CFG.search === true` 才生效）。`Ctrl+Shift+F` 与 `Ctrl+Alt+F` 会被应用自身抢（真机按下去弹的是应用的条），正式入口是 🔍，`Ctrl+Shift+K` 是备用。

## 13. 滚动侦测

- `scrollWatchedHost` = 认到的“真的在滚”的容器（供预览抑制、静默期、`awayNow`、`closeSearch` 还原）；`scrollWatched` 只是“监听已装”的布尔（`stop()` 置 `null` 以便 `__acStart` 重装）。
- `adoptScroller(target)`：从事件目标向上最多 **14** 层，第一个 `scrollHeight - clientHeight > 8` 的元素成为 `scrollWatchedHost`（变化时重置 `DBG.lastTop`、`DBG.lastY`），然后 `bindScrollers(node)`。
- `noteScroll(event)`（document `scroll` capture + window `wheel` + window `touchmove`，全 `passive`）：① `wheel += 1`；② 距上次 `> 400ms` 才 `adoptScroller(event.target)`（每次上溯 14 层读 `scrollHeight` 是纯布局开销）；③ 读 `host.scrollTop`（`isConnected` 才读），与 `DBG.lastTop` 位移 `> 220px` 记一次 `jump`（滚轮一档约 100–130px）；④ **`scrollQuietUntil = Date.now() + 160`**；⑤ `hidePreview()`。
- `bindScrollers(el)`：从 `el` 向上最多 **12** 层，对每个 `scrollHeight - clientHeight > 8` 且未绑过的元素加 `scroll` 监听（`WeakSet scrollBound` 去重）；`scrollWatchedHost === null` 时顺手设成第一个。
- `chatScrollerFor(flow)`：缓存 `chatScroller`（`isConnected` 且 `contains(flow)` 时沿用）；否则从 `flow`（或其第一个 `[data-chat-turn]` 子行）向上最多 **24** 层找第一个 `scrollHeight - clientHeight > 8` 的元素。用于 `awayNow`、prepend 锚点、`appMotionActive`。
- `watchScroll(host)`：首次调用时装 `languagechange`、`startSampler()`、document `scroll`（capture）、window `wheel`、window `touchmove`。**`keydown` 故意不当作滚动信号**（每敲一个字都进静默期会让日期头补不上、也推迟 `apply`）。
- 采样兜底 `startSampler()`：自我续命 rAF 循环（句柄 `samplerRaf`）；每 **3** 帧、`visibilityState === 'visible'`、`applyDepth === 0` 时读 `scrollWatchedHost.scrollTop`：与 `DBG.lastY` 位移 `> 1px` → `sampled += 1`；`> 220px` → `jump`；并**同样**把 `scrollQuietUntil` 推到 `now + 160`（用于事件收不到的合成滚动/惯性）。`started` 为假时自停（`samplerOn = false`）。
- **静默期 160ms 语义**：滚动中不弹预览、不换展开目标；`applyInner` 只在 `quietNow` 时推迟日期头的批量增删（40ms 后补）。

## 14. 动效门（motion gate）

- 判据 `appMotionActive(scroller) = scroller.nodeType === 1 && scroller.style.overflowAnchor === 'none'`——只读一个行内样式，不触发布局。
- 为什么存在：应用（`dsh-client-ui-chat` 的 ChatReading/flow motion）在折叠/翻页动画期间把自己的 scroller 的 `overflow-anchor` 设成 `none`，然后按**它自己量的高度**写 `scrollTop`（tail 跟底时目标就是底部）。这期间我们只要动一次 DOM（收一行、插日期头），它下一次 `aim()` 就是拿中间态算的 → “加载更早”直接跳到底部。
- 行为：命中时 `motionDeferAt` 记首次时刻；`Date.now() - motionDeferAt < 1500` 内每趟 `setTimeout(schedule, 70)` 后**返回 0**（`motionHold += 1`）；超过 1500ms 视为卡死，放行（`motionDeferAt = 0`）。

## 15. 加载更早（prepend）

- `prevFirstId` = 上一趟首轮 id。每趟 `firstIdNow = list[0].id`；若 `prevFirstId !== null && firstIdNow !== prevFirstId` 且 `flow.querySelector('[data-chat-turn="'+prevFirstId+'"]')` **仍存在** → 认定“上面插进了更早的轮次”（不是换会话），`prependAt = Date.now()`；随后 `prevFirstId = firstIdNow`。
- `compensating = prependAt !== 0 && Date.now() - prependAt < 700`（700ms 窗口）。
- 锚点准备（`compensating` 且拿到 scroller）：`anchorScroll0 = scroller.scrollTop`；`edge = scroller.getBoundingClientRect().top + 1`；遍历 `flow.children` 找第一个 `nodeType === 1`、有 `data-chat-turn`、且 `rect.bottom > edge` 的行作 `anchorEl`，记 `anchorTop0 = rect.top`。
- 全部 DOM 写完之后（日期头、分叉徽标、pin 属性之后）：`shift = anchorEl.rect.top - anchorTop0`；`|shift| >= 1` 且 `anchorEl.isConnected` → `anchorScroller.scrollTop = anchorScroll0 + shift`。
- **允许写 `scrollTop` 的仅两处**：这里的 prepend 补偿与 `closeSearch()` 的还原；其余一切（含 `applyInner` 尾部）**只读**。旧版那句 `scroller.scrollTop = st0 + delta` 就是“页面不动但右侧滚动条在抖”的根因（插件每 pass 写一次，应用的滚动监听再回写一次，两边对着写）。高度变化引起的视口位移交给原生滚动锚定（`overflow-anchor: auto`）。
- `resetState()`（真换会话、隐藏超时）会把 `prevFirstId = null; prependAt = 0`。

## 16. 增量与空闲优化

- `idleTick()`（`setInterval` **1500ms**）：`!started || disposed` 或 `findFlow()` 为 null → return；签名 = `rows.length + '|' + 最后一行 data-chat-turn + '|' + expandedId + '|' + query + '|' + pinned.size + '|' + sessionKey(flow) + '|' + (searchOpen?'1':'0') + '|' + (CFG.search?'1':'0') + '|' + (CFG.pin?'1':'0')`；与 `lastIdleSig` 相同 → **直接返回**（不 schedule），不同才 `schedule()`。
- `schedule()`：`!started || disposed` → return；`pending` 去重；`requestAnimationFrame` 里清 `pending` 并 `apply()`，抛错 `console.warn('[auto-collapse] apply failed', err)`。
- `apply(force)`：`!started || disposed` → 返回 0；`applyDepth += 1` → `applyInner(force)` → 恒 `ensureFindButton()` → `finally applyDepth -= 1`；返回本轮数。`safeApply(force)` 包 try/catch，失败 warn 并返回 0——**所有事件回调只准用它**。
- `MutationObserver`（`document.documentElement`，`{childList:true, subtree:true}`，**不含 `attributes`/`characterData`**，所以自己的属性写入不会自激）：① `mut += 1`；② `mutationMatters(records)` 为假 → return（判据：任一 record 的 `target` 是 Element、不 `closest(IGNORE_SEL)` = `#dsh-ac-dbg,.dsh-ac-pinlayer,.dsh-ac-preview,#dsh-ac-search`、不带 `data-ac-day`、且 `inChatTree(target)`；`inChatTree` 在 `flowRef` 未连接时返回真，否则 `flowRef === el || flowRef.contains(el) || el.contains(flowRef)`）；③ `applyDepth > 0` → `schedule()`（防“apply → 写 DOM → apply”回环）；④ 距 `lastSyncApply < 12ms` → `schedule()`；⑤ `addsTurnRows(records)` 为假（无新增 `[data-chat-turn]` 本身/祖先/后代）→ `schedule()`（流式 delta 改文本节点走这条路）；⑥ 只有“新增轮次行”才**同步** `apply()`（MutationObserver 回调是微任务，早于本帧绘制 → 新挂载的过程行在这一帧就是折叠态，不出现“先全高后收缩”），失败则 warn + `schedule()`。
- 行缓存 `textCache` / `rowState` / `lastRest` / `stampCache` 全是 `WeakMap`；`clearRowCaches()` 在 `stop()`/`restoreDom()` 里整体重建（否则“属性已撤、缓存说写过”的行不会重画）。`stats = { passes, rows, skipped, writes }` 经 `__acDebug.stats` 暴露。

## 17. 键盘与无障碍

- 监听：`document` 上 `click` / `keydown` / `mouseover` / `mouseout`，全部 `capture: true`。
- 输入区判定（`onKeyDown` 开头算一次 `typing`）：`el.isContentEditable === true`，或 `el.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]') !== null`，或 `event.composedPath()` 里有任一 Element 满足 `isContentEditable === true || getAttribute('role') === 'textbox'`（覆盖 shadow DOM、`plaintext-only`）。`typing` 为真时 j/k 与 Esc 的折叠行为都不生效。
- 快捷键：`Ctrl/Cmd+Alt+F`、`Ctrl/Cmd+Shift+K` → 开/关搜索。`Escape`：先若 `searchOpen` → `closeSearch()`；否则若 `!typing && !event.defaultPrevented && !overlayOpen` → `preventDefault()`、`expandedId = null`、`userFolded = true`、`safeApply(true)`、`announce(t('collapse'))`；`overlayOpen = document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]') !== null`（有弹窗/菜单时**绝不**抢 Esc）。
- `j` / `k`（无修饰判断）：非输入区时 `preventDefault()` + `navigate(+1|-1)`。`Enter` / `' '` / `'Spacebar'`：目标是 `[data-ac-user="1"]` 行且不在 `a,button` 内时 `preventDefault()` + `toggle(row)`。
- `navigate(delta)`：`rows = document.querySelectorAll('[data-ac-user="1"]')`（文档顺序，跨所有流）；从 `document.activeElement` 定位（`rows[i] === active || rows[i].contains(active)`），没定位到则 `delta > 0 ? 0 : rows.length - 1`，否则 `max(0, min(len-1, index + delta))`；`row.focus()` + `scrollIntoView({block:'nearest'})`。
- 行属性（**折叠态与展开态都加**）：`role="button"`、`tabindex="0"`、`aria-expanded`、`aria-label`（§5.2）。钉住行另加 `aria-pressed="true"` + `data-ac-pinlabel`（当前应显示的动作文案）。
- 搜索相关：`input[aria-label][placeholder]`、`#dsh-ac-find[aria-label][aria-pressed][title]`、`.dsh-ac-close[aria-label="Close"]`。
- 活区 `div#dsh-ac-live.dsh-ac-live[role="status"][aria-live="polite"]`，CSS sr-only（`position:absolute;width:1px;height:1px;clip:rect(0 0 0 0)`）。`announce(text)` 先 `textContent=''` 再赋值（保证同句能重播），异常静默吞。播报只有两种：`t('expand')|t('collapse') + ' · ' + turnId`（`toggle` 后）与 Esc 全收的 `t('collapse')`。`window.__acAnnounce` 也暴露。
- 主题：`<html data-ac-theme="light|dark">` 由 `applyTheme()` 维护；CSS 有 `[data-ac-theme="light"]` 3 条覆盖 + `@media (prefers-color-scheme:light)` 1 条。

## 18. 启动 / 停止 / DOM 还原

- `start()`：① `started` 为真 → return；② `document.body === null` → 挂 `DOMContentLoaded`（`{once:true}`）后重入 `start()`，**先不改 `started`**（P1#10 修复：注入失败不会留下 `started=true` 的死状态）；③ `started = true; disposed = false`；④ `ensureStyle()`、`applyTheme()`、`ensureFindButton()`；⑤ 装 4 个 document capture 监听；⑥ 建 `MutationObserver` 并 `observe(document.documentElement, {childList:true, subtree:true})`（抛错 → `console.warn('[auto-collapse] observer unavailable', err)`）；⑦ `window.addEventListener('resize', onResize)`、`setTimeout(placeFind, 900)`、`setTimeout(placeFind, 2600)`、`setInterval(idleTick, 1500)`；⑧ `schedule()`（`__acStart` 后不该等 300–1500ms 才看到折叠）；⑨ 装全套 `window.__ac*`；⑩ `console.info('[auto-collapse] ready — window.__acReport() 查看结构诊断')`。
- 全局接口：`__acForget`（= `forgetAll`）、`__acReport`、`__acStop`、`__acStart`、`__acConfig`、`__acAnnounce`、`__acSearch(open)`（`true`→open、`false`→close，返回 `{open: searchOpen, query}`）、`__acDebug`，以及按需安装的 `__acAudit`（§20）。
- `stop()`：① `disposed = true; started = false`；② `timer` 存在则 `clearInterval` 并置 0；③ `samplerOn = false` + `cancelAnimationFrame(samplerRaf)`（P0#3 修复）；④ 清 `previewTimer`；⑤ `scrollWatched = null`（否则 `__acStart` 不会重装；监听函数是同一引用，重装不会重复）；⑥ `observer.disconnect()`；⑦ 逐个 `removeEventListener`：document `click`/`keydown`/`mouseover`/`mouseout`（capture）、document `scroll`（passive+capture）、window `wheel`/`touchmove`（passive+capture）、window `resize`、window `languagechange`；⑧ `hidePreview()`；⑨ `restoreDom()`；⑩ `window.__acOwner = false`。
- `restoreDom()`：删除节点 `#dsh-auto-collapse-style`、`#dsh-ac-search`、`#dsh-ac-find`、`#dsh-ac-live`、`#dsh-ac-preview`、`#dsh-ac-dbg`、`.dsh-ac-pinwrap`、`.dsh-ac-pin`；对所有 `[data-chat-turn]` 移除 14 个属性 `data-ac-hidden`、`data-ac-line`、`data-ac-user`、`data-ac-text`、`data-ac-time`、`data-ac-fresh`、`data-ac-pinned`、`data-ac-pinable`、`data-ac-pinlabel`、`data-ac-pinbox`、`data-ac-day`、`data-ac-filtered`、`data-ac-hit`、`data-ac-pos`；原本带 `data-ac-user="1"` 的行再移除 `role`、`tabindex`、`aria-expanded`、`aria-label`（普通行可能本来就有角色，不能盲删）；每行 `style.removeProperty('--dsh-ac-pinpad')`；`<html>` 移除 `data-ac-theme` 并从行内样式表**从尾到头**删掉所有 `--ac-find*` / `--ac-q*`；清 `lastPinFlow`、`lastPinRows`、`lastIdleSig`、`lastFindGeom`、`sendBtnCache`；`clearRowCaches()`。
- **缺口（当前实现）**：`.dsh-ac-fork` 与 `.dsh-ac-day` 都不在删除列表里，而日期头节点不是 `[data-chat-turn]`——`__acStop()` 后它们可能留在流里。重写时应一并清掉。
- `ensureStyle()`：`document.getElementById(STYLE_ID)` 存在即 return；否则建 `<style id="dsh-auto-collapse-style">` 追加到 `head || documentElement`。

### `ensureStyle()` 的 CSS 摘要

| 选择器 | 作用 |
| --- | --- |
| `[data-ac-hidden="1"]` | `display:none!important` —— 整轮隐藏 |
| `[data-ac-line="1"]` | 折叠行：`position:relative; height:2em; margin:1px 0; overflow:hidden; cursor:pointer; border-radius:8px; transition:background-color .12s ease; background:rgba(127,127,127,.10)`；`>*{visibility:hidden!important}`；`::before` = 时间胶囊（`content:attr(data-ac-time)`、`left:8px`、`width:86px`、`top:50%;translateY(-50%)`、`font-size:11px`、`line-height:18px`、`border-radius:999px`、`background:rgba(127,127,127,.16)`、`color:var(--dsw-alias-label-tertiary,#9aa0a6)`、`tabular-nums`、`opacity:.62`、`pointer-events:none`）；`::after` = 摘要（`content:attr(data-ac-text)`、`left:calc(100px + 22px + 1ch)`、`right:62px`、`top:50%;translateY(-50%)`、`font-size:.92em`、`white-space:nowrap;overflow:hidden;text-overflow:ellipsis`、`color:var(--dsw-alias-label-secondary,#a9a9a9)`）；无 `data-ac-time` 时 `::before{content:none}` 且 `::after{left:calc(12px + 22px + 1ch)}`；hover 背景 `.10` 且 `::after` 转 primary，active `.18`；`::after` 带字体平滑 |
| `CHEVRON`（内联 SVG data URI） | `polyline 9,6 15,12 9,18`、`stroke #909090`、`stroke-width 2`、`12×12`、viewBox `0 0 24 24`；先作折叠行 `background-image`（`right 9px center` / `12px 12px`） |
| `[data-ac-line="1"]`（后置同特异度规则） | `background-position:100px center; background-size:22px 22px`，`:not([data-ac-time])` 时 `12px center` —— **覆盖**上面的 chevron 定位/尺寸，但 `background-image` 仍是 chevron |
| `[data-ac-line="1"]:not([data-ac-pinned="1"])` | 灰钉背景图（`fill #9aa0a6`），整条重写 `background-image` |
| `[data-ac-line="1"][data-ac-pinned="1"]` | 红钉背景图（`fill #e5484d` + SVG 内 `rotate(-45 12 12)`），排在 `:hover` 规则之后，钉住时悬停也保持斜红 |
| `[data-ac-pinned="1"]` | `box-shadow: inset 0.67px 0 0 0 #a87b00` + `padding-left: 5px` + `box-sizing: border-box`；属性打在整轮每一行上，金黄细线因此覆盖问与答，线宽 0.67px（原 2px 的三分之一）画在内边距内，行内文字让出 5px 不与线相交；不用 `border-left` 是因为 Chromium 把小于 1px 的边框取整到 1px（DPR 1 实测 computed 1px），阴影不占布局且按亚像素绘制；颜色按 WCAG 相对亮度取深金（白底 3.8:1、深底 4.6:1），不取对白底仅 1.6:1 的亮黄；失效模式：宿主行若为 content-box 且宽度写死，内容区窄 5px 可能多折一行；宿主自带的左内边距被 `!important` 覆盖，钉住时文字水平位移 = 5px − 宿主原 `padding-left`（原值 5px 才不动），宿主自带的左边框不受影响；前提是宿主规则不得把 `padding-left` 压到 0.67px 以下（细线画在内边距里，窄于线宽就会盖字） |
| `[data-ac-pinned="1"][data-ac-line="1"]` | 淡蓝底 `rgba(111,140,255,.12)` |
| `[data-ac-pinned="1"]:not([data-ac-line="1"]) [class*="_bubble"]` | 展开态被钉：气泡左侧红斜钉 + `background-position:2px 50%`、`background-size:16px 16px`、`padding-left:20px!important` |
| `.dsh-ac-pinwrap` / `[data-ac-mount="bubble"|"row"]` / `[data-ac-pinbox="1"] … var(--dsh-ac-pinpad)` | **遗留路径**：JS 从不创建 `.dsh-ac-pinwrap`、从不写 `data-ac-pinbox`、从不设 `--dsh-ac-pinpad`；重写可整段丢弃 |
| `.dsh-ac-day` | `position:sticky; top:0; z-index:3`、`margin:6px 0 2px`、`padding:2px 8px`、`font-size:11px; font-weight:600; letter-spacing:.04em`、`border-radius:6px`、`width:max-content`、`background:color-mix(in srgb,var(--dsw-alias-bg-base,#1e1e1e) 88%,transparent)`、`backdrop-filter:blur(4px)`、`pointer-events:none` |
| `.dsh-ac-preview` / `.dsh-ac-pv-head` / `.dsh-ac-pv-body` / `.dsh-ac-pv-hint` | 气泡 `fixed; z-index:9999; display:none`、`padding:8px 10px`、`font-size:12px`；正文 `white-space:pre-wrap; word-break:break-word; max-height:9em; overflow:hidden`；head `tabular-nums; opacity:.7`；hint `font-size:10px; opacity:.55` |
| `.dsh-ac-fork` | `inline-flex; gap:6px; margin:2px 6px 6px; padding:2px 9px; font-size:11px; border-radius:999px; width:max-content; cursor:pointer`；hover 加深 |
| `.dsh-ac-search` / `.dsh-ac-q` / `.dsh-ac-count` / `.dsh-ac-close` | 容器 `fixed; right:var(--ac-q-right,74px); bottom:var(--ac-q-bottom,150px); z-index:2147483001; display:none; align-items:center; gap:6px; padding:5px 8px; border-radius:10px`；输入框 `width:190px; border:0; outline:0`；计数 `min-width:2.2em; tabular-nums; opacity:.65`；关闭键透明按钮 |
| `[data-ac-filtered="1"]` | `display:none!important` —— 搜索未命中隐藏 |
| `.dsh-ac-find` | `fixed; right:var(--ac-find-right,26px); bottom:var(--ac-find-bottom,150px); z-index:2147483000; width/height:var(--ac-find-size,28px); border-radius:999px; opacity:.55`；`:hover` 与 `[aria-pressed="true"]` → `opacity:1` |
| `[data-ac-hit="1"]` / `[data-ac-user="1"]` / `.dsh-ac-live` | 命中描边 `inset 0 0 0 1px rgba(255,196,0,.55)`；提问行 `position:relative`；活区 sr-only |
| `[data-ac-fresh="1"]` + `@keyframes dsh-ac-fade` | 展开淡入 `.16s`（`translateY(-3px)` → 无）；`@media (prefers-reduced-motion:reduce)` 关掉 |
| `[data-ac-theme="light"]` 3 条 + `@media (prefers-color-scheme:light)` | 浅色下气泡阴影 / 日期头 / 分叉徽标配色 |

**`background-image` 级联冲突（必须照抄，否则视觉不同）**：折叠行可钉（`data-ac-pinable="1"`）时灰/金图钉整条重写 `background-image`，盖掉 chevron——正常路径。不可钉时（`CFG.pin:false`，或 `paintPins` 还没跑过的那一帧）保留 chevron，但被后置规则挪成 `100px center` / `22px 22px`——视觉上是“行内偏左的一枚 22px 大箭头”，不是右侧小箭头。两者共用同一背景槽位，**任何时刻一行最多一个背景图形**。

## 19. 内核兜底（withdraw guard）

- 触发场景：长/压缩会话点「加载更早」到第 3–4 页后，会话视图重建抛 `conversation Definition "system-message" withdrew materialized target "chat"`；异常被订阅通知层吞掉 → 快照不再发布 → 画面停在旧内容，按钮看起来失效。
- `GUARD_KINDS = ['system-message', 'request-prompt']`；标记 `GUARD_MARK = '__acWithdrawGuard'` 打在打过补丁的 definition 上；`guardState = { installed: [], hits: 0, active: false }` 经 `window.__acWithdrawGuard` 暴露（仅诊断）。
- `guardDefinition(kind, def)`：`def` 非对象或 `typeof def.buildViewNode !== 'function'` → false；`def[GUARD_MARK] === true` → true（幂等）；否则保存 `original` 并把 `buildViewNode` 换成包装：① `node = original.call(this, context)`，非空 → 原样返回；② `map = context?.current` 非对象或无 `.get` → 返回原 `node`；③ `current = map.get('chat')` 非对象 → 返回原 `node`；④ `current.visibility === 'hidden'` → 返回 `current`；⑤ 否则 `guardState.hits += 1`，返回 `Object.assign({}, current, { visibility: 'hidden' })`（同 key 浅拷贝，错误信息要求的写法，也是核心 `assistant-message` Definition 同款）；⑥ 全程 try/catch，任何异常返回原 `node`（保持内核原行为）。未物化过的 context 仍返回 null。
- 成功后打标记、把 `kind` 记进 `guardState.installed`（去重）、返回 true。
- `guardRegistry(events)`：`events.definitions` 必须是 Map；两个 kind 各调一次；`guarded === 2` 时首次 `guardState.active = true` 并 `console.info('[auto-collapse] withdraw guard active')`；返回是否完整。
- `installWithdrawGuard(ctx)`：`CFG.guard === false` → return；取 `ctx.uiConversation`（取值抛错视为 undefined），再试 `ctx.get('uiConversation')`；都拿不到 → `ctx.inject(['uiConversation'], child => installWithdrawGuard(child))` 递归等待（失败 warn `'[auto-collapse] withdraw guard inject failed'`）后返回；拿到后 `guardRegistry(conversation.events)`；`typeof events.subscribe === 'function'` 且 `WeakSet guardSubscribed` 未含该 events → 订阅 `() => guardRegistry(events)`（subscribe 抛错回滚标记）；写 `window.__acWithdrawGuard`；整体 try/catch，失败 `console.warn('[auto-collapse] withdraw guard skipped', err)`。
- 已知单向性：不保存原文、`__acConfig({guard:false})` 不能撤已装补丁、`events.subscribe` 不退订。

## 20. 诊断

- `__acReport()`：找不到流 → `{ flow: false, expandedId }`；否则 `{ flow: true, expandedId, passes: DBG.counters.pass || 0, turns: [{ id, expanded, stamp, summary: 前 60 字, items: 节点数 }] }`；单行结构异常时该行降级为 `{ id, error: String((err && err.message) || err) }`（自己不许抛）。
- `__acDebug = { fmtTime, normalizeClock, t, stats, apply, rowState }`。`__acAudit()`：**惰性安装**——第一次出现可疑跳变时若 `window.__acAudit` 还不是函数才装上；返回 `{ jump: jumpLog.slice(), counters: {...}, last: { top, room } }`。
- `noteJump(before, scroller)`：`before === null` 或 scroller 空 → return；`top = scroller.scrollTop`、`room = scrollHeight - clientHeight`；`room - before < 96`（本来就在底部，跟底滚是应用行为）→ return；`|top - before| < 24` → return；否则 `jumpLog.push({d, top, room, t})`，超 **40** 条从头丢。**只读，不做任何补偿**；只在本趟 `!quietNow` 时调用 `noteJump(topBefore, scroller)`。
- `DBG`（`dsh-ac-debug === '1'` 时开启）：HUD 节点 `pre#dsh-ac-dbg`，`position:fixed; left:8px; bottom:8px; z-index:2147483647; padding:6px 8px; background:rgba(0,0,0,.85); color:#7CFC00; font:12px/1.3 Consolas,monospace; max-width:700px; white-space:pre; pointer-events:none; border-radius:6px`。
- HUD 内容：计数器行（`mut / A / Ascroll / W / RESET / Rflow / Rempty / S / SAMP / JUMP / ANC / KEY / MEM / KEEP / NOVIS / PV=pv/pvSupp / day+ / day- / dh / H / flip`）+ `DBG.probe`（从 `flowRef` 上溯最多 **8** 层，每层 `TAG:scrollTop/可滚高度`）+ 最近 **5** 条事件行。
- `DBG.counters` 初始字段：`applyDuringScroll, apply, wheel, reset, noVis, pv, pvSupp, daysAdd, daysDel, hChange, mut, rFlow, rEmpty, flip, hWhole, scrollN, jump, sampled, anchored, memRestore, keyChange, keepDuringScroll`；另有惰性新增的 `pass`、`motionHold`。`anchored` 当前**从未自增**（遗留）。其它字段 `lastExpanded / lastTop / lastY / lines / el / lastH / probe`。
- `dbg(label)`：行前缀 `HH:MM:SS.mmm`（`toTimeString().slice(3,8)` + 毫秒 3 位补零），保留最后 5 行。
- 日志前缀统一 `[auto-collapse]`。`console.info`：`active: turns=<n> expanded=<id>`（每实例一次，`logged` 守卫）、`ready — window.__acReport() 查看结构诊断`、`withdraw guard active`。`console.warn`：`row unreadable`、`row skipped`、`apply failed`、`sync apply failed`、`observer unavailable`、`start failed`、`withdraw guard inject failed`、`withdraw guard skipped`。

## 21. 常量、状态、遗留物

| 值 | 含义 |
| --- | --- |
| `1e11` | ms/s 分界；小于按秒（`fmtTime` 的 old-ms 兜底） |
| `40` / `14` / `12` / `24` | fiber 上溯层数（`fiberTime`）；`hasVisibleRow` 探测行数；find 按钮尺寸上限；`adoptScroller` / `bindScrollers` / `chatScrollerFor` 上溯层数 |
| `8` | “可滚动”阈值 `scrollHeight - clientHeight > 8`；预览最小边距 |
| `180` / `300` / `24` | 摘要截断；预览正文截断；`normalizeClock` 兜底截断 |
| `160` / `400` | 预览延时 ms 与滚动静默窗口 ms；`adoptScroller` 限频 ms |
| `220` / `1` / `3` | “跳”判定位移 px；采样器位移阈值 px；采样器每 3 帧一次（同时是 find 避让最多轮数） |
| `12` / `120` / `48` | 同步 `apply` 最小间隔 ms；`disjoint` 时间窗 ms；“停在底部”容差 px |
| `96` / `24` / `700` | `noteJump` 底部容差 / 最小跳变 px；prepend 补偿窗口 ms |
| `1500` | 隐藏超时 ms = `idleTick` 周期 ms = motion 门最长等待 ms |
| `90` / `900` / `2600` | 滚动中 pin 刷新上限 ms；`placeFind` 两次延时 ms |
| `40` / `160` / `200` | 搜索聚焦重试 ms；`data-ac-fresh` 保留 ms |
| `18` / `64` / `0.6` / `150` | 发送箭头尺寸上下限 px；必须在视口 60% 以下；距右边界上限 px |
| `22` / `24` / `30` / `100` / `12` | 图钉尺寸 px；命中带宽度 px；展开态命中右界 px；有/无时间戳时图钉左偏移 px |
| `26` / `150` / `28` / `74` / `6` | 无箭头时默认 `right/bottom/size/q-right`；🔍 与箭头间距 / 避让额外让位 / 预览与行间距 px |
| `60` / `86400000` | 徽标标题与 aria-label 摘要截断；一天毫秒数 |
| `5` / `8` / `40` | `DBG.lines` 上限；HUD 探针层数；`jumpLog` 上限条数 |

**模块级可变状态**：`CFG`、`expandedId`、`seenIds`、`seenNodes`（写而不读）、`disjointSince`、`userFolded`、`lastTrackKey`、`pinned`、`sigGen`、`memKey`、`savedState`、`query`、`searchOpen`、`matches`、`matchIdx`、`searchReturn`、`previewEl`、`previewFor`、`previewTimer`、`previewPending`、`hiddenSince`、`scrollQuietUntil`、`scrollWatched`、`scrollWatchedHost`、`lastAdoptAt`、`samplerOn`、`samplerRaf`、`chatScroller`、`lastLayoutSig`、`switchedNow`、`lastForkSig`、`applyDepth`、`motionDeferAt`、`prevFirstId`、`prependAt`、`jumpLog`、`observer`、`flowRef`、`lastPinFlow`/`lastPinRows`（隐式全局）、`timer`、`disposed`、`lastSyncApply`、`lastPinSync`、`lastIdleSig`、`sendBtnCache`、`lastFindGeom`、`lastFindBase`、`lastFindRight`、`pending`、`started`、`logged`、`textCache`、`rowState`、`lastRest`、`stampCache`、`stats`、`DBG`、`guardState`、`guardSubscribed`、`disposeHooked`。

**从不生效的遗留物（重写可删）**：`.dsh-ac-pinwrap`、`.dsh-ac-pinlayer`、`[data-ac-pinbox="1"]`、`--dsh-ac-pinpad`、`data-ac-pos`（CSS/选择器在，JS 从不创建或写入）；`.dsh-ac-pin` 按钮与 `data-ac-for`（`onClick` 仍会处理但无代码创建）；`DBG.counters.anchored`、`seenNodes`（写而不用）；`STRINGS.*.searchHint`、`turns`、`turnUnit`（定义未引用）。

## 22. Rewrite hazards

对 `docs/review-2026-11-18.md` 每一条，新实现必须遵守的规则：

- **P0#1（展开目标跨会话串台 + 记忆被覆盖）**：每趟用当前 `ids` 校验 `expandedId`；`disjoint` 按**两边各 ≥1** 判定，并叠加 `120ms` + `awayNow <= 48` + 会话 key 变 三道锁；`saveMem()` 只落当前列表里存在的目标。
- **P0#2（每趟 3–4 次强制回流只为喂计数器）**：所有 `scrollHeight` / `[data-ac-day]` 全扫只准在 `DBG.on === true`（`dbgOn`）时执行。
- **P0#3（采样器 rAF 自我续命、`stop()` 不取消）**：保存 rAF 句柄，`stop()` 里 `cancelAnimationFrame`，并把 `scrollWatched` 置 null 使 `start()` 能重挂。
- **P0#4（观察器回调同步跑整表 `apply`，限流仅 12ms）**：只有“新增轮次行”才同步 `apply()`，其余一律 `schedule()`，且保留 12ms 下限与 `applyDepth` 回环门。
- **P1#5（`matches` 只做交集、从不清空）**：`matches` 每趟由本趟命中表整体重建，不做交集；`matchIdx` 越界归零；零命中显示 `t('noMatch')`。
- **P1#6（Esc 关搜索不还原展开目标与滚动位置）**：`openSearch` 必须快照 `{expandedId, scrollTop}`，`closeSearch` 一次性还原；这是全插件仅有的两处 `scrollTop` 写之一。
- **P1#7（`stop()` 只摘 4 个监听、DOM 不还原）**：`stop()` 必须摘掉自己装的**每一个**监听（含 scroll/wheel/touchmove/resize/languagechange），并调 `restoreDom()` + `clearRowCaches()`；`disposed` 必须被 `apply`/`schedule` 读取。
- **P1#8（点击 / `togglePin` / `focusMatch` / Esc 里的 apply 抛未捕获异常）**：所有事件回调只准走 `safeApply`，异常只 warn，不留半折叠 DOM。
- **P1#9（输入区白名单太窄、Esc 无条件抢）**：输入区判定必须覆盖裸 `contenteditable`、`plaintext-only`、`role=textbox`、`composedPath`（shadow DOM）；Esc 只在 `!defaultPrevented && !overlayOpen` 时抢。
- **P1#10（`started = true` 早于 body 就绪、诊断全局全丢）**：`started = true` 必须在 body 就绪**之后**置位；诊断全局只在启动成功后安装。
- **P1#11（闭包内单例守卫、双实例互折）**：单例守卫必须挂 `window.__acOwner`（跨闭包），不能只靠闭包内 `started`。
- **P1#12（每帧 2–3 次全表 `getBoundingClientRect` + `getComputedStyle(::after)`）**：图钉一律“属性 + CSS 背景”画，绝不在虚拟列表里插真节点；几何只在点击那一刻量；行状态写入要有脏签名，语言/配置/resize 时失效。
- **P1#13（`noteScroll` 每事件上溯 14 层、同一 handler 双重绑定）**：`adoptScroller` 必须限频（400ms）；滚动监听不许既在 document capture 又在每个节点各绑一次。
- **P1#14（1.5s 全表空转；`findSendButton` 全量扫按钮）**：1.5s 兜底必须有 `idleTick` 快返回签名；`findSendButton` 必须缓存上次箭头、不全量扫 `<button>`，并排除插件自己的按钮。
- **P2 · 行跳过粒度**：跳过签名必须覆盖**整个 `rest` 列表**（当前只比 `rest[0]`），否则 React 只重挂第二个 rest 节点时新节点漏打 `data-ac-hidden`，折叠行露出正文且不自愈。
- **P2 · 停止后残留**：不许留 `data-ac-pinned="0"`、`data-ac-pos`、行内 `position`、`<html data-ac-theme>`；另需补上 `.dsh-ac-day` 与 `.dsh-ac-fork` 的清理（当前漏了）。
- **P2 · 无障碍**：`role="button"` / `tabindex` 只应出现在**折叠态**行上；展开态要把整段提问还给无障碍树（当前两态都挂）。
- **P2 · 存储**：`dsh-ac-mem:*` 需要清理策略；配额满退化为内存 Map 时必须告警，不能静默。
- **P2 · IME**：搜索输入要处理 `compositionstart` / `compositionend`，拼音过程中不许闪空列表（当前未处理）。
- **P2 · RTL / forced-colors**：定位不许全用物理方向；`forced-colors` 下折叠行的 `background-image` 箭头会消失，需要回退（边框或字符）。
- **P2 · 配置位**：`layoutSignature` 必须含配置位（至少 `timeline`），否则 `__acConfig({timeline:false})` 后日期头要等下一次签名变化才消失。
- **P2 · 守卫单向性**：保存 `buildViewNode` 原文以支持撤销；`guard:false` 运行时要能生效；`events.subscribe` 要能退订。
- **通用铁律**：`apply`/`schedule` 开头 `if (!started || disposed) return`；`setAttr` 相等即跳过；时间戳/摘要/行状态/`rest` 缓存一律 `WeakMap`；所有 `localStorage` 访问（含属性访问本身）包 try/catch；`insertBefore` 前校验 `parentNode`；克隆气泡失败退回纯文本；结构认不出时**什么都不做**，只 warn。

## 23. v4 定稿差异（相对 v3；与前文冲突时以本节为准）

| 项 | v3 | v4 |
| --- | --- | --- |
| 渲染 | 多入口多写入点（render / paint / skip 各写一部分） | 单趟 `render(force)` + 唯一 `paint()`，DOM 写只在这里 |
| 空闲扫描 | 1 500 ms | 1 000 ms（只比签名，`idle-skip` 改为从静止点起测 3.2 s、delta 必须为 0） |
| 滚动中的插入/回收 | 目标可能被改判 → 上翻跳底 | 滚动静默窗口内锁定 `expandedId`，只认已有目标 |
| 虚拟列表行回收 | 只在 idle 时发现 | 观察 `data-chat-turn` 变化 + 节点移除，0–40 ms 内合并一趟 |
| 侧栏/分叉、flow 挂载 | 无感知（要等下一趟） | body 层观察器：分叉徽标即时消失、新 flow 立刻接管 |
| 行内文字等长替换 | 签名不变 → 摘要不刷新 | 行内 childList 变动 → 40 ms 合并刷新 |
| 空会话 / 首页 🔍 | 隐藏按钮 | **移除**节点 + 清 5 个 `--ac-*` 变量；有轮次再建 |
| 日期吸顶 | 无时间戳的行也生成空 header | 跳过空 key |
| 搜索过滤 | 所有行都打 `data-ac-filtered` | 只标折叠行 |
| `fmtTime` | `HH:mm` | `MM-DD HH:mm`（`normalizeClock` 仍负责把原生时钟裁到 ≤24 字符） |
| 滚动宿主判定 | 要求当前真的溢出 | 只看 `overflow-y: auto/scroll/overlay`（会话短时也不丢宿主） |
| 动效门 | 只拦非 force 调用 | 所有路径都拦（同步 path 也不写） |
| Enter 展开 | 需要行已聚焦 | 未聚焦时用事件目标兜底 |
| 悬停预览 | 静默窗口内延后 | 静默窗口内不排期 |
| 内核兜底 | 只包装 apply 当时已注册的 Definition | 整批包装 + 订阅 `events.subscribe(refresh)`，晚注册也补上；命中计数 `hits` |
| 版本 | —— | `__dshAccordion.version` 跟随 `package.json`（当前 3.1.2） |

不可回退的约束（v4 仍逐条遵守）：`scrollTop` 只在「上翻补偿」与「关闭搜索还原」两处写；
零 DOM 图钉（属性 + CSS）；一切折叠只改 `data-ac-hidden` / `data-ac-line`。

