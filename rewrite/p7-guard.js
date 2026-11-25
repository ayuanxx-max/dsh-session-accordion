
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
