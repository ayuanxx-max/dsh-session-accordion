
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

    /* ---- 🔍 入口：与发送箭头同尺寸，钉在会话区左上角（position:fixed，滚动不动） ---- */
    function clearFindGeom() {
      S.findGeom = '';
      try {
        const st = document.documentElement.style;
        st.removeProperty('--ac-find-left');
        st.removeProperty('--ac-find-top');
        st.removeProperty('--ac-find-size');
        st.removeProperty('--ac-q-left');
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

    /** 会话面板：flow 祖先里最外层「不是整窗宽、且没有贴窗口最左边」的元素。
        用来在「文档整体滚动」的布局下拿到会话区（而不是整个窗口）的左上角。 */
    function panelHostFor(flow) {
      let best = null;
      const vw = window.innerWidth || 0;
      try {
        for (let el = flow; el !== null && el !== document.body && el !== document.documentElement; el = el.parentElement) {
          const r = el.getBoundingClientRect();
          if (r.width < 240 || r.height < 160) continue;
          if (vw > 0 && r.width > vw * 0.9) continue;
          if (r.left <= 0) continue;
          best = el;
        }
      } catch (err) { best = null; }
      return best;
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
      /* 位置固定在会话区左上角；只跟随容器的框（不是内容），滚动时不重算。
         注意：flow 没有可滚动祖先时 chatScrollerFor 会返回 document.scrollingElement，
         它的 left 是 0 —— 那会把按钮钉到整个窗口左上角、压在侧栏上（2026-11-20 报障），
         所以这种回落一律改成按「会话面板」祖先推导。 */
      let host = null;
      try { host = chatScrollerFor(S.flow); } catch (err) { host = null; }
      if (host === document.scrollingElement || host === document.documentElement || host === document.body) host = null;
      if (host === null) host = panelHostFor(S.flow);
      if (host === null) host = S.flow;
      let hb = null;
      try { hb = host === null ? null : host.getBoundingClientRect(); } catch (err) { hb = null; }
      let left = Math.round(hb === null ? 16 : hb.left + 12);
      const top = Math.round(hb === null ? 16 : hb.top + 12);
      /* 最后一道保险：算出来贴到窗口左缘（也就是压在侧栏上）时，
         改用第一轮消息行的左缘——它一定在会话区里面。 */
      if (left < 24 && S.flow !== null) {
        try {
          const first = S.flow.querySelector('[data-chat-turn]');
          if (first !== null) {
            const fr = first.getBoundingClientRect();
            if (fr.left >= 24) left = Math.round(fr.left + 12);
          }
        } catch (err) { /* 没有行就算了 */ }
      }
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
        st.setProperty('--ac-q-left', (left + size + 8) + 'px');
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

    /** 折叠行的钉住热区：left-2..left+24（left 有/无时间戳分别 132/12，正对 14px 钉子）；展开钉住行 = 气泡左缘 30px 内。 */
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
