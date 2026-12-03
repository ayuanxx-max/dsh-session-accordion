
    /* ================================================================== *
     * 4. 样式：一个 <style>，全部由属性驱动；没有一行样式靠 JS 逐行写
     * ================================================================== */
    /* 折叠行视觉参照 3.1.2：时间胶囊 86px 固定宽 -> 图钉固定槽位 -> 摘要自 124px 起 */
    const CHEVRON = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2712%27%20height=%2712%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23909090%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpolyline%20points=%279%206%2015%2012%209%2018%27/%3E%3C/svg%3E")';

    /* 图钉：和 3.1.2 一样画成背景图，位置固定，不做任何逐行测量 */
    const PIN_GREY = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20fill=%27%239aa0a6%27%20d=%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27/%3E%3C/svg%3E")';
    const PIN_RED = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20fill=%27%23e5484d%27%20d=%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27/%3E%3C/svg%3E")';
    const PIN_BLUE = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cpath%20fill=%27%232f6bff%27%20d=%27M16%209V4h1c.55%200%201-.45%201-1s-.45-1-1-1H7c-.55%200-1%20.45-1%201s.45%201%201%201h1v5c0%201.66-1.34%203-3%203v2h5.97v7l1%201%201-1v-7H19v-2c-1.66%200-3-1.34-3-3z%27/%3E%3C/svg%3E")';

    /* 钉住态：实心图钉转红并斜置 45°；取消钉住回到上面那张灰色直立图钉。
       斜置做成 SVG 内部的 rotate，而不是 CSS transform：背景图不参与 layout，
       虚拟列表回收行时也不会有任何重排。 */
    const PIN_TILT_RED = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2714%27%20height=%2714%27%20viewBox=%270%200%2024%2024%27%3E%3Cg%20transform=%27rotate(-45%2012%2012)%27%3E%3Cpath%20fill=%27%23e5484d%27%20d=%27M16%2012V4h1V2H7v2h1v8l-2%202v2h5.2v6h1.6v-6H18v-2l-2-2z%27/%3E%3C/g%3E%3C/svg%3E")';

    const CSS = [
      '#' + STYLE_ID + '-live{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;',
      'overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}',

      '[data-ac-hidden="1"]{display:none!important}',

      '[data-ac-user="1"]{position:relative}',
      '[data-ac-line="1"]{display:block!important;box-sizing:border-box!important;position:relative!important;',
      'overflow:hidden!important;white-space:nowrap!important;height:32px!important;max-height:32px!important;',
      'margin:2px 2px 6px!important;padding:0 34px 0 0!important;border-left:3px solid transparent!important;',
      'border-radius:10px!important;background-color:rgba(127,127,127,.10)!important;',
      'background-image:' + PIN_GREY + ',' + CHEVRON + '!important;',
      'background-repeat:no-repeat,no-repeat!important;',
      'background-position:132px 50%,calc(100% - 21px) 50%!important;',
      'background-size:14px 14px,12px 12px!important;',
      'box-shadow:none!important;outline:none!important;cursor:pointer!important;',
      'color:var(--dsw-alias-label-secondary,#6b6b6b)!important;font:inherit!important;text-align:left!important;',
      'transition:background-color .12s ease,box-shadow .12s ease!important}',
      '[data-ac-line="1"]>*{display:none!important}',

      '[data-ac-line="1"]::before{content:attr(data-ac-time);position:absolute;left:8px;top:50%;',
      'transform:translateY(-50%);width:120px;text-align:center;font:11px/18px ui-monospace,SFMono-Regular,Consolas,monospace;',
      'border-radius:999px;letter-spacing:.02em;font-variant-numeric:tabular-nums;',
      'color:var(--dsw-alias-label-tertiary,#9aa0a6);background:rgba(127,127,127,.16);pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::before{content:none}',

      '[data-ac-line="1"]::after{content:attr(data-ac-text);position:absolute;left:156px;right:34px;top:50%;',
      'transform:translateY(-50%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
      'font-weight:500;color:var(--dsw-alias-label-primary,#2f2f2f);pointer-events:none}',
      '[data-ac-line="1"]:not([data-ac-time])::after{left:36px}',
      '[data-ac-line="1"]:not([data-ac-time]){background-position:12px 50%,calc(100% - 21px) 50%!important}',

      '[data-ac-line="0"]{background:none!important}',

      '[data-ac-line="1"]:hover{background-color:rgba(127,127,127,.16)!important;',
      'background-image:' + PIN_RED + ',' + CHEVRON + '!important}',
      /* 钉住行：红 + 斜；这条排在 :hover 规则之后，钉住时悬停也保持斜置红图钉 */
      '[data-ac-line="1"][data-ac-pinned="1"]{background-image:' + PIN_TILT_RED + ',' + CHEVRON + '!important}',

      /* 钉住行竖线 = inset 阴影 0.67px（原 2px 的三分之一）+ 内边距 5px 让出空隙。
         边框做不到 1/3：Chromium 会把小于 1px 的 border 取整到 1px（DPR 1 实测 computed 1px）；
         inset 阴影不占布局、按亚像素绘制，能真的画出 0.67px，且只落在内边距里、不压字。
         颜色金黄 #a87b00：按 WCAG 相对亮度算，对白底 3.8:1、对 #1a1a1a 4.6:1，过非文本 3:1 门槛；
         纯亮黄 #ffc400 对白底只有 1.6:1，浅色主题几乎看不见，所以不取。 */
      /* 跨平台：选择器重复三次把特异性抬到 (0,3,0)，压过此前同属性、特异性更低的宿主
         !important 规则（Linux 版 DSH 主题出现过这种覆盖：内边距不生效、阴影不显示）。
         注意上限：宿主规则若到 (0,4,0) 及以上，或写成内联 !important，仍然会覆盖本规则，
         harness 的 railBeatsHostTheme 会把这条上限实测出来。
         padding-left 与 padding-inline-start 同值并列声明，兼容只认逻辑属性的引擎；两者在
         horizontal-tb + LTR 下映射到同一边，不叠加。竖线仍是 inset 阴影，宿主自带左边框
         不改色（保持「1px 宿主边框 + 0.67px 发丝线」的既有契约）。 */
      '[data-ac-pinned="1"][data-ac-pinned="1"][data-ac-pinned="1"]{box-shadow:inset 0.67px 0 0 0 #a87b00!important;',
      'padding-left:5px!important;padding-inline-start:5px!important;',
      'box-sizing:border-box!important}',
      '[data-ac-pinable="1"]:not([data-ac-line="1"]) [class*="_bubble"]{background-image:' + PIN_GREY + '!important;',
      'background-repeat:no-repeat!important;background-position:left 4px center!important;',
      'background-size:14px 14px!important;padding-left:24px!important}',
      '[data-ac-pinable="1"]:not([data-ac-line="1"]):hover [class*="_bubble"]{background-image:' + PIN_RED + '!important}',
      '[data-ac-pinned="1"][data-ac-pinable="1"]:not([data-ac-line="1"]) [class*="_bubble"]{background-image:' + PIN_TILT_RED + '!important}',
      /* 钉住轮恒为展开态（p4-render.js 的 expanded 判定），图钉实际画在气泡上；
         上面那条 pinable:hover 特异性更高（0,4,0 + 气泡类），所以钉住时必须再补一条特异性更高（0,5,0 + 气泡类）的悬停规则，
         否则「点完图钉、指针还在气泡上」显示的是未钉住的直立红钉。 */
      '[data-ac-pinned="1"][data-ac-pinable="1"]:not([data-ac-line="1"]):hover [class*="_bubble"]{background-image:' + PIN_TILT_RED + '!important}',
      '[data-ac-pinned="1"][data-ac-line="1"]{background-color:rgba(111,140,255,.12)!important;cursor:pointer}',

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
      'background:rgba(47,107,255,.10);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#2f6bff) 10%,transparent)}',

      /* 🔍 入口：钉在输入卡片底行「权限选择 / 模型选择」那一行，位于模型选择左侧，
         与模型选择按钮隔开 2ch。位置完全由 CSS 锚定（anchor-name / position-anchor /
         anchor()）声明，不测量、不写行内坐标、不加定时器；不支持锚定定位的引擎退回
         固定常量，同样不做实时调整。 */
      '#dsh-ac-find{position:fixed;z-index:2147482000;display:flex;align-items:center;justify-content:center;',
      'border:0;border-radius:999px;cursor:pointer;padding:0;margin:0;',
      'width:var(--ac-find-size,32px);height:var(--ac-find-size,32px);',
      'right:56px;bottom:12px;left:auto;top:auto;',
      'background:#f4f4f5;background:color-mix(in srgb,var(--dsw-alias-bg-elevated,#f4f4f5) 92%,transparent);',
      'color:var(--dsw-alias-label-secondary,#666);box-shadow:0 2px 10px rgba(0,0,0,.12);',
      'opacity:.55;transition:opacity .12s ease}',
      '#dsh-ac-find:hover,#dsh-ac-find[aria-pressed="true"]{opacity:1}',
      '#dsh-ac-find::before{content:"\\1F50D";font-size:calc(var(--ac-find-size,32px) * .5);line-height:1}',

      /* 搜索框：与入口同一行，整个落在入口左侧 */
      '#dsh-ac-search{position:fixed;z-index:2147482001;display:none;align-items:center;gap:6px;',
      'right:100px;bottom:12px;left:auto;top:auto;height:var(--ac-find-size,32px);',
      'box-sizing:border-box;',
      'padding:0 8px;border-radius:999px;background:var(--dsw-alias-bg-elevated,#fff);',
      'box-shadow:0 2px 14px rgba(0,0,0,.16);border:1px solid rgba(0,0,0,.14);border:1px solid color-mix(in srgb,currentColor 14%,transparent)}',
      '#dsh-ac-search .dsh-ac-q{border:0;outline:none;background:transparent;color:inherit;',
      'font:13px/1 system-ui,sans-serif;width:170px;padding:4px 2px}',
      '#dsh-ac-search .dsh-ac-count{font:11px/1 ui-monospace,Consolas,monospace;opacity:.65;min-width:34px;text-align:right}',
      '#dsh-ac-search .dsh-ac-close{border:0;background:transparent;color:inherit;cursor:pointer;',
      'opacity:.6;font-size:15px;line-height:1;padding:2px 4px}',
      '#dsh-ac-search .dsh-ac-close:hover{opacity:1}',
      /* 锚定定位：以模型选择按钮（内含 [data-model-id] 的菜单触发器）为锚点，
         入口右缘距锚点左缘 2ch、与锚点垂直居中；搜索框再往左 40px。窗口缩放、
         卡片长高、模型名变长都由浏览器重排，不回到 JS。整组规则用 body:has()
         门控：底行没有模型选择时不套用，保留上面的固定常量，避免 anchor() 解析
         不到锚点而落到 auto。 */
      '@supports (anchor-name:--ac-anchor-probe){',
      '[data-composer-card] button[aria-haspopup="menu"]:has([data-model-id]){anchor-name:--dsh-ac-model}',
      'body:has([data-composer-card] button[aria-haspopup="menu"] [data-model-id]) #dsh-ac-find{position-anchor:--dsh-ac-model;right:calc(anchor(left) + 2ch);top:calc(anchor(center) - 16px);bottom:auto}',
      'body:has([data-composer-card] button[aria-haspopup="menu"] [data-model-id]) #dsh-ac-search{position-anchor:--dsh-ac-model;right:calc(anchor(left) + 2ch + 40px);top:calc(anchor(center) - 16px);bottom:auto}',
      '}',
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
