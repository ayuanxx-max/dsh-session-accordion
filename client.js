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

    /* 跨闭包单例：插件被加载两次（profile 与 link: 同存、HMR 重载）时第二个实例彻底不装，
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
      previewDelay: 160,     // hover 预览延时
      freshHold: 200,        // data-ac-fresh 保留
      motionRetry: 70,       // 动效门重试间隔
      motionMax: 1500,       // 动效门最长等待，超时视为卡死放行
      prependWindow: 700,    // 加载更早的锚点补偿窗口
      syncFloor: 12,         // 观察器里同步 render 的最小间隔
      idleTick: 1000,        // 1s 兜底扫描（只做签名比对，几乎零成本）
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
      host: null,
      hostBound: false,
      adoptAt: 0,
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
      lastDaySig: '',
      lastForkSig: '',
      hiddenSince: 0,
      /* 生命周期 */
      observer: null,
      bodyObserver: null,
      flow: null,
      ime: false,
      freshUntil: 0,
      idleTimer: 0,
      timer: 0,
      samplerRaf: 0,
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
        keyChange: 0, memRestore: 0, keepDuringScroll: 0, motionHold: 0, prepend: 0,
        pinned: 0, pv: 0, pvSupp: 0, sync: 0, scheduled: 0, jump: 0, scrollN: 0,
      },
      lines: [],
      probe: '',
      el: null,
    };

    const guardState = { installed: [], hits: 0, subs: new WeakSet() };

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

    const CSS = [
      '#' + STYLE_ID + '-live{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;',
      'overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}',

      '[data-ac-hidden="1"]{display:none!important}',

      '[data-ac-user="1"]{position:relative}',
      '[data-ac-line="1"]{display:block!important;box-sizing:border-box!important;position:relative!important;',
      'overflow:hidden!important;white-space:nowrap!important;height:32px!important;max-height:32px!important;',
      'margin:2px 2px 6px!important;padding:0 34px 0 0!important;border-left:3px solid transparent!important;',
      'border-radius:10px!important;background-color:rgba(127,127,127,.10)!important;',
      'background-image:' + CHEVRON + '!important;background-repeat:no-repeat!important;',
      'background-position:right 9px 50%!important;background-size:12px 12px!important;',
      'box-shadow:none!important;outline:none!important;cursor:pointer!important;',
      'color:var(--dsw-alias-label-secondary,#6b6b6b)!important;font:inherit!important;text-align:left!important;',
      'transition:background-color .12s ease,box-shadow .12s ease!important}',
      '[data-ac-line="1"]>*{display:none!important}',

      '[data-ac-line="1"]::before{content:attr(data-ac-time);position:absolute;left:8px;top:50%;',
      'transform:translateY(-50%);width:86px;text-align:center;font:11px/18px ui-monospace,SFMono-Regular,Consolas,monospace;',
      'border-radius:999px;letter-spacing:.02em;font-variant-numeric:tabular-nums;',
      'color:var(--dsw-alias-label-tertiary,#9aa0a6);background:rgba(127,127,127,.16);pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::before{content:none}',

      '[data-ac-line="1"]::after{content:attr(data-ac-text);position:absolute;left:124px;right:34px;top:50%;',
      'transform:translateY(-50%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      'font-weight:500;color:var(--dsw-alias-label-primary,#2f2f2f);pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::after{left:34px}',

      '[data-ac-line="0"]{background:none!important}',

      '[data-ac-line="1"]:hover{background-color:rgba(127,127,127,.16)!important}',

      '[data-ac-pinned="1"]{box-shadow:inset 2px 0 0 0 var(--dsw-alias-brand-primary,#2f6bff)!important}',
      '[data-ac-pinned="1"][data-ac-line="1"]{background-color:rgba(111,140,255,.12)!important;cursor:pointer}',

      '.dsh-ac-pinlayer{position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:60}',
      '.dsh-ac-pin{position:absolute;left:0;top:0;width:22px;height:22px;margin:0;padding:0;border:0;',
      'transform:translate(-50%,-50%);display:inline-flex;align-items:center;justify-content:center;',
      'font-size:13px;line-height:1;cursor:pointer;opacity:.55;background:transparent;color:var(--dsw-alias-label-tertiary,#9aa0a6);',
      'border-radius:6px;pointer-events:auto;transition:opacity .12s ease,background-color .12s ease,color .12s ease}',
      '.dsh-ac-pin svg{display:block;width:14px;height:14px}',
      '.dsh-ac-pin[data-ac-hot="1"],.dsh-ac-pin:hover{opacity:1;background:rgba(229,72,77,.16);color:#e5484d}',
      '.dsh-ac-pin[data-ac-on="1"]{opacity:1;color:var(--dsw-alias-brand-primary,#2f6bff)}',
      '.dsh-ac-pin[data-ac-on="1"]:hover,.dsh-ac-pin[data-ac-on="1"][data-ac-hot="1"]{background:rgba(229,72,77,.16);color:#e5484d}',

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
      'background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2f6bff) 10%,transparent)}',

      /* 🔍 入口：与发送箭头同尺寸、右对齐、贴其上方 */
      '#dsh-ac-find{position:fixed;z-index:2147482000;display:flex;align-items:center;justify-content:center;',
      'border:0;border-radius:999px;cursor:pointer;padding:0;margin:0;',
      'width:var(--ac-find-size,32px);height:var(--ac-find-size,32px);',
      'right:var(--ac-find-right,20px);bottom:var(--ac-find-bottom,72px);',
      'background:color-mix(in srgb,var(--dsw-alias-bg-elevated,#f4f4f5) 92%,transparent);',
      'color:var(--dsw-alias-label-secondary,#666);box-shadow:0 2px 10px rgba(0,0,0,.12);',
      'opacity:.55;transition:opacity .12s ease}',
      '#dsh-ac-find:hover,#dsh-ac-find[aria-pressed="true"]{opacity:1}',
      '#dsh-ac-find::before{content:"\\1F50D";font-size:calc(var(--ac-find-size,32px) * .5);line-height:1}',

      /* 搜索框：开在入口左侧，同一行 */
      '#dsh-ac-search{position:fixed;z-index:2147482001;display:none;align-items:center;gap:6px;',
      'right:var(--ac-q-right,60px);bottom:var(--ac-q-bottom,72px);height:var(--ac-find-size,32px);',
      'padding:0 8px;border-radius:999px;background:var(--dsw-alias-bg-elevated,#fff);',
      'box-shadow:0 2px 14px rgba(0,0,0,.16);border:1px solid color-mix(in srgb,currentColor 14%,transparent)}',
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
            month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz,
          }).formatToParts(d);
          let mo = '', da = '', hh = '', mi = '';
          for (let i = 0; i < parts.length; i += 1) {
            if (parts[i].type === 'month') mo = parts[i].value;
            if (parts[i].type === 'day') da = parts[i].value;
            if (parts[i].type === 'hour') hh = parts[i].value;
            if (parts[i].type === 'minute') mi = parts[i].value;
          }
          if (hh !== '' && mi !== '') {
            const head = mo !== '' && da !== '' ? mo + '-' + da + ' ' : '';
            return head + two(Number(hh) % 24) + ':' + mi;
          }
        } catch (err) {
          /* 非法时区名：退回本地时间 */
        }
      }
      return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
    }

    /** 任意时钟文本 → MM-DD HH:mm / HH:mm；认不出就截断原样返回。 */
    function normalizeClock(raw) {
      const v = String(raw === undefined || raw === null ? '' : raw).replace(/\s+/g, ' ').trim();
      if (v === '') return '';
      let m = /(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(v);
      if (m !== null) return pad2(Number(m[2])) + '-' + pad2(Number(m[3])) + ' ' + pad2(Number(m[4])) + ':' + m[5];
      m = /(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(v);
      if (m !== null) return pad2(Number(m[1])) + '-' + pad2(Number(m[2])) + ' ' + pad2(Number(m[3])) + ':' + m[4];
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

    /** 提问摘要：气泡文本（去掉时间片段），压空白、截断；等长变更也刷新。 */
    function summaryOf(row, bubble) {
      const box = bubble === null ? row : bubble;
      const src = box.textContent || '';
      const hit = S.text.get(box);
      if (hit !== undefined && hit.src === src) return hit.out;
      let out = src;
      const clock = row.querySelector === undefined ? null : clockText(row);
      if (clock) {
        const i = out.indexOf(clock);
        if (i >= 0) out = out.slice(0, i) + out.slice(i + clock.length);
      }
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
      if (typeof parsed.expanded === 'string' && parsed.expanded !== '' && S.seenIds.indexOf(parsed.expanded) >= 0) {
        S.expandedId = parsed.expanded;
        S.userFolded = false;
        DBG.counters.memRestore += 1;
      }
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

    function adoptScroller(force) {
      const now = Date.now();
      if (force !== true && now - S.adoptAt < T.adoptThrottle && S.host !== null) return S.host;
      S.adoptAt = now;
      const flow = S.flow !== null ? S.flow : findFlow();
      if (flow === null) return S.host;
      const host = chatScrollerFor(flow);
      if (host !== null && host !== S.host) {
        S.host = host;
        DBG.counters.scrollN += 1;
        if (S.hostBound !== true) {
          S.hostBound = true;
          on(S.host, 'scroll', onScroll, { passive: true });
          on(S.host, 'wheel', onScrollIntent, { passive: true });
          on(S.host, 'touchmove', onScrollIntent, { passive: true });
        }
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

    function resolveFlow() {
      if (S.flow !== null && document.contains(S.flow)) return S.flow;
      const flow = findFlow();
      if (flow === null) return null;
      S.flow = flow;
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
      return { el: anchor, top: anchor.getBoundingClientRect().top, scroll: scroller.scrollTop, scroller: scroller };
    }

    function settleAnchor(anchor) {
      if (anchor === null || anchor.scroller === null) return;
      const scroller = anchor.scroller;
      let shift = 0;
      try { shift = anchor.el.getBoundingClientRect().top - anchor.top; } catch (err) { return; }
      if (!isFinite(shift) || Math.abs(shift) < 1) return;
      const want = anchor.scroll + shift;
      try {
        if (Math.abs(want - scroller.scrollTop) >= 1) {
          scroller.scrollTop = want;
          DBG.counters.jump += 1;
        }
      } catch (err) {
        /* 只影响手感，不影响折叠 */
      }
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
      if (key !== S.memKey) loadMem(force === true, key);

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
      S.lastIdleSig = sig;
      S.lastDaySig = daySig;

      DBG.counters.pass += 1;
      STATS.passes += 1;
      const anchor = prepended ? captureAnchor(flow, scroller) : null;

      S.applyDepth += 1;
      try {
        paint(flow, gs, openId);
        if (anchor !== null) settleAnchor(anchor);
      } catch (err) {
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
          try { schedulePinSync(); } catch (err) { /* 图钉在下一帧跟渲染 */ }
    }

    let logged = false;

    function paint(flow, gs, openId) {
      for (let i = 0; i < gs.length; i += 1) paintGroup(gs[i], gs, openId, i === gs.length - 1);
      applyDays(flow, gs);
      paintPins(flow, gs);
      applyFork(flow);
      applyFilter(gs);
      paintChrome(gs, flow);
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

    /* ---- 图钉：只写属性，绝不插节点（虚拟列表会回收行元素） ---------- */
    function clearPin(el) {
      dropAttr(el, ATTR.pinable);
      dropAttr(el, ATTR.pinned);
      dropAttr(el, ATTR.pinlabel);
      dropVar(el, '--ac-pin-x');
      dropVar(el, '--ac-text-x');
    }

    /* 钉子按时间标签的真实宽度定位：紧贴时间之后、正文之前 */
    const MEAS = { ctx: null, font: '' };
    function styleVar(el, name, val) {
      try { el.style.setProperty(name, val); } catch (err) { /* ignore */ }
    }
    function dropVar(el, name) {
      try { if (el && el.style && el.style.removeProperty) el.style.removeProperty(name); } catch (err) { /* ignore */ }
    }
    function textWidth(el, text) {
      try {
        if (MEAS.ctx === null) MEAS.ctx = document.createElement('canvas').getContext('2d');
        if (MEAS.ctx !== null) {
          const cs = getComputedStyle(el, '::before');
          const font = cs && cs.font ? cs.font : getComputedStyle(el).font;
          if (font !== MEAS.font) { MEAS.ctx.font = font; MEAS.font = font; }
          return MEAS.ctx.measureText(text).width;
        }
      } catch (err) { /* ignore */ }
      return text.length * 7;
    }
    function placePin(user) {
      const stamp = user.getAttribute(ATTR.time) || '';
      const base = 20;
      if (stamp === '') {
        styleVar(user, '--ac-pin-x', base + 'px');
        styleVar(user, '--ac-text-x', (base + 22) + 'px');
        return;
      }
      const x = Math.round(base + textWidth(user, stamp) + 10);
      styleVar(user, '--ac-pin-x', x + 'px');
      styleVar(user, '--ac-text-x', (x + 22) + 'px');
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
          if (on) setAttr(user, ATTR.pinned, '1'); else dropAttr(user, ATTR.pinned);
          setAttr(user, ATTR.pinlabel, on ? t('unpin') : t('pin'));
          placePin(user);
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
      const stamp = user.getAttribute(ATTR.time) || '';
      if (/^\d{2}-\d{2}[ ]/.test(stamp)) return stamp.slice(0, 5);
      return stamp === '' ? '' : 'u';
    }

    function dayLabel(key) {
      if (key === 'u') return t('earlier');
      const now = new Date();
      const today = pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
      const prev = new Date(now.getTime() - 86400000);
      const yest = pad2(prev.getMonth() + 1) + '-' + pad2(prev.getDate());
      if (key === today) return t('today');
      if (key === yest) return t('yesterday');
      return key;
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
      let row = null;
      try {
        row = document.querySelector('[data-ft-session][aria-current="true"]') ||
          document.querySelector('[data-ft-depth]');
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
        if (parts.user === null || parts.user.getAttribute(ATTR.line) !== '1') continue;
        const text = String(parts.user.getAttribute(ATTR.text) || '').toLowerCase();
        if (text.indexOf(q) >= 0) out.push(gs[i].id);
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
          dropAttr(user, ATTR.filtered);
          dropAttr(user, ATTR.hit);
          continue;
        }
        const on = list.indexOf(gs[i].id) >= 0;
        setAttr(user, ATTR.filtered, on ? '0' : '1');
        if (gs[i].id === hitId) setAttr(user, ATTR.hit, '1'); else dropAttr(user, ATTR.hit);
      }
      updateCount(q, list);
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

    function closeSearch() {
      if (S.searchOpen !== true) return false;
      S.searchOpen = false;
      S.query = '';
      S.matches = [];
      S.matchIdx = 0;
      const box = document.getElementById('dsh-ac-search');
      if (box !== null) box.style.display = 'none';
      const back = S.searchReturn;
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

    /* ---- 🔍 入口：与发送箭头同尺寸、右对齐、贴其上方 6px ---------------- */
    function clearFindGeom() {
      S.findGeom = '';
      try {
        const st = document.documentElement.style;
        st.removeProperty('--ac-find-right');
        st.removeProperty('--ac-find-bottom');
        st.removeProperty('--ac-find-size');
        st.removeProperty('--ac-q-right');
        st.removeProperty('--ac-q-bottom');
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
      if (S.cfg.search !== true || !sessionHasTurns()) {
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
      const right = Math.round((window.innerWidth || 0) - r.right);
      const bottom = Math.round((window.innerHeight || 0) - r.top + 6);
      const geom = size + ':' + right + ':' + bottom;
      btn.setAttribute('aria-pressed', S.searchOpen === true ? 'true' : 'false');
      if (geom === S.findGeom) { if (btn.style.display !== 'flex') btn.style.display = 'flex'; return; }
      S.findGeom = geom;
      S.findBase = geom;
      S.findRight = right;
      try {
        const st = document.documentElement.style;
        st.setProperty('--ac-find-right', right + 'px');
        st.setProperty('--ac-find-bottom', bottom + 'px');
        st.setProperty('--ac-find-size', size + 'px');
        st.setProperty('--ac-q-right', (right + size + 8) + 'px');
        st.setProperty('--ac-q-bottom', bottom + 'px');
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
      if (row === null || row === S.previewFor) return;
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
      if (row === S.previewFor) hidePreview();
      S.previewPending = null;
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

    /** 折叠行的钉住热区：left-2..left+24（left 有/无时间戳分别 100/12）；展开钉住行 0..30。 */
    function pinRowAt(row, ev) {
      if (S.cfg.pin !== true) return false;
      if (row.getAttribute(ATTR.pinable) !== '1') return false;
      let r = null;
      try { r = row.getBoundingClientRect(); } catch (err) { return false; }
      const x = ev.clientX - r.left;
      const folded = row.getAttribute(ATTR.line) === '1';
      if (!folded) {
        const bubble = bubbleOf(row);
        if (bubble === null) return false;
        const br = bubble.getBoundingClientRect();
        const bx = ev.clientX - br.left;
        return bx >= -2 && bx <= 30 && ev.clientY >= br.top && ev.clientY <= br.bottom;
      }
      const left = row.hasAttribute(ATTR.time) ? 100 : 12;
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
    function onScrollIntent() {
      DBG.counters.wheel += 1;
      S.quietUntil = Date.now() + T.scrollQuiet;
      hidePreview();
      adoptScroller(false);
    }

    function onScroll() {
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
     * 5c. 图钉（参照 3.1.2 的实现移植）：
     *   - 真实 <button.dsh-ac-pin>，躺在宿主的 .dsh-ac-pinlayer 里（不走行背景图，
     *     背景图会被行内伪元素/上层绘制盖掉，这正是 v4 图钉一直"看不见"的原因）
     *   - 位置由 pinAnchorFor() 实测：折叠行固定在「时间胶囊之后、摘要之前」的槽位，
     *     展开行放在正文首字之前
     *   - 悬停整行 → 钉子变红（行上打 data-ac-hot，由 CSS 上色）
     * ================================================================== */
    const PIN_HALF = 11;          /* 22px 按钮的一半 */
    const PIN_SLOT_X = 8 + 86;    /* 时间胶囊：left 8px + 宽 86px */

    let pinLayerEl = null;
    let pinHostEl = null;
    let pinHostPatched = null;    /* 被我们改成 relative 的宿主，卸载时还原 */
    let pinObserver = null;
    let pinObservedFlow = null;
    let pinRaf = 0;
    let pinTimer = 0;
    let pinSig = '';
    let pinAt = 0;
    let pinHotId = '';
    let pinBound = false;
    let pinCtx = null;
    const pinBtns = new Map();    /* turn id -> button */

    function pinCtx2d() {
      if (pinCtx === null) {
        try { pinCtx = document.createElement('canvas').getContext('2d'); } catch (err) { pinCtx = null; }
      }
      return pinCtx;
    }

    function pinFontOf(cs) {
      if (cs === null || cs === undefined) return '12px sans-serif';
      if (cs.font) return cs.font;
      return (cs.fontSize || '12px') + ' ' + (cs.fontFamily || 'sans-serif');
    }

    function pinChWidth(font) {
      const c = pinCtx2d();
      if (c === null) return 7;
      try { c.font = font; return c.measureText('0').width; } catch (err) { return 7; }
    }

    /* 气泡里第一个可见字符的 client 坐标；取不到就退回 padding 估算。 */
    function pinFirstTextPoint(root) {
      try {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        let node = walker.nextNode();
        let guard = 0;
        while (node !== null && guard < 200) {
          guard += 1;
          const text = String(node.nodeValue || '');
          if (text.replace(/\s+/g, '') !== '') {
            const rng = document.createRange();
            rng.setStart(node, 0);
            rng.setEnd(node, 1);
            const rect = rng.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) return { x: rect.left, y: rect.top + rect.height / 2 };
          }
          node = walker.nextNode();
        }
      } catch (err) { /* 退回估算 */ }
      const cs = window.getComputedStyle(root);
      const r = root.getBoundingClientRect();
      return { x: r.left + (parseFloat(cs.paddingLeft) || 0), y: r.top + r.height / 2 };
    }

    /**
     * 钉子落点（client 坐标）。
     * 折叠行：固定槽位「时间胶囊右缘 + 间隙」，与摘要文字长短无关 → 用户要的"固定住"。
     * 展开行：正文首字前一个字符宽 + 半个按钮，垂直对齐那一行文字。
     */
    function pinAnchorFor(row) {
      const box = row.getBoundingClientRect();
      if (!(box.width > 60 && box.height > 0)) return null;
      if (row.getAttribute(ATTR.line) === '1') {
        const stamp = row.getAttribute(ATTR.time) || '';
        const x = stamp === ''
          ? box.left + 20 + PIN_HALF
          : box.left + PIN_SLOT_X + 6 + PIN_HALF;
        return { x: Math.min(x, box.right - 34), y: box.top + box.height / 2 };
      }
      const bubble = bubbleOf(row);
      const host = bubble === null ? row : bubble;
      const pt = pinFirstTextPoint(host);
      const font = pinFontOf(window.getComputedStyle(host));
      const bubbleBox = host.getBoundingClientRect();
      const floor = box.left + PIN_HALF + 2;
      const gutter = bubbleBox.left - PIN_HALF - 4;   /* 气泡外的左侧空白 */
      const want = pt.x - pinChWidth(font) - PIN_HALF;
      const limit = gutter >= floor ? gutter : pt.x - PIN_HALF;
      return { x: Math.max(floor, Math.min(limit, want)), y: pt.y };
    }

    function bubbleOf(row) {
      try { return row.querySelector(BUBBLE_SEL); } catch (err) { return null; }
    }

    /* 一轮一行：折叠行本身就是行；展开行取最外层那个带气泡的行 */
    function pinRowsNow(flow) {
      const out = [];
      let all = null;
      try { all = flow.querySelectorAll(ITEM_SEL); } catch (err) { all = null; }
      if (all === null) return out;
      const seen = new Set();
      for (let i = 0; i < all.length; i += 1) {
        const row = all[i];
        const id = row.getAttribute('data-chat-turn');
        if (id === null || id === '' || seen.has(id)) continue;
        const folded = row.getAttribute(ATTR.line) === '1';
        if (folded !== true) {
          if (row.getAttribute(ATTR.hidden) === '1') continue;
          if (row.querySelector(BUBBLE_SEL) === null) continue;
          if (row.closest(ITEM_SEL) !== row) continue;
        }
        seen.add(id);
        out.push(row);
      }
      return out;
    }

    /* 钉子图标：内联 SVG + currentColor，颜色完全由 CSS 控制（emoji 是红的、改不动） */
    function pinGlyph(btn) {
      if (btn.firstChild !== null) return;
      try {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '14');
        svg.setAttribute('height', '14');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('fill', 'currentColor');
        path.setAttribute('d', 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z');
        svg.appendChild(path);
        btn.appendChild(svg);
      } catch (err) { log('warn', 'pin glyph failed', err); }
    }

    /* 输入框（composer）会盖住列表底部；落在它下面的钉子不画，免得浮在输入框上 */
    function pinComposerRect() {
      try {
        const el = document.querySelector('[data-slot^="conversation.composer"], #composer');
        if (el === null) return null;
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.width > 0 ? r : null;
      } catch (err) { return null; }
    }

    function pinEnsureHost(flow) {
      let host = null;
      try { host = chatScrollerFor(flow); } catch (err) { host = null; }
      if (host === null) host = document.body;
      if (host !== pinHostEl) {
        pinHostEl = host;
        pinLayerEl = null;
        pinBtns.clear();
      }
      /* 绝对定位层必须落在有定位上下文的宿主里，否则坐标会相对更远祖先解析 → 钉子跑到屏幕外 */
      if (host !== document.body) {
        try {
          if (window.getComputedStyle(host).position === 'static') {
            host.style.position = 'relative';
            pinHostPatched = host;
          }
        } catch (err) { /* ignore */ }
      }
      return host;
    }

    function pinEnsureLayer(host) {
      if (pinLayerEl !== null && pinLayerEl.parentNode === host) return pinLayerEl;
      const layer = document.createElement('div');
      layer.className = 'dsh-ac-pinlayer';
      try {
        layer.addEventListener('click', function (ev) {
          const btn = ev.target && ev.target.closest ? ev.target.closest('.dsh-ac-pin') : null;
          if (btn === null || btn === undefined) return;
          ev.preventDefault();
          ev.stopPropagation();
          const id = btn.getAttribute('data-ac-for');
          if (id === null || id === '') return;
          try { togglePin(id); } catch (err) { log('warn', 'pin toggle failed', err); }
          pinSig = '';
          schedulePinSync();
        }, true);
      } catch (err) { log('warn', 'pin layer bind failed', err); }
      try { host.appendChild(layer); } catch (err) { log('warn', 'pin layer append failed', err); }
      pinLayerEl = layer;
      pinBtns.clear();
      return layer;
    }

    function pinDropAll() {
      pinBtns.forEach(function (btn) {
        try { if (btn.parentNode !== null) btn.parentNode.removeChild(btn); } catch (err) { /* ignore */ }
      });
      pinBtns.clear();
      if (pinLayerEl !== null && pinLayerEl.parentNode !== null) {
        try { pinLayerEl.parentNode.removeChild(pinLayerEl); } catch (err) { /* ignore */ }
      }
      pinLayerEl = null;
      pinSig = '';
    }

    /** 只读一批（量行），再写一批（摆按钮），中间不交替读写，避免逐行强制重排。 */
    /* 文案可能因语言切换而变；按钮已在场时不重新量位置，只刷标签 */
    function pinRefreshLabels() {
      pinBtns.forEach(function (btn, id) {
        if (btn === null || btn.isConnected !== true) return;
        const label = S.pinned.has(id) ? t('unpin') : t('pin');
        if (btn.getAttribute('aria-label') !== label) {
          btn.setAttribute('aria-label', label);
          btn.setAttribute('title', label);
        }
      });
    }

    function syncPins(force) {
      const flow = S.flow;
      if (S.cfg.pin !== true || flow === null || flow.isConnected !== true) { pinDropAll(); return; }
      const rows = pinRowsNow(flow);
      if (rows.length === 0) { pinDropAll(); return; }
      const first = rows[0].getAttribute('data-chat-turn') || '';
      const sig = rows.length + '|' + first + '|' + S.pinned.size + '|' + String(S.expandedId) + '|' + t('pin') + '|' + (pinHostEl === null ? 'n' : 'h');
      if (force !== true && sig === pinSig) { pinRefreshLabels(); return; }
      const nowAt = Date.now();
      if (force !== true && nowAt - pinAt < 60) return;
      pinAt = nowAt;
      pinSig = sig;

      const host = pinEnsureHost(flow);
      const layer = pinEnsureLayer(host);
      const isBody = host === document.body;
      const blocker = pinComposerRect();
      const hostBox = isBody ? { left: 0, top: 0 } : host.getBoundingClientRect();
      const scrollX = isBody ? (window.pageXOffset || 0) : (host.scrollLeft || 0);
      const scrollY = isBody ? (window.pageYOffset || 0) : (host.scrollTop || 0);

      const anchors = [];
      for (let i = 0; i < rows.length; i += 1) {
        const a = pinAnchorFor(rows[i]);
        if (a !== null) anchors.push({ row: rows[i], a: a });
      }

      const live = new Set();
      for (let i = 0; i < anchors.length; i += 1) {
        const row = anchors[i].row;
        const id = row.getAttribute('data-chat-turn');
        live.add(id);
        let btn = pinBtns.get(id);
        if (btn === undefined || btn.isConnected !== true) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'dsh-ac-pin';
          btn.setAttribute('data-ac-for', id);
          layer.appendChild(btn);
          pinBtns.set(id, btn);
        }
        const on = S.pinned.has(id);
        pinGlyph(btn);
        btn.setAttribute('data-ac-on', on ? '1' : '0');
        if (id === pinHotId) btn.setAttribute('data-ac-hot', '1');
        else btn.removeAttribute('data-ac-hot');
        const label = on ? t('unpin') : t('pin');
        btn.setAttribute('aria-label', label);
        btn.setAttribute('title', label);
        const ax = anchors[i].a.x;
        const ay = anchors[i].a.y;
        const viewTop = isBody ? 0 : hostBox.top;
        const viewBottom = isBody ? (window.innerHeight || 0) : hostBox.top + host.clientHeight;
        let hide = ay < viewTop + 1 || ay > viewBottom - 1;
        if (hide !== true && blocker !== null && ax > blocker.left - 6 && ax < blocker.right + 6 && ay > blocker.top && ay < blocker.bottom) hide = true;
        btn.style.display = hide ? 'none' : '';
        btn.style.left = (ax - hostBox.left + scrollX) + 'px';
        btn.style.top = (ay - hostBox.top + scrollY) + 'px';
      }

      const dead = [];
      pinBtns.forEach(function (btn, id) { if (!live.has(id)) dead.push(id); });
      for (let i = 0; i < dead.length; i += 1) {
        const btn = pinBtns.get(dead[i]);
        pinBtns.delete(dead[i]);
        if (btn !== undefined && btn.parentNode !== null) {
          try { btn.parentNode.removeChild(btn); } catch (err) { /* ignore */ }
        }
      }
    }

    function schedulePinSync() {
      if (pinRaf !== 0) window.cancelAnimationFrame(pinRaf);
      pinRaf = window.requestAnimationFrame(function () {
        pinRaf = 0;
        syncPins(false);
      });
      if (pinTimer !== 0) window.clearTimeout(pinTimer);
      pinTimer = window.setTimeout(function () {
        pinTimer = 0;
        syncPins(false);
      }, 120);
    }

    /* 悬停整行 → 该行钉子变红（按钮不在行里，只能用 id 映射） */
    function pinHover(ev) {
      const node = ev.target;
      if (node === null || node === undefined || typeof node.closest !== 'function') return;
      const row = node.closest(ITEM_SEL);
      const id = row === null || row === undefined ? '' : (row.getAttribute('data-chat-turn') || '');
      if (id === '' || id === pinHotId) return;
      const prev = pinBtns.get(pinHotId);
      if (prev !== undefined) prev.removeAttribute('data-ac-hot');
      pinHotId = id;
      const next = pinBtns.get(id);
      if (next !== undefined) next.setAttribute('data-ac-hot', '1');
    }

    function pinHoverOut(ev) {
      const node = ev.target;
      if (node === null || node === undefined || typeof node.closest !== 'function') return;
      const row = node.closest(ITEM_SEL);
      if (row !== null && row !== undefined) return;   /* 还在某一行里，交给 pinHover 处理 */
      const prev = pinBtns.get(pinHotId);
      if (prev !== undefined) prev.removeAttribute('data-ac-hot');
      pinHotId = '';
    }

    function pinWatchFlow() {
      const flow = S.flow;
      if (flow === null) return;
      if (pinObserver !== null && pinObservedFlow === flow) return;
      if (pinObserver !== null) {
        try { pinObserver.disconnect(); } catch (err) { /* ignore */ }
        pinObserver = null;
      }
      pinObservedFlow = flow;
      try {
        pinObserver = new MutationObserver(function () { schedulePinSync(); });
        pinObserver.observe(flow, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: [ATTR.line, ATTR.pinned, ATTR.time, ATTR.text],
        });
      } catch (err) {
        pinObserver = null;
        log('warn', 'pin observer failed', err);
      }
    }

    function pinStart() {
      if (pinBound !== true) {
        pinBound = true;
        try {
          window.addEventListener('resize', schedulePinSync, { passive: true });
          window.addEventListener('scroll', schedulePinSync, true);
          document.addEventListener('pointerover', pinHover, true);
          document.addEventListener('pointerout', pinHoverOut, true);
        } catch (err) { log('warn', 'pin bind failed', err); }
      }
      pinWatchFlow();
      syncPins(true);
      schedulePinSync();
    }

    function pinStop() {
      if (pinObserver !== null) {
        try { pinObserver.disconnect(); } catch (err) { /* ignore */ }
        pinObserver = null;
      }
      pinObservedFlow = null;
      if (pinRaf !== 0) { window.cancelAnimationFrame(pinRaf); pinRaf = 0; }
      if (pinTimer !== 0) { window.clearTimeout(pinTimer); pinTimer = 0; }
      if (pinBound === true) {
        pinBound = false;
        try {
          window.removeEventListener('resize', schedulePinSync);
          window.removeEventListener('scroll', schedulePinSync, true);
          document.removeEventListener('pointerover', pinHover, true);
          document.removeEventListener('pointerout', pinHoverOut, true);
        } catch (err) { /* ignore */ }
      }
      pinDropAll();
      pinHotId = '';
      if (pinHostPatched !== null) {
        try { pinHostPatched.style.position = ''; } catch (err) { /* ignore */ }
        pinHostPatched = null;
      }
      pinHostEl = null;
      pinCtx = null;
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

    function idleTick() {
      if (S.idleTimer !== 0) { clearTimeout(S.idleTimer); S.idleTimer = 0; }
      if (!S.started || S.disposed) return;
      safeRender(false);
      try { schedulePinSync(); } catch (err) { /* 图钉标签每秒兜底刷新 */ }
      S.idleTimer = setTimeout(idleTick, T.idleTick);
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
      for (let i = 0; i < records.length; i += 1) {
        const rec = records[i];
        if (rec.type === 'attributes') { rowChanged = true; break; }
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
        if (textTouched === true || nodeGone === true) {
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
          for (let i = 0; i < records.length; i += 1) {
            const nodes = records[i].addedNodes.length > 0 ? records[i].addedNodes : records[i].removedNodes;
            for (let k = 0; k < nodes.length; k += 1) {
              const n = nodes[k];
              if (n === null || n.nodeType !== 1) continue;
              let hit = false;
              let flowMoved = false;
              try {
                hit = n.hasAttribute('data-ft-depth') || n.hasAttribute('data-ft-session') ||
                  (n.querySelector !== undefined && n.querySelector('[data-ft-depth]') !== null);
                flowMoved = n.hasAttribute('data-slot') ||
                  (n.querySelector !== undefined && n.querySelector(FLOW_SEL) !== null);
              } catch (err) { hit = false; flowMoved = false; }
              if (flowMoved) { S.flow = null; hit = true; }
              if (hit) {
                S.lastIdleSig = '';
                if (S.started === true && S.disposed !== true) schedule(0);
                return;
              }
            }
          }
        });
        S.bodyObserver.observe(document.body, { childList: true });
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

    function start() {
      if (S.started && S.disposed !== true) return true;
      S.disposed = false;
      S.started = false;
      window.__acOwner = true;
      installGlobals();
      try { ensureStyle(); } catch (err) { log('warn', 'style failed', err); }
      applyTheme();
      S.flow = findFlow();
      if (S.flow !== null) adoptScroller(true);
      S.started = true;
      ensureLive();
      bindGlobal();
      startObserver(S.flow);
      startBodyObserver();
      safeRender(true);
      try { pinStart(); } catch (err) { log('warn', 'pin start failed', err); }
      idleTick();
      return true;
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
      if (S.idleTimer !== 0) { clearTimeout(S.idleTimer); S.idleTimer = 0; }
      if (S.previewTimer !== 0) { clearTimeout(S.previewTimer); S.previewTimer = 0; }
      hidePreview();
      try { pinStop(); } catch (err) { log('warn', 'pin stop failed', err); }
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
      S.text = new WeakMap();
      S.stamp = new WeakMap();
      hidePreview();
    }

    /* ================================================================== *
     * 14. 诊断：report / audit / debug / 全局入口
     * ================================================================== */
    function report() {
      const flow = resolveFlow();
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
      const flow = resolveFlow();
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
      version: '3.1.2',
      report: report,
      audit: audit,
      config: config,
      start: start,
      stop: stop,
      forget: forgetAll,
      search: searchApi,
      debug: DBGAPI,
    };

    function installGlobals() {
      try {
        window.__acReport = report;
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
    };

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

    function installWithdrawGuard(ctx) {
      try { window.__acWithdrawGuard = GUARD; } catch (err) { /* 只影响诊断 */ }
      if (S.cfg.guard !== true) return false;
      const conv = guardConversation(ctx);
      if (conv === null) return GUARD.active;
      wrapAll(conv);
      /* 晚注册的 Definition 只能靠 registry 的 refresh 通知补上 */
      try {
        const events = conv.events;
        if (typeof events.subscribe === 'function' && !guardState.subs.has(conv)) {
          guardState.subs.add(conv);
          events.subscribe(function () {
            try { wrapAll(conv); } catch (err) { /* 兜底不能反过来拖垮插件 */ }
          });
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
