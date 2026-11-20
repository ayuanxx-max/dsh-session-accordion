# rewrite/ — v4 折叠功能的可维护源

`../client.js` 是**产物**，不要直接改；改这里的分片，然后：

```powershell
python rewrite\build.py          # 生成 client.js
python rewrite\build.py --check  # 校验产物与分片一致（不一致退出码 1）
node --check client.js           # 语法闸门
```

## 分片

| 文件 | 职责 |
| --- | --- |
| `p1-head.js` | 头注释、选择器/属性常量、`S` 状态、`CFG`、`T` 时间常数、i18n、主题 |
| `p2-style.js` | 全部 CSS（折叠行、时间胶囊、摘要、零 DOM 图钉、日期分隔、搜索框、入口按钮、暗色覆盖） |
| `p3-core.js` | 时间与摘要、会话键、记忆读写、流/行扫描、滚动宿主选择 |
| `p4-render.js` | 展开判定、`render()` 单趟、`paint()`、图钉、日期分隔、锚点补偿 |
| `p5-ui.js` | 分叉徽标、搜索过滤与 UI、🔍 入口按钮、悬停预览、点击/键盘、滚动处理 |
| `p5b-chrome.js` | 收尾相：新轮淡入标记、入口按钮与搜索框显隐 |
| `p6-life.js` | 调度、MutationObserver、`start()/stop()`、诊断与全局入口 |
| `p7-guard.js` | 内核 withdraw 兜底 + 模块导出（`inject: []` / `apply`） |

## 为什么分片

v3 的 2 485 行是十几轮补丁叠出来的：同一件事有两三个写入点（图钉、滚动、展开判定），
每次修复都在旧逻辑上再加一层。v4 按「一趟渲染 + 单一写入点」重排，分片只为了让
每一层的边界看得见；拼接后依旧是单个 `client.js`（DSH 只加载一个文件）。

约定：

- 分片内部**不留 `'use strict'`**（工厂函数里可以有），顶层不写 `export`；
- 所有跨分片调用都是函数声明（提升），常量只在模块初始化时使用；
- 写完必须 `build.py --check` + `node --check` + 全量 harness（`verify/scenarios/*.json`）。
