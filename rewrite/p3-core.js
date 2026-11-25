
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
