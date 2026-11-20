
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
