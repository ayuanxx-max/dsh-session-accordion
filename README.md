# DSH 会话历史折叠功能 · DSH Session History Accordion

[![awesome-dsh-plugin](https://img.shields.io/badge/awesome--dsh--plugin-已收录-brightgreen)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)
[![dshbase](https://img.shields.io/badge/dshbase-已收录-blue)](https://dshbase.com/zh/plugins/dsh-session-accordion/)
[![license](https://img.shields.io/github/license/ayuanxx-max/dsh-session-accordion)](LICENSE)
[![release](https://img.shields.io/github/v/release/ayuanxx-max/dsh-session-accordion)](https://github.com/ayuanxx-max/dsh-session-accordion/releases)
[![stars](https://img.shields.io/github/stars/ayuanxx-max/dsh-session-accordion)](https://github.com/ayuanxx-max/dsh-session-accordion/stargazers)

> **30 秒理解**：把 DSH 会话里每一轮对话折叠成一行（时间胶囊 + 问题摘要），只保留最新一条展开。纯客户端插件，不改核心。
>
> 兼容 DSH Desktop / Web；安装见下方「安装」，卸载见「卸载」。

📖 **[会话管理指南（折叠 + 分叉树组合用法）](docs/session-management-guide.md)** · [Guide](docs/session-management-guide.md)

---

## 渲染模型（v4 重写，3.2.0 起已发布）· Render model (v4 rewrite, shipped since 3.2.0)

`client.js` 现在是**生成物**：可维护源码在 `rewrite/p1..p7`，用 `python rewrite\build.py` 拼接，
`python rewrite\build.py --check` 校验二者一致。行为契约、开关、诊断入口与前几版完全相同
（同一套 20 个场景 / 98 项检查），差别只在内部：一趟渲染、单一 DOM 写入口、零补丁。

当前版本 `3.2.4`，变更说明见 [releases/3.2.4.md](releases/3.2.4.md)；3.2.1 起钉住态图钉为红色斜置，钉住后的左侧竖线覆盖提问与回答两段。
细节见 [rewrite/README.md](rewrite/README.md) 与 [docs/spec-behaviors.md](docs/spec-behaviors.md) §23。

## 3.0 更新清单（历史）· What's new in 3.0 (history)

> 下面是本次更新的功能清单，**详细操作说明在正文里**：中文见 [功能与使用](#功能与使用)，English see
> [Features and usage](#features-and-usage)。

### 本次更新功能清单（中文）

1. **折叠粒度**：每一轮对话压成一行（时间胶囊 `YYYY-MM-DD HH:mm` + 提问摘要），只保留最新一轮展开。
2. **点开即用**：点折叠行展开该轮（其他自动折回），再点收回；新轮次到达或切换会话，回到「只有最新一轮展开」。
3. **📌 钉住**：钉住的那一轮永远不折；钉住/展开状态按会话记忆，重新打开该会话自动恢复。
4. **🔍 搜索常驻按钮**：**默认不打开**，点图标才开；按钮由 CSS 锚定钉在输入框底行、模型选择按钮左侧 2ch，并与模型选择垂直居中；搜索框开在它**左侧**同一行，不遮发送区；不跑测量、不加定时器。
   输入即过滤折叠行，`Enter` 跳下一个命中，`Esc` 关闭并完整还原。
5. **三态配色**：折叠＝灰底＋次要色文字；展开＝无底色；钉住＝左侧强调色条＋淡蓝底＋高亮 `📌`，一眼分辨。
6. **时间线**：按天插入日期吸头（`今天` / `昨天` / `MM-DD`），鼠标停在折叠行上出提问预览气泡。
7. **分叉徽标**：分叉会话顶部显示 `↳ 分叉 · L<深度> · <来源标题>`。
8. **流式与滚动不卡**：只对**新增轮次行**同步折叠，增量 delta 走 `requestAnimationFrame` 节流，
   钉住几何量测滚动中限流 90ms、滚停后校正；插件**从不写 `scrollTop`**。
9. **可关、可测、双语**：8 个独立开关（`__acConfig({...})` 或 `localStorage['dsh-ac-config']`）、
   `aria-*` 无障碍与 `j`/`k` 导航、中英文案随界面语言切换。

### What's new in 3.0 (English)

1. **One line per turn**: every turn folds into a single row (time pill `YYYY-MM-DD HH:mm` + question summary);
   only the newest turn stays expanded.
2. **Click to open**: clicking a folded row expands it (the previously open one folds back); clicking again
   folds it. A new turn or a session switch resets to "only the newest turn expanded".
3. **📌 Pin**: a pinned turn never folds; pin/expand state is remembered per session and restored on reopen.
4. **🔍 Always-available search button**: **closed by default** — click the icon to open. The button is pinned
   by CSS into the composer bottom row, 2ch left of the model selector and vertically centred on it
   (`anchor-name` / `anchor()`), so it stays in the same spot while the input grows or the window resizes; the
   search box opens to its **left** on that same line. No timer, observer or per-frame geometry pass is used.
   Typing filters folded rows live, `Enter` jumps to the next match, `Esc` closes and restores the list.
5. **Three distinct states**: folded = grey chip + secondary text; expanded = plain; pinned = accent bar on the
   left + light blue tint + lit `📌`.
6. **Timeline**: day headers (`Today` / `Yesterday` / `MM-DD`) and a hover preview bubble with that turn's question.
7. **Fork badge**: forked sessions show `↳ Fork · L<depth> · <origin title>` at the top.
8. **No streaming/scroll jank**: only **newly added rows** are folded synchronously, streaming deltas are
   throttled through `requestAnimationFrame`, pin geometry is measured at most once per 90ms while scrolling;
   the plugin **never writes `scrollTop`**.
9. **Switchable, testable, bilingual**: eight independent switches (`__acConfig({...})` or
   `localStorage['dsh-ac-config']`), `aria-*` labels with `j`/`k` navigation, and copy that follows the UI language.

---

## 平台支持与路线图

| 平台 | 状态 |
| --- | --- |
| **Windows 11（DSH Desktop）** | ✅ **稳定运行**（当前版本） |
| Ubuntu | 🧪 **测试中**，尚未承诺稳定 |
| macOS | 📋 **计划中** |

> 修复与功能调整的**优先级按评论 / 留言的反馈量排序**——遇到问题请直接开 issue 或留言，
> 同类反馈越多越先修。欢迎提交你所在平台的环境信息。

### 相关插件

- [dsh-session-fork-tree](https://github.com/ayuanxx-max/dsh-session-fork-tree) —— 分叉会话以树状排列在侧边栏
- [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) —— DSH 插件精选列表

把 DSH Web 会话里的每一次交互压成一行，只保留最近一次展开；点提问行展开，执行过程另行单独点开。

Fold every interaction in a DSH Web chat into a single line and keep only the latest one open. Click a question row to expand it; the execution process opens only when you click its own header.

[中文](#中文) · [English](#english)

---

## 中文

### 这是什么

一个 DSH（DeepSeek Harness）客户端插件。它不修改 `app.asar`、不碰核心 UI 源码，只在渲染层做三件事：

1. 每个历史交互整轮收起，折叠成**固定一行**：左侧时间胶囊 `YYYY-MM-DD HH:mm` + 单行提问摘要（超出省略）。
2. 只保留**最近一次交互**展开；打开任何会话、切换工作区/会话、产生新交互，都会把展开态重置到最近一条（之前手动展开的也会被收起）。
3. 点折叠行 → 该轮展开，同时把其它已展开的轮收起；再点提问 → 收回去。

执行过程（思考、工具调用、步骤）不跟着展开：核心本身在回答结束时会收起过程，只有你单独点「过程摘要」那一行才会展开。

### 效果

```
┌──────────────────────────────────────────────────────────┐
│ 10-28 13:12   把这批日志按时间排序、去重，然后…        › │   ← 折叠（一行）
├──────────────────────────────────────────────────────────┤
│ 10-28 12:58   帮我看下 esp32 的引脚冲突                  › │
├──────────────────────────────────────────────────────────┤
│ 你的提问（全文）                                          │   ← 展开（最近一次）
│ …回答正文…                                                │
│ ▸ 12 步 · 思考 8s · 工具 4 次（点开才展开）               │
└──────────────────────────────────────────────────────────┘
```

### 功能与使用

> 2.x 的演示动图已移除；交互细节以下文为准（每条都能直接对照界面核对）。

一句话：**每一轮对话都折成一行，最新一轮展开；点折叠行看内容，再点收回；钉住的那一轮永远不折。**

#### 1. 折叠与展开

| 操作 | 结果 |
| --- | --- |
| 页面加载 / 切换会话 | 只有**最新一轮**展开，其余全部折成一行（时间 + 提问首行） |
| 点击任意折叠行 | 该轮展开，**其他轮自动折回**（保证屏幕上只有一份正文，滚动条不会突然变长） |
| 再次点击已展开的那一轮 | 收回成一行 |
| 新轮次到达（含流式输出中） | 上一轮自动折回，新一轮展开；已钉住的轮次**不受影响** |
| `Esc` | 全部收回成一行 |

#### 2. 三种状态一眼可分辨

| 状态 | 视觉 |
| --- | --- |
| 折叠行 | 灰色底 + 次要色文字，时间更淡 |
| 展开行 | 原样，无底色 |
| 钉住行 | 该轮每行左侧都有约 0.67px 的金黄细线，线右留约 4.3px 空隙（5px 内边距减去线宽；覆盖提问与回答）；图钉变红并斜置 45°；折叠时再叠一层淡蓝底 |

#### 3. 钉住与记忆（📌）

- 点折叠行右侧的 `📌` 钉住该轮 → 之后无论来多少新消息，它都保持展开。
- 再点一次解除钉住，回到“只有最新一轮展开”的规则。
- 每个会话的钉住/展开状态存在 `localStorage['dsh-ac-mem:<会话键>']`，重新打开该会话自动恢复。

#### 4. 搜索（🔍）

- **默认关闭**：加载后搜索框不出现，只显示右下角 🔍 按钮。
- 🔍 按钮由 CSS 锚定钉在**输入框底行、模型选择按钮左侧 2ch**，与模型选择垂直居中；窗口缩放或输入框长高由浏览器重排；点一下打开搜索框，再点一下关闭。
- 搜索框开在 🔍 **左侧**、与它同一水平带，不遮挡发送区。
- 输入即实时过滤折叠行：命中的行高亮，未命中的折叠行暂时隐藏；计数显示 `当前/总数`。
- `Enter` 跳到下一个命中并展开它；`Esc` 关闭搜索并完整还原列表。
- 快捷键 `Ctrl/Cmd+Shift+K` 可打开（**最佳努力**：DSH 自带查找面板会抢 `Ctrl+Shift+F`、
  `Ctrl+Alt+F`，有时也抢 `Ctrl+Shift+K`，所以正式入口是 🔍 按钮）。
- 只过滤**已加载窗口**内的折叠行；被虚拟化卸载的更早内容需要先「加载更早」再搜。

#### 5. 时间线（日期分组）

- 按天插入日期吸头（`今天` | `昨天` | `MM-DD`），跨天时自动分段。
- 鼠标停在折叠行上会出预览气泡，显示该轮提问的完整首段。

#### 6. 分叉徽标

- 分叉出来的会话在顶部显示 `↳ 分叉 · L<深度> · <来源标题>`，一眼看出出处与层级。

#### 7. 性能与安全边界

- 折叠只改 `visibility` / 属性，**从不写 `scrollTop`**：滚动位置永远归你，插件不会抢。
- 滚动中只对**新增轮次行**做同步折叠（避免高度先高后低导致滚动条抖动）；
  流式 delta 走 `requestAnimationFrame` 节流，不在每次 token 上跑全表。
- 📌 覆盖层的几何量测在滚动中限流到 90ms 一次，滚停后全量校正。
- 增量渲染：签名没变的行整行跳过，不重写 DOM。

#### 8. 开关（全部可单独关，存 `dsh-ac-config`）

```js
__acConfig({ timeline: false });   // 关时间线
__acConfig({ pin: false });        // 关钉住
__acConfig({ memory: false });     // 关会话记忆
__acConfig({ search: false });     // 关搜索（🔍 按钮一起消失）
__acConfig({ forkchip: false });   // 关分叉徽标
__acConfig({ incremental: false });// 关增量渲染
__acConfig({ i18n: 'en' });        // 强制英文（默认 auto）
__acConfig({ theme: 'light' });    // 强制浅色（默认跟随）
localStorage.removeItem('dsh-ac-config'); // 全部恢复默认
```

键盘：`j` / `k` 在折叠行之间上下移动，`Esc` 全收；所有可交互元素都带 `aria-*` 与 `aria-live` 计数播报。

### 安装

**npm（推荐）**

```bash
# 桌面版（profile=desktop）
dsh plugin --profile desktop add dsh-session-accordion@3.2.4

# 或免全局安装
npx -y @deepseek-ai/dsh plugin --profile desktop add dsh-session-accordion@3.2.4

# Web UI（profile=web）
dsh plugin --profile web add dsh-session-accordion@3.2.4
```

安装后**完全退出 DSH 再启动**；卸载：

```bash
dsh plugin --profile desktop remove dsh-session-accordion
```

> 以下为源码方式（开发 / 离线环境）：

前置：能跑 DSH Web UI 的宿主 —— Windows / macOS 桌面版，或 Linux 上的 `dsh web`。profile 名随宿主不同：桌面版默认 `desktop`，`dsh web` 默认 `web`，自定义 profile 用你自己的名字。

#### Windows（PowerShell）

```powershell
git clone https://github.com/ayuanxx-max/dsh-session-accordion.git
$repo = (Resolve-Path .\dsh-session-accordion).Path
$nm = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules"
New-Item -ItemType Junction -Path "$nm\dsh-session-accordion" -Target $repo
```

#### Linux / macOS（bash）

```bash
git clone https://github.com/ayuanxx-max/dsh-session-accordion.git
repo="$(cd dsh-session-accordion && pwd)"
profile="${DSH_PROFILE:-web}"        # 桌面版改成 desktop
mkdir -p "$HOME/.dsh/profiles/$profile/node_modules"
ln -sfn "$repo" "$HOME/.dsh/profiles/$profile/node_modules/dsh-session-accordion"
```

> **符号链接要写完整路径**（从盘符或 `/` 开始，如 `E:\...`、`/home/...`）：相对路径在 profile 目录变化后会失效。
> 也可以一条命令完成（含 package.json 备份与合并）：`bash scripts/install.sh --profile web --apply`。
> Windows 对应：`powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Profile desktop -Apply`。

#### 方式 B：直接装 Release 包（无符号链接，Linux 下最省事）

```bash
# pnpm 会把这枚 tarball 复制进 profile，不依赖符号链接 / junction
dsh plugin --profile web add /path/to/dsh-session-accordion-2.5.3.tgz
# 再把 "dsh-session-accordion" 加进 dsh.profile.bundles，重启 DSH
```

> 升级时下载新 tarball 再执行一次即可，不需要 `git pull`。

#### 登记到 profile（三种系统相同）

```jsonc
// ~/.dsh/profiles/<profile>/package.json
{
  "dependencies": {
    "dsh-session-accordion": "link:/absolute/path/to/dsh-session-accordion"
  },
  "dsh": {
    "profile": {
      "bundles": ["dsh-session-accordion"]
    }
  }
}
```

4. **完全退出 DSH 再启动**（profile 层改动，刷新网页无效）。
5. 设置 → 对话 → **工作步骤收起时机 = 回答结束后**（插件依赖这个前置，过程才会自动收起）。

> 复制进 `node_modules` 也能用，但链接方式升级最省事：`git pull` 后重启即可。

### 卸载

1. 从 `package.json` 的 `dependencies` 与 `dsh.profile.bundles` 中删掉 `dsh-session-accordion`。
2. 删掉链接：Windows `Remove-Item node_modules\dsh-session-accordion`；Linux/macOS `rm ~/.dsh/profiles/<profile>/node_modules/dsh-session-accordion`（只删链接，不动源码）。
3. 重启 DSH。

### 工作原理

| 关键点 | 说明 |
| --- | --- |
| 挂载点 | 客户端插件（`dsh.client`，`platform: web`，`immediately: true`），随 Web 应用加载一次，天然覆盖所有工作区与会话 |
| 轮次分组 | 聊天流容器 `[data-slot="conversation.chat.flow"]` 下，每个渲染节点带 `[data-chat-turn="<turnId>"]`；同 turnId 归为一轮 |
| 提问识别 | 轮内包含 `class` 以 `_bubble` 结尾的元素（用户/steering 气泡共用）的节点 |
| 过程识别 | `data-chat-flow-kind="turn-process"` 的节点，其内部 `button[aria-expanded]` 是核心原生折叠开关 |
| 折叠方式 | 给整轮除提问外的节点打 `data-ac-hidden`（`display:none`），提问行用伪元素画时间胶囊与摘要，原内容 `visibility:hidden` |
| 状态 | 按 `turnId` 存在内存 `Map`；未知轮次默认「最后一轮展开」，因此切换会话、历史回看都自动收敛 |
| 时间 | 优先读 React fiber 上的 `props.node.data.time`（不受悬停影响），退回原生时钟文本，都没有就不显示 |
| 自愈 | `MutationObserver` + 1.5 秒兜底巡检，React 重渲染后重新贴状态 |

设计取向：**只叠加，不侵入**。核心的折叠状态、流式输出、滚动锚定都不接管；结构认不出时插件什么都不做，只在 console 打一条 `warn`。

### 诊断

页面 DevTools Console：

```js
__acReport()
```

输出每一轮的 `id / expanded / stamp / summary / items`。结构变化（DSH 升级后 DOM 改名）时，看这个能立刻定位是「分组失败」还是「时间取不到」。

#### 自检（12 个场景 50 条检查）

```powershell
python "%USERPROFILE%\.dsh\tools\verify-page.py" --root . --page verify/harness.html --scenario verify/scenarios/b.json --out reports/b
```

### 兼容性

| 平台 / 引擎 | 状态 | 说明 |
| --- | --- | --- |
| Windows（DSH 桌面版，Electron/Chromium） | ✅ 主力验证 | 本轮开发基准 |
| macOS（桌面版；Tauri/WebView 需较新内核） | ✅ 设计兼容 | 只用标准 `mask-image` + 内联 SVG，无平台 API |
| Ubuntu / Debian 等 Linux（Chrome / Edge / Chromium） | ✅ CI 验证安装链路 | 安装脚本、打包、安装冒烟测试跑在 `ubuntu-latest` 上 |
| Linux 上的 Firefox | ⚠️ 未实测 | 用到 `mask-image`（Firefox 支持无前缀写法）；最坏情况只失去渐隐，不影响折叠 |

- **时区**：时间胶囊用浏览器时区。Linux 服务器多为 UTC，此时显示的是 UTC；在 Console 执行
  `window.__dshAccordion = { timeZone: 'Asia/Shanghai' }` 后刷新页面即可覆盖。
- **动态效果**：尊重系统"减少动态效果"（`prefers-reduced-motion`），开启后不播放展开淡入。
- **字体**：时间胶囊与摘要列按像素定宽，Ubuntu / SF 字体下宽度略有差异，不影响布局。

### 已知限制

- 依赖 DSH 聊天面板的内部 DOM 属性（`data-chat-turn` 等），属**非公开契约**，上游改版可能失效；失效时插件静默不动作，不会破坏界面。
- 折叠行是自绘的一行，行内链接需先展开再点。
- 时间取自提问节点的事件时间；极少数节点没有 `time` 时不显示时间，只显示摘要。
- 已发布到 npm（`dsh-session-accordion@3.2.4`）；需要改代码时再按上面的本地 link 方式安装。
- 钉住行的竖线用 `box-shadow:inset 0.67px 0 0 0 #a87b00` 画在内边距里，`padding-left:5px` 负责让位：内容区让出 5px。之所以不用 `border-left:0.67px`，是因为 Chromium 会把小于 1px 的边框取整到 1px（DPR 1 实测 computed 为 1px），拿不到三分之一；阴影不占布局且按亚像素绘制，观感随 DPR 略有差异。宿主行若原本是 content-box 且宽度写死，钉住时长文本可能多折一行；宿主行自带的左内边距会被 `padding-left:5px!important` 覆盖（宿主左边框不受影响）；覆盖后钉住时文字的水平位移 = 5px − 宿主原本的 `padding-left`（原值 5px 才不动，大于 5 向左跳、小于 5 向右跳）。前置条件：宿主规则不得用内联 `!important` 或更高特异性把 `padding-left` 压到 0.67px 以下——细线画在内边距里，内边距一旦小于线宽就会重新盖住首字，此时代码按文档口径失效。

### 同类项目

DSH 生态里已有若干「回合折叠」插件，取舍不同：

| 项目 | 形态 | 与本项目的差别 |
| --- | --- | --- |
| [a179-sanae/dsh-auto-collapse](https://github.com/a179-sanae/dsh-auto-collapse) | 把正文之间的思考/工具/上下文合成二级折叠，保留原生回合摘要 | 答案始终可见；不限制同时展开的轮数 |
| [leon-zym/dsh-fold-turns](https://github.com/leon-zym/dsh-fold-turns) | 完成回合折成一行 `Worked for …`，保留用户消息与回答 | 已标记弃用（DSH 0.1.5+ 原生支持过程折叠） |
| [tntcannon5000/dsh-chat-fold](https://github.com/tntcannon5000/dsh-chat-fold) | 在最终回答上方插入 disclosure | 回答不隐藏；不是手风琴 |
| **本项目** | **整轮（提问 + 回答 + 过程）压成一行，只允许一条展开** | 空间优先：点开才看该轮内容 |

选择建议：想「一眼扫完所有答案」用上面那类；想「一屏看完整个会话骨架、按需展开」用本项目。

### 许可证

MIT，见 [LICENSE](LICENSE)。

---

## English

### What it is

A client plugin for DSH (DeepSeek Harness). It never edits `app.asar` or any core UI source; it only layers three behaviours on top of the rendered transcript:

1. Every finished interaction collapses into **one fixed line**: a time pill (`YYYY-MM-DD HH:mm`) plus a single-line summary of your question, ellipsized when long.
2. Only the **latest interaction** stays open; opening any session, switching workspace/session, or starting a new turn resets the open state to the newest turn (manual expansions are folded too).
3. Clicking a collapsed row expands that turn and folds any other open turn; clicking the question again folds it back.

The execution process (thinking, tool calls, steps) does not expand with the turn: DSH folds it when the answer completes, and it opens only when you click its own summary row.

### What it looks like

```
┌──────────────────────────────────────────────────────────┐
│ 10-28 13:12   Sort these logs by time, dedupe, then…   › │   ← folded (one line)
├──────────────────────────────────────────────────────────┤
│ 10-28 12:58   Check the ESP32 pin conflicts             › │
├──────────────────────────────────────────────────────────┤
│ Your full question                                       │   ← expanded (latest)
│ …answer body…                                            │
│ ▸ 12 steps · 8s thinking · 4 tool calls (click to open)  │
└──────────────────────────────────────────────────────────┘
```

### Features and usage

> The 2.x demo GIFs are gone; the interaction details below are the reference.

Every chat turn folds into **one line**; only the newest turn is expanded. Click a folded line to
expand it (others fold back), click it again to fold it. Pinned turns never fold.

#### Fold / expand

| Action | Result |
| --- | --- |
| Page load or session switch | Only the **newest** turn is expanded; every other turn is one line |
| Click a folded line | That turn expands and the previously open one folds back (one body on screen at a time) |
| Click the open turn again | It folds back to one line |
| A new turn arrives (even while streaming) | The previous turn folds; pinned turns stay open |
| `Esc` | Fold everything |

#### Three visual states

| State | Look |
| --- | --- |
| Folded | Grey chip + secondary text colour, dimmer timestamp |
| Expanded | No chip, plain body |
| Pinned | a ~0.67px gold hairline with a ~4.3px gap on every row of the turn (5px padding minus the line; question and answer); the pin turns red and rotates 45°; folded pinned turns also get a light blue tint |

#### Pinning and memory (📌)

- Click the `📌` at the end of a folded line to pin that turn; it then stays expanded no matter how
  many new messages arrive. Click again to unpin.
- Pin/expand state is stored per session in `localStorage['dsh-ac-mem:<session key>']` and restored
  when you reopen that session.

#### Search (🔍)

- **Closed by default**: after load only the 🔍 button is visible; the search box does not appear.
- The 🔍 button is pinned by CSS into the composer bottom row, 2ch left of the model selector and vertically
  centred on it. Placement is one `@supports (anchor-name: …)` block anchored to the model trigger (the button
  containing `[data-model-id]`) via `anchor-name` / `position-anchor` / `anchor()`; there is no `setInterval`,
  no observer and no per-frame measurement, and no inline `left`/`top` is written. Click it to open the search
  box, click again to close.
- Without anchor positioning support the button falls back to fixed `right: 56px; bottom: 12px` — still static
  (no runtime adjustment).
- The box opens to the **left of** 🔍 on the same horizontal line, so it never covers the composer.
- Typing filters folded lines live: matches are highlighted, non-matching folded lines hide, and a
  `current/total` counter is shown.
- `Enter` jumps to the next match and expands it; `Esc` closes search and restores the list.
- `Ctrl/Cmd+Shift+K` also opens it (**best effort**: DSH's own finder grabs `Ctrl+Shift+F`,
  `Ctrl+Alt+F` and sometimes `Ctrl+Shift+K`, so the 🔍 button is the reliable entry point).
- Only turns inside the **currently loaded window** are searched; click "load earlier" first to
  include older history.

#### Timeline, fork badge, performance

- Day headers (`Today` / `Yesterday` / `MM-DD`) are inserted per day; hovering a folded line shows a
  preview bubble with that turn's question.
- Forked sessions show `↳ Fork · L<depth> · <origin title>` at the top.
- The plugin **never writes `scrollTop`**; you always own the scroll position.
- While scrolling, only **newly added turn rows** are folded synchronously (so heights never grow
  then shrink, which is what makes a scrollbar jitter); streaming deltas are throttled through
  `requestAnimationFrame` instead of re-walking the whole transcript per token.
- Pin-overlay geometry is measured at most once per 90ms while scrolling, then corrected exactly
  once scrolling stops. Rows whose signature is unchanged are skipped entirely.

#### Switches

```js
__acConfig({ timeline: false, pin: false, memory: false, search: false,
             forkchip: false, incremental: false, i18n: 'en', theme: 'light' });
localStorage.removeItem('dsh-ac-config'); // back to defaults
```

Keyboard: `j` / `k` move between folded lines, `Esc` folds everything; interactive elements expose
`aria-*` attributes and an `aria-live` counter.

### Install

#### npm (recommended)

```bash
# desktop app
dsh plugin --profile desktop add dsh-session-accordion@3.2.4

# or without a global install
npx -y @deepseek-ai/dsh plugin --profile desktop add dsh-session-accordion@3.2.4

# DSH Web UI
dsh plugin --profile web add dsh-session-accordion@3.2.4
```

Then fully quit DSH and start it again.

#### Option A: link a local checkout

Prerequisite: a host that runs the DSH Web UI — the Windows/macOS desktop app, or `dsh web` on Linux. The profile name depends on the host: `desktop` for the desktop app, `web` for `dsh web`, or your own name for a custom profile.

#### Windows (PowerShell)

```powershell
git clone https://github.com/ayuanxx-max/dsh-session-accordion.git
$repo = (Resolve-Path .\dsh-session-accordion).Path
$nm = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules"
New-Item -ItemType Junction -Path "$nm\dsh-session-accordion" -Target $repo
```

#### Linux / macOS (bash)

```bash
git clone https://github.com/ayuanxx-max/dsh-session-accordion.git
repo="$(cd dsh-session-accordion && pwd)"
profile="${DSH_PROFILE:-web}"        # use desktop for the desktop app
mkdir -p "$HOME/.dsh/profiles/$profile/node_modules"
ln -sfn "$repo" "$HOME/.dsh/profiles/$profile/node_modules/dsh-session-accordion"
```

> **The symlink must use an absolute path**; a relative target breaks as soon as the profile directory moves.
> One-shot alternative (backs up and merges `package.json`): `bash scripts/install.sh --profile web --apply`.
> Windows equivalent: `powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -Profile desktop -Apply`.

#### Option B: install the release tarball (no symlink / junction)

```bash
# pnpm copies the tarball into the profile; no symlink or junction involved
dsh plugin --profile web add /path/to/dsh-session-accordion-2.5.3.tgz
# then add "dsh-session-accordion" to dsh.profile.bundles and restart DSH
```

> To upgrade, download the new tarball and run the command again; no `git pull` needed.

#### Register in the profile (same on every OS)

```jsonc
// ~/.dsh/profiles/<profile>/package.json
{
  "dependencies": {
    "dsh-session-accordion": "link:/absolute/path/to/dsh-session-accordion"
  },
  "dsh": {
    "profile": {
      "bundles": ["dsh-session-accordion"]
    }
  }
}
```

4. **Quit DSH completely and start it again** (profile-layer change; refreshing the page is not enough).
5. Settings → Chat → **When to collapse work details = On completion**. The plugin relies on this so the process folds by itself.

> Copying the repo into `node_modules` also works, but a symlink keeps upgrades to `git pull` + restart.

### Uninstall

1. Remove `dsh-session-accordion` from `dependencies` and `dsh.profile.bundles`.
2. Remove the link: Windows `Remove-Item node_modules\dsh-session-accordion`; Linux/macOS `rm ~/.dsh/profiles/<profile>/node_modules/dsh-session-accordion` (the link only; the source directory stays).
3. Restart DSH.

### How it works

| Point | Detail |
| --- | --- |
| Mount | A client plugin (`dsh.client`, `platform: web`, `immediately: true`) loaded once with the web app, so it covers every workspace and session |
| Turn grouping | Inside `[data-slot="conversation.chat.flow"]`, each rendered node carries `[data-chat-turn="<turnId>"]`; nodes sharing a turn id form one turn |
| User node | The node whose subtree contains an element with a class ending in `_bubble` (user and steering bubbles share it) |
| Process node | The node with `data-chat-flow-kind="turn-process"`; its `button[aria-expanded]` is the built-in fold control |
| Folding | Marks every non-user node of the turn with `data-ac-hidden` (`display:none`); the user row draws its pill and summary with pseudo-elements while the real bubble is `visibility:hidden` |
| State | An in-memory `Map` keyed by `turnId`; unknown turns default to "last one expanded", which is why session switches and history reloads converge on their own |
| Timestamp | Read from the React fiber (`props.node.data.time`) first, then the native clock text; nothing is invented if neither exists |
| Self-healing | `MutationObserver` plus a 1.5 s safety sweep re-applies state after React re-renders |

Design stance: **layer, never invade**. Core folding, streaming output and scroll anchoring stay untouched; when the structure cannot be recognised the plugin does nothing and logs a single `warn`.

### Diagnostics

In the page DevTools console:

```js
__acReport()
```

It prints `id / expanded / stamp / summary / items` per turn. After an upstream UI change this tells you immediately whether grouping failed or the timestamp went missing.

### Compatibility

| Platform / engine | Status | Notes |
| --- | --- | --- |
| Windows (DSH desktop, Electron/Chromium) | ✅ primary target | Development baseline |
| macOS (desktop app; Tauri/WebView needs a recent engine) | ✅ designed to work | Standard `mask-image` plus inline SVG only, no platform APIs |
| Ubuntu / Debian and other Linux (Chrome / Edge / Chromium) | ✅ install path verified in CI | installer, packaging and install smoke test run on `ubuntu-latest` |
| Firefox on Linux | ⚠️ not exercised | uses `mask-image` (Firefox ships the unprefixed property); worst case the fade is lost, folding still works |

- **Time zone**: the time pill uses the browser time zone. A Linux server is often UTC, so rows show UTC;
  run `window.__dshAccordion = { timeZone: 'Asia/Shanghai' }` in the console and reload to override.
- **Motion**: respects `prefers-reduced-motion`; the expand fade is skipped when it is enabled.
- **Fonts**: pill and summary columns are pixel-sized, so Ubuntu/SF fonts shift widths slightly without breaking the layout.

### Known limitations

- Relies on internal DOM attributes of the DSH chat panel (`data-chat-turn`, …). That is a **private contract** and may break on an upstream redesign; the plugin then fails safe by doing nothing.
- The folded row is self-drawn, so links inside a question need one click to expand first.
- Timestamps come from the question node's event time; the rare node without `time` shows a summary only.
- Published on npm (`dsh-session-accordion@3.2.4`); use the local link above only when you need to modify the code.
- The pinned rail is drawn with `box-shadow: inset 0.67px 0 0 0 #a87b00` inside the padding box, while `padding-left: 5px` makes the room: the content box gives up 5px. A `border-left: 0.67px` is not used because Chromium rounds sub-1px borders up to 1px (computed 1px at DPR 1), which loses the one-third; a shadow takes no layout space and paints sub-pixel, so the look varies slightly with DPR. On a host row that is content-box with a fixed width, long text may wrap one line earlier while pinned, and a host-provided left padding is overridden by `padding-left: 5px !important` (the host's own left border is left untouched); after that override the pinned text shifts by 5px − the host's original `padding-left` (no shift only when it was 5px). Precondition: no host rule may force `padding-left` below 0.67px with an inline `!important` or higher specificity — the hairline is painted inside the padding, so a padding narrower than the line would cover the first glyph again.

### Similar projects

The DSH ecosystem already has a few turn-folding plugins. They make a different trade-off:

| Project | Shape | Difference from this one |
| --- | --- | --- |
| [a179-sanae/dsh-auto-collapse](https://github.com/a179-sanae/dsh-auto-collapse) | Merges reasoning/tool/context blocks between prose into a secondary disclosure, keeping the native turn summary | The answer always stays visible; several turns can be open at once |
| [leon-zym/dsh-fold-turns](https://github.com/leon-zym/dsh-fold-turns) | Folds a completed turn into a `Worked for …` row, keeping the user message and answer | Marked deprecated (DSH 0.1.5+ folds processes natively) |
| [tntcannon5000/dsh-chat-fold](https://github.com/tntcannon5000/dsh-chat-fold) | Inserts a disclosure above the final answer | The answer stays visible; not an accordion |
| **This project** | **Folds the whole turn (question + answer + process) into one row and allows only one open turn** | Space first: click a row to read that turn |

Pick the former if you want to skim every answer at once; pick this one if you want the whole session skeleton on one screen and open turns on demand.

### License

MIT, see [LICENSE](LICENSE).
