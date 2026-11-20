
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
