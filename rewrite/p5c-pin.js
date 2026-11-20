
    /* ================================================================== *
     * 10b. 图钉：背景图画在行上，JS 只做「命中判定 + 切换」
     *
     * 为什么不建按钮层：钉子位置由 CSS 固定（有时间戳 100px、无 12px、
     * 展开行画在气泡左缘），不需要 pinAnchor() 那种按文字坐标逐行测量；
     * 一量整页就是强制同步布局，长会话滚动/流式时会直接卡。
     * 这里只挂一个委托 click：命中槽位才 togglePin，成本 O(1)。
     * ================================================================== */
    let pinBoundFlow = null;
    let pinClickFn = null;

    /* 折叠行槽位：11 的时间胶囊 8..94，钉子 100..122 居中对齐；摘要从 124 起 */
    const PIN_SLOT_STAMPED = 100;
    const PIN_SLOT_BARE = 12;
    const PIN_SLOT_OPEN = 2;
    const PIN_HIT = 13;          /* 命中半径：槽位 ±13px，和 22px 视觉宽度一致 */

    function pinSlotOf(row) {
      if (row.getAttribute(ATTR.line) === '1') {
        return (row.getAttribute(ATTR.time) || '') === '' ? PIN_SLOT_BARE : PIN_SLOT_STAMPED;
      }
      return PIN_SLOT_OPEN;
    }

    /** 命中测试：只读一次 rect，且只在 click 时发生。 */
    function pinHit(row, x, y) {
      let box = null;
      try { box = row.getBoundingClientRect(); } catch (err) { return false; }
      if (box === null || !(box.width > 0 && box.height > 0)) return false;
      if (y < box.top || y > box.bottom) return false;
      if (row.getAttribute(ATTR.line) === '1') {
        const rel = x - box.left;
        const slot = pinSlotOf(row);
        return rel >= slot - PIN_HIT && rel <= slot + PIN_HIT + 10;
      }
      /* 展开行：钉子画在气泡左缘，命中区跟气泡对齐（一次 rect，只发生在 click） */
      let bubble = null;
      try { bubble = row.querySelector('[class*="_bubble"]'); } catch (err) { bubble = null; }
      if (bubble === null) return x - box.left <= 26;
      const bb = bubble.getBoundingClientRect();
      return x >= bb.left - 2 && x <= bb.left + 26 && y >= bb.top && y <= bb.bottom;
    }

    function pinRowOfEvent(ev) {
      const target = ev.target;
      if (target === null || target.nodeType !== 1 || typeof target.closest !== 'function') return null;
      let row = null;
      try { row = target.closest('[' + ATTR.pinable + '="1"]'); } catch (err) { row = null; }
      return row;
    }

    function pinOnClick(ev) {
      if (S.cfg.pin !== true) return;
      if (ev.button !== undefined && ev.button !== 0) return;
      const row = pinRowOfEvent(ev);
      if (row === null) return;
      if (!pinHit(row, ev.clientX, ev.clientY)) return;
      const id = row.getAttribute(ITEM_ID_ATTR()) || '';
      if (id === '') return;
      try {
        ev.preventDefault();
        ev.stopPropagation();
      } catch (err) { /* 老浏览器没有这两个方法 */ }
      togglePin(id);
    }

    function pinBind() {
      const flow = S.flow;
      if (flow === null || flow === pinBoundFlow) return;
      pinUnbind();
      pinBoundFlow = flow;
      pinClickFn = function (ev) { pinOnClick(ev); };
      flow.addEventListener('click', pinClickFn, true);
    }

    function pinUnbind() {
      if (pinBoundFlow !== null && pinClickFn !== null) {
        try { pinBoundFlow.removeEventListener('click', pinClickFn, true); } catch (err) { /* 已移除 */ }
      }
      pinBoundFlow = null;
      pinClickFn = null;
    }

    /* 渲染/空闲时只要保证监听还挂在新 flow 上；不测量、不建节点 */
    function schedulePinSync() {
      pinBind();
    }

    function pinStart() {
      pinBind();
    }

    function pinStop() {
      pinUnbind();
    }
