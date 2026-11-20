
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
