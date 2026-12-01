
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


