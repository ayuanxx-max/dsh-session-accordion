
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
