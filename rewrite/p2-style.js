
    /* ================================================================== *
     * 4. 样式：一个 <style>，全部由属性驱动；没有一行样式靠 JS 逐行写
     * ================================================================== */
    const PIN_ON = 'url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%2024%2024%27%20width%3D%2724%27%20height%3D%2724%27%3E%3Cpath%20fill%3D%27%234D6BFE%27%20d%3D%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27%2F%3E%3C%2Fsvg%3E")';
    const PIN_LAYOUT = 'background-position:100px 50%,2px 50%!important;background-size:14px 14px,12px 12px!important;background-repeat:no-repeat!important;';
const PIN_OFF = 'url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%2024%2024%27%20width%3D%2724%27%20height%3D%2724%27%3E%3Cpath%20fill%3D%27%239AA0A6%27%20d%3D%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27%2F%3E%3C%2Fsvg%3E")';
const PIN_HOVER = 'url("data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox%3D%270%200%2024%2024%27%20width%3D%2724%27%20height%3D%2724%27%3E%3Cpath%20fill%3D%27%23E5484D%27%20d%3D%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27%2F%3E%3C%2Fsvg%3E")';
    const CHEVRON = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2712%27%20height=%2712%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23909090%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpolyline%20points=%279%206%2015%2012%209%2018%27/%3E%3C/svg%3E")';

    /* 图钉几何：折叠行 22×22 画在 left=100px（无时间戳 12px）；展开钉住行 16×16 画在气泡左缘。
       ::after 的 left 是摘要文字的左内缩，图钉右缘与它的间隙被约束在 3..14px。 */
    const CSS = [
      '#' + STYLE_ID + '-live{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;',
      'overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}',

      /* 折叠：过程节点整块隐藏 */
      '[data-ac-hidden="1"]{display:none!important}',

      /* 折叠行本体：一行、灰底、可点 */
      '[data-ac-user="1"]{position:relative}',
      '[data-ac-line="1"]{display:block!important;box-sizing:border-box!important;position:relative!important;',
      'overflow:hidden!important;white-space:nowrap!important;min-height:36px!important;',
      'margin:2px 2px 6px!important;padding:9px 34px 9px 20px!important;',
      'border:0!important;border-left:3px solid transparent!important;border-radius:10px!important;',
      'background-color:var(--dsw-alias-bg-elevated,#f4f4f5)!important;' + 'background-image:' + CHEVRON + '!important;',
      'background-repeat:no-repeat!important;background-position:2px 50%!important;background-size:12px 12px!important;',
      'box-shadow:none!important;outline:none!important;cursor:pointer!important;',
      'color:var(--dsw-alias-label-secondary,#6b6b6b)!important;font:inherit!important;text-align:left!important;',
      'transition:background-color .12s ease,border-color .12s ease!important}',

      /* 折叠行里的真实内容全部藏起来（保留在无障碍树里不现实，故整体 aria-hidden 由行标签接管） */
      '[data-ac-line="1"]>*{display:none!important}',
      '[data-ac-line="1"]{height:36px!important;max-height:36px!important;min-height:36px!important}',

      /* 时间胶囊 */
      '[data-ac-line="1"]::before{content:attr(data-ac-time);position:absolute;left:20px;top:50%;',
      'transform:translateY(-50%);font:11px/1 ui-monospace,SFMono-Regular,Consolas,monospace;',
      'color:var(--dsw-alias-label-tertiary,#9a9a9a);letter-spacing:-.2px;pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::before{content:none}',

      /* 提问摘要：单行省略号 */
      '[data-ac-line="1"]::after{content:attr(data-ac-text);position:absolute;left:130px;right:34px;top:50%;',
      'transform:translateY(-50%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      'font-weight:500;color:var(--dsw-alias-label-primary,#2f2f2f);pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::after{left:42px}',

      /* 展开行：不着色，保持原生外观 */
      '[data-ac-line="0"]{background:none!important}',

      /* 图钉（折叠行）：可钉 = 22px 钉在 100/12px；已钉 = 实心 */
      '[data-ac-line="1"][data-ac-pinable="1"]{background-image:' + PIN_OFF + ',' + CHEVRON + '!important;' + PIN_LAYOUT + '}',
      'background-position:100px 50%!important;background-size:22px 22px!important}',
      
      '[data-ac-line="1"][data-ac-pinable="1"]:hover{background-image:' + PIN_HOVER + ',' + CHEVRON + '!important;' + PIN_LAYOUT
      + 'background-color:color-mix(in srgb,#E5484D 10%,var(--dsw-alias-bg-elevated,#f4f4f5))!important;'
      + 'border-left-color:#E5484D!important}',
      '[data-ac-line="1"][data-ac-pinable="1"]:not([data-ac-time]){background-position:20px 50%,2px 50%!important}',
      '[data-ac-line="1"][data-ac-pinned="1"]{background-image:' + PIN_ON + ',' + CHEVRON + '!important;' + PIN_LAYOUT,
      'border-left-color:var(--dsw-alias-brand-primary,#2f6bff)!important;',
      'background-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#2f6bff) 8%,var(--dsw-alias-bg-elevated,#f4f4f5))!important}',

      /* 图钉（钉住且展开）：画进气泡左缘，气泡让出 20px */
      '[data-ac-pinned="1"]:not([data-ac-line="1"]) [class*="_bubble"]{background-image:' + PIN_ON + '!important;',
      'background-repeat:no-repeat!important;background-position:2px 50%!important;background-size:16px 16px!important;',
      'padding-left:20px!important}',
      '[data-ac-pinned="1"][data-ac-line="1"]{cursor:pointer}',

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
