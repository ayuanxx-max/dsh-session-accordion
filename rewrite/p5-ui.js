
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
