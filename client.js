/*!
 * dsh-session-accordion · v4（2026-11-20 重写，单文件，无构建）
 *
 * 每一轮对话折成一行（时间胶囊 + 提问摘要），只保留最新一轮展开；📌 钉住的轮次永不折。
 * 纯客户端插件：不碰 app.asar、不碰会话文件、不改内核配置。
 *
 * 这次重写固定下来的六条约束（后续改动必须继续成立，别再靠补丁叠）：
 *  1) 单写入口：render() 是唯一按轮写 DOM 的地方，读相 → 写相 → 收尾补锚点，一趟只做一次。
 *  2) 零节点图钉：📌 由「属性 + CSS 背景图」画出。应用是 @tanstack/react-virtual 虚拟列表，
 *     行元素会被回收去显示别的轮次；插进去的真节点会变残影（历史 bug「一圈两个 📌」）。
 *  3) 写 scrollTop 只允许两处：① 检测到「上面插进了更早轮次」的 700ms 窗口内补锚点；
 *     ② 关闭搜索时还原位置。其余一律只读，高度变化交给浏览器原生滚动锚定。
 *  4) 应用自己的动效窗口（scroller.style.overflowAnchor === 'none'）内一个字都不改：
 *     它在拿中间态量高度并写 scrollTop，我们插一手就把「加载更早」顶到最底部。
 *  5) 事件回调只走 safeRender()：异常只 console.warn，绝不留半折叠 DOM。
 *  6) 结构认不出（没有 [data-slot="conversation.chat.flow"] / 没有 [data-chat-turn]）就什么都不做。
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-accordion',
  factory: function () {
    'use strict';

    /* 跨闭包单例：插件被加载两次（profile 与 link: 同存、HMR 重载）时第二个实例完全不装，
       否则两个观察器会互相对折，而 window.__acStop() 只能停掉后一个。 */
    if (window.__acOwner === true) {
      return { inject: [], apply: function () {} };
    }
    window.__acOwner = true;

    /* ================================================================== *
     * 1. 常量：属性名、选择器、id 只在这里写一次
     * ================================================================== */
    const NS = 'ac';
    const STYLE_ID = 'dsh-auto-collapse-style';
    const FLOW_SEL = '[data-slot="conversation.chat.flow"]';
    const ITEM_SEL = '[data-chat-turn]';
    const PROC_ATTR = 'data-chat-flow-kind';
    const BUBBLE_SEL = '[class*="_bubble"]';
    const TIME_SEL = '[class*="_timeStart"],[class*="_timeEnd"]';

    const ATTR = {
      hidden: 'data-ac-hidden',
      line: 'data-ac-line',
      user: 'data-ac-user',
      text: 'data-ac-text',
      time: 'data-ac-time',
      fresh: 'data-ac-fresh',
      pinned: 'data-ac-pinned',
      pinable: 'data-ac-pinable',
      pinlabel: 'data-ac-pinlabel',
      day: 'data-ac-day',
      filtered: 'data-ac-filtered',
      hit: 'data-ac-hit',
      theme: 'data-ac-theme',
    };
    const ALL_ATTRS = Object.keys(ATTR).map(function (k) { return ATTR[k]; });

    const CFG_KEY = 'dsh-ac-config';
    const MEM_PREFIX = 'dsh-ac-mem:';
    const DEBUG_KEY = 'dsh-ac-debug';
    const LOG = '[auto-collapse]';
    const DEFAULT_CFG = {
      timeline: true, pin: true, memory: true, search: true, forkchip: true, guard: true,
      incremental: true, i18n: 'auto', theme: 'auto',
    };

    /* 时间与节奏：集中在这里，改手感只改这一处。 */
    const T = {
      scrollQuiet: 160,      // 滚动后静默窗口：不弹预览、不换展开目标
      adoptThrottle: 400,    // adoptScroller 上溯限频
      previewDelay: 160,     // hover 预览出现延时
      /* hover 预览离开后关闭延时（可回退取消） */
      previewHide: 140,
      memCap: 24,   /* 会话记忆槽位上限（dsh-ac-mem:*）；最坏残留 memCap+1，当前会话槽位永不被删 */
      freshHold: 200,        // data-ac-fresh 保留
      motionRetry: 70,       // 动效门重试间隔
      motionMax: 1500,       // 动效门最长等待，超时视为卡死放行
      prependWindow: 700,    // 加载更早的锚点补偿窗口
      syncFloor: 12,         // 观察器里同步 render 的最小间隔
      hiddenReset: 1500,     // 整片不可见多久后重置状态
      pinSyncFloor: 90,      // 滚动中 pin 属性刷新上限
      settleWindow: 120,     // 判定「真换会话」的时间窗
      bottomSlack: 48,       // 「停在底部」的容差
      summaryMax: 180,
      previewMax: 300,
      clockMax: 24,
    };

    /* ================================================================== *
     * 2. 状态：一个对象装下所有可变状态（排查时打印它就够）
     * ================================================================== */
    const S = {
      cfg: loadCfg(),
      started: false,
      disposed: false,
      pending: false,
      owner: false,
      /* 折叠模型 */
      expandedId: null,
      userFolded: false,
      seenIds: [],
      disjointSince: 0,
      lastTrackKey: '',
      /* 记忆 */
      memKey: '',
      savedState: '',
      pinned: new Set(),
      /* 搜索 */
      query: '',
      searchOpen: false,
      matches: [],
      matchIdx: 0,
      searchReturn: null,
      /* 滚动 */
      quietUntil: 0,
      shell: null,
      intentAt: 0,
      selfTop: -1,
      lastScrollTop: 0,
      lastWheelAt: 0,
      diagN: 0,
      diagLog: [],
      diagLoaded: false,
      diagAttempt: null,
      diagStore: 'unknown',
      host: null,
      hostBound: false,
      keyBound: false,
      adoptAt: 0,
      intentAdoptAt: 0,   /* 上一次由滚动意图触发的全量上溯时刻（与 adoptAt 分开限频） */
      chatScroller: null,
      /* 动效门 / 加载更早 */
      motionAt: 0,
      prevFirstId: null,
      prependAt: 0,
      /* 时间线 / 预览 */
      previewEl: null,
      previewFor: null,
      previewTimer: 0,
      previewPending: null,
      previewHideTimer: 0,
      lastSay: '',
      lastDaySig: '',
      lastForkSig: '',
      hiddenSince: 0,
      /* 生命周期 */
      observer: null,
      bodyObserver: null,
      flow: null,
      ime: false,
      freshUntil: 0,
      timer: 0,
      applyDepth: 0,
      lastSyncAt: 0,
      lastPinSync: 0,
      lastIdleSig: '',
      freshSeq: 0,
      /* 🔍 入口几何 */
      sendCache: null,
      findGeom: '',
      findBase: '',
      findRight: 0,
      /* 缓存 */
      text: new WeakMap(),
      stamp: new WeakMap(),
      row: new WeakMap(),
      rest: new WeakMap(),
      listeners: [],
      lastPinRows: null,
    };

    const STATS = { passes: 0, rows: 0, skipped: 0, writes: 0, daysAdd: 0, daysDel: 0 };
    const DBG = {
      on: dbgEnabled(),
      counters: {
        pass: 0, apply: 0, mut: 0, wheel: 0, reset: 0, rFlow: 0, rEmpty: 0, noVis: 0,
        keyChange: 0, memRestore: 0,
      memSweep: 0, keepDuringScroll: 0, motionHold: 0, prepend: 0,
        pinned: 0, pv: 0, pvSupp: 0, sync: 0, scheduled: 0, jump: 0, scrollN: 0,
      },
      lines: [],
      probe: '',
      el: null,
    };

    const guardState = { installed: [], hits: 0, subs: new WeakSet(), pairs: [], unsubs: [], ctx: null };

    function dbgEnabled() {
      try {
        return window.localStorage.getItem(DEBUG_KEY) === '1';
      } catch (err) {
        return false;
      }
    }

    function log(level, message, extra) {
      const fn = level === 'warn' ? console.warn : console.info;
      try {
        if (extra === undefined) fn(LOG + ' ' + message);
        else fn(LOG + ' ' + message, extra);
      } catch (err) {
        /* 控制台不可用（隐私模式/被劫持）时不许影响主流程 */
      }
    }

    /* ================================================================== *
     * 3. 配置 / i18n / 主题
     * ================================================================== */
    function loadCfg() {
      const base = Object.assign({}, DEFAULT_CFG);
      try {
        const raw = window.localStorage.getItem(CFG_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') Object.assign(base, parsed);
        }
      } catch (err) {
        /* 私密模式 / 坏 JSON：用默认值，不打扰用户 */
      }
      return base;
    }

    function saveCfg() {
      try {
        window.localStorage.setItem(CFG_KEY, JSON.stringify(S.cfg));
      } catch (err) {
        /* 只在本会话生效 */
      }
    }

    const STRINGS = {
      zh: {
        pin: '钉住', unpin: '解除钉住', search: '搜索提问', searchHint: '输入关键词 · Enter 下一个 · Esc 关闭',
        searchLabel: '按提问内容过滤折叠行', pinLabel: '把这一轮钉住，新消息不再折叠它',
        noMatch: '无匹配', preview: '点击展开', fork: '分叉', turns: '轮',
        today: '今天', yesterday: '昨天', earlier: '更早',
        turn: '第', turnUnit: '轮', expand: '已展开', collapse: '已收起',
      },
      en: {
        pin: 'Pin', unpin: 'Unpin', search: 'Search prompts', searchHint: 'Type to filter · Enter next · Esc close',
        searchLabel: 'Filter folded turns by prompt text', pinLabel: 'Pin this turn so new messages keep it open',
        noMatch: 'No match', preview: 'Click to expand', fork: 'Fork', turns: 'turns',
        today: 'Today', yesterday: 'Yesterday', earlier: 'Earlier',
        turn: 'turn', turnUnit: '', expand: 'expanded', collapse: 'collapsed',
      },
    };

    function lang() {
      const want = S.cfg.i18n;
      if (want === 'zh' || want === 'en') return want;
      const picks = [];
      try {
        picks.push(document.documentElement.getAttribute('lang'));
        picks.push(document.body === null ? null : document.body.getAttribute('lang'));
        picks.push(window.navigator.language);
        picks.push(window.navigator.userLanguage);
      } catch (err) {
        /* 取不到就走最后兜底 */
      }
      for (let i = 0; i < picks.length; i += 1) {
        const v = String(picks[i] || '');
        if (/^zh/i.test(v)) return 'zh';
        if (/^en/i.test(v)) return 'en';
      }
      return 'zh';
    }

    function t(key) {
      const dict = STRINGS[lang()] || STRINGS.zh;
      if (dict[key] !== undefined) return dict[key];
      return STRINGS.zh[key] !== undefined ? STRINGS.zh[key] : key;
    }

    function applyTheme() {
      try {
        const root = document.documentElement;
        const mode = S.cfg.theme;
        if (mode === 'light' || mode === 'dark') root.setAttribute(ATTR.theme, mode);
        else root.removeAttribute(ATTR.theme);
      } catch (err) {
        /* 主题只影响观感 */
      }
    }

    /* ================================================================== *
     * 4. 样式：一个 <style>，全部由属性驱动；没有一行样式靠 JS 逐行写
     * ================================================================== */
    /* 折叠行视觉参照 3.1.2：时间胶囊 86px 固定宽 -> 图钉固定槽位 -> 摘要自 124px 起 */
    const CHEVRON = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2712%27%20height=%2712%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23909090%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpolyline%20points=%279%206%2015%2012%209%2018%27/%3E%3C/svg%3E")';

    /* 图钉：和 3.1.2 一样画成背景图，位置固定，不做任何逐行测量 */
    const PIN_GREY = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20fill=%27%239aa0a6%27%20d=%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27/%3E%3C/svg%3E")';
    const PIN_RED = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20fill=%27%23e5484d%27%20d=%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27/%3E%3C/svg%3E")';
    const PIN_BLUE = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20fill=%27%232f6bff%27%20d=%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27/%3E%3C/svg%3E")';

    /* 钉住态：实心图钉转红并斜置 45°；取消钉住回到上面那张灰色直立图钉。
       斜置做成 SVG 内部的 rotate，而不是 CSS transform：背景图不参与 layout，
       虚拟列表回收行时也不会有任何重排。 */
    const PIN_TILT_RED = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cg%20transform=%27rotate(-45%2012%2012)%27%3E%3Cpath%20fill=%27%23e5484d%27%20d=%27M16%2012V4h1V2H7v2h1v8l-2%202v2h5.2v6h1.6v-6H18v-2l-2-2z%27/%3E%3C/g%3E%3C/svg%3E")';

    const CSS = [
      '#' + STYLE_ID + '-live{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;',
      'overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}',

      '[data-ac-hidden="1"]{display:none!important}',

      '[data-ac-user="1"]{position:relative}',
      '[data-ac-line="1"]{display:block!important;box-sizing:border-box!important;position:relative!important;',
      'overflow:hidden!important;white-space:nowrap!important;height:32px!important;max-height:32px!important;',
      'margin:2px 2px 6px!important;padding:0 34px 0 0!important;border-left:3px solid transparent!important;',
      'border-radius:10px!important;background-color:rgba(127,127,127,.10)!important;',
      'background-image:' + PIN_GREY + ',' + CHEVRON + '!important;',
      'background-repeat:no-repeat,no-repeat!important;',
      'background-position:132px 50%,calc(100% - 21px) 50%!important;',
      'background-size:14px 14px,12px 12px!important;',
      'box-shadow:none!important;outline:none!important;cursor:pointer!important;',
      'color:var(--dsw-alias-label-secondary,#6b6b6b)!important;font:inherit!important;text-align:left!important;',
      'transition:background-color .12s ease,box-shadow .12s ease!important}',
      '[data-ac-line="1"]>*{display:none!important}',

      '[data-ac-line="1"]::before{content:attr(data-ac-time);position:absolute;left:8px;top:50%;',
      'transform:translateY(-50%);width:120px;text-align:center;font:11px/18px ui-monospace,SFMono-Regular,Consolas,monospace;',
      'border-radius:999px;letter-spacing:.02em;font-variant-numeric:tabular-nums;',
      'color:var(--dsw-alias-label-tertiary,#9aa0a6);background:rgba(127,127,127,.16);pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::before{content:none}',

      '[data-ac-line="1"]::after{content:attr(data-ac-text);position:absolute;left:156px;right:34px;top:50%;',
      'transform:translateY(-50%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      'font-weight:500;color:var(--dsw-alias-label-primary,#2f2f2f);pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::after{left:36px}',
      '[data-ac-line="1"]:not([data-ac-time]){background-position:12px 50%,calc(100% - 21px) 50%!important}',

      '[data-ac-line="0"]{background:none!important}',

      '[data-ac-line="1"]:hover{background-color:rgba(127,127,127,.16)!important;',
      'background-image:' + PIN_RED + ',' + CHEVRON + '!important}',
      /* 钉住行：红 + 斜；这条排在 :hover 规则之后，钉住时悬停也保持斜置红图钉 */
      '[data-ac-line="1"][data-ac-pinned="1"]{background-image:' + PIN_TILT_RED + ',' + CHEVRON + '!important}',

      /* 钉住行竖线 = inset 阴影 0.67px（原 2px 的三分之一）+ 内边距 5px 让出空隙。
         边框做不到 1/3：Chromium 会把小于 1px 的 border 取整到 1px（DPR 1 实测 computed 1px）；
         inset 阴影不占布局、按亚像素绘制，能真的画出 0.67px，且只落在内边距里、不压字。
         颜色金黄 #a87b00：按 WCAG 相对亮度算，对白底 3.8:1、对 #1a1a1a 4.6:1，过非文本 3:1 门槛；
         纯亮黄 #ffc400 对白底只有 1.6:1，浅色主题几乎看不见，所以不取。 */
      /* 跨平台：选择器重复三次把特异性抬到 (0,3,0)，压过此前同属性、特异性更低的宿主
         !important 规则（Linux 版 DSH 主题出现过这种覆盖：内边距不生效、阴影不显示）。
         注意上限：宿主规则若到 (0,4,0) 及以上，或写成内联 !important，仍然会覆盖本规则，
         harness 的 railBeatsHostTheme 会把这条上限实测出来。
         padding-left 与 padding-inline-start 同值并列声明，兼容只认逻辑属性的引擎；两者在
         horizontal-tb + LTR 下映射到同一边，不叠加。竖线仍是 inset 阴影，宿主自带左边框
         不改色（保持「1px 宿主边框 + 0.67px 发丝线」的既有契约）。 */
      '[data-ac-pinned="1"][data-ac-pinned="1"][data-ac-pinned="1"]{box-shadow:inset 0.67px 0 0 0 #a87b00!important;',
      'padding-left:5px!important;padding-inline-start:5px!important;',
      'box-sizing:border-box!important}',
      '[data-ac-pinable="1"]:not([data-ac-line="1"]) [class*="_bubble"]{background-image:' + PIN_GREY + '!important;',
      'background-repeat:no-repeat!important;background-position:left 4px center!important;',
      'background-size:14px 14px!important;padding-left:24px!important}',
      '[data-ac-pinable="1"]:not([data-ac-line="1"]):hover [class*="_bubble"]{background-image:' + PIN_RED + '!important}',
      '[data-ac-pinned="1"][data-ac-pinable="1"]:not([data-ac-line="1"]) [class*="_bubble"]{background-image:' + PIN_TILT_RED + '!important}',
      /* 钉住轮恒为展开态（p4-render.js 的 expanded 判定），图钉实际画在气泡上；
         上面那条 pinable:hover 特异性更高（0,4,0 + 气泡类），所以钉住时必须再补一条特异性更高（0,5,0 + 气泡类）的悬停规则，
         否则「点完图钉、指针还在气泡上」显示的是未钉住的直立红钉。 */
      '[data-ac-pinned="1"][data-ac-pinable="1"]:not([data-ac-line="1"]):hover [class*="_bubble"]{background-image:' + PIN_TILT_RED + '!important}',
      '[data-ac-pinned="1"][data-ac-line="1"]{background-color:rgba(111,140,255,.12)!important;cursor:pointer}',

      /* 新轮淡入 */
      '@keyframes dsh-ac-fade{from{opacity:0;transform:translateY(-3px)}to{opacity:1;transform:none}}',
      '[data-ac-fresh="1"]{animation:dsh-ac-fade .16s ease}',
      '@media (prefers-reduced-motion:reduce){[data-ac-fresh="1"]{animation:none}}',

      /* 日期吸头 */
      '.dsh-ac-day{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:8px;',
      'margin:10px 2px 4px;padding:2px 0;font:11px/1.6 system-ui,sans-serif;letter-spacing:.4px;',
      'color:var(--dsw-alias-label-tertiary,#9a9a9a);background:linear-gradient(to bottom,var(--dsw-alias-bg-base,#fff) 70%,transparent);',
      'pointer-events:none}',
      '.dsh-ac-day::after{content:"";flex:1;height:1px;background:currentColor;opacity:.18}',

      /* 悬停预览 */
      '#dsh-ac-preview{position:fixed;z-index:2147483000;display:none;max-width:340px;padding:8px 10px;',
      'border-radius:10px;background:var(--dsw-alias-bg-elevated,#1f1f22);color:var(--dsw-alias-label-primary,#f5f5f5);',
      'box-shadow:0 8px 28px rgba(0,0,0,.28);font:12px/1.5 system-ui,sans-serif;pointer-events:none;white-space:pre-wrap}',
      '.dsh-ac-preview-head{font-size:11px;opacity:.6;margin-bottom:2px}',

      /* 分叉徽标 */
      '.dsh-ac-fork{margin:2px 2px 8px;padding:4px 10px;border-radius:999px;display:inline-block;',
      'font:11px/1.6 system-ui,sans-serif;color:var(--dsw-alias-brand-primary,#2f6bff);',
      'background:rgba(47,107,255,.10);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2f6bff) 10%,transparent)}',

      /* 🔍 入口：与发送箭头同尺寸、右对齐、贴其上方 */
      '#dsh-ac-find{position:fixed;z-index:2147482000;display:flex;align-items:center;justify-content:center;',
      'border:0;border-radius:999px;cursor:pointer;padding:0;margin:0;',
      'width:var(--ac-find-size,32px);height:var(--ac-find-size,32px);',
      'left:var(--ac-find-left,16px);top:var(--ac-find-top,16px);',
      'background:#f4f4f5;background:color-mix(in srgb,var(--dsw-alias-bg-elevated,#f4f4f5) 92%,transparent);',
      'color:var(--dsw-alias-label-secondary,#666);box-shadow:0 2px 10px rgba(0,0,0,.12);',
      'opacity:.55;transition:opacity .12s ease}',
      '#dsh-ac-find:hover,#dsh-ac-find[aria-pressed="true"]{opacity:1}',
      '#dsh-ac-find::before{content:"\\1F50D";font-size:calc(var(--ac-find-size,32px) * .5);line-height:1}',

      /* 搜索框：开在入口左侧，同一行 */
      '#dsh-ac-search{position:fixed;z-index:2147482001;display:none;align-items:center;gap:6px;',
      'right:var(--ac-q-right,60px);left:auto;top:var(--ac-q-top,16px);height:var(--ac-find-size,32px);',
      'padding:0 8px;border-radius:999px;background:var(--dsw-alias-bg-elevated,#fff);',
      'box-shadow:0 2px 14px rgba(0,0,0,.16);border:1px solid rgba(0,0,0,.14);border:1px solid color-mix(in srgb,currentColor 14%,transparent)}',
      '#dsh-ac-search .dsh-ac-q{border:0;outline:none;background:transparent;color:inherit;',
      'font:13px/1 system-ui,sans-serif;width:170px;padding:4px 2px}',
      '#dsh-ac-search .dsh-ac-count{font:11px/1 ui-monospace,Consolas,monospace;opacity:.65;min-width:34px;text-align:right}',
      '#dsh-ac-search .dsh-ac-close{border:0;background:transparent;color:inherit;cursor:pointer;',
      'opacity:.6;font-size:15px;line-height:1;padding:2px 4px}',
      '#dsh-ac-search .dsh-ac-close:hover{opacity:1}',
      '[data-ac-filtered="1"]{display:none!important}',
      '[data-ac-hit="1"]{box-shadow:inset 0 0 0 1px rgba(255,196,0,.55)!important}',

      /* 深色下把浅色底换掉 */
      '@media (prefers-color-scheme:dark){[data-ac-line="1"]{background-color:var(--dsw-alias-bg-elevated,#232326)!important}}',
      '[data-ac-theme="light"] [data-ac-line="1"]{background-color:#f4f4f5!important;color:#6b6b6b!important}',
    ].join('');

    function ensureStyle() {
      let el = document.getElementById(STYLE_ID);
      if (el === null) {
        el = document.createElement('style');
        el.id = STYLE_ID;
        (document.head || document.documentElement).appendChild(el);
      }
      if (el.textContent !== CSS) el.textContent = CSS;
      return el;
    }

    function dropStyle() {
      const el = document.getElementById(STYLE_ID);
      if (el !== null && el.parentNode !== null) el.parentNode.removeChild(el);
    }

    /* ================================================================== *
     * 5. 纯函数：时间 / 摘要 / 会话键（无副作用，可单独 assertEquals）
     * ================================================================== */
    function pad2(v) { return v < 10 ? '0' + v : String(v); }

    function timeZoneOf() {
      try {
        const z = window.__dshAccordion && window.__dshAccordion.timeZone;
        return typeof z === 'string' && z !== '' ? z : undefined;
      } catch (err) {
        return undefined;
      }
    }

    function two(n) { return n < 10 ? '0' + n : String(n); }

    /** 数字/Date/数字串 → HH:mm；< 1e11 视为秒（老接口给的是秒）。 */
    function fmtTime(value) {
      if (value === undefined || value === null || value === '') return '';
      let ms = NaN;
      if (value instanceof Date) ms = value.getTime();
      else if (typeof value === 'number') ms = value < 1e11 ? value * 1000 : value;
      else if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
        const n = Number(value.trim());
        ms = n < 1e11 ? n * 1000 : n;
      }
      if (!isFinite(ms) || ms <= 0) return '';
      const d = new Date(ms);
      const tz = timeZoneOf();
      if (tz !== undefined) {
        try {
          const parts = new Intl.DateTimeFormat('en-GB', {
            year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz,
          }).formatToParts(d);
          let yr = '', mo = '', da = '', hh = '', mi = '';
          for (let i = 0; i < parts.length; i += 1) {
            if (parts[i].type === 'year') yr = parts[i].value;
            if (parts[i].type === 'month') mo = parts[i].value;
            if (parts[i].type === 'day') da = parts[i].value;
            if (parts[i].type === 'hour') hh = parts[i].value;
            if (parts[i].type === 'minute') mi = parts[i].value;
          }
          if (hh !== '' && mi !== '') {
            const head = yr !== '' && mo !== '' && da !== '' ? yr + '-' + mo + '-' + da + ' ' : '';
            return head + two(Number(hh) % 24) + ':' + mi;
          }
        } catch (err) {
          /* 非法时区名：退回本地时间 */
        }
      }
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
    }

    /** 任意时钟文本 → MM-DD HH:mm / HH:mm；认不出就截断原样返回。 */
    function normalizeClock(raw) {
      const v = String(raw === undefined || raw === null ? '' : raw).replace(/\s+/g, ' ').trim();
      if (v === '') return '';
      let m = /(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(v);
      if (m !== null) return m[1] + '-' + pad2(Number(m[2])) + '-' + pad2(Number(m[3])) + ' ' + pad2(Number(m[4])) + ':' + m[5];
      m = /(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(v);
      if (m !== null) {
        /* 真实 DOM 的时钟文本常常只有「MM-DD HH:mm」，没有年：补上当前年，
           若这天的月日还没到（比今天靠后）就退一年，避免跨年显示成未来日期。 */
        const now = new Date();
        const mm = Number(m[1]);
        const dd = Number(m[2]);
        /* 月日必须真实存在：2024 是闰年，能验 02-29 也能挡 02-30 / 13-45。 */
        const probe = new Date(2024, mm - 1, dd);
        if (probe.getMonth() !== mm - 1 || probe.getDate() !== dd) return v.length > T.clockMax ? v.slice(0, T.clockMax) + '…' : v;
        let yr = now.getFullYear();
        if (mm > now.getMonth() + 1 || (mm === now.getMonth() + 1 && dd > now.getDate())) yr -= 1;
        return yr + '-' + pad2(mm) + '-' + pad2(dd) + ' ' + pad2(Number(m[3])) + ':' + m[4];
      }
      m = /\b(\d{1,2}):(\d{2})\b/.exec(v);
      if (m !== null) return pad2(Number(m[1])) + ':' + m[2];
      return v.length > T.clockMax ? v.slice(0, T.clockMax) + '…' : v;
    }

    /** 向上找 React fiber 上的时间戳（最多 14 层，只认常见字段名）。 */
    function fiberTime(node) {
      const KEY = /^(timestamp|createdAt|updatedAt|time|date|at)$/i;
      for (let el = node, depth = 0; el !== null && depth < 14; depth += 1, el = el.parentElement) {
        for (let k in el) {
          if (k.length < 10 || k.charCodeAt(0) !== 95 || !k.startsWith('__react')) continue;
          const fiber = el[k];
          if (!fiber || typeof fiber !== 'object') continue;
          let cur = fiber;
          for (let up = 0; up < 6 && cur; up += 1) {
            const props = cur.memoizedProps || cur.pendingProps || (cur.stateNode && cur.stateNode.props);
            if (props && typeof props === 'object') {
              for (const name in props) {
                if (!KEY.test(name)) continue;
                const v = props[name];
                if (typeof v === 'number' && v > 0) return fmtTime(v) || '';
                if (typeof v === 'string' && v.length > 3) {
                  const norm = normalizeClock(v);
                  if (norm) return norm;
                }
                if (v instanceof Date) return fmtTime(v) || '';
              }
            }
            cur = cur.return;
          }
        }
      }
      return '';
    }

    function clockText(row) {
      let el = null;
      try { el = row.querySelector(TIME_SEL); } catch (err) { el = null; }
      if (el === null) return '';
      const v = normalizeClock(el.textContent || '');
      return v;
    }

    /** 时间戳缓存：同一行同一段原文只解析一次；变了立刻重算（等长变更也要换）。 */
    function stampOf(row, bubble) {
      const src = (bubble === null ? row : bubble).textContent || '';
      const hit = S.stamp.get(row);
      if (hit !== undefined && hit.src === src) return hit.out;
      let out = clockText(row);
      if (!out) out = fiberTime(row);
      if (!out && src) out = normalizeClock(src.replace(/\s+/g, ' ').trim().slice(0, T.clockMax + 8));
      S.stamp.set(row, { src: src, out: out });
      return out;
    }

    /** 把时间片段从摘要里剥掉：原文形态（MM-DD HH:mm）与补年后的形态都要试，
        最后再用正则兜底，避免「补了年就剥不掉」把时间留在摘要里。 */
    function stripClock(text, row) {
      let out = text;
      const forms = [];
      let el = null;
      try { el = row && row.querySelector ? row.querySelector(TIME_SEL) : null; } catch (err) { el = null; }
      if (el !== null) {
        const raw = String(el.textContent || '').replace(/\s+/g, ' ').trim();
        if (raw) forms.push(raw);
      }
      const norm = el === null ? '' : clockText(row);
      if (norm) forms.push(norm);
      for (let i = 0; i < forms.length; i += 1) {
        const k = out.indexOf(forms[i]);
        if (k >= 0) return out.slice(0, k) + out.slice(k + forms[i].length);
      }
      return out.replace(/^\s*(\d{4}-)?\d{1,2}-\d{1,2}[ T]\d{1,2}:\d{2}\s*/, '').replace(/^\s*\d{1,2}:\d{2}\s*/, '');
    }

    /** 提问摘要：气泡文本（去掉时间片段），压空白、截断；等长变更也刷新。 */
    function summaryOf(row, bubble) {
      const box = bubble === null ? row : bubble;
      const src = box.textContent || '';
      const hit = S.text.get(box);
      if (hit !== undefined && hit.src === src) return hit.out;
      let out = stripClock(src, row);
      out = out.replace(/\s+/g, ' ').trim();
      if (out === '') {
        const alt = (row.textContent || '').replace(/\s+/g, ' ').trim();
        out = alt.slice(0, T.summaryMax);
      }
      if (out.length > T.summaryMax) out = out.slice(0, T.summaryMax) + '…';
      S.text.set(box, { src: src, out: out });
      return out;
    }

    function djb2(str) {
      let h = 5381;
      for (let i = 0; i < str.length; i += 1) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
      return h;
    }

    /** 会话身份：优先侧栏暴露的会话 id，没有就用标题 + 路径哈希（去相对时间尾巴）。 */
    function sessionIdOf() {
      let best = '';
      let rows = [];
      try { rows = document.querySelectorAll('[data-session-id],[data-session],[data-ft-session]'); } catch (err) { rows = []; }
      for (let i = 0; i < rows.length; i += 1) {
        const el = rows[i];
        let id = '';
        try {
          id = el.getAttribute('data-session-id') || el.getAttribute('data-session') || '';
          if (!id && el.getAttribute('data-ft-session') === '1') id = el.getAttribute('data-id') || '';
        } catch (err) { id = ''; }
        if (typeof id === 'string' && id.length >= 6) {
          if (el.getAttribute('data-active') === 'true' || el.getAttribute('aria-current') === 'true') return id;
          if (!best) best = id;
        }
      }
      return best;
    }

    function sessionKey() {
      const id = sessionIdOf();
      if (id) return 'ac:id:' + id;
      let title = '';
      try {
        title = String(document.title || '');
        title = title.replace(/\s*[·|—–-]\s*(刚刚|几分钟前|\d+\s*(秒|分钟|小时|天)前).*$/, '');
        title = title.replace(/\s+/g, ' ').trim();
      } catch (err) { title = ''; }
      let path = '';
      try { path = String(location.pathname || ''); } catch (err) { path = ''; }
      return 'ac:' + djb2(title + '|' + path).toString(36);
    }

    /* ================================================================== *
     * 6. 会话记忆：dsh-ac-mem:<key> = {expanded, pinned[]}；坏数据一律当没有
     * ================================================================== */
    const memFallback = new Map();
    let memWarned = false;

    function memGet(key) {
      try { return window.localStorage.getItem(key); } catch (err) { return memFallback.has(key) ? memFallback.get(key) : null; }
    }
    function memSet(key, value) {
      try { window.localStorage.setItem(key, value); } catch (err) {
        memFallback.set(key, value);
        if (!memWarned) { memWarned = true; log('warn', 'localStorage unavailable, memory kept in this tab only', err); }
      }
    }
    function memDel(key) {
      try { window.localStorage.removeItem(key); } catch (err) { /* 没有就没有 */ }
      memFallback.delete(key);
    }

    function loadMem(force) {
      const key = sessionKey();
      if (key === S.memKey && force !== true) return;
      S.memKey = key;
      S.pinned = new Set();
      S.savedState = '';
      if (S.cfg.memory !== true) return;
      const raw = memGet(MEM_PREFIX + key);
      if (!raw) return;
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (err) { parsed = null; }
      if (!parsed || typeof parsed !== 'object') return;
      if (Array.isArray(parsed.pinned)) {
        for (let i = 0; i < parsed.pinned.length; i += 1) {
          if (typeof parsed.pinned[i] === 'string' && parsed.pinned[i] !== '') S.pinned.add(parsed.pinned[i]);
        }
      }
      if (typeof parsed.expanded === 'string' && parsed.expanded !== '' && (Array.isArray(S.pendingIds) && S.pendingIds.length > 0 ? S.pendingIds : S.seenIds).indexOf(parsed.expanded) >= 0 && S.seenIds.length > 0) {
        S.expandedId = parsed.expanded;
        S.userFolded = false;
        DBG.counters.memRestore += 1;
      }
    }

    /** 扫掉超出上限的旧会话槽位：dsh-ac-mem:* 不允许无限增长（当前会话永远保留）。 */
    function sweepMem() {
      let keys = [];
      try {
        const ls = window.localStorage;
        for (let i = 0; i < ls.length; i += 1) {
          const k = ls.key(i);
          if (typeof k === 'string' && k.indexOf(MEM_PREFIX) === 0) keys.push(k);
        }
      } catch (err) { return 0; }
      if (keys.length <= T.memCap) return 0;
      keys.sort();
      let removed = 0;
      /* start() 时 S.memKey 尚未写入（要等首次 render→loadMem），这里必须自己算一次，
         否则当前会话槽位会被当成旧槽位删掉，重载后用户显式钉住/展开目标静默丢失。 */
      const current = MEM_PREFIX + (S.memKey || sessionKey());
      for (let i = 0; i < keys.length - T.memCap; i += 1) {
        if (keys[i] === current) continue;
        try { window.localStorage.removeItem(keys[i]); removed += 1; } catch (err) { /* 没有就没有 */ }
      }
      DBG.counters.memSweep += removed;
      return removed;
    }

    /** 只写「当前会话真的存在」的展开目标：换会话时绝不把外来 id 写进新槽位。 */
    function saveMem() {
      if (S.cfg.memory !== true) return;
      const key = S.memKey || sessionKey();
      if (key === '') return;
      const expanded = S.expandedId !== null && S.seenIds.indexOf(S.expandedId) >= 0 ? S.expandedId : '';
      const pinned = Array.from(S.pinned).sort();
      const sig = expanded + '\u0001' + pinned.join('\u0002');
      if (sig === S.savedState) return;
      S.savedState = sig;
      if (expanded === '' && pinned.length === 0) { memDel(MEM_PREFIX + key); return; }
      try {
        memSet(MEM_PREFIX + key, JSON.stringify({ expanded: expanded, pinned: pinned }));
      } catch (err) {
        log('warn', 'memory write failed', err);
      }
    }

    /* ================================================================== *
     * 7. 宿主扫描：流 / 分组 / 行缓存的唯一入口
     * ================================================================== */
    function visibleRects(el, max) {
      let n = 0;
      try {
        const list = el.querySelectorAll(ITEM_SEL);
        const upto = Math.min(max === undefined ? 8 : max, list.length);
        for (let i = 0; i < upto; i += 1) if (list[i].getClientRects().length > 0) n += 1;
      } catch (err) {
        n = 0;
      }
      return n;
    }

    function findFlow() {
      let best = null;
      let bestScore = -1;
      let list = [];
      try { list = document.querySelectorAll(FLOW_SEL); } catch (err) { list = []; }
      for (let i = 0; i < list.length; i += 1) {
        const fl = list[i];
        let rows = 0;
        try { rows = fl.querySelectorAll(ITEM_SEL).length; } catch (err) { rows = 0; }
        const score = visibleRects(fl, 8) * 1000 + rows;
        if (score > bestScore) { bestScore = score; best = fl; }
      }
      if (best !== null) return best;
      try {
        const any = document.querySelector(ITEM_SEL);
        return any !== null && any.parentElement !== null ? any.parentElement : null;
      } catch (err) {
        return null;
      }
    }

    function readId(el) {
      return el.getAttribute(ITEM_ID_ATTR());
    }
    function ITEM_ID_ATTR() { return 'data-chat-turn'; }

    /** 顶层行按 turnId 分组；结构怪的行只 warn 并跳过，绝不让整趟抛。 */
    function groups(flow) {
      const out = [];
      const byId = new Map();
      let all = [];
      try { all = flow.querySelectorAll(ITEM_SEL); } catch (err) { all = []; }
      for (let i = 0; i < all.length; i += 1) {
        const el = all[i];
        if (el === null || el.nodeType !== 1) continue;
        let id = '';
        try { id = el.getAttribute(ITEM_ID_ATTR()) || ''; } catch (err) {
          log('warn', 'row unreadable', err);
          continue;
        }
        if (id === '') continue;
        try { if (el.closest(ITEM_SEL) !== el) continue; } catch (err) { continue; }
        let rec = byId.get(id);
        if (rec === undefined) {
          rec = { id: id, items: [] };
          byId.set(id, rec);
          out.push(rec);
        }
        rec.items.push(el);
      }
      return out;
    }

    /** 一轮里谁是「提问行」：优先含气泡的节点，其次带 process 标记的反面。 */
    function pick(group) {
      let user = null;
      const rest = [];
      for (let i = 0; i < group.items.length; i += 1) {
        const el = group.items[i];
        let hasBubble = false;
        try { hasBubble = el.querySelector(BUBBLE_SEL) !== null; } catch (err) { hasBubble = false; }
        if (hasBubble && user === null) user = el;
        else rest.push(el);
      }
      if (user === null) {
        for (let i = 0; i < group.items.length; i += 1) {
          const el = group.items[i];
          let kind = '';
          try { kind = el.getAttribute(PROC_ATTR) || ''; } catch (err) { kind = ''; }
          if (kind.indexOf('process') < 0) { user = el; break; }
        }
      }
      if (user === null) return { user: null, rest: group.items.slice() };
      const others = [];
      for (let i = 0; i < group.items.length; i += 1) if (group.items[i] !== user) others.push(group.items[i]);
      return { user: user, rest: others };
    }

    /* ================================================================== *
     * 8. 滚动宿主：只读探测，4 次/秒上限；绑定只做一次
     * ================================================================== */
    function isScrollable(el) {
      try {
        if (el === null || el.nodeType !== 1) return false;
        if (el === document.scrollingElement) return true;
        const cs = window.getComputedStyle(el);
        return /(auto|scroll|overlay)/.test(cs.overflowY || '');
      } catch (err) {
        return false;
      }
    }

    function chatScrollerFor(flow) {
      try {
        for (let el = flow; el !== null && el !== document.documentElement; el = el.parentElement) {
          if (isScrollable(el)) return el;
        }
        return document.scrollingElement || document.documentElement;
      } catch (err) {
        return null;
      }
    }

    /** 只摘某个宿主上的监听，把其余记录原样留在 S.listeners 里。 */
    function unbindHost(el) {
      const keep = [];
      for (let i = 0; i < S.listeners.length; i += 1) {
        const rec = S.listeners[i];
        if (rec !== null && rec !== undefined && rec[0] === el) {
          try { el.removeEventListener(rec[1], rec[2], rec[3]); } catch (err) { /* 已脱离文档 */ }
        } else if (rec !== null && rec !== undefined) {
          keep.push(rec);
        }
      }
      S.listeners.length = 0;
      for (let i = 0; i < keep.length; i += 1) S.listeners.push(keep[i]);
      S.hostBound = false;
    }

    function bindHost(el) {
      if (el === null || el === undefined || S.hostBound === true) return;
      S.hostBound = true;
      on(el, 'scroll', onScroll, { passive: true });
      on(el, 'wheel', onScrollIntent, { passive: true });
      on(el, 'touchmove', onScrollIntent, { passive: true });
      on(el, 'pointerdown', onScrollIntent, { passive: true });
      if (S.keyBound !== true) { S.keyBound = true; on(document, 'keydown', onScrollKey, true); }
    }

    function adoptScroller(force) {
      const now = Date.now();
      if (force !== true && now - S.adoptAt < T.adoptThrottle && S.host !== null) {
        /* 限频窗内只做廉价连通性判断（不跑 getComputedStyle）：流仍挂在当前宿主下说明拓扑没变；
           一旦流被搬走（宿主重建）就立刻落到下面的重绑路径，不等下一次 DOM 变更。 */
        /* 例外②：祖先只改了 CSS（height/overflow），宿主仍 contains(flow)，但已不是真实滚动容器。
           判据：本次意图比上次解析新，且距上次「意图驱动的解析」已过限频窗——每 adoptThrottle 最多上溯一次，
           连续 wheel 只在窗内第一次付费，滚动过程中的其它事件回到廉价返回。 */
        if (S.flow !== null && S.host.isConnected === true && S.host.contains(S.flow) === true) {
          if (S.intentAt <= S.adoptAt || now - S.intentAdoptAt < T.adoptThrottle) return S.host;
          S.intentAdoptAt = now;
        }
      }
      S.adoptAt = now;
      const flow = S.flow !== null ? S.flow : findFlow();
      if (flow === null) return S.host;
      const host = chatScrollerFor(flow);
      if (host !== null && host !== S.host) {
        /* 宿主换了元素（会话面板重建）：先摘旧宿主的监听，再绑新的。
           只判 hostBound 会让新宿主一个事件都收不到，滚动静默窗口与跳变校正一起失效。 */
        if (S.host !== null && S.hostBound === true) unbindHost(S.host);
        S.host = host;
        DBG.counters.scrollN += 1;
        bindHost(S.host);
      }
      return S.host;
    }

    /* ================================================================== *
     * 9. DOM 小工具：相等即跳过（写属性本身也会触发观察器）
     * ================================================================== */
    function setAttr(el, name, value) {
      if (el === null) return false;
      if (el.getAttribute(name) === value) return false;
      el.setAttribute(name, value);
      STATS.writes += 1;
      return true;
    }

    function dropAttr(el, name) {
      if (el === null || !el.hasAttribute(name)) return false;
      el.removeAttribute(name);
      STATS.writes += 1;
      return true;
    }

    function bubbleOf(user) {
      try { return user.querySelector(BUBBLE_SEL); } catch (err) { return null; }
    }

    function hasRows(flow) {
      try { return flow !== null && flow.querySelector !== undefined && flow.querySelector(ITEM_SEL) !== null; } catch (err) { return false; }
    }

    function flowVisible(flow) {
      try { return flow !== null && flow.getClientRects().length > 0; } catch (err) { return true; }
    }

    /** 只读版本：诊断用，不换宿主、不重挂观察器（resolveFlow 是写路径）。 */
    function peekFlow() {
      const cached = S.flow;
      if (cached !== null && document.contains(cached) === true && hasRows(cached) === true && flowVisible(cached) === true) return cached;
      return findFlow();
    }

    function resolveFlow() {
      /* 缓存的流必须「还在文档里」「真的装着 turn 行」「可见」；否则重找。
         应用换会话常把旧容器 display:none 留着且行仍在——只判 contains/hasRows
         会把折叠全部画在看不见的树上，可见会话一个 data-ac-line 都写不上。 */
      const cached = S.flow;
      const cachedOk = cached !== null && document.contains(cached) && hasRows(cached);
      if (cachedOk && flowVisible(cached)) return cached;
      const flow = findFlow();
      if (flow === null) return cachedOk ? cached : null;
      const moved = S.flow !== flow;
      S.flow = flow;
      if (moved && S.started === true && S.disposed !== true) {
        /* 流节点被整体重建（换会话/重新挂载）：观察器重挂到新节点、签名作废。
           原先靠每秒兜底扫描自愈，删轮询后必须在这里补，否则新流永久不刷新。 */
        S.lastIdleSig = '';
        startObserver(flow);
      }
      return flow;
    }

    /** 「上面插进了更早的轮次」：首行变了，但上一轮的首行还在。（id 格式无关） */
    function detectPrepend(flow, firstId) {
      if (S.prevFirstId === null || firstId === null || firstId === S.prevFirstId) return false;
      let old = null;
      try {
        const id = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(S.prevFirstId) : S.prevFirstId;
        old = flow.querySelector('[data-chat-turn="' + id + '"]');
      } catch (err) {
        old = null;
      }
      if (old === null) return false;
      S.prependAt = Date.now();
      DBG.counters.prepend += 1;
      return true;
    }

    function isAppend(prev, next) {
      if (prev.length === 0 || next.length < prev.length) return false;
      for (let i = 0; i < prev.length; i += 1) if (prev[i] !== next[i]) return false;
      return next.length > prev.length;
    }

    function sameIds(a, b) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
      return true;
    }

    function signature(gs, ids, openId) {
      let s = ids.join('\u0001') + '|' + (openId === null ? '-' : openId);
      s += '|' + S.query + '|' + (S.cfg.timeline ? 't1' : 't0') + (S.cfg.pin ? 'p1' : 'p0') +
        (S.cfg.search ? 's1' : 's0') + (S.cfg.forkchip ? 'f1' : 'f0') + (S.cfg.memory ? 'm1' : 'm0') +
        (S.cfg.incremental ? 'i1' : 'i0') + lang() + (S.cfg.theme || '');
      s += '|' + Array.from(S.pinned).sort().join(',');
      return s;
    }

    /* ---- 加载更早的锚点补偿：只在这段 700ms 窗口里写 scrollTop ------ */
    function captureAnchor(flow, scroller) {
      if (scroller === null) return null;
      /* 用户已经在底部时不补偿：底部跟随是应用自己的行为，插手会和它打架 */
      let near = false;
      let height = 0;
      try {
        height = scroller.scrollHeight;
        near = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 32;
      } catch (err) { near = false; }
      if (near) return null;
      let anchor = null;
      try {
        const edge = scroller.getBoundingClientRect === undefined ? 0 : scroller.getBoundingClientRect().top;
        const kids = flow.children;
        for (let i = 0; i < kids.length; i += 1) {
          const el = kids[i];
          if (el === null || el.getAttribute('data-chat-turn') === null) continue;
          if (el.getClientRects().length === 0) continue;
          const r = el.getBoundingClientRect();
          if (r.bottom > edge + 1) { anchor = el; break; }
        }
      } catch (err) {
        anchor = null;
      }
      if (anchor === null) return null;
      return { el: anchor, top: anchor.getBoundingClientRect().top, scroll: scroller.scrollTop, height: height, scroller: scroller };
    }

    function settleAnchor(anchor) {
      if (anchor === null || anchor.scroller === null) return;
      const scroller = anchor.scroller;
      let shift = 0;
      try { shift = anchor.el.getBoundingClientRect().top - anchor.top; } catch (err) { return; }
      if (!isFinite(shift) || Math.abs(shift) < 1) return;
      /* 用当前 scrollTop 做基准：应用自己已经写过 scrollTop 时也能只抵消残余的视觉位移 */
      const want = scroller.scrollTop + shift;
      try {
        if (Math.abs(want - scroller.scrollTop) >= 1) {
          scroller.scrollTop = want;
          S.selfTop = scroller.scrollTop;   /* 位置标记：下一次 scroll 若是这个值就是插件自己写的 */
          DBG.counters.jump += 1;
        }
      } catch (err) {
        /* 只影响手感，不影响折叠 */
      }
    }

    /* 加载更早之后，应用还会自己写 scrollTop（尾巴跟随到底、或折叠后钳位）。
       这里只布一个被动观测窗，不主动写：等 onScroll 报出「非本插件造成的大位移」才校正一次。 */
    function armShell(anchor) {
      if (anchor === null || anchor.scroller === null) return;
      if (S.diagAttempt !== null) diagClose(false, 0, 0);   /* 上一窗没等到跳变 */
      diagLoad();
      S.diagN += 1;
      S.diagAttempt = { i: S.diagN, at: Date.now(), wheelAgo: Date.now() - S.lastWheelAt };
      /* at：布窗时刻。「用户意图」只认 at 之后的滚动，避免把「滚轮上翻之后才到的批次」当用户滚动 */
      S.shell = {
        a: anchor,
        until: Date.now() + T.prependWindow,
        at: Date.now(),
        expect: anchor.scroller.scrollTop,   /* 布窗时的落点：向下漂移从这里算 */
      };
    }

    function appMotionActive(scroller) {
      if (scroller === null || scroller.style === undefined) return false;
      try {
        const v = String(scroller.style.overflowAnchor || '');
        return v === 'none';
      } catch (err) {
        return false;
      }
    }

    /* ================================================================== *
     * 10. 渲染：读相 → 写相 → 收尾。唯一按轮写 DOM 的地方
     * ================================================================== */
    function render(force, opts) {
      if (!S.started || S.disposed || S.applyDepth > 0) return false;
      const flow = resolveFlow();
      if (flow === null) {
        DBG.counters.rFlow += 1;
        placeFind();
        return false;
      }

      const gs = groups(flow);
      const ids = [];
      for (let i = 0; i < gs.length; i += 1) ids.push(gs[i].id);

      /* 会话身份：键变了才重读记忆（换会话、__acForget 后都会变） */
      let key = S.memKey;
      try { key = sessionKey(); } catch (err) { key = S.memKey; }
      if (key !== S.memKey) {
        /* 会话身份变了：先把当前 ids 交给 loadMem 校验记忆里的展开目标（否则永远用上一趟的列表，恢复不可达），
           同时收起跨会话残留的悬停预览。 */
        S.pendingIds = ids;
        try { hidePreview(); } catch (err) { /* 预览未定义时忽略 */ }
        loadMem(force === true, key);
        S.pendingIds = null;
      }

      const firstId = ids.length === 0 ? null : ids[0];
      const prepended = detectPrepend(flow, firstId);
      const appended = isAppend(S.seenIds, ids);
      const keyChanged = S.lastTrackKey !== '' && S.lastTrackKey !== key;

      /* 展开目标：只用已存在的 id，绝不把上一会话的目标带过来 */
      const scrolling = Date.now() < S.quietUntil;
      let openId = S.expandedId;
      if (ids.length === 0) {
        /* 流被清空（重建中）：别丢目标，重建完成还要用它 */
        openId = S.expandedId;
      } else {
        const exists = openId !== null && ids.indexOf(openId) >= 0;
        if (scrolling && !appended && !keyChanged) {
          /* 滚动期间的回收/插入：目标只认已有的，绝不改判（否则上翻会跳底） */
          openId = S.expandedId;
          DBG.counters.keepDuringScroll += 1;
        } else if (appended || keyChanged) {
          openId = ids[ids.length - 1];
          S.userFolded = false;
          if (keyChanged) DBG.counters.keyChange += 1;
        } else if (S.expandedId === null && S.userFolded !== true) {
          openId = ids[ids.length - 1];
        } else if (!exists) {
          openId = S.userFolded === true ? null : ids[ids.length - 1];
        }
        if (!scrolling || appended || keyChanged) {
          if (openId !== null && ids.indexOf(openId) < 0) openId = null;
        }
      }

      /* 动效窗口：应用在量高度/写 scrollTop，我们一个字都不改（同步路径也一样） */
      const scroller = adoptScroller(false);
      if (appMotionActive(scroller)) {
        if (S.motionAt === 0) S.motionAt = Date.now();
        if (Date.now() - S.motionAt < T.motionMax) {
          DBG.counters.motionHold += 1;
          schedule(T.motionRetry);
          return false;
        }
      } else if (S.motionAt !== 0) {
        S.motionAt = 0;
      }

      const daySig = daySignature(gs);
      const sig = signature(gs, ids, openId) + '|' + daySig;
      if (force !== true && !prepended && sig === S.lastIdleSig) {
        STATS.skipped += 1;
        S.seenIds = ids;
        S.expandedId = openId;
        saveMem();
        return false;
      }
      DBG.counters.pass += 1;
      STATS.passes += 1;
      /* 只在报 prepend 的这趟抓锚点（既有契约：滚动期间的普通渲染趟不写 scrollTop）。
         应用随后自己跳底由 onScroll 的跳变检测兜住。 */
      const anchor = prepended ? captureAnchor(flow, scroller) : null;

      S.applyDepth += 1;
      try {
        const failed = paint(flow, gs, openId);
        if (failed === 0) {
          S.lastIdleSig = sig;
          S.lastDaySig = daySig;
        } else {
          /* 有行没写成功：签名作废，下一趟必须重试，别让去重把半折叠状态固化。 */
          S.lastIdleSig = '';
          log('warn', 'apply partial', failed);
        }
        if (anchor !== null) {
          settleAnchor(anchor);
          armShell(anchor);
        }
      } catch (err) {
        S.lastIdleSig = '';
        log('warn', 'apply failed', err);
      } finally {
        S.applyDepth -= 1;
      }

      S.seenIds = ids;
      S.expandedId = openId;
      S.lastTrackKey = key;
      S.prevFirstId = firstId;
      S.freshSeq += 0;
      saveMem();
      if (!logged && ids.length > 0) {
        logged = true;
        log('info', 'active: turns=' + ids.length + ' expanded=' + String(openId));
      }
      return true;
        }

    let logged = false;

    function paint(flow, gs, openId) {
      let failed = 0;
      for (let i = 0; i < gs.length; i += 1) {
        try {
          paintGroup(gs[i], gs, openId, i === gs.length - 1);
        } catch (err) {
          /* 单行出错只丢这一行：不让后面的行停在展开态，也不让异常冒到整趟。 */
          failed += 1;
        }
      }
      applyDays(flow, gs);
      paintPins(flow, gs);
      applyFork(flow);
      applyFilter(gs);
      paintChrome(gs, flow);
      return failed;
    }

    function paintGroup(group, gs, openId, isNewest) {
      let parts = null;
      try { parts = pick(group); } catch (err) { parts = null; }
      if (parts === null || parts.user === null) return;
      const user = parts.user;
      const expanded = group.id === openId || isPinned(group.id);

      setAttr(user, ATTR.user, '1');

      if (expanded) {
        dropAttr(user, ATTR.line);
        dropAttr(user, ATTR.time);
        dropAttr(user, ATTR.text);
        dropAttr(user, ATTR.filtered);
        dropAttr(user, ATTR.hit);
        if (user.hasAttribute('role')) user.removeAttribute('role');
        if (user.hasAttribute('tabindex')) user.removeAttribute('tabindex');
        if (user.hasAttribute('aria-expanded')) user.removeAttribute('aria-expanded');
      } else {
        const bubble = bubbleOf(user);
        const stamp = stampOf(user, bubble);
        const summary = summaryOf(user, bubble);
        setAttr(user, ATTR.line, '1');
        if (stamp === '') dropAttr(user, ATTR.time); else setAttr(user, ATTR.time, stamp);
        setAttr(user, ATTR.text, summary === '' ? '…' : summary);
        if (user.getAttribute('role') !== 'button') setAttr(user, 'role', 'button');
        if (user.getAttribute('tabindex') !== '0') setAttr(user, 'tabindex', '0');
        setAttr(user, 'aria-expanded', 'false');
      }
      const label = rowLabel(user, group);
      if (user.getAttribute('aria-label') !== label) setAttr(user, 'aria-label', label);

      for (let i = 0; i < parts.rest.length; i += 1) {
        const el = parts.rest[i];
        if (expanded) dropAttr(el, ATTR.hidden);
        else setAttr(el, ATTR.hidden, '1');
      }
    }

    function rowLabel(user, group) {
      const summary = user.getAttribute(ATTR.text) || '';
      const stamp = user.getAttribute(ATTR.time) || '';
      const turn = t('turn') + ' ' + String(group.id).slice(0, 24);
      if (summary === '') return turn;
      return (stamp === '' ? '' : stamp + ' · ') + summary.slice(0, 60);
    }

    /* ---- 图钉：只写属性，绝不插节点（虚拟列表会回收行元素） ----------
       位置、颜色、实心/空心全部由 CSS 背景图决定（p2-style.js）：
       这里不做任何文字测量，也不写行内样式变量，避免整页布局抖动。 */
    function clearPin(el) {
      dropAttr(el, ATTR.pinable);
      dropAttr(el, ATTR.pinned);
      dropAttr(el, ATTR.pinlabel);
    }

    function paintPins(flow, gs) {
      const keep = new Set();
      if (S.cfg.pin === true) {
        for (let i = 0; i < gs.length; i += 1) {
          const group = gs[i];
          let parts = null;
          try { parts = pick(group); } catch (err) { parts = null; }
          if (parts === null || parts.user === null) continue;
          const user = parts.user;
          keep.add(user);
          const on = S.pinned.has(group.id);
          setAttr(user, ATTR.pinable, '1');
          setAttr(user, ATTR.pinlabel, on ? t('unpin') : t('pin'));
          /* 左侧竖线是行上的 inset box-shadow：属性打到整轮每一行，
             问与答才连成一条线；只有提问行有这一条时，答的那半段没有线。 */
          for (let j = 0; j < group.items.length; j += 1) {
            const row = group.items[j];
            keep.add(row);
            if (on) setAttr(row, ATTR.pinned, '1'); else dropAttr(row, ATTR.pinned);
          }
        }
      }
      let stale = null;
      try { stale = flow.querySelectorAll('[' + ATTR.pinable + '],[' + ATTR.pinned + '],[' + ATTR.pinlabel + ']'); } catch (err) { stale = null; }
      if (stale !== null) {
        for (let i = 0; i < stale.length; i += 1) if (!keep.has(stale[i])) clearPin(stale[i]);
      }
    }

    /* ---- 日期吸头：按 stamp 的日期段分组，幂等地插在每段第一行前面 ---- */
    function dayKeyOf(user) {
      /* 折叠行有 ATTR.time 缓存；展开行会丢掉该属性 → 回落到行内时间文本，
         否则跨天时最新一轮（默认展开）没有日期吸头。 */
      const stamp = user.getAttribute(ATTR.time) || clockText(user);
      if (/^\d{4}-\d{2}-\d{2}[ ]/.test(stamp)) return stamp.slice(0, 10);
      return stamp === '' ? '' : 'u';
    }

    function dayLabel(key) {
      if (key === 'u') return t('earlier');
      const now = new Date();
      const mmdd = key.length >= 10 ? key.slice(5) : key;
      const today = pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
      const prev = new Date(now.getTime() - 86400000);
      const yest = pad2(prev.getMonth() + 1) + '-' + pad2(prev.getDate());
      if (mmdd === today) return t('today');
      if (mmdd === yest) return t('yesterday');
      return mmdd;
    }

    function daySignature(gs) {
      if (S.cfg.timeline !== true) return 'off';
      let out = '';
      let last = null;
      for (let i = 0; i < gs.length; i += 1) {
        const parts = pick(gs[i]);
        if (parts.user === null) continue;
        const key = dayKeyOf(parts.user);
        if (key === '' || key === last) continue;
        last = key;
        out += key + ',';
      }
      return out;
    }

    function applyDays(flow, gs) {
      const existing = [];
      try {
        const list = flow.querySelectorAll('[' + ATTR.day + ']');
        for (let i = 0; i < list.length; i += 1) existing.push(list[i]);
      } catch (err) { /* 没有就没有 */ }

      if (S.cfg.timeline !== true) {
        for (let i = 0; i < existing.length; i += 1) {
          if (existing[i].parentNode !== null) existing[i].parentNode.removeChild(existing[i]);
          STATS.daysDel += 1;
        }
        return;
      }

      const wanted = [];
      let last = null;
      for (let i = 0; i < gs.length; i += 1) {
        const parts = pick(gs[i]);
        if (parts.user === null) continue;
        const key = dayKeyOf(parts.user);
        if (key === '' || key === last) continue;
        last = key;
        wanted.push({ key: key, before: gs[i].items[0] });
      }

      /* 同一日期只允许一个吸头：历史渲染或外部 DOM 改动留下的重复节点在这里清掉 */
      const seenKey = new Set();
      for (let i = existing.length - 1; i >= 0; i -= 1) {
        const key = existing[i].getAttribute(ATTR.day) || '';
        if (key !== 'u' && seenKey.has(key)) {
          if (existing[i].parentNode !== null) existing[i].parentNode.removeChild(existing[i]);
          STATS.daysDel += 1;
          existing.splice(i, 1);
          continue;
        }
        seenKey.add(key);
      }

      const pool = new Map();
      for (let i = 0; i < existing.length; i += 1) {
        const key = existing[i].getAttribute(ATTR.day) || '';
        if (!pool.has(key)) pool.set(key, []);
        pool.get(key).push(existing[i]);
      }

      const used = new Set();
      for (let i = wanted.length - 1; i >= 0; i -= 1) {
        const w = wanted[i];
        const list = pool.get(w.key) || [];
        let node = null;
        for (let k = 0; k < list.length; k += 1) if (!used.has(list[k])) { node = list[k]; break; }
        if (node === null) {
          node = document.createElement('div');
          node.className = 'dsh-ac-day';
          node.setAttribute(ATTR.day, w.key);
          node.textContent = dayLabel(w.key);
          STATS.daysAdd += 1;
          if (w.before.parentNode !== null) w.before.parentNode.insertBefore(node, w.before);
          else continue;
        } else {
          used.add(node);
          if (node.textContent !== dayLabel(w.key)) node.textContent = dayLabel(w.key);
          if (node.nextSibling !== w.before && w.before.parentNode !== null) {
            w.before.parentNode.insertBefore(node, w.before);
            STATS.daysAdd += 1;
          }
        }
      }

      for (let i = 0; i < existing.length; i += 1) {
        if (used.has(existing[i])) continue;
        if (existing[i].parentNode !== null) existing[i].parentNode.removeChild(existing[i]);
        STATS.daysDel += 1;
      }
    }

    /* ---- 分叉徽标 ------------------------------------------------------ */
    function forkInfo() {
      if (S.cfg.forkchip !== true) return null;
      /* 只认「当前会话」那一行（分叉树插件用 aria-current / data-active 标选中项）。
         不得退回 querySelector('[data-ft-depth]')：那会抓到侧栏里遇到的第一个分叉行，
         于是任何工作区、任何会话的第一条都显示同一条别人的分叉徽标（2026-11-20 报障）。
         侧栏有会话但没有任何选中标记 → 返回 null，宁可不显示也不张冠李戴。 */
      let row = null;
      try {
        row = document.querySelector('[data-ft-session][aria-current="true"]');
        if (row === null) {
          const inner = document.querySelector('[data-ft-session] [aria-current="true"],[data-ft-session] [data-active="true"]');
          if (inner !== null) row = inner.closest ? inner.closest('[data-ft-session]') : null;
        }
        if (row === null) row = document.querySelector('[data-ft-depth][aria-current="true"],[data-ft-depth][data-active="true"]');
      } catch (err) {
        row = null;
      }
      if (row === null) return null;
      let depth = 0;
      try { depth = Number(row.getAttribute('data-ft-depth') || '0'); } catch (err) { depth = 0; }
      if (!(depth > 0)) return null;
      let title = '';
      try {
        title = String(row.getAttribute('data-ft-title') || row.textContent || '')
          .replace(/\s+/g, ' ').trim().slice(0, 40);
      } catch (err) { title = ''; }
      return { depth: depth, title: title };
    }

    function applyFork(flow) {
      let chip = null;
      try {
        const list = flow.children;
        for (let i = 0; i < list.length; i += 1) {
          if (list[i].className === 'dsh-ac-fork') { chip = list[i]; break; }
        }
      } catch (err) { chip = null; }
      const info = forkInfo();
      if (info === null) {
        if (chip !== null && chip.parentNode !== null) chip.parentNode.removeChild(chip);
        S.lastForkSig = '';
        return;
      }
      const text = '↳ ' + t('fork') + ' · L' + info.depth + (info.title === '' ? '' : ' · ' + info.title);
      const sig = 'L' + info.depth + '|' + info.title + '|' + lang();
      if (sig === S.lastForkSig && chip !== null) return;
      if (chip === null) {
        chip = document.createElement('div');
        chip.className = 'dsh-ac-fork';
        flow.insertBefore(chip, flow.firstChild);
      }
      if (chip.textContent !== text) chip.textContent = text;
      S.lastForkSig = sig;
    }

    /* ---- 搜索过滤：每次从零重建 matches（绝不在旧集合上求交集） -------- */
    function matchesOf(gs, q) {
      const out = [];
      if (q === '') return out;
      for (let i = 0; i < gs.length; i += 1) {
        const parts = pick(gs[i]);
        if (parts.user === null) continue;
        const user = parts.user;
        /* 折叠行才有 ATTR.text；展开行回落到气泡文本，否则一展开就从命中集合里消失。 */
        let text = String(user.getAttribute(ATTR.text) || '');
        if (text === '') {
          try { text = summaryOf(user, bubbleOf(user)); } catch (err) { text = ''; }
        }
        if (text.toLowerCase().indexOf(q) >= 0) out.push(gs[i].id);
      }
      return out;
    }

    function applyFilter(gs) {
      let q = '';
      try { q = String(S.query || '').trim().toLowerCase(); } catch (err) { q = ''; }
      if (S.cfg.search !== true) q = '';
      const list = matchesOf(gs, q);
      S.matches = list;
      if (S.matchIdx >= list.length) S.matchIdx = list.length === 0 ? 0 : 0;
      const hitId = list.length === 0 ? null : list[S.matchIdx];

      for (let i = 0; i < gs.length; i += 1) {
        const parts = pick(gs[i]);
        if (parts.user === null) continue;
        const user = parts.user;
        if (q === '' || user.getAttribute(ATTR.line) !== '1') {
          /* 展开行不隐藏（它是默认展开的那一轮），但仍要标出「当前命中」 */
          dropAttr(user, ATTR.filtered);
          if (gs[i].id === hitId) setAttr(user, ATTR.hit, '1'); else dropAttr(user, ATTR.hit);
          continue;
        }
        const on = list.indexOf(gs[i].id) >= 0;
        setAttr(user, ATTR.filtered, on ? '0' : '1');
        if (gs[i].id === hitId) setAttr(user, ATTR.hit, '1'); else dropAttr(user, ATTR.hit);
      }
      updateCount(q, list);
      /* 读屏播报用「第几个 / 共几个」，不再播内部 id；重绘不算变化，不重复播报 */
      const say = q === '' ? '' : (list.length === 0 ? t('noMatch') : (S.matchIdx + 1) + '/' + list.length);
      if (say !== S.lastSay) {
        S.lastSay = say;
        if (say !== '') announce(say);
      }
    }

    function updateCount(q, list) {
      const box = document.getElementById('dsh-ac-search');
      if (box === null) return;
      const count = box.querySelector('.dsh-ac-count');
      if (count === null) return;
      let text = '';
      if (q !== '') text = list.length === 0 ? t('noMatch') : (S.matchIdx + 1) + '/' + list.length;
      if (count.textContent !== text) count.textContent = text;
    }

    /* ---- 搜索 UI ------------------------------------------------------- */
    function ensureLive() {
      let live = document.getElementById('dsh-ac-live');
      if (live !== null) return live;
      live = document.createElement('div');
      live.id = 'dsh-ac-live';
      live.className = 'dsh-ac-live';
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      document.body.appendChild(live);
      return live;
    }

    function announce(text) {
      try {
        const live = ensureLive();
        live.textContent = String(text || '');
      } catch (err) {
        /* 播报失败不影响任何功能 */
      }
    }

    function ensureSearch() {
      let box = document.getElementById('dsh-ac-search');
      if (box !== null) return box;
      box = document.createElement('div');
      box.id = 'dsh-ac-search';
      box.setAttribute('role', 'search');
      const input = document.createElement('input');
      input.className = 'dsh-ac-q';
      input.type = 'search';
      input.setAttribute('aria-label', t('searchLabel'));
      input.setAttribute('placeholder', t('searchHint'));
      input.setAttribute('autocomplete', 'off');
      const count = document.createElement('span');
      count.className = 'dsh-ac-count';
      const close = document.createElement('button');
      close.className = 'dsh-ac-close';
      close.type = 'button';
      close.setAttribute('aria-label', t('search'));
      close.textContent = '×';
      box.appendChild(input);
      box.appendChild(count);
      box.appendChild(close);
      document.body.appendChild(box);
      input.addEventListener('input', onQueryInput);
      input.addEventListener('keydown', onSearchKey);
      input.addEventListener('compositionstart', function () { S.ime = true; });
      input.addEventListener('compositionend', function () { S.ime = false; onQueryInput({ target: input }); });
      close.addEventListener('click', function () { closeSearch(); });
      return box;
    }

    function onQueryInput(ev) {
      const v = ev.target && typeof ev.target.value === 'string' ? ev.target.value : '';
      if (S.ime === true) { S.query = v; return; }
      S.query = v;
      S.matchIdx = 0;
      safeRender(true);
    }

    function onSearchKey(ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeSearch(); return; }
      if (ev.key === 'Enter') {
        ev.preventDefault();
        focusMatch(ev.shiftKey ? -1 : 1);
        return;
      }
      ev.stopPropagation();
    }

    function openSearch() {
      if (S.cfg.search !== true) return false;
      if (!sessionHasTurns() || !sessionInWorkspace()) return false;
      const flow = resolveFlow();
      if (flow === null) return false;
      ensureSearch();
      const box = document.getElementById('dsh-ac-search');
      if (box === null) return false;
      if (S.searchOpen !== true) {
        S.searchReturn = {
          expandedId: S.expandedId,
          folded: S.userFolded,
          scrollTop: S.host === null ? null : S.host.scrollTop,
        };
      }
      S.searchOpen = true;
      box.style.display = 'flex';
      const input = box.querySelector('.dsh-ac-q');
      if (input !== null) {
        input.value = S.query;
        try { input.focus(); input.select(); } catch (err) { /* 焦点被抢时忽略 */ }
      }
      placeFind();
      return true;
    }

    function closeSearch(skipRestore) {
      if (S.searchOpen !== true) return false;
      S.searchOpen = false;
      S.query = '';
      S.matches = [];
      S.matchIdx = 0;
      const box = document.getElementById('dsh-ac-search');
      if (box !== null) box.style.display = 'none';
      const back = skipRestore === true ? null : S.searchReturn;
      S.searchReturn = null;
      if (back !== null) {
        S.expandedId = back.expandedId;
        S.userFolded = back.folded;
      }
      safeRender(true);
      if (back !== null && back.scrollTop !== null && S.host !== null) {
        try {
          if (Math.abs(S.host.scrollTop - back.scrollTop) >= 1) S.host.scrollTop = back.scrollTop;
        } catch (err) { /* 只影响手感 */ }
      }
      return true;
    }

    function focusMatch(delta) {
      if (S.matches.length === 0) return false;
      const n = S.matches.length;
      S.matchIdx = ((S.matchIdx + delta) % n + n) % n;
      const id = S.matches[S.matchIdx];
      S.expandedId = id;
      S.userFolded = false;
      safeRender(true);
      const flow = resolveFlow();
      if (flow !== null && id !== null) {
        let row = null;
        try {
          const sel = '[data-chat-turn="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id) + '"]';
          row = flow.querySelector(sel);
        } catch (err) { row = null; }
        if (row !== null) {
          try { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) {
            try { row.scrollIntoView(); } catch (err2) { /* 放弃滚动 */ }
          }
        }
      }
      announce(S.matches[S.matchIdx] + '');
      return true;
    }

    /* ---- 🔍 入口：与发送箭头同尺寸，钉在会话区左上角（position:fixed，滚动不动） ---- */
    function clearFindGeom() {
      S.findGeom = '';
      try {
        const st = document.documentElement.style;
        st.removeProperty('--ac-find-left');
        st.removeProperty('--ac-find-top');
        st.removeProperty('--ac-find-size');
        st.removeProperty('--ac-q-left');
        st.removeProperty('--ac-q-right');
        st.removeProperty('--ac-q-top');
      } catch (err) { /* 没有就没有 */ }
    }

    function isOwnChrome(el) {
      if (el === null || el.nodeType !== 1) return false;
      const id = el.id || '';
      if (id === 'dsh-ac-find' || id === 'dsh-ac-search' || id === 'dsh-ac-preview' || id === 'dsh-ac-live') return true;
      return el.className === 'dsh-ac-close' || el.className === 'dsh-ac-q';
    }

    function findSendButton() {
      const now = Date.now();
      if (S.sendCache !== null && now - S.sendCache.at < 1000 && document.contains(S.sendCache.el)) return S.sendCache.el;
      let best = null;
      let bestScore = -Infinity;
      let list = [];
      try { list = document.querySelectorAll('button,[role="button"]'); } catch (err) { list = []; }
      const vh = window.innerHeight || 0;
      const vw = window.innerWidth || 0;
      for (let i = 0; i < list.length; i += 1) {
        const el = list[i];
        if (isOwnChrome(el)) continue;
        let r = null;
        try { r = el.getBoundingClientRect(); } catch (err) { r = null; }
        if (r === null || r.width < 20 || r.width > 56 || r.height < 20 || r.height > 56) continue;
        if (r.bottom < vh - 220 || r.top > vh) continue;
        const score = r.bottom * 2 + r.right - Math.abs(r.width - r.height) * 4;
        if (score > bestScore) { bestScore = score; best = el; }
      }
      S.sendCache = { el: best, at: now };
      return best;
    }

    /** 只有工作区会话才要搜索：这里只认「没有工作区」的正面证据，证据不足时保留按钮，
        避免误伤正常会话（fail-open）。无工作区时输入框被禁用、文件表面打 no-workspace 标记。 */
    function sessionInWorkspace() {
      try {
        if (document.querySelector('[data-files-state="no-workspace"]') !== null) return false;
      } catch (err) { /* ignore */ }
      try {
        const card = document.querySelector('[data-composer-card]');
        if (card !== null) {
          const ta = card.querySelector('textarea');
          if (ta !== null && ta.disabled === true) return false;
        }
      } catch (err) { /* ignore */ }
      return true;
    }

    function sessionHasTurns() {
      const flow = resolveFlow();
      if (flow === null) return false;
      try { return flow.querySelector(ITEM_SEL) !== null; } catch (err) { return false; }
    }

    function ensureFind() {
      let btn = document.getElementById('dsh-ac-find');
      if (btn !== null) return btn;
      btn = document.createElement('button');
      btn.id = 'dsh-ac-find';
      btn.type = 'button';
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', t('search'));
      btn.title = t('search');
      btn.addEventListener('click', function () {
        if (S.searchOpen === true) closeSearch(); else openSearch();
      });
      document.body.appendChild(btn);
      return btn;
    }

    function placeFind() {
      if (S.cfg.search !== true || !sessionHasTurns() || !sessionInWorkspace()) {
        /* 离开会话页 / 会话变空：搜索必须跟着收起，否则旧 query 会继续过滤新会话的行。 */
        if (S.searchOpen === true) closeSearch(true);
        const old = document.getElementById('dsh-ac-find');
        if (old !== null && old.parentNode !== null) old.parentNode.removeChild(old);
        S.sendCache = null;
        clearFindGeom();
        return;
      }
      const btn = ensureFind();
      const send = findSendButton();
      if (send === null) { btn.style.display = 'none'; return; }
      let r = null;
      try { r = send.getBoundingClientRect(); } catch (err) { r = null; }
      if (r === null) { btn.style.display = 'none'; return; }
      const size = Math.round(Math.min(40, Math.max(22, r.height)));
      /* 位置：右对齐发送按钮，并与它关于输入卡片中线上下对称
         （发送键距卡片底边多少，搜索键就距卡片顶边多少），position:fixed 固定住。
         找不到 [data-composer-card] 时退回「贴其正上方 6px」；上方放不下则翻到下方。 */
      const left = Math.round(r.right - size);
      let top = Math.round(r.top - size - 6);
      let card = null;
      try { card = send.closest ? send.closest('[data-composer-card]') : null; } catch (err) { card = null; }
      if (card !== null) {
        let cb = null;
        try { cb = card.getBoundingClientRect(); } catch (err) { cb = null; }
        if (cb !== null && cb.height > r.height) {
          const bottomGap = Math.max(0, cb.bottom - r.bottom);
          top = Math.round(cb.top + bottomGap);
          if (top < Math.round(cb.top) + 2) top = Math.round(cb.top) + 2;
        }
      }
      if (top < 6) top = Math.round(r.bottom + 6);
      const geom = size + ':' + left + ':' + top;
      btn.setAttribute('aria-pressed', S.searchOpen === true ? 'true' : 'false');
      if (geom === S.findGeom) { if (btn.style.display !== 'flex') btn.style.display = 'flex'; return; }
      S.findGeom = geom;
      S.findBase = geom;
      S.findRight = left;
      try {
        const st = document.documentElement.style;
        st.setProperty('--ac-find-left', left + 'px');
        st.setProperty('--ac-find-top', top + 'px');
        st.setProperty('--ac-find-size', size + 'px');
        /* 搜索框整个落在按钮左侧：右边缘比按钮左边缘再让 8px */
        st.setProperty('--ac-q-right', Math.round((window.innerWidth || 0) - (left - 8)) + 'px');
        st.setProperty('--ac-q-top', top + 'px');
      } catch (err) { /* 只影响外观 */ }
      btn.style.display = 'flex';
    }

    /* ---- 悬停预览 ------------------------------------------------------ */
    function ensurePreview() {
      if (S.previewEl !== null && document.contains(S.previewEl)) return S.previewEl;
      const el = document.createElement('div');
      el.id = 'dsh-ac-preview';
      el.className = 'dsh-ac-preview';
      el.setAttribute('role', 'tooltip');
      const head = document.createElement('div');
      head.className = 'dsh-ac-preview-head';
      const body = document.createElement('div');
      body.className = 'dsh-ac-preview-body';
      el.appendChild(head);
      el.appendChild(body);
      document.body.appendChild(el);
      S.previewEl = el;
      return el;
    }

    function showPreview(row) {
      if (S.cfg.timeline !== true) return;
      if (Date.now() < S.quietUntil) { DBG.counters.pvSupp += 1; return; }
      if (row === null || !document.contains(row)) return;
      const el = ensurePreview();
      const head = el.querySelector('.dsh-ac-preview-head');
      const body = el.querySelector('.dsh-ac-preview-body');
      const text = row.getAttribute(ATTR.text) || '';
      const stamp = row.getAttribute(ATTR.time) || '';
      if (head !== null) head.textContent = (stamp === '' ? '' : stamp + ' · ') + t('preview');
      if (body !== null) body.textContent = text === '' ? t('noMatch') : text;
      let r = null;
      try { r = row.getBoundingClientRect(); } catch (err) { r = null; }
      el.style.display = 'block';
      el.style.left = '0px';
      el.style.top = '0px';
      if (r === null) return;
      const w = el.offsetWidth || 260;
      const h = el.offsetHeight || 40;
      let left = Math.max(8, Math.min(r.left, (window.innerWidth || 0) - w - 8));
      let top = r.top - h - 8;
      if (top < 8) top = r.bottom + 8;
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';
      S.previewFor = row;
      DBG.counters.pv += 1;
    }

    function hidePreview() {
      if (S.previewEl !== null) S.previewEl.style.display = 'none';
      S.previewFor = null;
      S.previewPending = null;
      if (S.previewTimer !== 0) { clearTimeout(S.previewTimer); S.previewTimer = 0; }
      if (S.previewHideTimer !== 0) { clearTimeout(S.previewHideTimer); S.previewHideTimer = 0; }
    }

    /* 离开折叠行不立刻收：给一个静态延时，鼠标在这段内回到行上就取消关闭（气泡本身 pointer-events:none，指针进不去） */
    function scheduleHidePreview() {
      if (S.previewFor === null) return;
      if (S.previewHideTimer !== 0) return;
      S.previewHideTimer = setTimeout(function () {
        S.previewHideTimer = 0;
        hidePreview();
      }, T.previewHide);
    }

    function cancelHidePreview() {
      if (S.previewHideTimer !== 0) { clearTimeout(S.previewHideTimer); S.previewHideTimer = 0; }
    }


        function findFoldRow(node) {
      let el = node;
      for (let depth = 0; el !== null && el.nodeType === 1 && depth < 6; depth += 1, el = el.parentElement) {
        if (el.hasAttribute(ATTR.line) && el.getAttribute(ATTR.line) === '1') return el;
        if (el === S.flow) break;
      }
      return null;
    }

    function onOver(ev) {
      if (S.cfg.timeline !== true) return;
      if (Date.now() < S.quietUntil) { DBG.counters.pvSupp += 1; return; }
      const row = findFoldRow(ev.target);
      if (row === null) return;
      cancelHidePreview();
      if (row === S.previewFor) {
        /* 回到已显示的这一行：取消尚未触发的换行预览，否则 160ms 后会把别行的内容顶上来 */
        if (S.previewTimer !== 0) { clearTimeout(S.previewTimer); S.previewTimer = 0; }
        S.previewPending = null;
        return;
      }
      if (S.previewTimer !== 0) clearTimeout(S.previewTimer);
      S.previewPending = row;
      S.previewTimer = setTimeout(function () {
        S.previewTimer = 0;
        if (S.previewPending !== null) showPreview(S.previewPending);
      }, T.previewDelay);
    }

    function onOut(ev) {
      const row = findFoldRow(ev.target);
      if (row === null) return;
      if (S.previewTimer !== 0) { clearTimeout(S.previewTimer); S.previewTimer = 0; }
      S.previewPending = null;
      /* 无条件排程：离开 A、没到 160ms 就进了 B 又立刻离开 B 时，也必须有隐藏计时，
         否则气泡会以 A 的内容常驻（scheduleHidePreview 内部对 previewFor===null 早退） */
      if (S.previewFor !== null) scheduleHidePreview();
    }

    /* ---- 图钉 / 行切换 ------------------------------------------------ */
    function isPinned(id) {
      return S.cfg.pin === true && S.pinned.has(id);
    }

    function togglePin(id) {
      if (S.cfg.pin !== true || id === null || id === '') return false;
      if (S.pinned.has(id)) {
        S.pinned.delete(id);
        if (S.expandedId === id) { S.expandedId = null; S.userFolded = true; }
      } else {
        S.pinned.add(id);
      }
      S.lastIdleSig = '';
      safeRender(true);
      announce(t(S.pinned.has(id) ? 'pin' : 'unpin'));
      return true;
    }

    function toggleRow(id) {
      if (id === null || id === '') return false;
      hidePreview();   /* 点开/折叠这一行时，悬停气泡不能留在屏上 */
      if (S.expandedId === id && S.userFolded !== true) {
        S.expandedId = null;
        S.userFolded = true;
      } else {
        S.expandedId = id;
        S.userFolded = false;
      }
      S.lastIdleSig = '';
      S.searchReturn = null;
      safeRender(true);
      return true;
    }

    /** 折叠行的钉住热区：left-2..left+24（left 有/无时间戳分别 132/12，正对 14px 钉子）；展开钉住行 = 气泡左缘 30px 内。 */
    function pinRowAt(row, ev) {
      if (S.cfg.pin !== true) return false;
      if (row.getAttribute(ATTR.pinable) !== '1') return false;
      /* 选区落在该行内时不改钉住状态：拖选文字的落点不能当成点击钉子 */
      let sel = null;
      try { sel = window.getSelection ? window.getSelection() : null; } catch (err) { sel = null; }
      if (sel !== null && sel.rangeCount > 0 && String(sel).length > 0) {
        let node = null;
        try { node = sel.getRangeAt(0).commonAncestorContainer; } catch (err) { node = null; }
        if (node !== null && (row.contains(node) === true || node === row)) return false;
      }
      let r = null;
      try { r = row.getBoundingClientRect(); } catch (err) { return false; }
      const x = ev.clientX - r.left;
      const folded = row.getAttribute(ATTR.line) === '1';
      if (!folded) {
        const bubble = bubbleOf(row);
        if (bubble === null) return false;
        const br = bubble.getBoundingClientRect();
        const bx = ev.clientX - br.left;
        /* 气泡 padding-left 是 24px：热区收在 [-8,20]，别把正文左缘当成钉子 */
        return bx >= -8 && bx <= 20 && ev.clientY >= br.top && ev.clientY <= br.bottom;
      }
      const left = row.hasAttribute(ATTR.time) ? 132 : 12;
      return x >= left - 2 && x <= left + 24;
    }

    function onClick(ev) {
      if (!S.started || S.disposed) return;
      const target = ev.target;
      if (target === null || target.nodeType !== 1) return;
      if (typeof target.closest === 'function' && target.closest('#dsh-ac-search,#dsh-ac-find,#dsh-ac-preview,#dsh-ac-live')) return;
      const row = typeof target.closest === 'function'
        ? target.closest('[' + ATTR.user + '="1"],[' + ATTR.line + '="1"],[' + ATTR.pinable + '="1"]') : null;
      if (row === null) return;
      if (S.flow !== null && !S.flow.contains(row)) return;
      let id = null;
      try { id = row.getAttribute('data-chat-turn'); } catch (err) { id = null; }
      if (id === null || id === '') return;
      try {
        if (pinRowAt(row, ev)) { togglePin(id); ev.preventDefault(); return; }
        if (row.getAttribute(ATTR.line) !== '1') {
          /* 展开态：正在选字、或点在链接/按钮/代码块上时不折，避免误触 */
          let sel = '';
          try { sel = String(window.getSelection ? window.getSelection() : ''); } catch (err) { sel = ''; }
          if (sel.length > 0) return;
          if (typeof target.closest === 'function' && target.closest('a,button,[role="button"],input,textarea,select,pre,code') !== null) return;
        }
        toggleRow(id);
      } catch (err) {
        log('warn', 'click failed', err);
      }
    }

    /* ---- 键盘：j/k 移动、Enter 开关、Esc 收起 ------------------------- */
    function typingTarget(ev) {
      const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [];
      const first = path.length > 0 ? path[0] : ev.target;
      for (let el = first; el !== null && el.nodeType === 1; el = el.parentElement) {
        const tag = String(el.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
        if (el.isContentEditable === true) return true;
        const ce = el.getAttribute('contenteditable');
        if (ce === '' || ce === 'true' || ce === 'plaintext-only') return true;
        if (el.getAttribute('role') === 'textbox') return true;
      }
      return false;
    }

    function foldRows() {
      const flow = resolveFlow();
      if (flow === null) return [];
      const out = [];
      try {
        const list = flow.querySelectorAll('[' + ATTR.line + '="1"]');
        for (let i = 0; i < list.length; i += 1) out.push(list[i]);
      } catch (err) { /* 没有就没有 */ }
      return out;
    }

    function onKeyDown(ev) {
      if (!S.started || S.disposed) return;
      if (typingTarget(ev)) return;
      const key = ev.key;
      if (key === 'Escape') {
        if (S.searchOpen === true) { ev.preventDefault(); closeSearch(); return; }
        if (ev.defaultPrevented) return;
        if (S.expandedId !== null || S.userFolded !== true) {
          S.expandedId = null;
          S.userFolded = true;
          S.lastIdleSig = '';
          safeRender(true);
          announce(t('collapse'));
          ev.preventDefault();
        }
        return;
      }
      if (key === 'j' || key === 'k') {
        const rows = foldRows();
        if (rows.length === 0) return;
        const active = document.activeElement;
        let idx = rows.indexOf(active);
        idx = idx < 0 ? (key === 'j' ? 0 : rows.length - 1) : idx + (key === 'j' ? 1 : -1);
        idx = Math.max(0, Math.min(rows.length - 1, idx));
        try { rows[idx].focus(); } catch (err) { /* 焦点失败不影响折叠 */ }
        ev.preventDefault();
        return;
      }
      if (key === 'Enter' || key === ' ') {
        let active = document.activeElement;
        if (active === null || active.hasAttribute === undefined || active.getAttribute(ATTR.line) !== '1') {
          const t0 = ev.target;
          active = t0 !== null && t0.nodeType === 1 && typeof t0.closest === 'function'
            ? t0.closest('[' + ATTR.line + '="1"]') : null;
        }
        if (active === null || active.hasAttribute === undefined || active.getAttribute(ATTR.line) !== '1') return;
        let id = null;
        try { id = active.getAttribute('data-chat-turn'); } catch (err) { id = null; }
        if (id === null) return;
        ev.preventDefault();
        toggleRow(id);
      }
    }

    /* ---- 滚动：只记静默窗口，不改任何高度 ----------------------------- */
    const SCROLL_KEYS = { PageUp: 1, PageDown: 1, Home: 1, End: 1, ArrowUp: 1, ArrowDown: 1, ' ': 1 };

    /* 键盘滚动也算用户意图：否则 End/PageDown 落到底会被当成应用跳变拽回一次 */
    function onScrollKey(ev) {
      if (ev === null || ev === undefined) return;
      if (ev.ctrlKey === true || ev.metaKey === true || ev.altKey === true) return;
      if (SCROLL_KEYS[ev.key] !== 1) return;
      S.intentAt = Date.now();
      S.lastWheelAt = S.intentAt;
      S.quietUntil = S.intentAt + T.scrollQuiet;
    }

    function onScrollIntent() {
      S.intentAt = Date.now();
      S.lastWheelAt = S.intentAt;   /* 诊断用：应用跳底离最后一次滚轮多久 */
      DBG.counters.wheel += 1;
      S.quietUntil = Date.now() + T.scrollQuiet;
      hidePreview();
      adoptScroller(false);
    }

    function onScroll() {
      const nowMs = Date.now();
      const shellScroller = S.host;
      if (shellScroller !== null && shellScroller !== undefined) {
        const top = shellScroller.scrollTop;
        if (S.selfTop >= 0 && Math.abs(top - S.selfTop) <= 1) {
          S.selfTop = -1;                        /* 这次 scroll 是插件自己写的 */
        } else {
          S.selfTop = -1;
          const shell = S.shell;
          /* 判据 = 「向下漂移」：相对布窗时的落点向下超过 200px。
             应用尾巴跟随/折叠钳位都是向下跳；用户上翻是向上（负漂移），永远不会被这条命中。
             用户在窗口内向下滚超过 200px 才可能被拽回一次，且 wheel/touch 250ms 内还让位。 */
          const drift = shell === null ? 0 : top - shell.expect;
          const userMoved = shell !== null && S.intentAt > shell.at && nowMs - S.intentAt < 250;
          /* 落到底 = 尾巴跟随签名：内容不长时跳幅可能只有几十 px，单看 200px 会漏。
             用户上翻是负漂移、且不会落到底，所以这条也不会把用户滚动当跳变。 */
          const atBottom = shellScroller.scrollHeight - top - shellScroller.clientHeight <= 8;
          if (shell !== null && nowMs < shell.until && (drift > 200 || (atBottom && drift > 20)) && !userMoved) {
            S.shell = null;                      /* 只校正一次，避免与应用互斗 */
            settleAnchor(shell.a);
            diagClose(true, drift, nowMs - S.lastWheelAt);
          } else if (shell !== null && nowMs >= shell.until) {
            S.shell = null;                      /* 窗口过期：记下来，说明应用没跳 */
            diagClose(false, drift, nowMs - S.lastWheelAt);
          }
        }
        S.lastScrollTop = shellScroller.scrollTop;
      }
      S.quietUntil = Date.now() + T.scrollQuiet;
      hidePreview();
      adoptScroller(false);
      const now = Date.now();
      if (now - S.lastPinSync >= T.pinSyncFloor) {
        S.lastPinSync = now;
        schedule(0);
      }
    }

    /* ---- 收尾相：新轮淡入 / 🔍 入口 / 搜索框显隐 ----------------------- */
    function paintChrome(gs, flow) {
      let newest = null;
      for (let i = gs.length - 1; i >= 0; i -= 1) {
        const parts = pick(gs[i]);
        if (parts.user !== null) { newest = parts.user; break; }
      }
      const freshOn = S.freshUntil > Date.now();
      for (let i = 0; i < gs.length; i += 1) {
        const parts = pick(gs[i]);
        if (parts.user === null) continue;
        if (freshOn && parts.user === newest) setAttr(parts.user, ATTR.fresh, '1');
        else dropAttr(parts.user, ATTR.fresh);
      }
      placeFind();
      const box = document.getElementById('dsh-ac-search');
      if (box !== null) {
        if (S.searchOpen === true) {
          if (box.style.display !== 'flex') box.style.display = 'flex';
        } else if (box.style.display !== 'none') {
          box.style.display = 'none';
        }
      }
    }

    /* ================================================================== *
     * 11. 调度：所有异步入口都经过这里，stop() 之后一律不跑
     * ================================================================== */
    function schedule(delay) {
      if (!S.started || S.disposed) return;
      const d = typeof delay === 'number' && delay > 0 ? delay : 0;
      if (S.timer !== 0) {
        if (d > 0) return;
        clearTimeout(S.timer);
        S.timer = 0;
      }
      S.timer = setTimeout(function () {
        S.timer = 0;
        safeRender(false);
      }, d);
    }


    function safeRender(force) {
      try {
        return render(force === true);
      } catch (err) {
        log('warn', 'render failed', err);
        return false;
      }
    }

    /* ================================================================== *
     * 12. 观察者：只有「行出现/换代」才同步跑，其它交给 12ms 合并
     * ================================================================== */
    function nodeHasTurn(node) {
      if (node === null || node.nodeType !== 1) return false;
      try {
        if (node.getAttribute('data-chat-turn') !== null) return true;
        return node.querySelector !== undefined && node.querySelector(ITEM_SEL) !== null;
      } catch (err) {
        return false;
      }
    }

    function onMutation(records) {
      if (!S.started || S.disposed) return;
      DBG.counters.mut += 1;
      let rowChanged = false;
      let textTouched = false;
      let softChanged = false;
      for (let i = 0; i < records.length; i += 1) {
        const rec = records[i];
        if (rec.type === 'attributes') { softChanged = true; continue; }
        for (let k = 0; k < rec.addedNodes.length; k += 1) {
          if (nodeHasTurn(rec.addedNodes[k])) { rowChanged = true; break; }
        }
        if (rowChanged) break;
        /* 行内文字被改（流式/等长替换）：摘要要跟着变，但不必同步跑 */
        if (textTouched !== true) {
          let inner = null;
          try { inner = rec.target !== null && rec.target.nodeType === 1 ? rec.target.closest(ITEM_SEL) : null; } catch (err) { inner = null; }
          if (inner !== null) textTouched = true;
        }
      }
      if (!rowChanged) {
        /* 行被移除（清空会话 / 虚拟列表回收）：结构变了，下一拍重算入口与折叠 */
        let nodeGone = false;
        for (let i = 0; i < records.length; i += 1) {
          if (records[i].removedNodes.length > 0) { nodeGone = true; break; }
        }
        if (textTouched === true || nodeGone === true || softChanged === true) {
          S.lastIdleSig = '';
          schedule(nodeGone === true ? 0 : 40);
        }
        return;
      }
      const now = Date.now();
      if (now - S.lastSyncAt < T.syncFloor) { schedule(T.syncFloor); return; }
      S.lastSyncAt = now;
      safeRender(true);
    }

    /** 侧栏增删（分叉徽标跟着变）不经过对话流，单独盯 body 的一层子节点。 */
    function startBodyObserver() {
      if (S.bodyObserver !== null) { try { S.bodyObserver.disconnect(); } catch (err) { /* 已断开 */ } }
      if (document.body === null) { S.bodyObserver = null; return; }
      try {
        S.bodyObserver = new MutationObserver(function (records) {
          if (S.started !== true || S.disposed === true) return;
          for (let i = 0; i < records.length; i += 1) {
            const rec = records[i];
            /* 流内变化由流观察器负责，这里只看「流之外」的结构变化 */
            const insideFlow = S.flow !== null && rec.target !== null && rec.target.nodeType === 1 && S.flow.contains(rec.target);
            if (insideFlow) continue;
            const nodes = rec.addedNodes.length > 0 ? rec.addedNodes : rec.removedNodes;
            for (let k = 0; k < nodes.length; k += 1) {
              const n = nodes[k];
              if (n === null || n.nodeType !== 1) continue;
              let hit = false;
              let flowMoved = false;
              try {
                hit = n.hasAttribute('data-ft-depth') || n.hasAttribute('data-ft-session') ||
                  (n.querySelector !== undefined && n.querySelector('[data-ft-depth]') !== null);
                /* 应用把对话流整体重建/搬到别处：新容器里有 slot 或 turn 行都算 */
                flowMoved = n.hasAttribute('data-slot') ||
                  (n.querySelector !== undefined &&
                    (n.querySelector(FLOW_SEL) !== null || n.querySelector(ITEM_SEL) !== null));
              } catch (err) { hit = false; flowMoved = false; }
              if (flowMoved) { S.flow = null; hit = true; }
              if (hit) {
                S.lastIdleSig = '';
                schedule(0);
                return;
              }
            }
          }
        });
        S.bodyObserver.observe(document.body, { childList: true, subtree: true });
      } catch (err) {
        S.bodyObserver = null;
      }
    }

    function startObserver(flow) {
      if (S.observer !== null) { try { S.observer.disconnect(); } catch (err) { /* 已断开 */ } }
      const target = flow !== null ? flow : document.body;
      if (target === null) return;
      try {
        S.observer = new MutationObserver(onMutation);
        S.observer.observe(target, {
          childList: true, subtree: true, attributes: true, attributeFilter: ['data-chat-turn'],
        });
      } catch (err) {
        S.observer = null;
        log('warn', 'observer unavailable', err);
      }
    }

    /* ================================================================== *
     * 13. 生命周期：start 装 / stop 卸，两边的清单必须一一对应
     * ================================================================== */
    function on(target, type, fn, opts) {
      if (target === null || target === undefined) return;
      try { target.addEventListener(type, fn, opts); } catch (err) { return; }
      S.listeners.push([target, type, fn, opts]);
    }

    function offAll() {
      for (let i = 0; i < S.listeners.length; i += 1) {
        const rec = S.listeners[i];
        try { rec[0].removeEventListener(rec[1], rec[2], rec[3]); } catch (err) { /* 已经没了 */ }
      }
      S.listeners.length = 0;
      S.hostBound = false;
      S.keyBound = false;
      S.host = null;
    }

    function bindGlobal() {
      on(document, 'click', onClick, true);
      on(document, 'keydown', onKeyDown, true);
      on(document, 'mouseover', onOver, true);
      on(document, 'mouseout', onOut, true);
      on(window, 'resize', onResize, { passive: true });
      on(window, 'orientationchange', onResize, { passive: true });
      on(document, 'visibilitychange', onVisibility, false);
      on(window, 'popstate', onRouteChange, false);
    }

    function onResize() {
      if (!S.started || S.disposed) return;
      S.sendCache = null;
      placeFind();
      schedule(0);
    }

    function onRouteChange() {
      if (!S.started || S.disposed) return;
      S.sendCache = null;
      S.lastIdleSig = '';
      schedule(0);
    }

    function onVisibility() {
      if (!S.started || S.disposed) return;
      if (document.visibilityState === 'hidden') { S.hiddenSince = Date.now(); return; }
      const away = S.hiddenSince === 0 ? 0 : Date.now() - S.hiddenSince;
      S.hiddenSince = 0;
      if (away > T.hiddenReset) S.lastIdleSig = '';
      schedule(0);
    }

    /** 启动步骤互相隔离：任一步抛错只丢那一步，不让整块 UI 停在「全展开」。 */
    function step(name, fn) {
      try { return fn(); } catch (err) { log('warn', 'start step failed: ' + name, err); return null; }
    }

    function start() {
      if (S.started && S.disposed !== true) return true;
      S.disposed = false;
      S.started = false;
      window.__acOwner = true;
      step('globals', installGlobals);
      step('style', ensureStyle);
      step('theme', applyTheme);
      step('sweepMem', sweepMem);
      S.flow = step('findFlow', findFlow);
      if (S.flow !== null) step('adoptScroller', function () { adoptScroller(true); });
      S.started = true;
      step('live', ensureLive);
      step('bind', bindGlobal);
      step('observer', function () { startObserver(S.flow); });
      step('bodyObserver', startBodyObserver);
      step('firstPaint', function () { safeRender(true); });
      /* 启动即写一行到 console.error：host 日志会收，出问题不必让用户开控制台 */
      diagOnce();
      return true;
    }

    /** 一次性诊断：把真实页面的关键几何/选择器打一行到 console.error（会进 host 日志）。 */
    function diagOnce() {
      try {
        const flow = S.flow || findFlow();
        const users = flow === null ? [] : flow.querySelectorAll('[' + ATTR.user + '="1"]');
        const row = users.length > 0 ? users[users.length - 1] : null;
        const bubbles = document.querySelectorAll('[class*="_bubble"]');
        const find = document.getElementById('dsh-ac-find');
        const out = {
          build: 'diag-20261120-08',
          cfg: S.cfg,
          turns: document.querySelectorAll('[data-chat-turn]').length,
          userRows: users.length,
          line1: document.querySelectorAll('[data-ac-line="1"]').length,
          pinable: document.querySelectorAll('[data-ac-pinable="1"]').length,
          pinned: document.querySelectorAll('[data-ac-pinned="1"]').length,
          bubbles: bubbles.length,
          kinds: (function () {
            const k = {};
            const all = document.querySelectorAll('[data-chat-flow-kind]');
            for (let i = 0; i < all.length && i < 500; i += 1) {
              const v = all[i].getAttribute('data-chat-flow-kind');
              k[v] = (k[v] || 0) + 1;
            }
            return k;
          })(),
          row: null,
          bubble: null,
          find: null,
          vars: {}
        };
        if (row !== null) {
          const cs = getComputedStyle(row);
          const be = getComputedStyle(row, '::before');
          const af = getComputedStyle(row, '::after');
          let timeEl = null;
          try { timeEl = row.querySelector(TIME_SEL); } catch (err) { timeEl = null; }
          out.row = {
            line: row.getAttribute(ATTR.line),
            time: row.getAttribute(ATTR.time),
            timeText: timeEl === null ? null : String(timeEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
            stamp: stampOf(row, bubbleOf(row)),
            cls: String(row.className || '').slice(0, 50),
            bg: String(cs.backgroundImage || '').slice(0, 24),
            before: String(be.content || '').slice(0, 26),
            beforeW: be.width,
            afterLeft: af.left,
            h: Math.round(row.getBoundingClientRect().height)
          };
          const b = bubbleOf(row);
          if (b !== null) {
            const bcs = getComputedStyle(b);
            out.bubble = { cls: String(b.className || '').slice(0, 46), bg: String(bcs.backgroundImage || '').slice(0, 24), padL: bcs.paddingLeft };
          }
        }
        if (find !== null) {
          const r = find.getBoundingClientRect();
          const fs = getComputedStyle(find);
          out.find = { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), pos: fs.position };
        }
        const de = document.documentElement.style;
        ['--ac-find-left', '--ac-find-top', '--ac-q-left', '--ac-q-top'].forEach(function (n) {
          out.vars[n] = de.getPropertyValue(n);
        });
        console.error('[ac-diag] ' + JSON.stringify(out));
      } catch (err) {
        try { console.error('[ac-diag] fail ' + (err && err.message)); } catch (e2) { /* 忽略 */ }
      }
    }

    function stop() {
      const wasStarted = S.started;
      S.started = false;
      S.disposed = true;
      if (S.observer !== null) {
        try { S.observer.disconnect(); } catch (err) { /* 已断开 */ }
        S.observer = null;
      }
      if (S.bodyObserver !== null) {
        try { S.bodyObserver.disconnect(); } catch (err) { /* 已断开 */ }
        S.bodyObserver = null;
      }
      if (S.timer !== 0) { clearTimeout(S.timer); S.timer = 0; }
      if (S.previewTimer !== 0) { clearTimeout(S.previewTimer); S.previewTimer = 0; }
      if (S.previewHideTimer !== 0) { clearTimeout(S.previewHideTimer); S.previewHideTimer = 0; }
      hidePreview();
      try { removeWithdrawGuard(); } catch (err) { log('warn', 'guard teardown failed', err); }
      offAll();
      restoreDom();
      resetState();
      window.__acOwner = false;
      return wasStarted;
    }

    function restoreDom() {
      try {
        const rows = document.querySelectorAll('[' + ATTR.user + ']');
        for (let i = 0; i < rows.length; i += 1) {
          const el = rows[i];
          el.removeAttribute('role');
          el.removeAttribute('tabindex');
          el.removeAttribute('aria-expanded');
          el.removeAttribute('aria-label');
        }
      } catch (err) { /* 结构已不在 */ }
      let all = [];
      try {
        const sel = ALL_ATTRS.map(function (a) { return '[' + a + ']'; }).join(',');
        all = document.querySelectorAll(sel);
      } catch (err) { all = []; }
      for (let i = 0; i < all.length; i += 1) {
        for (let k = 0; k < ALL_ATTRS.length; k += 1) all[i].removeAttribute(ALL_ATTRS[k]);
      }
      let junk = [];
      try { junk = document.querySelectorAll('.dsh-ac-day,.dsh-ac-fork,#dsh-ac-preview,#dsh-ac-search,#dsh-ac-find,#dsh-ac-live'); } catch (err) { junk = []; }
      for (let i = 0; i < junk.length; i += 1) {
        if (junk[i].parentNode !== null) junk[i].parentNode.removeChild(junk[i]);
      }
      try { document.documentElement.removeAttribute(ATTR.theme); } catch (err) { /* 没有就算了 */ }
      clearFindGeom();
      dropStyle();
      S.previewEl = null;
      S.findGeom = '';
    }

    function resetState() {
      S.expandedId = null;
      S.userFolded = false;
      S.lastSay = '';
      S.seenIds = [];
      S.disjointSince = 0;
      S.lastTrackKey = '';
      S.memKey = '';
      S.savedState = '';
      S.pinned = new Set();
      S.query = '';
      S.searchOpen = false;
      S.ime = false;
      S.matches = [];
      S.matchIdx = 0;
      S.searchReturn = null;
      S.prevFirstId = null;
      S.prependAt = 0;
      S.motionAt = 0;
      S.quietUntil = 0;
      S.shell = null;
      S.lastScrollTop = 0;
      S.selfTop = -1;
      S.intentAt = 0;
      S.intentAdoptAt = 0;
      S.diagAttempt = null;
      S.lastIdleSig = '';
      S.lastDaySig = '';
      S.lastForkSig = '';
      S.lastSyncAt = 0;
      S.hiddenSince = 0;
      S.sendCache = null;
      S.findBase = '';
      S.findRight = 0;
      S.text = new WeakMap();
      S.stamp = new WeakMap();
      S.row = new WeakMap();
      S.rest = new WeakMap();
      S.host = null;
      S.hostBound = false;
      S.flow = null;
      S.applyDepth = 0;
    }

    /** 忘掉「展开到哪」，但保留钉住（钉住是用户的显式决定）。 */
    function forgetAll() {
      const key = S.memKey !== '' ? S.memKey : sessionKey();
      if (key !== '') {
        const raw = memGet(MEM_PREFIX + key);
        if (raw !== null) {
          let parsed = null;
          try { parsed = JSON.parse(raw); } catch (err) { parsed = null; }
          if (parsed !== null && typeof parsed === 'object') {
            const kept = Array.isArray(parsed.pinned) ? parsed.pinned.filter(function (x) { return typeof x === 'string' && x !== ''; }) : [];
            if (kept.length === 0) memDel(MEM_PREFIX + key);
            else memSet(MEM_PREFIX + key, JSON.stringify({ pinned: kept }));
          }
        }
      }
      S.expandedId = null;
      S.userFolded = false;
      S.seenIds = [];
      S.prevFirstId = null;
      S.prependAt = 0;
      S.lastTrackKey = '';
      S.memKey = '';
      S.savedState = '';
      S.pinned = new Set();
      S.matches = [];
      S.matchIdx = 0;
      S.query = '';
      S.lastIdleSig = '';
      S.lastDaySig = '';
      S.userFolded = false;
      S.text = new WeakMap();
      S.stamp = new WeakMap();
      hidePreview();
    }

    /* ================================================================== *
     * 14. 诊断：report / audit / debug / 全局入口
     * ================================================================== */
    function report() {
      const flow = peekFlow();
      const out = { flow: flow !== null, expandedId: S.expandedId, passes: DBG.counters.pass, turns: [] };
      if (flow === null) return out;
      const gs = groups(flow);
      for (let i = 0; i < gs.length; i += 1) {
        const parts = pick(gs[i]);
        let stamp = '';
        let summary = '';
        let expanded = true;
        if (parts.user !== null) {
          stamp = parts.user.getAttribute(ATTR.time) || '';
          summary = parts.user.getAttribute(ATTR.text) || '';
          expanded = parts.user.getAttribute(ATTR.line) !== '1';
        }
        out.turns.push({
          id: gs[i].id, expanded: expanded, stamp: stamp,
          summary: summary.slice(0, 60), items: gs[i].items.length,
        });
      }
      return out;
    }

    function audit() {
      const flow = peekFlow();
      const gs = flow === null ? [] : groups(flow);
      let rows = 0;
      let folded = 0;
      let days = 0;
      try {
        if (flow !== null) {
          rows = flow.querySelectorAll(ITEM_SEL).length;
          folded = flow.querySelectorAll('[' + ATTR.line + '="1"]').length;
        }
        days = document.querySelectorAll('[' + ATTR.day + ']').length;
      } catch (err) { /* 结构已变 */ }
      return {
        flow: flow !== null, turns: gs.length, rows: rows, folded: folded, days: days,
        expandedId: S.expandedId, pinned: Array.from(S.pinned).sort(),
        query: S.query, matches: S.matches.length,
        cfg: Object.assign({}, S.cfg),
        stats: Object.assign({}, STATS),
        counters: Object.assign({}, DBG.counters),
        host: S.host !== null, passed: DBG.counters.pass,
      };
    }

    function rowState(el) {
      if (el === null || el === undefined) return null;
      const out = {};
      for (let i = 0; i < ALL_ATTRS.length; i += 1) out[ALL_ATTRS[i]] = el.getAttribute(ALL_ATTRS[i]);
      out.label = el.getAttribute('aria-label');
      out.role = el.getAttribute('role');
      out.tabindex = el.getAttribute('tabindex');
      return out;
    }

    function config(next) {
      if (next !== null && typeof next === 'object') {
        for (const k in next) {
          if (!Object.prototype.hasOwnProperty.call(next, k)) continue;
          if (!Object.prototype.hasOwnProperty.call(DEFAULT_CFG, k)) continue;
          S.cfg[k] = next[k];
        }
        saveCfg();
        if (S.cfg.guard !== true) removeWithdrawGuard();
        else if (S.started === true) installWithdrawGuard(guardState.ctx);
        S.lastIdleSig = '';
        applyTheme();
        if (S.started === true) safeRender(true);
      }
      return Object.assign({}, S.cfg);
    }

    function searchApi(mode) {
      if (mode === true) openSearch();
      else if (mode === false) closeSearch();
      else if (S.searchOpen === true) closeSearch();
      else openSearch();
      return { open: S.searchOpen, query: S.query, count: S.matches.length };
    }

    const DBGAPI = {
      stats: STATS,
      memKey: function () { return S.memKey || sessionKey(); },
      counters: DBG.counters,
      state: S,
      fmtTime: fmtTime,
      normalizeClock: normalizeClock,
      t: t,
      report: report,
      rowState: rowState,
      audit: audit,
      apply: function (force) { return safeRender(force !== false); },
    };

    const HOST = {
      version: '3.2.2',
      report: report,
      audit: audit,
      config: config,
      start: start,
      stop: stop,
      forget: forgetAll,
      search: searchApi,
      debug: DBGAPI,
    };

    /* ---- 诊断环形缓冲（只在上翻加载时写，常驻开销近零）----
       目的：把「第几次上翻 / 应用向下跳了多少 / 跳变离最后一次滚轮多久 / 是否被校正」
       记在 localStorage 里，重载后仍在，供 __acDiag() 一行取出。 */
    const DIAG_KEY = 'dsh-ac-diag';
    const DIAG_CAP = 40;

    function diagLoad() {
      if (S.diagLoaded === true) return;
      S.diagLoaded = true;
      try {
        const raw = memGet(DIAG_KEY);
        if (raw === null) return;
        const d = JSON.parse(raw);
        if (d && typeof d.n === 'number' && Array.isArray(d.log)) {
          S.diagN = d.n;
          S.diagLog = d.log.slice(-DIAG_CAP);
        }
      } catch (err) { /* 坏数据当作没有 */ }
    }

    function diagSave() {
      try {
        memSet(DIAG_KEY, JSON.stringify({ n: S.diagN, log: S.diagLog }));
        S.diagStore = memGet(DIAG_KEY) === null ? 'memory' : 'storage';
      } catch (err) { S.diagStore = 'memory'; }
    }

    function diagClose(fixed, appDx, afterWheel) {
      const a = S.diagAttempt;
      S.diagAttempt = null;
      if (a === null) return;
      diagLoad();
      S.diagLog.push({
        i: a.i,
        at: a.at,
        wheelAgo: Math.round(a.wheelAgo),
        appDx: Math.round(appDx),
        afterWheel: Math.round(afterWheel),
        fixed: fixed === true,
      });
      if (S.diagLog.length > DIAG_CAP) S.diagLog = S.diagLog.slice(-DIAG_CAP);
      diagSave();
    }

    function diagApi() {
      diagLoad();
      return { n: S.diagN, log: S.diagLog.slice(-DIAG_CAP), store: S.diagStore };
    }

    function diagClear() {
      S.diagN = 0;
      S.diagLog = [];
      S.diagAttempt = null;
      try { memDel(DIAG_KEY); } catch (err) { /* 没有就没有 */ }
      return true;
    }

    /** 跨平台诊断：读回钉住行实际生效的竖线相关样式，用来分辨「规则没命中」与「被宿主覆盖」。 */
    function railProbe() {
      const rows = [];
      const nodes = document.querySelectorAll('[data-ac-pinned="1"]');
      for (let i = 0; i < nodes.length && i < 4; i += 1) {
        let cs = null;
        try { cs = getComputedStyle(nodes[i]); } catch (err) { cs = null; }
        if (cs === null) continue;
        rows.push({
          paddingLeft: cs.paddingLeft,
          paddingInlineStart: cs.paddingInlineStart !== undefined ? cs.paddingInlineStart : cs.getPropertyValue('padding-inline-start'),
          boxShadow: cs.boxShadow,
          borderLeft: cs.borderLeftWidth + ' ' + cs.borderLeftStyle + ' ' + cs.borderLeftColor,
        });
      }
      return { pinned: nodes.length, rows: rows };
    }

    function installGlobals() {
      try {
        window.__acDiag = diagApi;
        window.__acDiagOnce = diagOnce;
        window.__acDiagClear = diagClear;
        window.__acReport = report;
        window.__acRailProbe = railProbe;
        window.__acAudit = audit;
        window.__acConfig = config;
        window.__acStop = stop;
        window.__acStart = start;
        window.__acForget = forgetAll;
        window.__acSearch = searchApi;
        window.__acAnnounce = announce;
        window.__acDebug = DBGAPI;
        window.__dshAccordion = HOST;
      } catch (err) {
        log('warn', 'global install failed', err);
      }
    }

    /* ================================================================== *
     * 15. 内核兜底：长压缩会话「加载更早」时，Definition 已物化 chat 却返回 null，
     *     内核报 conversation Definition "system-message" withdrew materialized
     *     target "chat" 并炸掉整棵 UI。这里把 null 换成隐藏占位节点，只挡这一种。
     *     上游修好后可整体删除本节（见 docs/prerequisites.md）。
     * ================================================================== */
    const GUARD_KINDS = ['system-message', 'request-prompt'];
    const GUARD_MARK = '__acWithdrawGuard';
    const GUARD = {
      active: false,
      installed: guardState.installed,
      get hits() { return guardState.hits; },
      install: function (ctx) { return installWithdrawGuard(ctx); },
      get kinds() { return GUARD_KINDS.slice(); },
      get wrapped() { return guardState.pairs.length; },
    };

    GUARD.remove = removeWithdrawGuard;

    function guardConversation(ctx) {
      const out = [];
      if (ctx !== null && ctx !== undefined) {
        try { out.push(ctx.get('uiConversation')); } catch (err) { /* 没有这个服务 */ }
        if (ctx.uiConversation !== undefined) out.push(ctx.uiConversation);
      }
      if (window.__uiConversation !== undefined) out.push(window.__uiConversation);
      for (let i = 0; i < out.length; i += 1) {
        const conv = out[i];
        if (conv === null || conv === undefined) continue;
        const events = conv.events;
        if (events !== undefined && events !== null && events.definitions !== undefined && events.definitions !== null) {
          return conv;
        }
      }
      return null;
    }

    function wrapDefinition(def, kind) {
      const orig = def.buildViewNode;
      if (typeof orig !== 'function') return false;
      if (orig[GUARD_MARK] === true) return false;
      const wrapped = function (context) {
        const out = orig.apply(this, arguments);
        if (out !== null && out !== undefined) return out;
        let map = null;
        try { map = context && context.current; } catch (err) { map = null; }
        let chat = null;
        try {
          chat = map !== null && map !== undefined && typeof map.get === 'function' ? map.get('chat') : null;
        } catch (err) { chat = null; }
        if (chat === null || chat === undefined) return out;
        guardState.hits += 1;
        const base = typeof chat === 'object' ? chat : {};
        return Object.assign({}, base, { visibility: 'hidden', [GUARD_MARK]: 1 });
      };
      wrapped[GUARD_MARK] = true;
      try {
        def.buildViewNode = wrapped;
      } catch (err) {
        return false;
      }
      if (guardState.installed.indexOf(kind) < 0) guardState.installed.push(kind);
      guardState.pairs.push({ def: def, orig: orig });
      return true;
    }

    function wrapAll(conv) {
      const defs = conv.events.definitions;
      let wrapped = 0;
      for (let i = 0; i < GUARD_KINDS.length; i += 1) {
        const kind = GUARD_KINDS[i];
        let def = null;
        try {
          def = typeof defs.get === 'function' ? defs.get(kind) : defs[kind];
        } catch (err) { def = null; }
        if (def === null || def === undefined) continue;
        try {
          if (wrapDefinition(def, kind)) wrapped += 1;
        } catch (err) {
          log('warn', 'guard wrap failed for ' + kind, err);
        }
      }
      if (guardState.installed.length > 0) GUARD.active = true;
      return wrapped;
    }

    /** 取消兜底：把 buildViewNode 还原成原函数并退订 refresh。stop()/guard:false 必须调用。 */
    function removeWithdrawGuard() {
      for (let i = 0; i < guardState.pairs.length; i += 1) {
        const pair = guardState.pairs[i];
        try { pair.def.buildViewNode = pair.orig; } catch (err) { log('warn', 'guard restore failed', err); }
      }
      guardState.pairs.length = 0;
      guardState.installed.length = 0;
      for (let i = 0; i < guardState.unsubs.length; i += 1) {
        try { guardState.unsubs[i](); } catch (err) { /* 已退订 */ }
      }
      guardState.unsubs.length = 0;
      guardState.subs = new WeakSet();
      GUARD.active = false;
      return true;
    }

    function installWithdrawGuard(ctx) {
      try { window.__acWithdrawGuard = GUARD; } catch (err) { /* 只影响诊断 */ }
      guardState.ctx = ctx === undefined ? null : ctx;
      if (S.cfg.guard !== true) return false;
      const conv = guardConversation(ctx);
      if (conv === null) return GUARD.active;
      wrapAll(conv);
      /* 晚注册的 Definition 只能靠 registry 的 refresh 通知补上 */
      try {
        const events = conv.events;
        if (typeof events.subscribe === 'function' && !guardState.subs.has(conv)) {
          guardState.subs.add(conv);
          const un = events.subscribe(function () {
            try { wrapAll(conv); } catch (err) { /* 兜底不能反过来拖垮插件 */ }
          });
          if (typeof un === 'function') guardState.unsubs.push(un);
        }
      } catch (err) {
        log('warn', 'guard subscribe failed', err);
      }
      if (GUARD.active) log('info', 'withdraw guard active: ' + guardState.installed.join(','));
      return GUARD.active;
    }

    /* ---- 导出 ---------------------------------------------------------- */
    return {
      inject: [],
      apply: function (ctx) {
        try { start(); } catch (err) { log('warn', 'start failed', err); }
        try { window.__acWithdrawGuard = GUARD; } catch (err) { /* 忽略 */ }
        if (ctx !== null && ctx !== undefined) {
          try {
            if (typeof ctx.inject === 'function') {
              ctx.inject(['uiConversation'], function (c) {
                try { installWithdrawGuard(c === undefined ? ctx : c); } catch (err) { /* 兜底装不上不能拖垮插件 */ }
              });
            }
          } catch (err) { /* 注入不可用就靠直连 */ }
          try { installWithdrawGuard(ctx); } catch (err) { /* 同上 */ }
          try {
            /* Cordis: ctx.effect(cb) 会立即执行 cb，返回值才是销毁函数；ctx.on('dispose') 同义。
             * 早期写成 ctx.effect(function () { stop(); }) 等于装上即自毁，真机表现为「完全没功能」。 */
            if (typeof ctx.on === 'function') {
              ctx.on('dispose', function () {
                try { stop(); } catch (err) { log('warn', 'stop failed', err); }
              });
            } else if (typeof ctx.effect === 'function') {
              ctx.effect(function () {
                return function () {
                  try { stop(); } catch (err) { log('warn', 'stop failed', err); }
                };
              });
            }
          } catch (err) {
            log('warn', 'dispose registration failed', err);
          }
        } else {
          try { installWithdrawGuard(null); } catch (err) { /* 同上 */ }
        }
      },
    };
  },
});
