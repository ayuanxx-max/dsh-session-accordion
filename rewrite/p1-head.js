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
