/**
 * Custom JavaScript - Sterling Zeng's Blog
 * Enhances the blog with additional interactivity
 */

(function() {
  'use strict';

  // 页脚数字由主题 runtime 每秒直接写文本,不需要 odometer 的数字滚动动画。
  // 在 DOMContentLoaded 之前关掉自动初始化,避免一次 ~300ms 长任务。
  if (window.Odometer && window.Odometer.options) {
    window.Odometer.options.auto = false;
  }

  // HTML 转义(供相关阅读与项目卡片共用)
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // swup 换页会重新执行整个脚本,实例内的闭包标记会被重置;
  // 用 window 标记保证文档级/全局监听在整个会话中只注册一次
  function onceGlobal(key, fn) {
    const flag = '__cj_once_' + key;
    if (window[flag]) return;
    window[flag] = true;
    fn();
  }

  // 隐私模式/被策略禁用时 localStorage 会直接抛错,不能让它打断初始化。
  // 写入失败时保留一份会话内存副本,主题/阅读设置换页后也不会悄悄重置。
  const memoryStorage = window.__cjStorageFallback = window.__cjStorageFallback || Object.create(null);
  const hasMemoryValue = key => Object.prototype.hasOwnProperty.call(memoryStorage, key);

  function storageGet(key, fallback = null) {
    if (hasMemoryValue(key)) {
      const value = memoryStorage[key];
      return value === null ? fallback : value;
    }
    try {
      const value = localStorage.getItem(key);
      if (value != null) return value;
    } catch (e) {}
    return fallback;
  }

  function storageSet(key, value) {
    const text = String(value);
    try {
      localStorage.setItem(key, text);
      delete memoryStorage[key];
      return true;
    } catch (e) {
      memoryStorage[key] = text;
      return false;
    }
  }

  function storageRemove(key) {
    // null 是删除墓碑:removeItem 失败时也不能让旧值在下一次读取复活。
    memoryStorage[key] = null;
    try {
      localStorage.removeItem(key);
      delete memoryStorage[key];
    } catch (e) {}
  }

  // 底部卡片/设置卡的焦点陷阱;打开时把 #swup 设为 inert
  function trapModalFocus(container, onEscape) {
    const selector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const handler = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onEscape();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...container.querySelectorAll(selector)].filter(el => el.getClientRects().length > 0);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    container.addEventListener('keydown', handler);
    return () => container.removeEventListener('keydown', handler);
  }

  function setPageInert(on) {
    const swup = document.getElementById('swup');
    if (swup) swup.inert = on;
    // 阅读设置/边注卡挂在 body 上,#swup 外还有 skip link、宠物和工具入口;
    // 这些也必须退出可访问树,否则模态打开后仍能 Tab 到背景。
    document.querySelectorAll(
      '.skip-link, #route-announcer, .right-side-tools-container, .mouse-follower, ' +
      '#pet-toggle, #waifu, #music-toggle, #music-collapse, #aplayer, #focus-exit, #read-toggle, #mobile-cite, .reading-resume'
    ).forEach(el => { el.inert = on; });
  }

  function setSearchBackgroundInert(overlay, on) {
    if (!overlay) return;
    const parent = overlay.parentElement;
    if (!parent) return;
    // 搜索层是 #swup 的直接子节点,不能把 #swup 整个 inert;
    // 让搜索层以外的兄弟节点(页头/正文/页脚)退出可访问树。
    [...parent.children].forEach(el => {
      if (el !== overlay) el.inert = on;
    });
    // 右侧工具条、宠物等挂在 body 上,也要一起移出可访问树。
    [...document.body.children].forEach(el => {
      if (el !== parent && !el.contains(overlay)) el.inert = on;
    });
  }

  function initSearchOverlayInert() {
    const overlay = document.querySelector('.search-pop-overlay');
    if (!overlay || overlay.__cjInertBound) return;
    overlay.__cjInertBound = true;
    // Swup 换页会替换 overlay,必须按当前节点重新绑定,不能只绑第一次。
    new MutationObserver(() => {
      setSearchBackgroundInert(overlay, overlay.classList.contains('active'));
    }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  }

  // ============================
  // Smooth scroll for anchor links
  // ============================
  function initSmoothScroll() {
    // 事件委托 + 捕获阶段:兼容主题动态生成的目录链接,也先于主题自身处理
    document.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const anchor = e.target.closest('a[href^="#"]');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href === '#') return;
      // 中文标题的 id 在 HTML 里是原文,href 却是 percent-encoded,先解码再查
      let id = href.slice(1);
      try { id = decodeURIComponent(id); } catch (_) {}
      const target = document.getElementById(id) || document.getElementById(href.slice(1));
      if (!target) return;
      e.preventDefault();
      if (anchor.classList.contains('skip-link')) {
        // 跳到正文时把焦点也移过去,否则键盘用户仍停在 skip link 上
        target.focus({ preventScroll: true });
      } else if (window.location.hash !== href) {
        // 章节目录/标题锚点应该产生历史记录:Back 回到上一个章节,
        // 而不是直接离开文章(Swup 的滚动插件只会 replaceState)。
        try { history.pushState(null, '', href); } catch (_) {}
      }
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }, true);
  }

  // ============================
  // Keyboard shortcuts
  // ============================
  function openShortcutHelp() {
    let dialog = document.getElementById('shortcut-help');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'shortcut-help';
      dialog.className = 'shortcut-help';
      dialog.setAttribute('aria-labelledby', 'shortcut-help-title');
      dialog.innerHTML =
        '<div class="shortcut-help-inner">' +
        '<div class="shortcut-help-head"><h2 id="shortcut-help-title">键盘快捷键</h2>' +
        '<button type="button" class="shortcut-help-close" aria-label="关闭快捷键帮助">×</button></div>' +
        '<dl class="shortcut-help-list">' +
        '<div><dt><kbd>?</kbd></dt><dd>打开快捷键帮助</dd></div>' +
        '<div><dt><kbd>/</kbd> 或 <kbd>⌘ K</kbd></dt><dd>站内搜索</dd></div>' +
        '<div><dt><kbd>t</kbd></dt><dd>切换明暗主题</dd></div>' +
        '<div><dt><kbd>[</kbd> <kbd>]</kbd></dt><dd>更早 / 更新一篇</dd></div>' +
        '<div><dt><kbd>g</kbd> <kbd>h</kbd></dt><dd>回到首页</dd></div>' +
        '<div><dt><kbd>g</kbd> <kbd>a</kbd></dt><dd>打开归档</dd></div>' +
        '<div><dt><kbd>Esc</kbd></dt><dd>关闭弹层 / 退出全屏</dd></div>' +
        '</dl>' +
        '<p class="shortcut-help-hint">输入框聚焦时快捷键不会触发。</p>' +
        '</div>';
      dialog.querySelector('.shortcut-help-close').addEventListener('click', () => dialog.close());
      dialog.addEventListener('click', e => {
        if (e.target === dialog) dialog.close();
      });
      document.body.appendChild(dialog);
    }
    if (!dialog.open) dialog.showModal();
  }

  function closeShortcutHelp() {
    const dialog = document.getElementById('shortcut-help');
    if (dialog && dialog.open) dialog.close();
  }
  window.__cjCloseShortcutHelp = closeShortcutHelp;

  function navigateTo(url) {
    if (window.swup && typeof window.swup.navigate === 'function') {
      try {
        const result = window.swup.navigate(url);
        if (result && typeof result.catch === 'function') {
          result.catch(() => { window.location.href = url; });
        }
        return;
      } catch (e) {}
    }
    window.location.href = url;
  }

  function initKeyboardShortcuts() {
    let gPending = 0;

    document.addEventListener('keydown', (e) => {
      const isCmdK = (e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K');
      const isSlash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) ||
        (document.activeElement && document.activeElement.isContentEditable);
      const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
      const overlayOpen = !!document.querySelector(
        '.search-pop-overlay.active, .image-viewer-container.active, .cite-menu, ' +
        '.mn-sheet.is-open, .read-sheet.is-open, dialog[open], body.code-fullscreen-open'
      );

      if (isCmdK || isSlash) {
        if (!typing && !overlayOpen) {
          e.preventDefault();
          const searchBtn = document.querySelector('.desktop .search-popup-trigger') ||
            document.querySelector('.search-popup-trigger');
          if (searchBtn) searchBtn.click();
        }
        return;
      }

      if (!typing && !hasModifier) {
        // g 开头的二连跳转:g h 首页,g a 归档
        if (gPending && Date.now() - gPending < 1200) {
          const key = e.key.toLowerCase();
          if (key === 'h' || key === 'a') {
            gPending = 0;
            e.preventDefault();
            navigateTo(key === 'h' ? '/' : '/archives/');
            return;
          }
        }
        gPending = 0;

        if (e.key === 'g' || e.key === 'G') {
          if (!overlayOpen) {
            gPending = Date.now();
            return;
          }
        }

        if (e.key === '?' && !overlayOpen) {
          e.preventDefault();
          openShortcutHelp();
          return;
        }

        if ((e.key === 't' || e.key === 'T') && !overlayOpen) {
          e.preventDefault();
          const toggle = document.querySelector('.tool-dark-light-toggle');
          if (toggle) toggle.click();
          else toggleDarkManually(!document.documentElement.classList.contains('dark'));
          return;
        }

        if (e.key === '[' || e.key === ']') {
          const link = document.querySelector(
            e.key === '[' ? 'a.cj-post-nav-item.is-prev' : 'a.cj-post-nav-item.is-next'
          );
          if (link && !overlayOpen) {
            e.preventDefault();
            link.click();
          }
          return;
        }
      }

      // Escape: 退出管中窥豹
      if (e.key === 'Escape' && document.body.classList.contains('flashlight-mode')) {
        toggleFlashlight();
      }
    });
  }

  // ============================
  // Margin notes — 宽屏在左页边,窄屏点开成底部卡片
  // ============================
  function initMarginNotes() {
    let sheet = null;
    let lastRef = null;

    const ensureSheet = () => {
      if (sheet && document.body.contains(sheet)) return sheet;
      sheet = document.createElement('div');
      sheet.id = 'mn-sheet';
      sheet.className = 'mn-sheet';
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-label', '边注');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-hidden', 'true');
      sheet.innerHTML = '<div class="mn-sheet-body"></div>' +
        '<button type="button" class="mn-sheet-close" aria-label="关闭边注">×</button>';
      sheet.querySelector('.mn-sheet-close').addEventListener('click', () => closeSheet(true));
      document.body.appendChild(sheet);
      return sheet;
    };

    const closeSheet = restoreFocus => {
      if (!sheet || !sheet.classList.contains('is-open')) return;
      sheet.classList.remove('is-open');
      sheet.setAttribute('aria-hidden', 'true');
      if (sheet.__cjReleaseTrap) { sheet.__cjReleaseTrap(); sheet.__cjReleaseTrap = null; }
      setPageInert(false);
      const ref = lastRef;
      lastRef = null;
      if (restoreFocus && ref) {
        try { ref.focus({ preventScroll: true }); } catch (e) {}
      }
    };
    // Swup 换页时收起,避免卡片悬在新页面上
    window.__cjCloseMarginSheet = () => closeSheet(false);

    const openSheet = (ref, note) => {
      const el = ensureSheet();
      el.querySelector('.mn-sheet-body').innerHTML = note.innerHTML;
      lastRef = ref;
      setPageInert(true);
      el.classList.add('is-open');
      el.setAttribute('aria-hidden', 'false');
      if (el.__cjReleaseTrap) el.__cjReleaseTrap();
      el.__cjReleaseTrap = trapModalFocus(el, () => closeSheet(true));
      try { el.querySelector('.mn-sheet-close').focus({ preventScroll: true }); } catch (e) {}
    };

    document.addEventListener('click', e => {
      const ref = e.target.closest('.mn-ref > button');
      if (ref) {
        const note = document.getElementById(ref.getAttribute('aria-controls') || '');
        if (note) openSheet(ref, note);
        return;
      }
      if (sheet && sheet.classList.contains('is-open') && !e.target.closest('.mn-sheet')) {
        closeSheet(true);
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeSheet(true);
    });
  }

  // ============================
  // Link previews — 桌面端悬停文章内链时显示标题/摘要/封面
  // ============================
  function initLinkPreviews() {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return;
    if (window.innerWidth < 1024) return;

    let data = null;
    let requested = false;
    let bypassCache = false;
    let card = null;
    let current = null;
    let timer = 0;
    let anchorY = 0;
    let anchorX = 0;

    const load = () => {
      if (requested) return Promise.resolve(data);
      requested = true;
      return fetch('/link-preview.json', { cache: bypassCache ? 'no-cache' : 'force-cache' })
        .then(res => {
          if (!res.ok) throw new Error('Link preview request failed: ' + res.status);
          return res.json();
        })
        .then(json => {
          bypassCache = false;
          data = json || {};
          return data;
        })
        .catch(() => {
          requested = false;
          bypassCache = true;
          data = {};
          return data;
        });
    };

    const ensureCard = () => {
      if (card && document.body.contains(card)) return card;
      card = document.createElement('div');
      card.className = 'link-preview-card';
      card.setAttribute('role', 'tooltip');
      card.setAttribute('aria-hidden', 'true');
      document.body.appendChild(card);
      return card;
    };

    const hide = () => {
      clearTimeout(timer);
      timer = 0;
      current = null;
      if (card) {
        card.classList.remove('show');
        card.setAttribute('aria-hidden', 'true');
      }
    };
    // Swup 换页时收起
    window.__cjHideLinkPreview = hide;

    const show = (link, info) => {
      const el = ensureCard();
      el.innerHTML =
        `<img class="lp-cover" src="${esc(info.cover)}" alt="" loading="lazy" decoding="async" width="640" height="236">` +
        `<div class="lp-body"><div class="lp-title"></div><div class="lp-desc"></div><div class="lp-meta"></div></div>`;
      el.querySelector('.lp-title').textContent = info.title;
      const desc = el.querySelector('.lp-desc');
      if (info.description) desc.textContent = info.description;
      else desc.remove();
      const meta = el.querySelector('.lp-meta');
      if (info.meta) meta.textContent = info.meta;
      else meta.remove();

      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const rect = link.getBoundingClientRect();
      let left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - width - 12));
      let top = rect.top - height - 10;
      if (top < 12) top = rect.bottom + 10;
      if (top + height > window.innerHeight - 12) top = Math.max(12, window.innerHeight - height - 12);
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';
      anchorY = window.scrollY;
      anchorX = window.scrollX;
      el.classList.add('show');
      el.setAttribute('aria-hidden', 'false');
    };

    const linkFrom = event => event.target.closest &&
      event.target.closest('.article-content a[href^="/"]');

    const schedule = link => {
      const href = link.getAttribute('href') || '';
      if (!href.startsWith('/') || href.startsWith('//')) return;
      if (link.querySelector('img') || link.classList.contains('headerlink')) return;
      clearTimeout(timer);
      anchorY = window.scrollY;
      anchorX = window.scrollX;
      timer = setTimeout(() => {
        timer = 0;
        const path = href.split('#')[0].split('?')[0];
        load().then(map => {
          const info = map && map[path];
          if (!info || !link.isConnected) return;
          current = link;
          show(link, info);
        });
      }, 300);
    };

    document.addEventListener('mouseover', e => {
      if (e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents) return;
      const link = linkFrom(e);
      if (!link || link === current) return;
      if (link.contains(e.relatedTarget)) return;
      schedule(link);
    });

    document.addEventListener('mouseout', e => {
      const link = linkFrom(e);
      if (!link) return;
      if (link.contains(e.relatedTarget)) return;
      clearTimeout(timer);
      timer = 0;
      if (current === link) hide();
    });

    // 键盘聚焦也显示预览,Tab 浏览时不用先离开文章
    document.addEventListener('focusin', e => {
      const link = linkFrom(e);
      if (link) schedule(link);
    });

    document.addEventListener('focusout', e => {
      const link = linkFrom(e);
      if (link && current === link) hide();
    });

    window.addEventListener('scroll', () => {
      if (!current && !timer) return;
      if (Math.abs(window.scrollY - anchorY) < 4 && Math.abs(window.scrollX - anchorX) < 4) return;
      hide();
    }, { passive: true });
    document.addEventListener('click', hide, true);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') hide();
    });
  }

  // ============================
  // Math — 块级公式右上角复制 LaTeX
  // ============================
  function initMathCopy() {
    document.addEventListener('click', e => {
      const btn = e.target.closest('.math-copy-btn');
      if (!btn) return;
      e.preventDefault();
      const block = btn.closest('.katex-block');
      const annotation = block && block.querySelector('annotation[encoding="application/x-tex"]');
      const tex = annotation && annotation.textContent.trim();
      if (!tex) return;
      const done = () => {
        showToast('LaTeX 已复制');
        announceAction('公式 LaTeX 已复制');
        btn.textContent = '✓';
        setTimeout(() => { btn.textContent = 'TeX'; }, 1200);
      };
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(tex).then(done).catch(() => fallbackCopy(tex, done));
      } else {
        fallbackCopy(tex, done);
      }
    });
  }

  // ============================
  // Footnotes — 悬停/聚焦引用时预览脚注正文
  // ============================
  function initFootnotePreview() {
    let card = null;
    let current = null;
    let timer = 0;
    let anchorY = 0;
    let anchorX = 0;

    const ensureCard = () => {
      if (card && document.body.contains(card)) return card;
      card = document.createElement('div');
      card.className = 'footnote-preview-card';
      card.setAttribute('role', 'tooltip');
      card.setAttribute('aria-hidden', 'true');
      document.body.appendChild(card);
      return card;
    };

    const hide = () => {
      clearTimeout(timer);
      timer = 0;
      current = null;
      if (card) {
        card.classList.remove('show');
        card.setAttribute('aria-hidden', 'true');
      }
    };
    window.__cjHideFootnotePreview = hide;

    const show = (ref, note) => {
      const el = ensureCard();
      el.innerHTML = '<div class="fp-label">脚注</div><div class="fp-body"></div>';
      const clone = note.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('.footnote-backref, a[href^="#fnref"]').forEach(a => a.remove());
      el.querySelector('.fp-body').appendChild(clone);

      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const rect = ref.getBoundingClientRect();
      let left = Math.min(Math.max(12, rect.left - 24), Math.max(12, window.innerWidth - width - 12));
      let top = rect.top - height - 10;
      if (top < 12) top = rect.bottom + 12;
      if (top + height > window.innerHeight - 12) top = Math.max(12, window.innerHeight - height - 12);
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';
      anchorY = window.scrollY;
      anchorX = window.scrollX;
      el.classList.add('show');
      el.setAttribute('aria-hidden', 'false');
    };

    const refFrom = event => event.target.closest &&
      event.target.closest('.footnote-ref a[href^="#fn-"]');

    const schedule = ref => {
      clearTimeout(timer);
      anchorY = window.scrollY;
      anchorX = window.scrollX;
      timer = setTimeout(() => {
        timer = 0;
        let id = (ref.getAttribute('href') || '').slice(1);
        try { id = decodeURIComponent(id); } catch (e) {}
        const note = document.getElementById(id);
        if (!note) return;
        current = ref;
        show(ref, note);
      }, 260);
    };

    document.addEventListener('mouseover', e => {
      const ref = refFrom(e);
      if (!ref || ref === current || ref.contains(e.relatedTarget)) return;
      schedule(ref);
    });

    document.addEventListener('mouseout', e => {
      const ref = refFrom(e);
      if (!ref || ref.contains(e.relatedTarget)) return;
      clearTimeout(timer);
      timer = 0;
      if (current === ref) hide();
    });

    document.addEventListener('focusin', e => {
      const ref = refFrom(e);
      if (ref) schedule(ref);
    });

    document.addEventListener('focusout', e => {
      const ref = refFrom(e);
      if (ref && current === ref) hide();
    });

    window.addEventListener('scroll', () => {
      if (!current && !timer) return;
      if (Math.abs(window.scrollY - anchorY) < 4 && Math.abs(window.scrollX - anchorX) < 4) return;
      hide();
    }, { passive: true });
    document.addEventListener('click', hide, true);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') hide();
    });
  }

  // ============================
  // Reading preferences — 字号与专注阅读
  // ============================
  const READ_SIZE_KEY = 'cj-read-size';
  const READ_FOCUS_KEY = 'cj-focus';
  // 存储被禁用时 localStorage 每次读写都会抛错;用 window 上的内存副本
  // 保证本次会话内字号/专注切换仍然生效(换页后脚本重跑也能读到)。
  const memPrefs = (window.__cjPrefs = window.__cjPrefs || {});

  function readSizePref() {
    const memoryValue = memPrefs[READ_SIZE_KEY];
    if (memoryValue === 's' || memoryValue === 'm' || memoryValue === 'l') return memoryValue;
    let value = null;
    try { value = localStorage.getItem(READ_SIZE_KEY); } catch (e) {}
    return value === 's' || value === 'l' ? value : 'm';
  }

  function focusPref() {
    if (Object.prototype.hasOwnProperty.call(memPrefs, READ_FOCUS_KEY)) {
      return memPrefs[READ_FOCUS_KEY] === 'on';
    }
    let value = null;
    try { value = localStorage.getItem(READ_FOCUS_KEY); } catch (e) {}
    return value === 'on';
  }

  function setReadPref(key, value) {
    memPrefs[key] = value;
    try { localStorage.setItem(key, value); } catch (e) {}
  }

  function ensureFocusExit(show) {
    let btn = document.getElementById('focus-exit');
    if (!show) {
      if (btn) btn.remove();
      return;
    }
    if (btn) return;
    btn = document.createElement('button');
    btn.id = 'focus-exit';
    btn.type = 'button';
    btn.className = 'focus-exit';
    btn.innerHTML = '退出专注 <kbd>Esc</kbd>';
    document.body.appendChild(btn);
  }

  function ensureMobileCite(show) {
    let btn = document.getElementById('mobile-cite');
    if (!show) {
      if (btn) btn.remove();
      return;
    }
    if (btn) return;
    const mobile = window.matchMedia && window.matchMedia('(max-width: 880px)').matches;
    btn = document.createElement('button');
    btn.id = 'mobile-cite';
    btn.type = 'button';
    btn.setAttribute('aria-label', '引用与分享本文');
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<i class="fa-solid fa-share-nodes" aria-hidden="true"></i>';
    if (mobile) {
      btn.className = 'cite-action-btn';
      const stats = document.querySelector('.post-page-stats');
      if (stats) { stats.appendChild(btn); return; }
    }
    btn.className = 'mobile-cite';
    document.body.appendChild(btn);
  }

  function ensureReadToggle(show) {
    let btn = document.getElementById('read-toggle');
    if (!show) {
      if (btn) btn.remove();
      return;
    }
    if (btn) return;
    const mobile = window.matchMedia && window.matchMedia('(max-width: 880px)').matches;
    btn = document.createElement('button');
    btn.id = 'read-toggle';
    btn.type = 'button';
    btn.setAttribute('aria-label', '阅读设置');
    btn.setAttribute('aria-expanded', 'false');
    if (mobile) {
      btn.className = 'read-action-btn';
      btn.textContent = 'Aa';
      btn.title = '阅读设置';
      const stats = document.querySelector('.post-page-stats');
      if (stats) { stats.appendChild(btn); return; }
    }
    btn.className = 'read-toggle';
    btn.textContent = 'Aa';
    document.body.appendChild(btn);
  }

  function ensureReadSheet() {
    let sheet = document.getElementById('read-sheet');
    if (sheet && document.body.contains(sheet)) return sheet;
    sheet = document.createElement('div');
    sheet.id = 'read-sheet';
    sheet.className = 'read-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', '阅读设置');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.innerHTML = '<div class="post-side-card-title">阅读设置</div>' +
      '<div class="read-sheet-body"></div>' +
      '<button type="button" class="read-sheet-close" aria-label="关闭阅读设置">×</button>';
    document.body.appendChild(sheet);
    return sheet;
  }

  function closeReadSheet(restoreFocus) {
    const sheet = document.getElementById('read-sheet');
    if (!sheet || !sheet.classList.contains('is-open')) return;
    sheet.classList.remove('is-open');
    sheet.setAttribute('aria-hidden', 'true');
    if (sheet.__cjReleaseTrap) { sheet.__cjReleaseTrap(); sheet.__cjReleaseTrap = null; }
    setPageInert(false);
    const toggle = document.getElementById('read-toggle');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      if (restoreFocus) {
        try { toggle.focus({ preventScroll: true }); } catch (e) {}
      }
    }
  }
  window.__cjCloseReadSheet = () => closeReadSheet(false);

  function openReadSheet() {
    const card = document.querySelector('.post-side-read-card');
    if (!card) return;
    const sheet = ensureReadSheet();
    const body = sheet.querySelector('.read-sheet-body');
    body.innerHTML = '';
    card.querySelectorAll('.read-size-row, .read-focus-btn').forEach(el => {
      body.appendChild(el.cloneNode(true));
    });
    setPageInert(true);
    sheet.classList.add('is-open');
    sheet.setAttribute('aria-hidden', 'false');
    if (sheet.__cjReleaseTrap) sheet.__cjReleaseTrap();
    sheet.__cjReleaseTrap = trapModalFocus(sheet, () => closeReadSheet(true));
    const toggle = document.getElementById('read-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
    try { sheet.querySelector('.read-sheet-close').focus({ preventScroll: true }); } catch (e) {}
  }

  function applyReadingPrefs(keepSheet = false) {
    const html = document.documentElement;
    const isPost = !!document.querySelector('.post-page-container .article-content');
    if (isPost) html.setAttribute('data-cj-post', '1');
    else html.removeAttribute('data-cj-post');

    const size = readSizePref();
    if (size === 'm') html.removeAttribute('data-read-size');
    else html.setAttribute('data-read-size', size);

    const focus = focusPref() && isPost;
    html.classList.toggle('cj-focus', focus);

    document.querySelectorAll('.read-size-btn').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-read-size') === size));
    });
    document.querySelectorAll('.read-focus-btn').forEach(btn => {
      btn.setAttribute('aria-pressed', String(focus));
    });

    ensureFocusExit(focus);
    ensureReadToggle(isPost);
    ensureMobileCite(isPost);
    if (!focus && !keepSheet) closeReadSheet(false);
  }

  function initReadingPrefs() {
    document.addEventListener('click', e => {
      const sizeBtn = e.target.closest('.read-size-btn');
      if (sizeBtn) {
        setReadPref(READ_SIZE_KEY, sizeBtn.getAttribute('data-read-size'));
        // 设置卡里连续比较字号时不要把卡片关掉
        applyReadingPrefs(true);
        return;
      }
      if (e.target.closest('.read-focus-btn')) {
        const enableFocus = !focusPref();
        setReadPref(READ_FOCUS_KEY, enableFocus ? 'on' : 'off');
        applyReadingPrefs();
        closeReadSheet(false);
        const next = enableFocus
          ? document.getElementById('focus-exit')
          : document.getElementById('read-toggle');
        if (next) next.focus({ preventScroll: true });
        return;
      }
      if (e.target.closest('#focus-exit')) {
        setReadPref(READ_FOCUS_KEY, 'off');
        applyReadingPrefs();
        const toggle = document.getElementById('read-toggle');
        if (toggle) toggle.focus({ preventScroll: true });
        return;
      }
      if (e.target.closest('#read-toggle')) {
        openReadSheet();
        return;
      }
      if (e.target.closest('.read-sheet-close')) {
        closeReadSheet(true);
        return;
      }
      const sheet = document.getElementById('read-sheet');
      if (sheet && sheet.classList.contains('is-open') && !e.target.closest('.read-sheet')) {
        closeReadSheet(true);
      }
    });

    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      // 引用菜单或帮助对话框打开时,Esc 先交给它们,不要把专注模式一起关掉
      if (document.querySelector('.cite-menu') || document.querySelector('dialog[open]')) return;
      const sheet = document.getElementById('read-sheet');
      if (sheet && sheet.classList.contains('is-open')) {
        closeReadSheet(true);
        return;
      }
      if (!focusPref() || !document.documentElement.classList.contains('cj-focus')) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || document.querySelector('.search-pop-overlay.active')) return;
      setReadPref(READ_FOCUS_KEY, 'off');
      applyReadingPrefs();
    });

    applyReadingPrefs();
  }

  // ============================
  // Citation menu — Markdown / BibTeX / APA / 链接 / 系统分享
  // ============================
  function citationData() {
    const el = document.getElementById('cj-citation');
    if (!el) return null;
    try { return JSON.parse(el.textContent || '{}'); } catch (e) { return null; }
  }

  function apaAuthor(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) return String(name || '');
    const last = parts.pop();
    const initials = parts.map(part => part.charAt(0).toUpperCase() + '.').join(' ');
    return `${last}, ${initials}`;
  }

  function citationFormats(data) {
    const markdown = `[${data.title}](${data.url}) — ${data.author}, ${data.date}`;
    const bibtex = [
      `@misc{${data.key},`,
      `  author = {${data.author}},`,
      `  title = {${data.title}},`,
      `  year = {${data.year}},`,
      `  month = {${data.month}},`,
      `  day = {${data.day}},`,
      `  url = {${data.url}},`,
      `  note = {${data.site}}`,
      '}',
    ].join('\n');
    const apa = `${apaAuthor(data.author)} (${data.year}, ${data.monthName} ${data.day}). ${data.title}. ${data.site}. ${data.url}`;
    const gbt = `${data.author}. ${data.title}[EB/OL]. (${data.date})[${data.accessed || data.date}]. ${data.url}.`;
    const ris = [
      'TY  - JOUR',
      `AU  - ${data.author}`,
      `TI  - ${data.title}`,
      `PY  - ${data.year}`,
      `DA  - ${data.date}`,
      `UR  - ${data.url}`,
      'ER  - ',
    ].join('\n');
    return { markdown, bibtex, apa, gbt, ris, link: data.url };
  }

  // 状态放在 DOM 上:脚本每次 SPA 换页都会重新执行,
  // 闭包里的变量会被新一次执行覆盖,只有 DOM 是所有执行共享的。
  function closeCitationMenu(restoreFocus) {
    const menu = document.querySelector('.cite-menu');
    if (!menu) return;
    const trigger = menu.__cjTrigger ||
      document.querySelector('.post-side-share[aria-expanded="true"], #mobile-cite[aria-expanded="true"]');
    menu.remove();
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus) {
        try { trigger.focus({ preventScroll: true }); } catch (e) {}
      }
    }
  }
  window.__cjCloseCitationMenu = () => closeCitationMenu(false);

  function copyCitation(text, message) {
    const menu = document.querySelector('.cite-menu');
    const pagePath = location.pathname;
    let settled = false;
    const finish = () => {
      if (settled) return;
      // 只有换页才丢弃提示;菜单因滚动/失焦关闭时仍要告诉用户复制结果
      if (location.pathname !== pagePath) return;
      settled = true;
      showToast(message);
      announceAction(message);
      closeCitationMenu(true);
    };
    const fallback = () => {
      if (settled) return;
      fallbackCopy(text, finish, () => {
        if (location.pathname !== pagePath) return;
        showToast('复制失败，请再试一次');
      });
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(finish).catch(fallback);
    } else {
      fallback();
    }
  }

  function openCitationMenu(trigger) {
    const data = citationData();
    if (!data || !data.url) {
      const url = window.location.href;
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(url).then(() => showToast('链接已复制')).catch(() => showToast('请复制地址栏链接'));
      } else {
        showToast('请复制地址栏链接');
      }
      return;
    }

    const existing = document.querySelector('.cite-menu');
    if (existing) {
      if (existing.__cjTrigger === trigger) {
        closeCitationMenu(true);
        return;
      }
      closeCitationMenu(false);
    }

    const formats = citationFormats(data);
    const items = [
      { label: '复制 Markdown 引用', text: formats.markdown, toast: 'Markdown 引用已复制' },
      { label: '复制 BibTeX', text: formats.bibtex, toast: 'BibTeX 已复制' },
      { label: '复制 APA 引用', text: formats.apa, toast: 'APA 引用已复制' },
      { label: '复制 GB/T 7714 引用', text: formats.gbt, toast: 'GB/T 7714 引用已复制' },
      { label: '复制 RIS', text: formats.ris, toast: 'RIS 已复制' },
      { label: '复制本文链接', text: formats.link, toast: '链接已复制' },
    ];

    const menu = document.createElement('div');
    menu.className = 'cite-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', '引用与分享本文');
    menu.style.visibility = 'hidden';

    items.forEach((item, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.tabIndex = index === 0 ? 0 : -1;
      btn.textContent = item.label;
      btn.addEventListener('click', () => copyCitation(item.text, item.toast));
      menu.appendChild(btn);
    });

    if (navigator.share) {
      const share = document.createElement('button');
      share.type = 'button';
      share.setAttribute('role', 'menuitem');
      share.tabIndex = -1;
      share.textContent = '系统分享…';
      share.addEventListener('click', () => {
        closeCitationMenu(true);
        navigator.share({ title: data.title, url: data.url }).catch(() => {});
      });
      menu.appendChild(share);
    }

    document.body.appendChild(menu);
    menu.__cjTrigger = trigger;
    trigger.setAttribute('aria-expanded', 'true');

    const rect = trigger.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const left = Math.min(Math.max(12, rect.right - width), Math.max(12, window.innerWidth - width - 12));
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 12) top = rect.top - height - 8;
    if (top < 12) top = 12;
    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    menu.style.visibility = '';

    const first = menu.querySelector('button');
    if (first) {
      try { first.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function initCitationMenu() {
    document.addEventListener('click', e => {
      const mobileTrigger = e.target.closest('#mobile-cite');
      if (mobileTrigger) {
        e.preventDefault();
        openCitationMenu(mobileTrigger);
        return;
      }
      const menu = document.querySelector('.cite-menu');
      if (!menu) return;
      const trigger = menu.__cjTrigger;
      if (menu.contains(e.target) || (trigger && trigger.contains(e.target))) return;
      closeCitationMenu(false);
    });

    document.addEventListener('keydown', e => {
      const menu = document.querySelector('.cite-menu');
      if (!menu) return;
      // Tab 关闭菜单后把焦点还给触发按钮,再从那里继续原生 Tab。
      // 直接删掉菜单会让浏览器把焦点送回文档开头(skip link)。
      if (e.key === 'Tab') {
        const trigger = menu.__cjTrigger;
        closeCitationMenu(false);
        if (trigger) {
          try { trigger.focus({ preventScroll: true }); } catch (err) {}
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCitationMenu(true);
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const buttons = [...menu.querySelectorAll('button')];
      const index = buttons.indexOf(document.activeElement);
      if (index === -1) return;
      e.preventDefault();
      let next = index;
      if (e.key === 'ArrowDown') next = (index + 1) % buttons.length;
      if (e.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = buttons.length - 1;
      buttons.forEach((btn, i) => { btn.tabIndex = i === next ? 0 : -1; });
      try { buttons[next].focus({ preventScroll: true }); } catch (err) {}
    });

    // Tab 离开菜单(或焦点被别处拿走)时,同步收起并把 aria-expanded 复位
    document.addEventListener('focusin', e => {
      const menu = document.querySelector('.cite-menu');
      if (!menu) return;
      const trigger = menu.__cjTrigger;
      if (menu.contains(e.target) || (trigger && trigger.contains(e.target))) return;
      closeCitationMenu(false);
    });

    window.addEventListener('scroll', () => closeCitationMenu(false), { passive: true });
    window.addEventListener('resize', () => closeCitationMenu(false), { passive: true });
  }

  // giscus 的 iframe 由第三方脚本后插入,加载完成前是一个空白可聚焦框。
  // 先移出 Tab 顺序,load 后再恢复,避免键盘用户进入空白评论框。
  function initGiscusA11y() {
    const container = document.getElementById('giscus-container');
    if (!container || container.__cjGiscus) return;
    container.__cjGiscus = true;
    const showError = () => {
      container.setAttribute('aria-busy', 'false');
      if (container.querySelector('.giscus-error')) return;
      const note = document.createElement('p');
      note.className = 'giscus-error';
      note.innerHTML = '评论加载失败。<a href="https://github.com/sijie-Z/blogsterlingzeng/issues" target="_blank" rel="noopener noreferrer">在 GitHub 讨论</a>';
      container.appendChild(note);
    };
    const markLoading = frame => {
      if (frame.dataset.cjReady) return;
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('aria-hidden', 'true');
      container.setAttribute('aria-busy', 'true');
      const ready = () => {
        if (frame.dataset.cjReady) return;
        frame.dataset.cjReady = '1';
        frame.removeAttribute('tabindex');
        frame.removeAttribute('aria-hidden');
        container.setAttribute('aria-busy', 'false');
        container.querySelector('.giscus-error')?.remove();
      };
      frame.addEventListener('load', ready, { once: true });
      setTimeout(() => {
        if (!frame.dataset.cjReady) showError();
      }, 8000);
    };
    const scan = () => container.querySelectorAll('iframe.giscus-frame').forEach(markLoading);
    new MutationObserver(scan).observe(container, { childList: true, subtree: true });
    scan();
    // giscus 的 client.js 本身被拦截时不会有 iframe,也要给失败提示
    setTimeout(() => {
      if (container.querySelector('iframe.giscus-frame[data-cj-ready="1"]')) return;
      showError();
    }, 8500);
  }

  // APlayer 的图标按钮默认只有 SVG,补上可访问名称;按需加载完成后由观察器处理。
  function initAplayerA11y() {
    const root = document.getElementById('aplayer');
    if (root && !root.__cjA11yObserver) {
      root.__cjA11yObserver = true;
      new MutationObserver(initAplayerA11y).observe(root, { childList: true, subtree: true });
    }
    const labels = {
      'aplayer-icon-play': '播放',
      'aplayer-icon-pause': '暂停',
      'aplayer-icon-volume-up': '音量',
      'aplayer-icon-volume-down': '静音',
      'aplayer-icon-loop': '循环模式',
      'aplayer-icon-order': '顺序播放',
      'aplayer-icon-lrc': '歌词',
      'aplayer-icon-menu': '播放列表',
      'aplayer-icon-back': '上一首',
      'aplayer-icon-forward': '下一首',
    };
    document.querySelectorAll('.aplayer button').forEach(btn => {
      if (btn.dataset.cjA11y) return;
      const cls = [...btn.classList].find(name => labels[name]);
      if (!cls) {
        if (btn.classList.contains('aplayer-icon') && btn.closest('.aplayer-miniswitcher')) {
          btn.dataset.cjA11y = '1';
          btn.setAttribute('aria-label', '展开或收起播放器');
        }
        return;
      }
      btn.dataset.cjA11y = '1';
      btn.setAttribute('aria-label', labels[cls]);
    });
    document.querySelectorAll('.aplayer-icon:not(button)').forEach(control => {
      if (control.dataset.cjA11y) return;
      const cls = [...control.classList].find(name => labels[name]);
      if (!cls) return;
      control.dataset.cjA11y = '1';
      control.setAttribute('role', 'button');
      control.setAttribute('tabindex', '0');
      control.setAttribute('aria-label', labels[cls]);
      control.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        control.click();
      });
    });
    const pic = root && root.querySelector('.aplayer-pic');
    const player = window.__cjAPlayer;
    if (pic && player) {
      if (!pic.dataset.cjA11y) {
        pic.dataset.cjA11y = '1';
        pic.setAttribute('role', 'button');
        pic.setAttribute('tabindex', '0');
        pic.addEventListener('keydown', e => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          player.toggle();
        });
      }
      const syncPlayState = () => {
        const playing = !player.audio.paused;
        pic.setAttribute('aria-label', playing ? '暂停背景音乐' : '播放背景音乐');
        pic.setAttribute('aria-pressed', String(playing));
        syncMobileMusic();
      };
      if (!pic.__cjAudioBound) {
        pic.__cjAudioBound = true;
        player.audio.addEventListener('play', syncPlayState);
        player.audio.addEventListener('pause', syncPlayState);
      }
      syncPlayState();
    }
  }

  function compactMusic() {
    return window.matchMedia && window.matchMedia('(max-width: 880px)').matches;
  }

  function syncMobileMusic() {
    const action = document.querySelector('.nb-music-action');
    if (!action || action.disabled) return;
    const player = window.__cjAPlayer;
    const playing = player ? !player.audio.paused : false;
    const label = player ? (playing ? '暂停背景音乐' : '播放背景音乐') : '音乐';
    action.setAttribute('aria-label', label);
    action.setAttribute('aria-pressed', String(playing));
    const icon = action.querySelector('.nb-music-icon');
    const text = action.querySelector('.nb-music-label');
    if (icon) icon.textContent = player ? (playing ? '⏸' : '▶') : '🎵';
    if (text) text.textContent = label;
  }

  async function handleCompactMusic(action) {
    if (!compactMusic() || !action || action.disabled) return;
    const root = document.getElementById('aplayer');
    const player = window.__cjAPlayer;
    if (player) {
      try {
        if (player.audio.paused) await player.play();
        else player.pause();
      } catch (e) {
        showToast('浏览器暂未允许播放，请再点一次');
      }
      syncMobileMusic();
      return;
    }
    if (!root || typeof window.__cjLoadAPlayer !== 'function') {
      showToast('音乐播放器暂未就绪，请刷新后重试');
      return;
    }
    action.disabled = true;
    action.querySelector('.nb-music-label').textContent = '加载中';
    try {
      await window.__cjLoadAPlayer();
      root.classList.add('cj-music-collapsed');
      root.dataset.cjCompactMobile = '1';
      initAplayerA11y();
    } catch (e) {
      showToast('音乐加载失败，请检查网络后重试');
    }
    action.disabled = false;
    initMusicToggle();
  }

  function ensureMusicCollapse(root) {
    if (document.getElementById('music-collapse')) return;
    const btn = document.createElement('button');
    btn.id = 'music-collapse';
    btn.type = 'button';
    btn.className = 'music-collapse';
    btn.setAttribute('aria-label', '收起为音乐按钮');
    btn.title = '收起为音乐按钮';
    btn.innerHTML = '<span aria-hidden="true">×</span>';
    btn.addEventListener('click', () => {
      try { window.__cjAPlayer?.pause(); } catch (e) {}
      root.classList.add('cj-music-collapsed');
      btn.remove();
      initMusicToggle();
      document.getElementById('music-toggle')?.focus({ preventScroll: true });
    });
    document.body.appendChild(btn);
  }

  function initMusicToggle() {
    if (!window.__cjMusicViewportBound) {
      window.__cjMusicViewportBound = true;
      let resizeTimer = 0;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(initMusicToggle, 120);
      });
    }
    const root = document.getElementById('aplayer');
    let btn = document.getElementById('music-toggle');
    const collapse = document.getElementById('music-collapse');
    if (compactMusic()) {
      if (btn) btn.remove();
      if (collapse) collapse.remove();
      if (root && root.classList.contains('aplayer') && !root.classList.contains('cj-music-collapsed')) {
        root.classList.add('cj-music-collapsed');
        root.dataset.cjCompactMobile = '1';
      }
      syncMobileMusic();
      return;
    }
    if (root && root.dataset.cjCompactMobile === '1') {
      root.classList.remove('cj-music-collapsed');
      delete root.dataset.cjCompactMobile;
    }
    const playerOpen = root && root.classList.contains('aplayer') && !root.classList.contains('cj-music-collapsed');
    if (playerOpen) {
      if (btn) btn.remove();
      ensureMusicCollapse(root);
      return;
    }
    if (collapse) collapse.remove();
    if (!root) {
      if (btn) btn.remove();
      return;
    }
    if (btn) return;
    btn = document.createElement('button');
    btn.id = 'music-toggle';
    btn.type = 'button';
    btn.className = 'music-toggle';
    btn.setAttribute('aria-controls', 'aplayer');
    btn.setAttribute('aria-label', root.classList.contains('aplayer') ? '展开音乐播放器' : '加载音乐播放器');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg><span>音乐</span>';
    btn.addEventListener('click', async () => {
      if (typeof window.__cjLoadAPlayer !== 'function') {
        showToast('音乐播放器暂未就绪，请刷新后重试');
        return;
      }
      btn.disabled = true;
      btn.setAttribute('aria-label', '正在加载音乐播放器');
      btn.querySelector('span').textContent = '加载中';
      try {
        await window.__cjLoadAPlayer();
        root.classList.remove('cj-music-collapsed');
        initAplayerA11y();
        initMusicToggle();
        root.querySelector('.aplayer-pic')?.focus({ preventScroll: true });
      } catch (e) {
        btn.disabled = false;
        btn.setAttribute('aria-label', '重新加载音乐播放器');
        btn.querySelector('span').textContent = '重试音乐';
        showToast('音乐加载失败，请检查网络后重试');
      }
    });
    document.body.appendChild(btn);
  }

  // ============================
  // External link handler
  // ============================
  function initExternalLinks() {
    document.querySelectorAll('a[href^="http"]').forEach(link => {
      if (link.hostname !== window.location.hostname) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
        link.classList.add('external-link');
      }
    });
  }

  // ============================
  // Reading position — 记住每篇文章读到哪，下次给一个“继续阅读”胶囊
  // ============================
  const READING_POS_KEY = 'cj-reading-positions';
  const READING_POS_TTL = 30 * 24 * 60 * 60 * 1000;

  function readReadingPositions() {
    try { return JSON.parse(storageGet(READING_POS_KEY, '{}')) || {}; } catch (e) { return {}; }
  }

  function writeReadingPositions(map) {
    storageSet(READING_POS_KEY, JSON.stringify(map));
  }

  function hideResumePill() {
    clearTimeout(window.__cjResumeTimer);
    const pill = document.querySelector('.reading-resume');
    if (!pill) return;
    if (pill.classList.contains('is-inline')) pill.remove();
    else pill.classList.remove('show');
  }

  function saveReadingPosition() {
    if (!document.querySelector('.post-page-container .article-content')) return;
    const max = (window.__cjScrollHeight || document.documentElement.scrollHeight) - window.innerHeight;
    if (max <= 0) return;
    const percent = window.scrollY / max;
    const path = window.location.pathname;
    const map = readReadingPositions();
    if (percent > 0.95) {
      delete map[path];
      writeReadingPositions(map);
      return;
    }
    if (window.scrollY < 300 || percent < 0.03) return;
    map[path] = {
      y: Math.round(window.scrollY),
      percent: Number(percent.toFixed(3)),
      ts: Date.now(),
    };
    const cutoff = Date.now() - READING_POS_TTL;
    for (const key of Object.keys(map)) {
      if (!map[key] || map[key].ts < cutoff) delete map[key];
    }
    writeReadingPositions(map);
  }

  function showResumePill() {
    if (!document.querySelector('.post-page-container .article-content')) return;
    const saved = readReadingPositions()[window.location.pathname];
    if (!saved || !Number.isFinite(saved.y)) return;
    if (Date.now() - saved.ts > READING_POS_TTL) return;
    if (saved.percent < 0.05 || saved.percent > 0.92 || saved.y < 300) return;
    // 浏览器后退/Swup 已恢复位置时不要再提示;整页刷新仍保留胶囊
    if (window.__cjSpaVisit && window.scrollY > 300 && Math.abs(window.scrollY - saved.y) < 200) return;
    // Swup 换页后旧胶囊还在 DOM 里,不清掉就不会为新文章生成
    const oldPill = document.querySelector('.reading-resume');
    if (oldPill) oldPill.remove();
    clearTimeout(window.__cjResumeTimer);

    const pill = document.createElement('button');
    pill.type = 'button';
    const stats = document.querySelector('.post-page-stats');
    const inline = !!stats;
    pill.className = 'reading-resume' + (inline ? ' is-inline' : '');
    pill.setAttribute('aria-label', '继续上次阅读');
    pill.innerHTML = `<span class="reading-resume-dot" aria-hidden="true"></span>
      <span class="reading-resume-text">上次读到 <b>${Math.round(saved.percent * 100)}%</b> · 继续</span>
      <span class="reading-resume-close" aria-hidden="true">×</span>`;
    if (inline) {
      stats.appendChild(pill);
      pill.classList.add('show');
    } else {
      document.body.appendChild(pill);
    }

    const dismiss = () => hideResumePill();
    pill.addEventListener('click', e => {
      if (e.target.closest('.reading-resume-close')) { dismiss(); return; }
      const reduced = window.__l2dReducedMotion || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      // 按百分比恢复,跨设备/文章变短时比绝对像素稳
      const target = Number.isFinite(saved.percent) ? Math.round(saved.percent * max) : saved.y;
      window.scrollTo({ top: Math.min(Math.max(0, target), max), behavior: reduced ? 'auto' : 'smooth' });
      dismiss();
    });
    if (!inline) requestAnimationFrame(() => pill.classList.add('show'));
    window.__cjResumeTimer = setTimeout(dismiss, 15000);
  }

  function initReadingResume() {
    if (window.__cjReadingResume) return;
    window.__cjReadingResume = true;
    let saveTimer = 0;
    window.addEventListener('scroll', () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveReadingPosition, 500);
    }, { passive: true });
    const attach = swup => {
      if (!swup || !swup.hooks || swup.__cjResumeHook) return;
      swup.__cjResumeHook = true;
      swup.hooks.on('page:view', () => {
        hideResumePill();
        setTimeout(showResumePill, 800);
      });
    };
    if (window.swup && window.swup.hooks) attach(window.swup);
    else window.addEventListener('redefine:swup:ready', e => attach(e.detail && e.detail.swup), { once: true });
    setTimeout(showResumePill, 900);
  }

  // ============================
  // Reading progress bar
  // ============================
  function resumeLive2D() {
    if (!window.__l2dPaused) return;
    window.__l2dPaused = false;
    if (document.hidden || window.__l2dReducedMotion || window.__l2dNavPaused || window.__l2dThemePaused) return;
    const waifu = document.querySelector('#waifu');
    if (!waifu || !waifu.classList.contains('waifu-active')) return;
    try { window.__l2dApp.run(); } catch (e) {}
  }

  function pauseLive2DForNav() {
    clearTimeout(window.__l2dNavResumeTimer);
    if (!window.__l2dApp) return;
    window.__l2dNavPaused = true;
    try { window.__l2dApp.stop(); } catch (e) {}
  }

  function resumeLive2DAfterNav() {
    // 换页动画结束后再等一下,避免宠物恢复渲染和内容首帧抢主线程
    clearTimeout(window.__l2dNavResumeTimer);
    window.__l2dNavResumeTimer = setTimeout(() => {
      window.__l2dNavPaused = false;
      if (window.__l2dPaused || window.__l2dReducedMotion || window.__l2dNavPaused || window.__l2dThemePaused || document.hidden) return;
      const waifu = document.querySelector('#waifu');
      if (!waifu || !waifu.classList.contains('waifu-active')) return;
      if (window.__l2dApp && window.__l2dApp._drawFrameId == null) {
        try { window.__l2dApp.run(); } catch (e) {}
      }
    }, 700);
  }

  // SPA 换页前清掉图片查看器留下的 inert 状态;查看器在 #swup 内,
  // 换页时旧节点会被替换,关闭观察器不一定有机会执行。
  function resetImageViewerState() {
    const mask = document.querySelector('.image-viewer-container');
    if (mask && mask.classList.contains('active')) {
      mask.classList.remove('active');
    }
    (window.__cjInertNodes || []).forEach(node => { node.inert = false; });
    window.__cjInertNodes = [];
    document.body.classList.remove('image-viewer-open');
  }

  function announceRoute() {
    const announcer = document.getElementById('route-announcer');
    if (!announcer) return;
    const heading = document.querySelector('.article-content h1, .main-content h1');
    const text = (heading && heading.textContent.trim()) || document.title;
    announcer.textContent = '';
    setTimeout(() => { announcer.textContent = '已导航到：' + text; }, 100);
  }

  // SPA 换页后把焦点交给新页面标题,键盘/读屏用户不用重新 Tab 一遍导航
  function focusRouteTarget() {
    if (document.querySelector('.search-pop-overlay.active, dialog[open], .mn-sheet.is-open, #read-sheet.is-open')) return;
    const target = document.querySelector('.article-content h1, .main-content h1') ||
      document.getElementById('main-content');
    if (!target) return;
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  }

  // SwupScrollPlugin 会先按缓存恢复位置,相关阅读随后插入又会把内容顶走。
  // 后退时记住插件自己的目标位置,等相关内容稳定后再校正一次。
  function initPopScrollRestore() {
    if (window.__cjPopRestoreBound) return;
    window.__cjPopRestoreBound = true;
    const markUserMoved = () => {
      if (window.__cjPendingPopScroll) window.__cjPendingPopScroll.userMoved = true;
    };
    window.addEventListener('wheel', markUserMoved, { passive: true });
    window.addEventListener('touchstart', markUserMoved, { passive: true });
    document.addEventListener('keydown', e => {
      if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(e.key)) markUserMoved();
    });
    window.addEventListener('popstate', () => {
      const plugin = window.swup && window.swup.plugins
        ? window.swup.plugins.find(p => p.name === 'SwupScrollPlugin') : null;
      const top = plugin && plugin.cachedScrollPositions &&
        plugin.cachedScrollPositions[location.pathname] &&
        plugin.cachedScrollPositions[location.pathname].window.top;
      if (Number.isFinite(top) && top > 80) {
        window.__cjPendingPopScroll = {
          path: location.pathname,
          top,
          at: performance.now(),
          userMoved: false,
        };
      }
    });
  }

  function restorePendingPopScroll() {
    const pending = window.__cjPendingPopScroll;
    if (!pending || pending.path !== location.pathname) return;
    window.__cjPendingPopScroll = null;
    if (pending.userMoved || performance.now() - pending.at > 4000) return;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo({ top: Math.min(pending.top, max), behavior: 'auto' });
    window.__cjScrollHeight = document.documentElement.scrollHeight;
  }

  function initSwupNavPause() {
    initPopScrollRestore();
    if (!window.__cjNavInputBound) {
      window.__cjNavInputBound = true;
      document.addEventListener('pointerdown', () => { window.__cjPointerNav = true; }, true);
      document.addEventListener('keydown', () => { window.__cjPointerNav = false; }, true);
    }
    const attach = swup => {
      if (!swup || !swup.hooks || swup.__cjNavPause) return;
      swup.__cjNavPause = true;
      swup.hooks.on('visit:start', () => {
        resetImageViewerState();
        resetSearchStateForNav();
        closeDrawerForNav();
        swup.__cjAnnounceNext = true;
        swup.__cjFocusNext = !window.__cjPointerNav;
        closeCodeFullscreen();
        if (window.__cjCloseMarginSheet) window.__cjCloseMarginSheet();
        if (window.__cjHideLinkPreview) window.__cjHideLinkPreview();
        if (window.__cjHideFootnotePreview) window.__cjHideFootnotePreview();
        if (window.__cjCloseReadSheet) window.__cjCloseReadSheet();
        if (window.__cjCloseCitationMenu) window.__cjCloseCitationMenu();
        if (window.__cjCloseShortcutHelp) window.__cjCloseShortcutHelp();
        pauseLive2DForNav();
      });
      swup.hooks.on('page:view', () => {
        window.__cjSpaVisit = true;
        resumeLive2DAfterNav();
        if (swup.__cjAnnounceNext) {
          swup.__cjAnnounceNext = false;
          announceRoute();
          // 鼠标/触摸点击不需要把焦点搬到 h1;键盘用户也等空闲再聚焦,
          // 避免 focus 的样式/无障碍树工作把换页任务拖长。
          if (swup.__cjFocusNext) {
            if ('requestIdleCallback' in window) {
              requestIdleCallback(() => focusRouteTarget(), { timeout: 500 });
            } else {
              setTimeout(focusRouteTarget, 120);
            }
          }
          swup.__cjFocusNext = false;
          window.__cjPointerNav = false;
        }
      });
    };
    if (window.swup && window.swup.hooks) {
      attach(window.swup);
    } else {
      window.addEventListener('redefine:swup:ready', e => attach(e.detail && e.detail.swup), { once: true });
    }
  }

  function getLive2DModel() {
    try {
      const app = window.__l2dApp;
      const sub = app && app.subdelegates && app.subdelegates.at ? app.subdelegates.at(0) : null;
      const manager = sub && sub.getLive2DManager ? sub.getLive2DManager() : null;
      const models = manager && manager._models;
      return models && models.at ? models.at(0) : null;
    } catch (e) { return null; }
  }

  function initLive2DDrag(waifu) {
    if (waifu.__cjDrag) return;
    waifu.__cjDrag = true;
    const canvas = document.getElementById('live2d');
    if (canvas) canvas.title = '拖动可移动,双击复位';

    // 持久化上次拖到的位置
    try {
      const saved = JSON.parse(storageGet('live2d-position', 'null'));
      if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
        const w = waifu.offsetWidth || 200;
        const h = waifu.offsetHeight || 200;
        waifu.style.bottom = 'auto';
        waifu.style.left = Math.min(Math.max(0, saved.left), Math.max(0, innerWidth - w)) + 'px';
        waifu.style.top = Math.min(Math.max(0, saved.top), Math.max(0, innerHeight - h)) + 'px';
      }
    } catch (e) {}

    let dragStart = null;
    waifu.addEventListener('mousedown', e => {
      if (e.target.id !== 'live2d') return;
      const rect = waifu.getBoundingClientRect();
      dragStart = { x: e.clientX, y: e.clientY };
      window.__l2dDragMoved = false;
      // 组件用 top/left 拖动,先清掉 bottom 并固定当前坐标
      waifu.style.bottom = 'auto';
      waifu.style.top = rect.top + 'px';
      waifu.style.left = rect.left + 'px';
    }, true);

    document.addEventListener('mousemove', e => {
      if (!dragStart) return;
      if (Math.abs(e.clientX - dragStart.x) + Math.abs(e.clientY - dragStart.y) > 6) {
        window.__l2dDragMoved = true;
      }
    }, true);

    document.addEventListener('mouseup', () => {
      if (!dragStart) return;
      dragStart = null;
      if (waifu.style.top) {
        try {
          storageSet('live2d-position', JSON.stringify({
            left: parseFloat(waifu.style.left) || 0,
            top: parseFloat(waifu.style.top) || 0,
          }));
        } catch (e) {}
      }
    }, true);

    window.addEventListener('resize', () => {
      if (!waifu.style.top) return;
      const w = waifu.offsetWidth || 200;
      const h = waifu.offsetHeight || 200;
      waifu.style.left = Math.min(Math.max(0, parseFloat(waifu.style.left) || 0), Math.max(0, innerWidth - w)) + 'px';
      waifu.style.top = Math.min(Math.max(0, parseFloat(waifu.style.top) || 0), Math.max(0, innerHeight - h)) + 'px';
    });

    // 双击复位到左下角
    waifu.addEventListener('dblclick', () => {
      storageRemove('live2d-position');
      waifu.style.top = '';
      waifu.style.left = '';
      waifu.style.bottom = '';
    });
  }

  function attachWaifuVisibilityObserver() {
    const waifu = document.getElementById('waifu');
    if (!waifu) {
      // 组件延迟初始化,#waifu 出现后再挂观察器
      const mo = new MutationObserver(() => {
        if (document.getElementById('waifu')) {
          mo.disconnect();
          attachWaifuVisibilityObserver();
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
      return;
    }
    if (waifu.__cjObserved) return;
    waifu.__cjObserved = true;
    window.__cjWaifuEl = waifu;
    waifu.addEventListener('mouseenter', () => { waifu.__cjHovered = true; });
    waifu.addEventListener('mouseleave', () => { waifu.__cjHovered = false; });
    const canvas = document.getElementById('live2d');
    if (canvas) canvas.setAttribute('aria-hidden', 'true');
    initLive2DDrag(waifu);
    let lastHidden = waifu.classList.contains('waifu-hidden');
    new MutationObserver(() => {
      const hidden = waifu.classList.contains('waifu-hidden');
      if (hidden !== lastHidden) {
        lastHidden = hidden;
        // 宠物自带的“退出”会加 waifu-hidden,记住这个选择,下次不再自动加载
        setPetPref(!hidden);
      }
      const app = window.__l2dApp;
      if (!app) return;
      const active = waifu.classList.contains('waifu-active') && !waifu.classList.contains('waifu-hidden');
      if (!active) {
        try { app.stop(); } catch (e) {}
      } else if (!window.__l2dPaused && !window.__l2dReducedMotion && !window.__l2dNavPaused && !window.__l2dThemePaused && !document.hidden && app._drawFrameId == null) {
        try { app.run(); } catch (e) {}
      }
    }).observe(waifu, { attributes: true, attributeFilter: ['class'] });
  }

  // ============================
  // Live2D opt-in — 默认不加载 4MB 模型
  // ============================
  const PET_PREF = 'cj-pet';
  const PET_SCRIPT = '/live2d/autoload.js?v=20261027aa';

  function petPref() {
    return storageGet(PET_PREF);
  }

  function setPetPref(on) {
    storageSet(PET_PREF, on ? 'on' : 'off');
  }

  function petSupported() {
    if (window.matchMedia && window.matchMedia('(max-width: 900px)').matches) return false;
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return !(c && c.saveData);
  }

  function petToggle(show) {
    let btn = document.getElementById('pet-toggle');
    if (!show || !petSupported()) {
      if (btn) btn.remove();
      return;
    }
    if (btn) return;
    btn = document.createElement('button');
    btn.id = 'pet-toggle';
    btn.type = 'button';
    btn.className = 'pet-toggle';
    btn.setAttribute('aria-label', '召唤 Live2D 宠物');
    btn.title = '召唤大肥鱼（首次加载约 4MB 模型）';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12c3.2-4.2 7.4-5.4 11.2-3.4 1.4.7 2.6 1.8 3.6 3l2.4-1.2-.6 2.4 1.9 1.2-2.5 1.2.5 2.5-2.4-1.3c-1 1.2-2.1 2.3-3.5 3-3.8 2-7.8.6-10.6-3.4a2 2 0 0 1 0-2.4Z"/><circle cx="8.2" cy="10.6" r="1" fill="currentColor" stroke="none"/></svg><span>召唤宠物</span>';
    btn.addEventListener('click', () => {
      setPetPref(true);
      // 用户主动点击 = 重新打开,清掉组件自己的禁用标记
      try {
        localStorage.removeItem('waifu-disabled');
        localStorage.removeItem('waifu-display');
      } catch (e) {}
      btn.remove();
      loadPet();
    });
    document.body.appendChild(btn);
  }

  function loadPet() {
    if (!petSupported()) return;
    if (window.__live2dAutoloaded || document.querySelector('script[data-live2d-autoload]')) return;
    const script = document.createElement('script');
    script.src = PET_SCRIPT;
    script.async = true;
    script.dataset.live2dAutoload = '';
    script.onerror = () => {
      script.remove();
      petToggle(true);
    };
    document.body.appendChild(script);
  }

  function initPetToggle() {
    if (!petSupported()) {
      petToggle(false);
      return;
    }
    let disabled = false;
    try { disabled = localStorage.getItem('waifu-disabled') === 'true'; } catch (e) {}
    if (petPref() === 'on' && !disabled) {
      petToggle(false);
      // 返回访客:等 load 后空闲再拉模型,不抢首屏带宽
      const kick = () => {
        if (petPref() !== 'on') return;
        if ('requestIdleCallback' in window) requestIdleCallback(loadPet, { timeout: 2500 });
        else setTimeout(loadPet, 800);
      };
      if (document.readyState === 'complete') kick();
      else window.addEventListener('load', kick, { once: true });
    } else {
      petToggle(true);
    }
  }

  // 搜索弹层关闭后把焦点还给触发按钮;MutationObserver 负责即时恢复
  function restoreSearchFocus() {
    if (document.querySelector('.search-pop-overlay.active')) return;
    // 即使旧触发按钮已随换页移除,也必须先释放 body 级 inert。
    setSearchBackgroundInert(document.querySelector('.search-pop-overlay'), false);
    const trigger = window.__cjSearchTrigger;
    if (!trigger || !trigger.isConnected) {
      window.__cjSearchTrigger = null;
      return;
    }
    try { trigger.focus({ preventScroll: true }); } catch (err) {}
    // 焦点确实回去后才清空引用,留给 30/200ms 的重试一次机会
    if (document.activeElement === trigger) window.__cjSearchTrigger = null;
  }

  function resetSearchStateForNav() {
    const overlay = document.querySelector('.search-pop-overlay');
    setSearchBackgroundInert(overlay, false);
    if (overlay) overlay.classList.remove('active');
    document.body.style.overflow = '';
    window.__cjSearchTrigger = null;
  }

  // 弹层随 Swup 换页重建,每次 init 给当前 overlay 挂关闭观察
  function observeSearchClose() {
    const overlay = document.querySelector('.search-pop-overlay');
    if (!overlay) return;
    bindSearchListObserver(overlay);
    syncSearchA11y(overlay);
    if (overlay.__cjFocusObserved) return;
    overlay.__cjFocusObserved = true;
    new MutationObserver(() => {
      if (!overlay.classList.contains('active')) {
        setActiveSearchOption(overlay, -1);
        syncSearchA11y(overlay);
        restoreSearchFocus();
      }
    }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  }

  // ============================
  // Search keyboard navigation — combobox + listbox
  // 主题只负责渲染结果;这里加 ↑/↓/Enter、ARIA 状态与空态播报
  // ============================
  function getSearchParts(overlay) {
    const input = overlay.querySelector('.search-input');
    const result = overlay.querySelector('#search-result');
    const list = result && result.querySelector('ul.search-result-list');
    const options = list ? [...list.children].filter(el => el.tagName === 'LI') : [];
    if (result && !result.__cjPrefix) {
      window.__cjSearchSeq = (window.__cjSearchSeq || 0) + 1;
      result.__cjPrefix = 'cj-search-opt-' + window.__cjSearchSeq + '-';
    }
    return { input, result, list, options };
  }

  function updateSearchStatus(overlay) {
    const { input, result, list, options } = getSearchParts(overlay);
    if (!input || !result) return;
    let live = overlay.querySelector('#cj-search-status');
    if (!live) {
      live = document.createElement('div');
      live.id = 'cj-search-status';
      live.className = 'sr-only';
      live.setAttribute('role', 'status');
      live.setAttribute('aria-live', 'polite');
      live.setAttribute('aria-atomic', 'true');
      (overlay.querySelector('.search-popup') || overlay).appendChild(live);
    }
    const noResult = result.querySelector('#no-result');
    const hasQuery = input.value.trim().length > 0;
    const loading = !list && hasQuery && noResult && !noResult.querySelector('.fa-box-open');
    let text = '';
    if (list && options.length) text = `找到 ${options.length} 个结果`;
    else if (!hasQuery) text = '输入关键词开始搜索';
    else if (loading) text = '正在加载搜索数据';
    else text = '没有找到相关结果';
    result.setAttribute('aria-busy', loading ? 'true' : 'false');
    if (noResult) noResult.setAttribute('data-cj-empty', text);
    if (live.textContent !== text) live.textContent = text;
  }

  function syncSearchA11y(overlay) {
    const { input, result, list, options } = getSearchParts(overlay);
    if (!input || !result) return;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', 'search-result');
    input.setAttribute('aria-expanded', String(overlay.classList.contains('active')));
    result.setAttribute('role', 'listbox');
    result.setAttribute('aria-label', '搜索结果');
    if (list) list.setAttribute('role', 'none');
    options.forEach((li, i) => {
      li.id = result.__cjPrefix + i;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      const title = li.querySelector('.search-result-title');
      if (title && !li.getAttribute('aria-label')) li.setAttribute('aria-label', title.textContent.trim());
      // role=option 里不能再嵌链接(ARIA nested-interactive 违规)。
      // 把主题输出的 <a> 换成同内容块,由 li 自己承担点击/Enter 跳转。
      if (!li.dataset.cjHref) {
        const link = li.querySelector('a[href]');
        if (link) {
          li.dataset.cjHref = link.getAttribute('href');
          li.querySelectorAll('a[href]').forEach(a => {
            const block = document.createElement(a.querySelector('p') ? 'div' : 'span');
            block.className = a.className;
            block.innerHTML = a.innerHTML;
            a.replaceWith(block);
          });
        }
      }
    });
    // 结果重建时保留同一位置的选中项,避免防抖重渲染把高亮清掉
    const activeIndex = Number(input.dataset.cjActive);
    if (Number.isInteger(activeIndex) && activeIndex >= 0 && options[activeIndex]) {
      options[activeIndex].setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', options[activeIndex].id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
    // 给当前结果渲染打时间戳,历史恢复必须等这次查询真正渲染完,
    // 不能把上一组结果误认为已经就绪。
    if (options.length) result.__cjRenderedAt = performance.now();
    updateSearchStatus(overlay);
  }

  function bindSearchListObserver(overlay) {
    const result = overlay.querySelector('#search-result');
    if (!result || result.__cjListObs) return;
    result.__cjListObs = true;
    new MutationObserver(() => syncSearchA11y(overlay))
      .observe(result, { childList: true, subtree: true });
  }

  function revealSearchOption(container, option) {
    if (!container || !option) return;
    const c = container.getBoundingClientRect();
    const o = option.getBoundingClientRect();
    const pad = 6;
    if (o.top < c.top + pad) container.scrollTop -= c.top + pad - o.top;
    else if (o.bottom > c.bottom - pad) container.scrollTop += o.bottom - pad - c.bottom;
  }

  function setActiveSearchOption(overlay, index) {
    const { input, result, options } = getSearchParts(overlay);
    if (!input) return;
    options.forEach((li, i) => li.setAttribute('aria-selected', i === index ? 'true' : 'false'));
    if (index < 0 || !options[index]) {
      delete input.dataset.cjActive;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    input.dataset.cjActive = String(index);
    input.setAttribute('aria-activedescendant', options[index].id);
    revealSearchOption(result, options[index]);
  }

  function clearSearchHistoryState() {
    if (!history.state || !history.state.cjSearch) return;
    try {
      const next = Object.assign({}, history.state);
      delete next.cjSearch;
      history.replaceState(next, '', location.href);
    } catch (_) {}
  }

  function saveSearchHistory(overlay) {
    const input = overlay && overlay.querySelector('.search-input');
    const result = overlay && overlay.querySelector('#search-result');
    const query = input ? input.value.trim() : '';
    if (!query) return;
    const cjSearch = {
      path: location.pathname,
      query,
      scrollTop: result ? result.scrollTop : 0,
    };
    try {
      history.replaceState(Object.assign({}, history.state, { cjSearch }), '', location.href);
    } catch (_) {}
  }

  function restoreSearchFromHistory(saved) {
    if (!saved || !saved.query || saved.path !== location.pathname) return;
    const started = performance.now();
    let filled = false;
    let filledAt = 0;
    const tick = () => {
      if (saved.path !== location.pathname || performance.now() - started > 4500) return;
      const overlay = document.querySelector('.search-pop-overlay');
      if (!overlay) { setTimeout(tick, 100); return; }
      if (!overlay.classList.contains('active')) {
        const trigger = [...document.querySelectorAll('.search-popup-trigger')]
          .find(el => el.getClientRects().length > 0);
        if (!trigger) { setTimeout(tick, 100); return; }
        trigger.click();
      }
      const input = overlay.querySelector('.search-input');
      const result = overlay.querySelector('#search-result');
      if (!input || !result) { setTimeout(tick, 100); return; }
      if (!filled) {
        filled = true;
        filledAt = performance.now();
        input.value = saved.query;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        setTimeout(tick, 100);
        return;
      }
      const options = result.querySelector('li[data-cj-href]');
      if (options && Number(result.__cjRenderedAt) >= filledAt) {
        const top = Number(saved.scrollTop) || 0;
        if (top === 0) return;
        // 搜索弹层的高度还在过渡时,scrollHeight === clientHeight,
        // 写入会被浏览器直接钳成 0;等它真的可滚动再恢复。
        if (result.scrollHeight <= result.clientHeight + 1) {
          setTimeout(tick, 60);
          return;
        }
        const applyScroll = () => { result.scrollTop = top; };
        applyScroll();
        requestAnimationFrame(applyScroll);
        return;
      }
      setTimeout(tick, 100);
    };
    setTimeout(tick, 60);
  }

  function activateSearchResult(option, newTab) {
    const href = option && option.dataset.cjHref;
    if (!href) return;
    const overlay = option.closest('.search-pop-overlay');
    if (overlay) {
      if (!newTab) saveSearchHistory(overlay);
      overlay.classList.remove('active');
      document.body.style.overflow = '';
    }
    if (newTab) {
      window.open(href, '_blank', 'noopener');
      return;
    }
    if (window.swup && typeof window.swup.navigate === 'function') window.swup.navigate(href);
    else window.location.href = href;
  }

  function initSearchNavGlobals() {
    if (window.__cjSearchNavGlobal) return;
    window.__cjSearchNavGlobal = true;

    document.addEventListener('keydown', e => {
      const overlay = document.querySelector('.search-pop-overlay.active');
      if (!overlay) return;
      const input = overlay.querySelector('.search-input');
      if (!input || document.activeElement !== input) return;
      // 输入法组合期间的 Enter/方向键属于候选词操作
      if (e.isComposing || e.keyCode === 229 || e.key === 'Process') return;
      const { options } = getSearchParts(overlay);
      if (!options.length) return;
      const current = options.findIndex(li => li.getAttribute('aria-selected') === 'true');
      const len = options.length;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActiveSearchOption(overlay, current < 0 ? 0 : (current + 1) % len);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveSearchOption(overlay, current < 0 ? len - 1 : (current - 1 + len) % len);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActiveSearchOption(overlay, 0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setActiveSearchOption(overlay, len - 1);
      } else if (e.key === 'Enter' && current >= 0) {
        const option = options[current];
        if (option && option.dataset.cjHref) {
          e.preventDefault();
          e.stopPropagation();
          activateSearchResult(option);
        }
      }
    }, true);

    document.addEventListener('input', e => {
      if (!e.target.matches('.search-input')) return;
      delete e.target.dataset.cjActive;
      const overlay = e.target.closest('.search-pop-overlay');
      if (overlay) {
        setActiveSearchOption(overlay, -1);
        const result = overlay.querySelector('#search-result');
        // 新查询从第一条开始,不要停留在上一次结果的底部
        if (result) result.scrollTop = 0;
      }
    }, true);

    window.addEventListener('popstate', () => {
      window.__cjSearchBack = history.state && history.state.cjSearch
        ? history.state.cjSearch : null;
      clearTimeout(window.__cjSearchBackTimer);
      // 某些后退直接恢复历史文档,不触发 Swup page:view;留出兜底路径。
      window.__cjSearchBackTimer = setTimeout(() => {
        const saved = window.__cjSearchBack;
        window.__cjSearchBack = null;
        if (saved) restoreSearchFromHistory(saved);
      }, 350);
    });
    const attachHistoryRestore = swup => {
      if (!swup || !swup.hooks || swup.__cjSearchHistoryHook) return;
      swup.__cjSearchHistoryHook = true;
      swup.hooks.on('page:view', () => {
        clearTimeout(window.__cjSearchBackTimer);
        const saved = window.__cjSearchBack;
        window.__cjSearchBack = null;
        if (saved) restoreSearchFromHistory(saved);
      });
    };
    if (window.swup) attachHistoryRestore(window.swup);
    else {
      window.addEventListener('redefine:swup:ready', e => {
        attachHistoryRestore(e.detail && e.detail.swup);
      }, { once: true });
    }

    // 点击结果先收起弹层、解除滚动锁,再交给 Swup 导航。
    // 结果项已经改成非链接块,这里统一从 data-cj-href 取目标。
    document.addEventListener('click', e => {
      const option = e.target.closest('#search-result li[data-cj-href]');
      if (!option) return;
      e.preventDefault();
      activateSearchResult(option, e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
    }, true);
    document.addEventListener('auxclick', e => {
      if (e.button !== 1) return;
      const option = e.target.closest('#search-result li[data-cj-href]');
      if (!option) return;
      e.preventDefault();
      activateSearchResult(option, true);
    }, true);
  }

  function initSearchFocus() {
    // 主题延迟 500ms 才聚焦,这里点开立即聚焦,并在 80ms 后再确认一次
    const focusInput = () => {
      const input = document.querySelector('.search-pop-overlay.active .search-input');
      if (input && document.activeElement !== input) input.focus({ preventScroll: true });
    };
    const prepareOverlay = () => {
      const overlay = document.querySelector('.search-pop-overlay.active');
      if (!overlay) return;
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', '站内搜索');
      const input = overlay.querySelector('.search-input');
      if (input && !input.getAttribute('aria-label')) input.setAttribute('aria-label', '搜索文章');
      const close = overlay.querySelector('.popup-btn-close');
      if (close) {
        close.setAttribute('role', 'button');
        close.tabIndex = 0;
        close.setAttribute('aria-label', '关闭搜索');
        if (!close.__cjKey) {
          close.__cjKey = true;
          close.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              close.click();
            }
          });
        }
      }
      const clear = overlay.querySelector('.search-input-field-pre');
      if (clear) {
        clear.setAttribute('role', 'button');
        clear.tabIndex = 0;
        clear.setAttribute('aria-label', '清空搜索');
        if (!clear.__cjKey) {
          clear.__cjKey = true;
          clear.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              clear.click();
            }
          });
          clear.addEventListener('click', () => setActiveSearchOption(overlay, -1));
        }
      }
      bindSearchListObserver(overlay);
      syncSearchA11y(overlay);
    };
    document.addEventListener('click', e => {
      const trigger = e.target.closest('.search-popup-trigger');
      if (!trigger) return;
      window.__cjSearchTrigger = trigger;
      const run = () => { prepareOverlay(); focusInput(); };
      requestAnimationFrame(run);
      setTimeout(run, 80);
      // 主题入口脚本被拦截时搜索按钮不会报错,只会在点击后毫无反应
      if (!window.swup) {
        setTimeout(() => {
          if (!document.querySelector('.search-pop-overlay.active')) {
            showToast('搜索暂时不可用，请刷新页面或浏览归档');
          }
        }, 1000);
      }
    }, true);
    if (!window.__cjSearchA11y) {
      window.__cjSearchA11y = true;
      document.addEventListener('keydown', e => {
        const overlay = document.querySelector('.search-pop-overlay.active');
        if (!overlay) return;
        if (e.key === 'Tab') {
          const focusables = [...overlay.querySelectorAll('a[href], button:not([disabled]), input, textarea, select, [tabindex]:not([tabindex="-1"])')]
            .filter(el => el.getClientRects().length > 0 && el.tabIndex !== -1);
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }, true);
      // 只在“搜索按钮点开过、且还没归还焦点”时恢复;恢复后清空引用,
      // 这样之后按 Esc 关闭代码全屏 / 手电筒不会被抢焦点。
      const scheduleRestore = () => {
        if (!window.__cjSearchTrigger) return;
        setTimeout(restoreSearchFocus, 30);
        setTimeout(restoreSearchFocus, 200);
      };
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          if (document.querySelector('.search-pop-overlay.active')) clearSearchHistoryState();
          scheduleRestore();
        }
      }, true);
      document.addEventListener('keyup', e => {
        if (e.key === 'Escape') scheduleRestore();
      }, true);
      document.addEventListener('click', e => {
        if (!e.target.closest('.popup-btn-close') && !e.target.classList.contains('search-pop-overlay')) return;
        clearSearchHistoryState();
        setTimeout(restoreSearchFocus, 80);
      }, true);
    }
  }

  function ensureDrawerCloseButton() {
    const drawer = document.querySelector('.navbar-drawer');
    if (!drawer) return;
    let close = drawer.querySelector('.navbar-drawer-close');
    if (!close) {
      close = document.createElement('button');
      close.type = 'button';
      close.className = 'navbar-drawer-close';
      close.setAttribute('aria-label', '关闭菜单');
      close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
      drawer.appendChild(close);
    }
    if (close.__cjBound) return;
    close.__cjBound = true;
    close.addEventListener('click', () => {
      closeDrawerForNav();
      const bar = document.querySelector('.navbar-bar');
      if (bar) bar.focus({ preventScroll: true });
    });
  }

  function closeDrawerForNav() {
    document.body.classList.remove('navbar-drawer-show');
    (window.__cjDrawerInert || []).forEach(node => { node.inert = false; });
    window.__cjDrawerInert = [];
    window.__cjDrawerOpen = false;
    const drawer = document.querySelector('.navbar-drawer');
    if (drawer) {
      drawer.setAttribute('inert', '');
      drawer.removeAttribute('aria-modal');
    }
    const bar = document.querySelector('.navbar-bar');
    if (bar) {
      bar.setAttribute('aria-expanded', 'false');
      bar.setAttribute('aria-label', '打开菜单');
    }
  }

  function syncDrawerA11y() {
    const bar = document.querySelector('.navbar-bar');
    const drawer = document.querySelector('.navbar-drawer');
    const open = document.body.classList.contains('navbar-drawer-show');
    const wasOpen = window.__cjDrawerOpen === true;
    if (drawer) {
      drawer.toggleAttribute('inert', !open);
      drawer.setAttribute('role', 'dialog');
      drawer.setAttribute('aria-label', '导航菜单');
      if (open) drawer.setAttribute('aria-modal', 'true');
      else drawer.removeAttribute('aria-modal');
    }
    // 抽屉是 header 的直接子节点,只 inert body 的直接子节点会漏掉
    // header 里的导航链接和 #swup 里的正文。沿祖先链逐层把兄弟节点 inert,
    // 只保留抽屉和遮罩。
    if (open && !wasOpen) {
      const mask = document.querySelector('.window-mask');
      const inerted = [];
      let node = drawer;
      while (node && node.parentElement && node !== document.body) {
        const parent = node.parentElement;
        for (const sibling of parent.children) {
          if (sibling === node || sibling === mask || sibling.contains(mask)) continue;
          if (!sibling.inert) {
            sibling.inert = true;
            inerted.push(sibling);
          }
        }
        node = parent;
      }
      window.__cjDrawerInert = inerted;
    } else if (!open && wasOpen) {
      (window.__cjDrawerInert || []).forEach(node => { node.inert = false; });
      window.__cjDrawerInert = [];
    }
    if (bar) {
      bar.setAttribute('aria-expanded', String(open));
      bar.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
    }
    if (open && !wasOpen && drawer) {
      const first = drawer.querySelector('a[href], button');
      if (first) setTimeout(() => first.focus({ preventScroll: true }), 60);
    } else if (!open && wasOpen && bar) {
      bar.focus({ preventScroll: true });
    }
    window.__cjDrawerOpen = open;
  }

  // 搜索按钮随 Swup 换页重建;快捷键提示要每次 init 重新挂
  function decorateSearchTriggers() {
    document.querySelectorAll('.search-popup-trigger').forEach(t => {
      t.setAttribute('aria-keyshortcuts', 'Control+K Meta+K');
      t.setAttribute('title', '搜索文章 (Ctrl K)');
    });
  }

  function initNavA11y() {
    document.querySelectorAll('.search-popup-trigger, .navbar-bar').forEach(el => {
      if (el.dataset.cjA11y) return;
      el.dataset.cjA11y = '1';
      if (!el.getAttribute('aria-label')) {
        el.setAttribute('aria-label', el.classList.contains('navbar-bar') ? '打开菜单' : '搜索');
      }
      // 原生 button 已经有 Enter/Space 行为,不要再加 role/tabindex/keydown
      if (el.tagName === 'BUTTON') return;
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          el.click();
        }
      });
    });

    // Swup 换页会替换 DOM,这里每次都重新同步当前节点;
    // 全局 observer 只注册一次,避免每次换页叠加。
    document.querySelectorAll('.navbar-list a.active, .drawer-navbar-list a.active').forEach(a => {
      a.setAttribute('aria-current', 'page');
    });
    ensureDrawerCloseButton();
    syncDrawerA11y();
    if (!window.__cjDrawerEsc) {
      window.__cjDrawerEsc = true;
      document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || !document.body.classList.contains('navbar-drawer-show')) return;
        document.body.classList.remove('navbar-drawer-show');
        const bar = document.querySelector('.navbar-bar');
        if (bar) bar.focus({ preventScroll: true });
      });
    }
    if (!window.__cjDrawerTrap) {
      window.__cjDrawerTrap = true;
      document.addEventListener('keydown', e => {
        if (e.key !== 'Tab' || !document.body.classList.contains('navbar-drawer-show')) return;
        const drawer = document.querySelector('.navbar-drawer');
        if (!drawer) return;
        const focusables = [...drawer.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter(el => el.getClientRects().length > 0);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!drawer.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      });
    }
    if (!window.__cjDrawerA11yObserver) {
      window.__cjDrawerA11yObserver = new MutationObserver(syncDrawerA11y);
      window.__cjDrawerA11yObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
  }

  function syncAsideA11y() {
    const toc = document.querySelector('.toc-content-container');
    if (!toc) return;
    const open = document.documentElement.classList.contains('aside-open');
    toc.toggleAttribute('inert', !open);
    const toggle = document.querySelector('.page-aside-toggle button') ||
      document.querySelector('.page-aside-toggle');
    if (toggle && toggle.tagName === 'BUTTON') toggle.setAttribute('aria-expanded', String(open));
  }

  function initAsideState() {
    // 主题切换目录后同步预置类,保持与首屏布局一致
    syncAsideA11y();
    if (!window.__cjAsideClick) {
      window.__cjAsideClick = true;
      document.addEventListener('click', e => {
        if (!e.target.closest('.page-aside-toggle')) return;
        setTimeout(() => {
          const container = document.querySelector('.post-page-container');
          document.documentElement.classList.toggle('aside-open', !!container && container.classList.contains('show-toc'));
          syncAsideA11y();
        }, 0);
      });
    }
    if (!window.__cjAsideObserver) {
      window.__cjAsideObserver = new MutationObserver(syncAsideA11y);
      window.__cjAsideObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
  }

  // Live2D 的工具栏由第三方脚本注入,补键盘入口与名称
  function decorateLive2DControls() {
    const toggle = document.getElementById('waifu-toggle');
    if (toggle && !toggle.__cjA11y) {
      toggle.__cjA11y = true;
      toggle.setAttribute('role', 'button');
      toggle.tabIndex = 0;
      toggle.setAttribute('aria-label', '显示或隐藏 Live2D 宠物');
      toggle.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggle.click();
        }
      });
    }
    const labels = {
      hitokoto: '随机一言', asteroids: '小行星', 'switch-model': '切换模型',
      'switch-texture': '切换贴图', photo: '拍照', info: '关于 Live2D', quit: '关闭宠物',
    };
    document.querySelectorAll('#waifu-tool span').forEach(span => {
      if (span.__cjA11y) return;
      span.__cjA11y = true;
      span.setAttribute('role', 'button');
      span.tabIndex = 0;
      const key = (span.id || '').replace('waifu-tool-', '');
      span.setAttribute('aria-label', labels[key] || 'Live2D 工具');
      span.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          span.click();
        }
      });
    });
  }

  function initLive2DRuntime() {
    let waifuA11yTries = 0;
    const waifuA11yTimer = setInterval(() => {
      decorateLive2DControls();
      if (++waifuA11yTries >= 12) clearInterval(waifuA11yTimer);
    }, 500);
    // 模型没有 HitArea,点击画布时手动触发随机动作与表情
    const TAP_MOTIONS = ['Hammer', 'BubbleGum', 'SprayWater', 'OpenCase', 'Selfie', 'SelfieQuick', 'Ketchup'];
    document.addEventListener('click', e => {
      if (e.target.id !== 'live2d') return;
      if (window.__l2dDragMoved) {
        window.__l2dDragMoved = false;
        return;
      }
      const model = getLive2DModel();
      if (!model) return;
      try {
        if (typeof model.startRandomMotion === 'function') {
          model.startRandomMotion(TAP_MOTIONS[Math.floor(Math.random() * TAP_MOTIONS.length)], 3);
        }
        if (typeof model.setRandomExpression === 'function') model.setRandomExpression();
      } catch (err) {}
    });

    attachWaifuVisibilityObserver();

    // 标签页隐藏时停止渲染,回到前台且未被滚动暂停时恢复
    document.addEventListener('visibilitychange', () => {
      if (!window.__l2dApp) return;
      if (document.hidden) {
        try { window.__l2dApp.stop(); } catch (e) {}
        return;
      }
      if (window.__l2dPaused || window.__l2dReducedMotion || window.__l2dNavPaused || window.__l2dThemePaused) return;
      const waifu = document.querySelector('#waifu');
      if (!waifu || !waifu.classList.contains('waifu-active')) return;
      if (window.__l2dApp._drawFrameId == null) {
        try { window.__l2dApp.run(); } catch (e) {}
      }
    });

    // 系统“减少动态效果”切换时同步暂停/恢复
    const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const apply = () => {
      window.__l2dReducedMotion = mq.matches;
      if (mq.matches) {
        try { window.__l2dApp?.stop(); } catch (e) {}
      } else if (window.__l2dApp && !window.__l2dPaused && !window.__l2dNavPaused && !window.__l2dThemePaused && !document.hidden && window.__l2dApp._drawFrameId == null) {
        try { window.__l2dApp.run(); } catch (e) {}
      }
    };
    apply();
    if (mq.addEventListener) mq.addEventListener('change', apply);
    else if (mq.addListener) mq.addListener(apply);
  }

  function initReadingProgress() {
    // 进度条由主题的 updateScrollStyle 维护,这里只处理导航与页脚状态
    let navbarEl = document.querySelector('.navbar-container');
    let footerEl = document.querySelector('footer.footer');
    const update = (fromScroll = false) => {
      const scrollTop = window.scrollY;

      // 滚动方向相关的逻辑都放在 rAF 里:scroll 事件本身只做节流,
      // 避免每个事件都做 DOM 查询 / class 切换。
      if (fromScroll) {
        const prevY = Number.isFinite(window.__cjLastScrollY) ? window.__cjLastScrollY : scrollTop;
        const delta = scrollTop - prevY;
        window.__cjLastScrollY = scrollTop;

        let hideFloats = !!window.__cjFloatsHidden;
        if (scrollTop <= 160 || delta < -8) hideFloats = false;
        else if (scrollTop > 220 && delta > 8) hideFloats = true;
        if (hideFloats !== window.__cjFloatsHidden) {
          window.__cjFloatsHidden = hideFloats;
          document.documentElement.classList.toggle('cj-scroll-down', hideFloats);
        }
      }

      // 文档高度用缓存:load / resize / 字体就绪 / 换页后都会刷新,
      // ResizeObserver 也会兜住图片撑高;不再每次滚动同步读 scrollHeight。
      let maxScroll = (window.__cjScrollHeight || document.documentElement.scrollHeight) - window.innerHeight;
      // 接近真实页底时以真实文档高度为准,不依赖可能过期的缓存区间。
      // 只有这里读取 scrollHeight,避免滚动过程中每帧强制布局。
      const actualMax = document.documentElement.scrollHeight - window.innerHeight;
      if (actualMax - scrollTop <= 150) {
        if (actualMax !== maxScroll) {
          window.__cjScrollHeight = actualMax + window.innerHeight;
          maxScroll = actualMax;
        }
      }

      // Dynamic Island 导航栏:进入用 100px、退出用 40px,避免阈值附近反复抖动
      const navbar = navbarEl && navbarEl.isConnected
        ? navbarEl
        : (navbarEl = document.querySelector('.navbar-container'));
      if (navbar) {
        const scrolled = navbar.classList.contains('scrolled');
        const compact = scrolled ? scrollTop > 40 : scrollTop > 100;
        if (compact !== scrolled) navbar.classList.toggle('scrolled', compact);
      }

      // 页脚:接近底部展开;离开 80px 以上才收回,避免滚动时反复开合
      const footer = footerEl && footerEl.isConnected
        ? footerEl
        : (footerEl = document.querySelector('footer.footer'));
      if (footer) {
        const remaining = maxScroll - scrollTop;
        const atBottom = footer.classList.contains('at-bottom');
        if (maxScroll > 220 && footer.dataset.cjShort === '1') {
          delete footer.dataset.cjShort;
        }
        const shortPage = footer.dataset.cjShort === '1';
        // 触底后页脚变回静态文档流,高度变大;用更大的回退阈值避免抖动。
        // 内容本来就装得下一屏时标记为短页面并保持静态,否则固定胶囊会盖住页尾入口。
        if (!atBottom && (remaining <= 8 || maxScroll <= 220)) {
          if (maxScroll <= 220) footer.dataset.cjShort = '1';
          footer.classList.add('at-bottom');
        } else if (atBottom && !shortPage && remaining > 240) {
          footer.classList.remove('at-bottom');
        }

        // 长页面的固定页脚只作为底部导航:阅读中一律收起,触底才变成静态页脚。
        // 短页面没有可滚动的正文,保持可见。
        const nextAtBottom = footer.classList.contains('at-bottom');
        const shouldHideFooter = !nextAtBottom && maxScroll > 160;
        if (shouldHideFooter !== footer.classList.contains('footer-hidden')) {
          footer.classList.toggle('footer-hidden', shouldHideFooter);
        }
      }

      // 滚动期间暂停 Cubism 渲染,scrollend 或 700ms 空闲后恢复
    };

    let ticking = false;
    let lastScrollAt = 0;
    window.addEventListener('scroll', () => {
      lastScrollAt = performance.now();
      // 暂停 Live2D 不需要等 rAF,而且必须早于 scrollend 的恢复判定
      const l2d = window.__l2dApp;
      const waifu = window.__cjWaifuEl;
      if (l2d && waifu && waifu.classList.contains('waifu-active')) {
        if (!window.__l2dPaused) {
          window.__l2dPaused = true;
          try { l2d.stop(); } catch (e) {}
        }
        clearTimeout(window.__l2dResumeTimer);
        window.__l2dResumeTimer = setTimeout(resumeLive2D, 1200);
      }
      if (!ticking) {
        requestAnimationFrame(() => {
          ticking = false;
          update(true);
        });
        ticking = true;
      }
    }, { passive: true });
    // 连续滚动时 scrollend 可能每帧都触发(尤其程序化 scrollTo),
    // 直接 resume 会让 Live2D 在“暂停-恢复”之间反复空转。
    document.addEventListener('scrollend', () => {
      if (performance.now() - lastScrollAt > 180) resumeLive2D();
    }, { passive: true });
    // 视口变化会同时改变文档高度和可滚动区间;下一帧一并刷新缓存与页脚状态。
    let footerResizeRaf = 0;
    window.addEventListener('resize', () => {
      if (footerResizeRaf) return;
      footerResizeRaf = requestAnimationFrame(() => {
        footerResizeRaf = 0;
        window.__cjScrollHeight = document.documentElement.scrollHeight;
        update();
      });
    }, { passive: true });

    // 首屏不要在 init 里同步读 scrollHeight:这会把整页布局(首页约 200ms)
    // 压在 DOMContentLoaded/首帧的任务里。等首屏渲染完再量。
    const firstMeasure = () => {
      window.__cjScrollHeight = document.documentElement.scrollHeight;
      update();
    };
    if ('requestIdleCallback' in window) requestIdleCallback(firstMeasure, { timeout: 900 });
    else setTimeout(firstMeasure, 300);

    // 图片/画廊加载后文档高度会变;重新算一次,避免短页面的页脚被误收起
    if ('ResizeObserver' in window && !window.__cjFooterObserver) {
      window.__cjFooterObserver = new ResizeObserver(() => {
        window.__cjScrollHeight = document.documentElement.scrollHeight;
        requestAnimationFrame(() => update());
      });
      window.__cjFooterObserver.observe(document.body);
      window.__cjFooterObserver.observe(document.documentElement);
    }
    window.addEventListener('load', () => setTimeout(update, 0), { once: true });
    setTimeout(update, 600);
    setTimeout(update, 1800);

    // SPA 换页后重算页脚状态:长页收起,短页展开
    const attachFooterNav = swup => {
      if (!swup || !swup.hooks || swup.__cjFooterHook) return;
      swup.__cjFooterHook = true;
      swup.hooks.on('page:view', () => {
        window.__cjFooterLastY = 0;
        // 换页后立刻读 scrollHeight 会强制布局,把 Swup 的替换任务拖长。
        // 等页面空闲后再量高度并更新页脚;这期间页脚保持上一页的状态。
        const refreshFooter = () => {
          window.__cjScrollHeight = document.documentElement.scrollHeight;
          update();
        };
        if ('requestIdleCallback' in window) requestIdleCallback(refreshFooter, { timeout: 900 });
        else setTimeout(refreshFooter, 350);
      });
    };
    if (window.swup && window.swup.hooks) attachFooterNav(window.swup);
    else window.addEventListener('redefine:swup:ready', e => attachFooterNav(e.detail && e.detail.swup), { once: true });
  }

  // ============================
  // Scroll height cache — 主题的阅读进度/侧栏工具需要文档高度,
  // 旧实现每次滚动都读 scrollHeight,会强制同步布局。这里在
  // load / resize / 换页空闲时更新一次,滚动期间直接用缓存。
  // ============================
  function updateScrollHeightCache() {
    window.__cjScrollHeight = document.documentElement.scrollHeight;
  }

  function initScrollHeightCache() {
    if (window.__cjScrollHeightInit) return;
    window.__cjScrollHeightInit = true;
    const schedule = () => {
      if (window.__cjScrollHeightRaf) return;
      window.__cjScrollHeightRaf = requestAnimationFrame(() => {
        window.__cjScrollHeightRaf = 0;
        updateScrollHeightCache();
      });
    };
    window.addEventListener('load', () => setTimeout(updateScrollHeightCache, 0), { once: true });
    window.addEventListener('resize', schedule, { passive: true });
    if ('ResizeObserver' in window) {
      try { new ResizeObserver(schedule).observe(document.body); } catch (e) {}
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    const afterNav = () => {
      if ('requestIdleCallback' in window) requestIdleCallback(updateScrollHeightCache, { timeout: 1200 });
      else setTimeout(updateScrollHeightCache, 300);
    };
    const attach = swup => {
      if (!swup || !swup.hooks || swup.__cjHeightHook) return;
      swup.__cjHeightHook = true;
      swup.hooks.on('page:view', afterNav);
    };
    if (window.swup && window.swup.hooks) attach(window.swup);
    else window.addEventListener('redefine:swup:ready', e => attach(e.detail && e.detail.swup), { once: true });
    if ('requestIdleCallback' in window) requestIdleCallback(updateScrollHeightCache, { timeout: 900 });
    else setTimeout(updateScrollHeightCache, 300);
  }

  // ============================
  // Post sidebar — 更新作者卡上的阅读进度环。
  // 卡片本身由构建期脚本写入 HTML,这里只改 SVG 偏移和数字,
  // 不创建/移动任何节点,避免目录区域 CLS。
  // ============================
  function initPostSidebar() {
    if (window.__cjPostSidebar) return;
    window.__cjPostSidebar = true;
    const RING = 2 * Math.PI * 20;
    let raf = 0;
    let fillEl = null;
    let numEl = null;
    let countEl = null;
    let barEl = null;
    let links = [];

    const refresh = () => {
      fillEl = document.querySelector('.post-side-ring-fill');
      numEl = document.querySelector('.post-side-progress-num');
      countEl = document.querySelector('.post-toc-count');
      barEl = document.querySelector('.post-toc-progress span');
      links = [...document.querySelectorAll('.post-toc a.nav-link')];
    };

    const update = () => {
      raf = 0;
      if (fillEl) {
        const docH = window.__cjScrollHeight || document.documentElement.scrollHeight;
        const max = docH - window.innerHeight;
        const percent = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
        fillEl.style.strokeDashoffset = (RING * (1 - percent)).toFixed(2);
        if (numEl) numEl.textContent = String(Math.round(percent * 100));
      }
      if (countEl || barEl) {
        const active = links.find(link => link.classList.contains('active-current')) ||
          links.find(link => link.classList.contains('active'));
        const total = links.length;
        const index = active ? links.indexOf(active) : -1;
        const current = total ? Math.max(1, index + 1) : 0;
        for (const link of links) {
          if (link === active) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
        }
        if (countEl) countEl.textContent = total ? `${current}/${total}` : '';
        if (barEl) barEl.style.width = total ? `${(current / total * 100).toFixed(1)}%` : '0%';
      }
    };

    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    document.addEventListener('click', e => {
      const btn = e.target.closest('.post-side-share');
      if (!btn) return;
      e.preventDefault();
      openCitationMenu(btn);
    }, true);
    const attach = swup => {
      if (!swup || !swup.hooks || swup.__cjSidebarHook) return;
      swup.__cjSidebarHook = true;
      swup.hooks.on('page:view', () => {
        const run = () => { refresh(); update(); };
        if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 500 });
        else setTimeout(run, 120);
      });
    };
    if (window.swup && window.swup.hooks) attach(window.swup);
    else window.addEventListener('redefine:swup:ready', e => attach(e.detail && e.detail.swup), { once: true });
    refresh();
    setTimeout(schedule, 250);
  }

  // ============================
  // Heading anchors — 标题旁复制本节链接
  // ============================
  // 移动端目录:桌面侧栏在手机上被隐藏,这里用原生 details 克隆一份
  function initMobileToc() {
    document.querySelectorAll('.post-toc').forEach(toc => {
      toc.setAttribute('role', 'navigation');
      toc.setAttribute('aria-label', '文章目录');
    });
    const content = document.querySelector('.post-page-container .article-content');
    if (!content || document.querySelector('.mobile-toc')) return;
    const nav = document.querySelector('.post-toc .nav');
    if (!nav) return;
    const details = document.createElement('details');
    details.className = 'mobile-toc';
    details.setAttribute('aria-label', '文章目录');
    const summary = document.createElement('summary');
    summary.textContent = '目录';
    details.appendChild(summary);
    const clone = nav.cloneNode(true);
    clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
    details.appendChild(clone);
    content.parentNode.insertBefore(details, content);
    const syncActive = () => {
      const active = nav.querySelector('a[aria-current="location"], a.active');
      const href = active ? active.getAttribute('href') : '';
      clone.querySelectorAll('a').forEach(link => {
        const on = href && link.getAttribute('href') === href;
        link.classList.toggle('active', on);
        if (on) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    };
    syncActive();
    new MutationObserver(syncActive).observe(nav, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'aria-current'],
    });
    details.addEventListener('click', e => {
      const link = e.target.closest('a');
      if (!link) return;
      details.open = false;
      let id = (link.getAttribute('href') || '').slice(1);
      try { id = decodeURIComponent(id); } catch (err) {}
      const target = document.getElementById(id);
      if (target) {
        target.setAttribute('tabindex', '-1');
        setTimeout(() => target.focus({ preventScroll: true }), 120);
      }
    });
  }

  function initHeadingAnchors() {
    document.querySelectorAll('.article-content h2[id], .article-content h3[id], .article-content h4[id]').forEach(heading => {
      if (heading.querySelector(':scope > .heading-anchor')) return;
      const anchor = document.createElement('a');
      anchor.className = 'heading-anchor';
      anchor.href = '#' + heading.id;
      const headingText = (heading.textContent || '').trim().slice(0, 80);
      const anchorLabel = headingText ? `复制「${headingText}」的链接` : '复制本节链接';
      anchor.title = anchorLabel;
      anchor.setAttribute('aria-label', anchorLabel);
      anchor.innerHTML = '<i class="fa-solid fa-link" aria-hidden="true"></i>';
      anchor.addEventListener('click', () => {
        const url = window.location.origin + window.location.pathname + '#' + encodeURIComponent(heading.id);
        const done = () => showToast('本节链接已复制');
        if (navigator.clipboard && window.isSecureContext) {
          navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done));
        } else {
          fallbackCopy(url, done);
        }
      });
      heading.appendChild(anchor);
    });
    // Hexo 生成的空 headerlink 与我们的锚点重复,移出 Tab 顺序
    document.querySelectorAll('a.headerlink').forEach(link => {
      link.tabIndex = -1;
      link.setAttribute('aria-hidden', 'true');
    });
  }

  // ============================
  // Image viewer / code buttons a11y
  // 主题的图片查看器和复制/折叠按钮只有 click,这里补键盘入口
  // ============================
  function initImageA11y() {
    const selector = '.markdown-body img, .masonry-item img, #shuoshuo-content img';
    const decorate = () => {
      document.querySelectorAll(selector).forEach(img => {
        if (img.closest('.image-viewer-container') || img.dataset.cjA11y) return;
        img.dataset.cjA11y = '1';
        img.tabIndex = 0;
        img.setAttribute('role', 'button');
        const alt = (img.getAttribute('alt') || '图片').trim();
        img.setAttribute('aria-label', '查看大图：' + alt);
        img.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            img.click();
          }
        });
      });
    };
    decorate();
    setTimeout(decorate, 600);

    if (!window.__cjImageClickTracked) {
      window.__cjImageClickTracked = true;
      document.addEventListener('click', e => {
        const img = e.target.closest(selector);
        if (!img || img.closest('.image-viewer-container')) return;
        window.__cjLastImage = img;
        // 主题在 click 里同步打开弹层,下一帧把焦点送到关闭按钮
        const syncCaption = () => {
          const maskNow = document.querySelector('.image-viewer-container.active');
          if (!maskNow) return;
          const viewerImg = maskNow.querySelector('.image-viewer-frame img');
          const fig = img.closest('figure');
          const figcaption = fig && fig.querySelector('figcaption');
          const text = ((figcaption && figcaption.textContent) || img.alt || (viewerImg && viewerImg.alt) || '').trim();
          let cap = maskNow.querySelector('.image-viewer-caption');
          if (!cap) {
            cap = document.createElement('div');
            cap.className = 'image-viewer-caption';
            cap.id = 'image-viewer-caption';
            maskNow.appendChild(cap);
          }
          if (viewerImg) {
            const alt = (viewerImg.alt || '').trim();
            // alt 与说明完全相同时不要再挂 aria-describedby,否则读屏念两遍
            if (text && text !== alt) viewerImg.setAttribute('aria-describedby', 'image-viewer-caption');
            else viewerImg.removeAttribute('aria-describedby');
          }
          cap.textContent = text;
          cap.hidden = !text;
        };

        const focusClose = () => {
          const maskNow = document.querySelector('.image-viewer-container.active');
          if (!maskNow || maskNow.contains(document.activeElement)) return;
          const btn = maskNow.querySelector('.image-viewer-close');
          if (btn) btn.focus({ preventScroll: true });
        };
        setTimeout(() => { syncCaption(); focusClose(); }, 80);
        setTimeout(() => { syncCaption(); focusClose(); }, 320);
        setTimeout(focusClose, 700);
      }, true);
    }

    const mask = document.querySelector('.image-viewer-container');
    if (!mask || mask.__cjFocusObserver) return;
    mask.__cjFocusObserver = true;
    const close = mask.querySelector('.image-viewer-close');
    if (close) {
      close.tabIndex = 0;
      close.setAttribute('role', 'button');
      close.setAttribute('aria-label', '关闭图片查看器');
    }

    // 主题只用 .is-disabled 表示上一张/下一张不可用,按钮本身仍可聚焦、
    // 可点击。把状态同步到原生 disabled,键盘和读屏才不会停在死按钮上。
    if (!mask.__cjNavState) {
      mask.__cjNavState = true;
      const prev = mask.querySelector('.image-viewer-prev');
      const next = mask.querySelector('.image-viewer-next');
      const syncNav = () => {
        const active = mask.classList.contains('active');
        [prev, next].forEach(btn => {
          if (!btn) return;
          const disabled = active && btn.classList.contains('is-disabled');
          if (btn.disabled !== disabled) btn.disabled = disabled;
          if (disabled) btn.setAttribute('aria-disabled', 'true');
          else btn.removeAttribute('aria-disabled');
        });
      };
      new MutationObserver(syncNav).observe(mask, {
        attributes: true,
        subtree: true,
        attributeFilter: ['class'],
      });
      syncNav();
    }

    const syncViewerCaption = () => {
      const viewerImg = mask.querySelector('.image-viewer-frame img');
      if (!viewerImg) return;
      const text = (viewerImg.alt || '').trim();
      let cap = mask.querySelector('.image-viewer-caption');
      if (!cap) {
        cap = document.createElement('div');
        cap.className = 'image-viewer-caption';
        cap.id = 'image-viewer-caption';
        mask.appendChild(cap);
      }
      viewerImg.setAttribute('aria-describedby', 'image-viewer-caption');
      // 说明文字与 alt 相同则去掉关联,避免重复播报
      if (!text || text === (viewerImg.alt || '').trim()) viewerImg.removeAttribute('aria-describedby');
      cap.textContent = text;
      cap.hidden = !text;
    };
    mask.addEventListener('click', e => {
      if (e.target.closest('.image-viewer-prev, .image-viewer-next')) {
        setTimeout(syncViewerCaption, 100);
      }
    });
    if (!mask.__cjSwipe) {
      mask.__cjSwipe = true;
      let startX = 0, startY = 0, tracking = false;
      mask.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) { tracking = false; return; }
        if (e.target.closest('.image-viewer-prev, .image-viewer-next, .image-viewer-close, .image-viewer-exif-panel, .image-viewer-exif-toggle')) {
          tracking = false;
          return;
        }
        tracking = true;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
      }, { passive: true });
      mask.addEventListener('touchend', e => {
        if (!tracking) return;
        tracking = false;
        const touch = e.changedTouches && e.changedTouches[0];
        if (!touch) return;
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        const btn = mask.querySelector(dx > 0 ? '.image-viewer-prev' : '.image-viewer-next');
        if (btn) btn.click();
      }, { passive: true });
    }

    // 双指缩放:换算成主题已有的 wheel 缩放,避免另写一套 transform 状态
    if (!mask.__cjPinch) {
      mask.__cjPinch = true;
      let pinch = null;
      const distance = touches => Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY
      );
      const scaleOf = img => {
        const match = (img.style.transform || '').match(/scale\(([\d.]+)\)/);
        return match ? parseFloat(match[1]) : 1;
      };
      mask.addEventListener('touchstart', e => {
        if (e.touches.length !== 2) return;
        const img = mask.querySelector('.image-viewer-frame img');
        if (!img) return;
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        pinch = { startDistance: distance(e.touches), startScale: scaleOf(img), img, midX, midY };
        // 复用主题的拖拽:缩放后两指平移时,把中点位移喂给 mousedown/mousemove/mouseup
        img.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, cancelable: true, clientX: midX, clientY: midY, button: 0, buttons: 1,
        }));
      }, { passive: true, capture: true });
      mask.addEventListener('touchmove', e => {
        if (!pinch || e.touches.length !== 2 || !pinch.img.isConnected) return;
        e.preventDefault();
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const ratio = distance(e.touches) / pinch.startDistance;
        // 两指距离基本不变 = 平移;有缩放时交给主题的 wheel 缩放,避免两个位移叠加
        if (Math.abs(ratio - 1) < 0.03) {
          pinch.img.dispatchEvent(new MouseEvent('mousemove', {
            bubbles: true, cancelable: true, clientX: midX, clientY: midY, button: 0, buttons: 1,
          }));
          return;
        }
        const target = Math.min(8, Math.max(0.3, pinch.startScale * ratio));
        const current = scaleOf(pinch.img);
        if (Math.abs(target - current) < 0.02) return;
        pinch.img.dispatchEvent(new WheelEvent('wheel', {
          deltaY: (current - target) * 1000,
          clientX: midX,
          clientY: midY,
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
        }));
      }, { passive: false, capture: true });
      const endPinch = e => {
        if (!pinch || e.touches.length >= 2) return;
        const touch = (e.changedTouches && e.changedTouches[0]) || null;
        if (pinch.img && pinch.img.isConnected) {
          const x = pinch.midX;
          const y = pinch.midY;
          pinch.img.dispatchEvent(new MouseEvent('mouseup', {
            bubbles: true, cancelable: true,
            clientX: touch ? touch.clientX : x,
            clientY: touch ? touch.clientY : y,
            button: 0, buttons: 0,
          }));
        }
        pinch = null;
      };
      mask.addEventListener('touchend', endPinch, { passive: true, capture: true });
      mask.addEventListener('touchcancel', endPinch, { passive: true, capture: true });
    }

    // 弹层打开时把 Tab 限制在对话框内,并让背景暂时 inert
    if (!mask.__cjTabTrap) {
      mask.__cjTabTrap = true;
      mask.addEventListener('keydown', e => {
        if (e.key !== 'Tab' || !mask.classList.contains('active')) return;
        const focusables = [...mask.querySelectorAll('button, [href], [tabindex]:not([tabindex="-1"])')]
          .filter(el => !el.disabled && el.getClientRects().length > 0);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      });
    }

    const setBackgroundInert = on => {
      if (on) {
        const nodes = [];
        let node = mask;
        while (node && node !== document.body) {
          const parent = node.parentElement;
          if (!parent) break;
          for (const sibling of parent.children) {
            if (sibling === node || sibling.contains(mask)) continue;
            if (!sibling.inert) {
              sibling.inert = true;
              nodes.push(sibling);
            }
          }
          node = parent;
        }
        window.__cjInertNodes = nodes;
      } else {
        (window.__cjInertNodes || []).forEach(node => { node.inert = false; });
        window.__cjInertNodes = [];
      }
    };

    new MutationObserver(() => {
      if (mask.classList.contains('active')) {
        setBackgroundInert(true);
        requestAnimationFrame(() => {
          const btn = mask.querySelector('.image-viewer-close');
          if (btn && mask.classList.contains('active')) btn.focus({ preventScroll: true });
        });
      } else {
        setBackgroundInert(false);
        if (window.__cjLastImage && window.__cjLastImage.isConnected) {
          window.__cjLastImage.focus({ preventScroll: true });
          window.__cjLastImage = null;
        }
      }
    }).observe(mask, { attributes: true, attributeFilter: ['class'] });
  }

  function announceAction(message) {
    let region = document.getElementById('action-status');
    if (!region) {
      region = document.createElement('div');
      region.id = 'action-status';
      region.className = 'sr-only';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-live', 'polite');
      region.setAttribute('aria-atomic', 'true');
      document.body.appendChild(region);
    }
    region.textContent = '';
    setTimeout(() => { region.textContent = message; }, 60);
  }

  function initCodeButtonsA11y() {
    const figures = [...document.querySelectorAll('.highlight-container')];
    figures.forEach((container, index) => {
      const labelIndex = index + 1;
      const copy = container.querySelector('.copy-button');
      const fold = container.querySelector('.fold-button');

      if (copy && copy.tagName !== 'BUTTON') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = copy.className;
        btn.innerHTML = copy.innerHTML;
        btn.setAttribute('aria-label', `复制第 ${labelIndex} 段代码`);
        btn.addEventListener('click', () => {
          const lines = [...container.querySelectorAll('.code .line')];
          const code = lines.map(line => line.innerText).join('\n');
          const done = () => {
            btn.querySelector('i').className = 'fa-regular fa-check';
            announceAction(`第 ${labelIndex} 段代码已复制`);
            setTimeout(() => {
              btn.querySelector('i').className = 'fa-regular fa-copy';
            }, 1200);
          };
          const failed = () => announceAction('复制失败，请手动选择代码');
          if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(code).then(done).catch(() => fallbackCopy(code, done, failed));
          } else {
            fallbackCopy(code, done, failed);
          }
        });
        copy.replaceWith(btn);
      }

      if (fold && fold.tagName !== 'BUTTON') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = fold.className;
        btn.innerHTML = fold.innerHTML;
        btn.setAttribute('aria-label', `折叠第 ${labelIndex} 段代码`);
        btn.setAttribute('aria-expanded', 'true');
        btn.addEventListener('click', () => {
          const folded = container.classList.toggle('folded');
          btn.querySelector('i').className = folded
            ? 'fa-solid fa-chevron-up'
            : 'fa-solid fa-chevron-down';
          btn.setAttribute('aria-expanded', String(!folded));
          btn.setAttribute('aria-label', `${folded ? '展开' : '折叠'}第 ${labelIndex} 段代码`);
        });
        fold.replaceWith(btn);
      }
    });
  }

  function initCodeLangBadges() {
    const names = {
      js: 'JS', javascript: 'JS', jsx: 'JSX', ts: 'TS', typescript: 'TS', tsx: 'TSX',
      bash: 'Shell', shell: 'Shell', sh: 'Shell', zsh: 'Shell',
      yaml: 'YAML', yml: 'YAML', json: 'JSON', python: 'Python', py: 'Python',
      java: 'Java', html: 'HTML', css: 'CSS', scss: 'SCSS', sql: 'SQL',
      diff: 'Diff', text: 'Text', plaintext: 'Text',
    };
    document.querySelectorAll('.highlight-container').forEach(container => {
      if (container.querySelector('.code-lang')) return;
      const figure = container.querySelector('figure.highlight');
      if (!figure) return;
      const langClass = [...figure.classList].find(cls => names[cls.toLowerCase()]);
      if (!langClass) return;
      const badge = document.createElement('span');
      badge.className = 'code-lang';
      badge.textContent = names[langClass.toLowerCase()];
      badge.setAttribute('aria-hidden', 'true');
      container.appendChild(badge);
    });
  }

  // ============================
  // Code line links — 点行号复制 #cb1-L3，打开链接定位并高亮
  // ============================
  function initCodeLineLinks() {
    const blocks = [...document.querySelectorAll('.highlight-container')];
    blocks.forEach((container, blockIndex) => {
      const codeLines = [...container.querySelectorAll('.code .line')];
      const gutterLines = [...container.querySelectorAll('.gutter .line')];
      codeLines.forEach((line, i) => {
        if (!line.id) line.id = `cb${blockIndex + 1}-L${i + 1}`;
      });
      gutterLines.forEach((gutter, i) => {
        if (gutter.dataset.cjLineLink) return;
        gutter.dataset.cjLineLink = '1';
        gutter.title = `复制第 ${i + 1} 行链接`;
        gutter.addEventListener('click', () => {
          const hash = `#cb${blockIndex + 1}-L${i + 1}`;
          const url = location.origin + location.pathname + hash;
          try { history.replaceState(null, '', hash); } catch (e) {}
          const target = document.getElementById(hash.slice(1));
          if (target) {
            target.classList.add('code-line-target');
            setTimeout(() => target.classList.remove('code-line-target'), 1800);
          }
          const done = () => showToast(`第 ${i + 1} 行链接已复制`);
          if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done));
          } else {
            fallbackCopy(url, done);
          }
        });
      });

      if (!container.dataset.cjLineKb) {
        container.dataset.cjLineKb = '1';
        container.tabIndex = 0;
        container.setAttribute('role', 'group');
        container.setAttribute('aria-label', '代码块：上下方向键选择行，回车复制行链接');
        let active = 0;
        const mark = index => {
          active = Math.max(0, Math.min(codeLines.length - 1, index));
          codeLines.forEach(line => line.classList.remove('code-line-active'));
          const line = codeLines[active];
          if (line) {
            line.classList.add('code-line-active');
            line.scrollIntoView({ block: 'nearest' });
          }
        };
        container.addEventListener('focus', () => mark(active));
        container.addEventListener('keydown', e => {
          if (e.target !== container) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            mark(active + (e.key === 'ArrowDown' ? 1 : -1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            gutterLines[active]?.click();
          }
        });
      }
    });

    const applyHash = () => {
      const match = location.hash.match(/^#cb\d+-L\d+$/);
      if (!match) return;
      const target = document.getElementById(location.hash.slice(1));
      if (!target) return;
      target.classList.add('code-line-target');
      setTimeout(() => target.classList.remove('code-line-target'), 2200);
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    };
    applyHash();
    if (!window.__cjCodeHashTracked) {
      window.__cjCodeHashTracked = true;
      window.addEventListener('hashchange', applyHash);
    }
  }

  // ============================
  // Code fullscreen — 代码块全屏阅读
  // ============================
  function closeCodeFullscreen() {
    document.querySelectorAll('.code-container.code-fullscreen').forEach(el => {
      el.classList.remove('code-fullscreen');
      const parent = el.__cjOriginalParent;
      if (parent && parent.isConnected) {
        const next = el.__cjOriginalNext && el.__cjOriginalNext.isConnected ? el.__cjOriginalNext : null;
        parent.insertBefore(el, next);
      } else {
        el.remove();
      }
      delete el.__cjOriginalParent;
      delete el.__cjOriginalNext;
    });
    document.body.classList.remove('code-fullscreen-open');
    const backdrop = document.querySelector('.code-fullscreen-backdrop');
    if (backdrop) backdrop.remove();
    const hint = document.querySelector('.code-fullscreen-hint');
    if (hint) hint.remove();
    document.querySelectorAll('.code-fullscreen-btn i').forEach(icon => {
      icon.className = 'fa-solid fa-expand';
    });
  }

  function initCodeFullscreen() {
    document.querySelectorAll('.highlight-container').forEach(container => {
      if (container.querySelector('.code-fullscreen-btn')) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-fullscreen-btn';
      btn.setAttribute('aria-label', '全屏查看代码');
      btn.innerHTML = '<i class="fa-solid fa-expand" aria-hidden="true"></i>';
      btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        const code = container.closest('.code-container') || container;
        if (code.classList.contains('code-fullscreen')) {
          closeCodeFullscreen();
          return;
        }
        code.classList.add('code-fullscreen');
        // 文章容器有 transform,position:fixed 会被限制在内容区;
        // 全屏时临时移到 body,关闭时原位插回。
        code.__cjOriginalParent = code.parentNode;
        code.__cjOriginalNext = code.nextSibling;
        document.body.appendChild(code);
        document.body.classList.add('code-fullscreen-open');
        const backdrop = document.createElement('div');
        backdrop.className = 'code-fullscreen-backdrop';
        backdrop.addEventListener('click', closeCodeFullscreen);
        document.body.appendChild(backdrop);
        const hint = document.createElement('div');
        hint.className = 'code-fullscreen-hint';
        hint.textContent = window.matchMedia && window.matchMedia('(hover: none)').matches
          ? '点背景或按钮退出'
          : 'Esc 退出全屏';
        document.body.appendChild(hint);
        btn.querySelector('i').className = 'fa-solid fa-compress';
      });
      container.appendChild(btn);
    });
    if (!window.__cjCodeFullscreenKeys) {
      window.__cjCodeFullscreenKeys = true;
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape') closeCodeFullscreen();
      });
    }
  }

  // ============================
  // Tables — 宽表格放进横向滚动容器,避免移动端撑破正文
  // ============================
  function initTableScroll() {
    document.querySelectorAll('.article-content table, .page-template-content table').forEach(table => {
      if (table.closest('.table-scroll')) return;
      const wrap = document.createElement('div');
      wrap.className = 'table-scroll';
      wrap.setAttribute('role', 'region');
      wrap.setAttribute('aria-label', '表格，可横向滚动');
      wrap.tabIndex = 0;
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
  }

  // ============================
  // Copy link button (article post-tools)
  // ============================
  function showToast(msg) {
    const old = document.querySelector('.custom-toast');
    if (old) old.remove();
    const toast = document.createElement('div');
    toast.className = 'custom-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.textContent = msg;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, 1800);
  }

  function initCopyLink() {
    const list = document.querySelector('.article-tools-list');
    if (!list || list.querySelector('.copy-link-btn')) return;

    const copy = () => {
      const url = window.location.href;
      const done = () => showToast('链接已复制');
      const failed = () => showToast('复制失败，请手动复制');
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(url).then(done).catch(() => fallbackCopy(url, done, failed));
      } else {
        fallbackCopy(url, done, failed);
      }
    };

    const li = document.createElement('li');
    li.className = 'copy-link-item';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-link-btn cj-tool-btn';
    btn.title = '复制文章链接';
    btn.setAttribute('aria-label', '复制文章链接');
    btn.innerHTML = '<i class="fa-solid fa-link" aria-hidden="true"></i>';
    btn.addEventListener('click', copy);
    li.appendChild(btn);
    list.appendChild(li);
  }

  function fallbackCopy(text, done, failed) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    if (ok) done();
    else if (failed) failed();
  }

  // ============================
  // Copy Markdown — 侧栏按钮直接复制文章 Markdown 原文
  // ============================
  function initCopyMarkdown() {
    if (window.__cjCopyMdTracked) return;
    window.__cjCopyMdTracked = true;
    document.addEventListener('click', e => {
      const btn = e.target.closest('.post-side-copy-md');
      if (!btn) return;
      e.preventDefault();
      const url = btn.dataset.mdUrl;
      if (!url) return;
      fetch(url, { cache: 'no-store' })
        .then(res => {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.text();
        })
        .then(text => {
          const done = () => {
            showToast('Markdown 已复制');
            announceAction('Markdown 原文已复制');
            const icon = btn.querySelector('i');
            if (icon) {
              icon.className = 'fa-regular fa-check';
              setTimeout(() => { icon.className = 'fa-regular fa-copy'; }, 1200);
            }
          };
          const failed = () => showToast('复制失败，请打开 Markdown 原文');
          if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done, failed));
          } else {
            fallbackCopy(text, done, failed);
          }
        })
        .catch(() => showToast('复制失败，请打开 Markdown 原文'));
    });
  }

  // ============================
  // Seasonal theme — 默认横幅随明暗变化,也可手动选择四季
  // ============================
  const SEASON_ICONS = { spring: '🌸', summer: '🌻', autumn: '🍂', winter: '❄️' };
  const SEASON_NAMES = { spring: '春季', summer: '夏季', autumn: '秋季', winter: '冬季' };
  const SEASON_BANNERS = {
    spring: '/images/banner-spring.webp',
    summer: '/images/banner-summer.webp',
    autumn: '/images/banner-autumn.webp',
    winter: '/images/banner-winter.webp',
  };

  // 和构建期注入的 srcset 保持一致;季节切换时 srcset 也要换,
  // 否则浏览器会继续按旧的 srcset 选图,img.src 改了也不会生效。
  function bannerSrcset(url) {
    const base = url.replace(/\.webp$/, '');
    return base + '-960.webp 960w, ' + base + '-1280.webp 1280w, ' + url + ' 1920w';
  }

  function setBannerSrc(img, url) {
    img.srcset = bannerSrcset(url);
    img.src = url;
  }

  function effectiveSeason() {
    const saved = storageGet('blog-season');
    return SEASON_NAMES[saved] ? saved : 'auto';
  }

  function applySeason(season) {
    // 自动 = 浅色太空站 + 深色雨夜;手动季节 = 固定横幅 + 对应配色
    const isAuto = season === 'auto';
    document.documentElement.dataset.season = isAuto ? 'auto' : season;

    if (!isAuto) {
      // 季节 banner:直接换 src。浏览器会保持旧图显示直到新图加载完成,
      // 天然平滑无空白;已缓存(预加载)的图立即切换。
      const url = SEASON_BANNERS[season];
      if (url) {
        document.querySelectorAll('.home-banner-background img').forEach(img => {
          setBannerSrc(img, url);
          img.style.display = '';
        });
        document.querySelectorAll('.home-banner-background').forEach(div => {
          // img 子节点已经按 srcset 选好尺寸,再给容器设背景会重复下载原图
          if (!div.querySelector('img')) div.style.backgroundImage = 'url(' + url + ')';
        });
      }
    } else {
      // 自动模式:还原配置默认 banner(亮色=太空城市,暗色=赛博雨夜)
      document.querySelectorAll('.home-banner-background img').forEach(img => {
        const isDarkImg = img.classList.contains('dark:block');
        setBannerSrc(img, isDarkImg
          ? '/images/banner-dark.webp'
          : '/images/banner-light.webp');
      });
      document.querySelectorAll('.home-banner-background').forEach(div => {
        div.style.backgroundImage = '';
      });
    }

    // 同步导航栏按钮状态
    document.querySelectorAll('.nb-opt[data-season]').forEach(el => {
      const selected = el.dataset.season === season;
      el.classList.toggle('active', selected);
      el.setAttribute('aria-pressed', String(selected));
    });
    const btn = document.querySelector('.nb-theme-btn');
    if (btn) btn.textContent = season === 'auto' ? '🍀' : SEASON_ICONS[season];
  }

  // 预加载全部季节 banner:只在首页、且用户打开季节菜单时才触发
  let seasonBannersPreloaded = false;
  function preloadSeasonBanners() {
    if (seasonBannersPreloaded) return;
    if (!document.querySelector('.home-banner-background')) return;
    seasonBannersPreloaded = true;
    // 按当前视口/DPR 预加载会被真正选中的那一档,避免手机上先拉
    // 1920 原图、切过去又拉 1280 变体的双份流量
    const need = Math.round(window.innerWidth * (window.devicePixelRatio || 1));
    const pick = url => {
      const base = url.replace(/\.webp$/, '');
      if (need <= 960) return base + '-960.webp';
      if (need <= 1280) return base + '-1280.webp';
      return url;
    };
    const loaded = {};
    Object.values(SEASON_BANNERS).forEach(url => {
      const target = pick(url);
      if (loaded[target]) return;
      loaded[target] = true;
      const img = new Image();
      img.src = target;
    });
  }

  function initSeason() {
    applySeason(effectiveSeason());
  }

  // ============================
  // Theme switcher — 导航栏季节下拉 + 手电筒 + 秒表(移植自旧版)
  // ============================
  function initThemeSwitcher() {
    // 换页后导航栏会被整体替换;旧秒表 interval 必须停掉,
    // document 级关闭逻辑只注册一次并每次查询当前控件。
    clearInterval(window.__cjTimerInterval);
    window.__cjTimerInterval = null;
    if (!window.__cjNavControlsGlobal) {
      window.__cjNavControlsGlobal = true;
      document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        const controls = document.querySelector('.nb-controls');
        if (!controls) return;
        const dropdown = controls.querySelector('.nb-dropdown');
        const themeBtn = controls.querySelector('.nb-theme-btn');
        if (dropdown && dropdown.classList.contains('show')) {
          e.preventDefault();
          dropdown.classList.remove('show');
          if (themeBtn) {
            themeBtn.setAttribute('aria-expanded', 'false');
            themeBtn.focus({ preventScroll: true });
          }
          return;
        }
        const panel = controls.querySelector('.nb-timer-panel');
        const timerBtn = controls.querySelector('.nb-timer-btn');
        if (panel && panel.classList.contains('show')) {
          e.preventDefault();
          panel.classList.remove('show');
          if (timerBtn) {
            timerBtn.setAttribute('aria-expanded', 'false');
            timerBtn.focus({ preventScroll: true });
          }
        }
      });
      document.addEventListener('click', e => {
        // 只处理真实用户点击。APlayer 初始化时会自己 click 一次图标,
        // 那种合成事件不应该把刚打开的季节菜单关掉。
        if (!e.isTrusted) return;
        const controls = document.querySelector('.nb-controls');
        if (!controls) return;
        const dropdown = controls.querySelector('.nb-dropdown');
        const themeBtn = controls.querySelector('.nb-theme-btn');
        if (dropdown && themeBtn && !e.target.closest('.nb-theme-btn') && !e.target.closest('.nb-dropdown')) {
          dropdown.classList.remove('show');
          themeBtn.setAttribute('aria-expanded', 'false');
        }
        const panel = controls.querySelector('.nb-timer-panel');
        const timerBtn = controls.querySelector('.nb-timer-btn');
        if (panel && timerBtn && !panel.contains(e.target) && !e.target.closest('.nb-timer-btn')) {
          panel.classList.remove('show');
          timerBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }
    const navbar = document.querySelector('.navbar-content');
    if (!navbar) return;
    if (navbar.querySelector('.nb-controls')) {
      navbar.classList.add('has-nb-controls');
      return;
    }

    const current = effectiveSeason();
    const controls = document.createElement('div');
    controls.className = 'nb-controls';
    controls.innerHTML = `
      <button type="button" class="nb-dark-btn tool-dark-light-toggle" title="切换明暗模式" aria-label="切换明暗模式"><i class="fa-regular fa-moon" aria-hidden="true"></i></button>
      <button type="button" class="nb-theme-btn" title="选择配色与横幅" aria-label="选择配色与横幅" aria-haspopup="true" aria-expanded="false">${current === 'auto' ? '🍀' : SEASON_ICONS[current]}</button>
      <div class="nb-dropdown">
        <button type="button" class="nb-opt${current === 'auto' ? ' active' : ''}" data-season="auto" aria-pressed="${current === 'auto'}"><span>🍀</span><span class="nb-opt-copy"><span>默认（跟随明暗）</span><small>浅色太空站，深色雨夜</small></span></button>
        ${Object.keys(SEASON_ICONS).map(s =>
          `<button type="button" class="nb-opt${current === s ? ' active' : ''}" data-season="${s}" aria-pressed="${current === s}"><span>${SEASON_ICONS[s]}</span><span>${SEASON_NAMES[s]}</span></button>`
        ).join('')}
        <div class="nb-div"></div>
        <button type="button" class="nb-opt flashlight-opt"><span>🔦</span><span>管中窥豹</span></button>
        <button type="button" class="nb-opt nb-music-action" aria-pressed="false"><span class="nb-music-icon">🎵</span><span class="nb-music-label">音乐</span></button>
      </div>
      <button type="button" class="nb-timer-btn" title="计时器" aria-label="计时器" aria-haspopup="true" aria-expanded="false">⏱</button>
      <div class="nb-timer-panel">
        <div class="nb-timer-time" id="nbTimerTime">00:00:00</div>
        <div class="nb-timer-btns">
          <button type="button" id="nbStart">开始</button>
          <button type="button" id="nbPause" style="display:none">暂停</button>
          <button type="button" id="nbReset">重置</button>
        </div>
      </div>`;
    navbar.classList.add('has-nb-controls');
    navbar.appendChild(controls);

    // 主题下拉
    const dropdown = controls.querySelector('.nb-dropdown');
    const themeBtn = controls.querySelector('.nb-theme-btn');
    const setDropdown = open => {
      dropdown.classList.toggle('show', open);
      themeBtn.setAttribute('aria-expanded', String(open));
    };
    themeBtn.addEventListener('click', e => {
      e.stopPropagation();
      const timerPanel = controls.querySelector('.nb-timer-panel');
      if (timerPanel) timerPanel.classList.remove('show');
      controls.querySelector('.nb-timer-btn')?.setAttribute('aria-expanded', 'false');
      preloadSeasonBanners();
      setDropdown(!dropdown.classList.contains('show'));
    });
    themeBtn.addEventListener('pointerenter', preloadSeasonBanners);
    controls.querySelectorAll('.nb-opt').forEach(opt => {
      opt.addEventListener('click', e => {
        e.stopPropagation();
        if (opt.classList.contains('nb-music-action')) {
          handleCompactMusic(opt);
          setDropdown(false);
          themeBtn.focus({ preventScroll: true });
          return;
        }
        if (opt.classList.contains('flashlight-opt')) {
          toggleFlashlight();
          setDropdown(false);
          themeBtn.focus({ preventScroll: true });
          return;
        }
        storageSet('blog-season', opt.dataset.season);
        const rect = opt.getBoundingClientRect();
        switchTheme(() => applySeason(opt.dataset.season), rect.left + rect.width / 2, rect.top + rect.height / 2);
        setDropdown(false);
        themeBtn.focus({ preventScroll: true });
      });
    });

    // 秒表
    const timerPanel = controls.querySelector('.nb-timer-panel');
    const timerTime = controls.querySelector('#nbTimerTime');
    const startBtn = controls.querySelector('#nbStart');
    const pauseBtn = controls.querySelector('#nbPause');
    const resetBtn = controls.querySelector('#nbReset');
    let seconds = 0;

    function fmt(s) {
      return String(Math.floor(s / 3600)).padStart(2, '0') + ':' +
             String(Math.floor((s % 3600) / 60)).padStart(2, '0') + ':' +
             String(s % 60).padStart(2, '0');
    }
    controls.querySelector('.nb-timer-btn').addEventListener('click', e => {
      e.stopPropagation();
      setDropdown(false);
      const open = timerPanel.classList.toggle('show');
      e.currentTarget.setAttribute('aria-expanded', String(open));
    });
    startBtn.addEventListener('click', () => {
      window.__cjTimerInterval = setInterval(() => { seconds++; timerTime.textContent = fmt(seconds); }, 1000);
      startBtn.style.display = 'none'; pauseBtn.style.display = '';
      pauseBtn.focus({ preventScroll: true });
    });
    pauseBtn.addEventListener('click', () => {
      clearInterval(window.__cjTimerInterval);
      window.__cjTimerInterval = null;
      startBtn.style.display = ''; pauseBtn.style.display = 'none';
      startBtn.focus({ preventScroll: true });
    });
    resetBtn.addEventListener('click', () => {
      clearInterval(window.__cjTimerInterval);
      window.__cjTimerInterval = null;
      seconds = 0;
      timerTime.textContent = '00:00:00';
      startBtn.style.display = ''; pauseBtn.style.display = 'none';
    });
    syncMobileMusic();
    updateThemeControls(document.documentElement.classList.contains('dark'));
  }

  // ============================
  // Flashlight — 管中窥豹
  // ============================
  function toggleFlashlight() {
    const body = document.body;
    // 脚本实例会随 swup 换页重建,handler 挂到 window 上才能跨实例清理
    if (window.__cjFlashlightHandler) {
      document.removeEventListener('mousemove', window.__cjFlashlightHandler);
      window.__cjFlashlightHandler = null;
    }
    if (body.classList.contains('flashlight-mode')) {
      body.classList.remove('flashlight-mode');
      const el = document.querySelector('.flashlight-overlay');
      if (el) el.remove();
      storageSet('blog-flashlight', 'false');
    } else {
      body.classList.add('flashlight-mode');
      const el = document.createElement('div');
      el.className = 'flashlight-overlay';
      document.body.appendChild(el);
      window.__cjFlashlightHandler = function(e) {
        el.style.setProperty('--fx', e.clientX + 'px');
        el.style.setProperty('--fy', e.clientY + 'px');
      };
      document.addEventListener('mousemove', window.__cjFlashlightHandler);
      storageSet('blog-flashlight', 'true');
      showToast('管中窥豹已开启 — 再点 🍀 按钮退出');
    }
    document.querySelectorAll('.flashlight-opt').forEach(el => {
      el.classList.toggle('active', body.classList.contains('flashlight-mode'));
    });
  }

  // ============================
  // Scroll reveal — 滚动进入视口动画
  // 文章标题/图片/代码块/引用/表格 + 相关阅读 + 项目卡片等,
  // 进入视口时淡入上移,一次性动画,不重复触发
  // ============================
  function initReveal() {
    if (!('IntersectionObserver' in window)) return;
    // 只给卡片类元素做入场,正文标题/代码/表格保持始终可见:
    // 锚点跳转和复制按钮不能落在 opacity:0 的内容上。
    const targets = document.querySelectorAll(
      '.related-post-item, .project-card, .friends-link-container .group, ' +
      '.series-index-card, .archive-series-card, .post-series-card'
    );
    if (targets.length === 0) return;

    // 先一次性读完所有位置,再统一写 class。旧实现边读边写:
    // 每次 classList.add 都会让下一次 getBoundingClientRect 强制重新布局,
    // 长文章上这一轮实测 129-175ms。读写分离后只有一次布局。
    const aboveFold = new Array(targets.length);
    for (let i = 0; i < targets.length; i++) {
      const el = targets[i];
      if (el.dataset.reveal) {
        aboveFold[i] = null;
        continue;
      }
      // 首屏内已经可见的元素直接显示,不要再等 0.3s 入场——
      // 否则进文章页时标题/首段会先空白一下,观感像“慢半拍”。
      const rect = el.getBoundingClientRect();
      aboveFold[i] = rect.top < window.innerHeight && rect.bottom > 0;
    }
    for (let i = 0; i < targets.length; i++) {
      const el = targets[i];
      if (aboveFold[i] === null) continue;
      el.dataset.reveal = '1';
      el.classList.add('reveal');
      if (aboveFold[i]) el.classList.add('reveal-visible');
    }

    if (window.__cjRevealObserver) window.__cjRevealObserver.disconnect();
    const obs = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add('reveal-visible');
          obs.unobserve(e.target);
        }
      });
    }, { threshold: 0, rootMargin: '0px 0px -36px 0px' });

    targets.forEach(el => {
      if (!el.classList.contains('reveal-visible')) obs.observe(el);
    });
    window.__cjRevealObserver = obs;
  }


  // ============================
  // Mouse follower — 发光跟随点
  // ============================
  function initMouseFollower() {
    if ('ontouchstart' in window) return;
    if (window.matchMedia && (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    )) return;
    if (document.querySelector('.mouse-follower')) return;
    const follower = document.createElement('div');
    follower.className = 'mouse-follower';
    document.body.appendChild(follower);

    let mouseX = 0, mouseY = 0;
    let followerX = 0, followerY = 0;
    let initialized = false;
    let rafId = null;
    let idleTimer = 0;

    function animate() {
      followerX += (mouseX - followerX) * 0.14;
      followerY += (mouseY - followerY) * 0.14;
      follower.style.transform = `translate(${followerX - 16}px, ${followerY - 16}px)`;
      // 追到目标后停止 rAF,鼠标再次移动时重启
      const moving = Math.abs(mouseX - followerX) > 0.25 || Math.abs(mouseY - followerY) > 0.25;
      rafId = moving ? requestAnimationFrame(animate) : null;
    }

    function hide() {
      clearTimeout(idleTimer);
      idleTimer = 0;
      follower.classList.remove('is-active');
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    document.addEventListener('pointermove', e => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      mouseX = e.clientX;
      mouseY = e.clientY;
      if (!initialized) {
        initialized = true;
        followerX = mouseX;
        followerY = mouseY;
        follower.style.transform = `translate(${followerX - 16}px, ${followerY - 16}px)`;
      } else if (!rafId) {
        rafId = requestAnimationFrame(animate);
      }
      follower.classList.add('is-active');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => follower.classList.remove('is-active'), 650);
    }, { passive: true });

    document.addEventListener('mouseleave', hide);
    window.addEventListener('blur', hide);
  }

  // ============================
  // Article stats — 阅读数 + 点赞(本地存储)
  // ============================
  // 点赞/取消赞 — document 级事件委托(旧版 initLikeHandler 方式)
  // 一次绑定全站生效,swup 换页后无需重新绑定
  function initLikeHandler() {
    document.addEventListener('click', e => {
      const btn = e.target.closest('.like-btn');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();

      const href = btn.dataset.href;
      const likeKey = 'likes_' + href;
      const likedKey = 'liked_' + href;
      let likes = parseInt(storageGet(likeKey, '0'), 10) || 0;
      const isLiked = storageGet(likedKey) === 'true';

      if (isLiked) {
        likes = Math.max(0, likes - 1);
        storageRemove(likedKey);
        btn.classList.remove('liked');
      } else {
        likes++;
        storageSet(likedKey, 'true');
        btn.classList.add('liked');
      }
      storageSet(likeKey, likes);
      const iconClass = 'fa-' + (isLiked ? 'regular' : 'solid') + ' fa-heart';
      // 构建期输出的统计行有独立的数字节点,只改文本,不重建整块
      const countEl = btn.querySelector('.stat-likes');
      if (countEl) {
        const icon = btn.querySelector('i');
        if (icon) icon.className = iconClass;
        countEl.textContent = String(likes);
      } else {
        const suffix = btn.closest('.post-page-stats') ? ' 个赞' : '';
        btn.innerHTML = '<i class="' + iconClass + '"></i> ' + likes + suffix;
      }
      if (!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', '点赞这篇文章');
      btn.setAttribute('aria-pressed', String(!isLiked));
    });
  }

  // 首页卡片:渲染浏览数 + 点赞
  function initArticleStats() {
    document.querySelectorAll('.home-article-item').forEach(card => {
      const titleEl = card.querySelector('.home-article-title a');
      if (!titleEl || card.querySelector('.article-stats')) return;
      const href = titleEl.getAttribute('href');
      if (!href) return;

      const viewKey = 'views_' + href;
      const views = parseInt(storageGet(viewKey, '0'), 10) || 0;
      const likeKey = 'likes_' + href;
      const likes = parseInt(storageGet(likeKey, '0'), 10) || 0;
      const isLiked = storageGet('liked_' + href) === 'true';

      const statsDiv = document.createElement('div');
      statsDiv.className = 'article-stats';
      statsDiv.innerHTML =
        '<span class="stat-item"><i class="fa-regular fa-eye"></i> ' + views + '</span>' +
        '<button class="like-btn ' + (isLiked ? 'liked' : '') + '" type="button"' +
        ' data-href="' + href + '" aria-label="点赞这篇文章"' +
        ' aria-pressed="' + String(isLiked) + '">' +
        '<i class="fa-' + (isLiked ? 'solid' : 'regular') + ' fa-heart"></i> ' + likes + '</button>';

      const metaContainer = card.querySelector('.home-article-meta-info-container');
      if (metaContainer) metaContainer.appendChild(statsDiv);
    });
  }

  // 文章页:渲染阅读数 + 点赞(阅读数 +1)
  // 统计行由构建期模板输出(见 scripts/theme-patch.js),首屏已有占位;
  // 这里只更新数字和点赞状态,不再插入节点,避免文章头部 CLS。
  function initPostStats() {
    if (!document.querySelector('.post-page-container')) return;
    const postTitle = document.querySelector('.article-title');
    if (!postTitle) return;
    const path = window.location.pathname;

    const viewKey = 'views_' + path;
    // 同一次页面停留里 init 只应计数一次;SPA 重新进入该路径仍会 +1
    const alreadyCounted = window.__cjStatsPath === path;
    let views = parseInt(storageGet(viewKey, '0'), 10) || 0;
    if (!alreadyCounted) {
      views += 1;
      storageSet(viewKey, views);
      window.__cjStatsPath = path;
    }

    const likeKey = 'likes_' + path;
    const likes = parseInt(storageGet(likeKey, '0'), 10) || 0;
    const isLiked = storageGet('liked_' + path) === 'true';

    let statsDiv = document.querySelector('.post-page-stats');
    if (!statsDiv) {
      // 兜底:模板没有带统计行时(旧缓存/其他模板分支)才插入一次
      statsDiv = document.createElement('div');
      statsDiv.className = 'article-stats post-page-stats';
      statsDiv.innerHTML =
        '<span class="stat-item"><i class="fa-regular fa-eye"></i> <span class="stat-views">0</span> 次阅读</span>' +
        '<button class="like-btn" type="button"><i class="fa-regular fa-heart"></i> <span class="stat-likes">0</span> 个赞</button>';
      const metaInfo = document.querySelector('.article-header .meta-info') || document.querySelector('.article-header-meta-info .meta-info');
      if (metaInfo) metaInfo.parentNode.insertBefore(statsDiv, metaInfo.nextSibling);
      else postTitle.parentNode.insertBefore(statsDiv, postTitle.nextSibling);
    }

    const viewsEl = statsDiv.querySelector('.stat-views');
    if (viewsEl) {
      viewsEl.textContent = String(views);
    } else {
      const statItem = statsDiv.querySelector('.stat-item');
      if (statItem) statItem.innerHTML = '<i class="fa-regular fa-eye"></i> ' + views + ' 次阅读';
    }

    const btn = statsDiv.querySelector('.like-btn');
    if (btn) {
      btn.dataset.href = path;
      btn.classList.toggle('liked', isLiked);
      btn.setAttribute('aria-pressed', String(isLiked));
      const countEl = btn.querySelector('.stat-likes');
      if (countEl) {
        countEl.textContent = String(likes);
        const icon = btn.querySelector('i');
        if (icon) icon.className = 'fa-' + (isLiked ? 'solid' : 'regular') + ' fa-heart';
      } else {
        btn.innerHTML = '<i class="fa-' + (isLiked ? 'solid' : 'regular') + ' fa-heart"></i> ' + likes + ' 个赞';
      }
    }
  }

  // ============================
  // Related posts (frontend render)
  // 数据源:构建时生成的 /related-data.json
  // ============================
  const RELATED_COVERS = {
    前端开发: '/images/cover-design.webp',
    后端开发: '/images/cover-code.webp',
    算法与数据结构: '/images/cover-algorithm.webp',
    开发工具: '/images/cover-git.webp',
    项目实战: '/images/cover-code.webp',
    技术思考: '/images/cover-tech.webp',
    生活随笔: '/images/cover-tech.webp',
    学习笔记: '/images/cover-tech.webp',
  };
  const RELATED_PLACEHOLDER = '/images/cover-tech.webp';

  function initRelatedPosts() {
    const content = document.querySelector('.article-content');
    if (!content) return;
    // swup 页面切换后可能重复执行,已渲染则跳过
    if (content.parentElement.querySelector('.related-posts')) {
      restorePendingPopScroll();
      return;
    }

    const currentPath = window.location.pathname.replace(/\/+$/, '') + '/';

    // 先插入等高占位,避免 fetch 返回后把下方版权/评论整体推移造成 CLS
    const wrapper = document.createElement('div');
    wrapper.className = 'related-posts related-loading';
    wrapper.innerHTML = `
      <div class="related-posts-header">
        <h2 class="related-posts-title">相关阅读</h2>
        <span class="related-posts-hint">同一主题下的文章</span>
      </div>
      <div class="related-posts-list" aria-hidden="true">
        ${[0, 1, 2].map(() => `<div class="related-post-item related-post-skeleton">
          <div class="related-post-cover"></div>
          <div class="related-post-info"><div class="related-post-title">&nbsp;</div><div class="related-post-meta">&nbsp;</div></div>
        </div>`).join('')}
      </div>`;
    const seriesCard = content.parentElement.querySelector('.post-series-card');
    (seriesCard || content).after(wrapper);

    function render(list) {
      wrapper.className = 'related-posts';
      wrapper.innerHTML = `
        <div class="related-posts-header">
          <h2 class="related-posts-title">相关阅读</h2>
          <span class="related-posts-hint">同一主题下的文章</span>
        </div>
        <div class="related-posts-list">
          ${list.map(p => {
            const cover = p.cover || RELATED_COVERS[p.categories[0]] || RELATED_PLACEHOLDER;
            const href = p.path.startsWith('/') ? p.path : '/' + p.path;
            return `<a class="related-post-item" href="${esc(href)}" title="${esc(p.title)}">
              <div class="related-post-cover" style="background-image:url('${esc(cover)}')"></div>
              <div class="related-post-info">
                <div class="related-post-title">${esc(p.title)}</div>
                <div class="related-post-meta"><span>${esc(p.categories[0] || '')}</span>${p.date ? ' · ' + p.date : ''}</div>
              </div>
            </a>`;
          }).join('')}
        </div>`;
    }

    function relatedFor(all, current) {
      const curTags = new Set(current.tags);
      const curCats = new Set(current.categories);
      const curDate = new Date(current.date).getTime();

      const scored = all
        .filter(p => p.path !== current.path)
        .map(p => {
          const tags = new Set(p.tags);
          const cats = new Set(p.categories);
          const inter = [...curTags].filter(t => tags.has(t));
          let score = inter.length * 3;
          if ([...curCats].some(c => cats.has(c))) score += 1;
          const days = Math.abs(new Date(p.date).getTime() - curDate) / 86400000;
          if (score > 0 && days <= 90) score += 0.5;
          return { post: p, score };
        })
        .sort((a, b) => b.score - a.score || b.post.date.localeCompare(a.post.date));

      let picks = scored.filter(x => x.score > 0).slice(0, 3);
      // 不足 3 篇时用最新文章补齐
      for (const s of scored) {
        if (picks.length >= 3) break;
        if (!picks.some(x => x.post.path === s.post.path)) picks.push(s);
      }
      return picks.slice(0, 3).map(s => s.post);
    }

    fetch('/related-data.json', { cache: 'force-cache' })
      .then(res => res.json())
      .then(all => {
        const current = all.find(p => currentPath.includes(p.path));
        if (!current) { wrapper.remove(); restorePendingPopScroll(); return; }
        const picks = relatedFor(all, current);
        if (picks.length > 0) render(picks);
        else wrapper.remove();
        restorePendingPopScroll();
      })
      .catch(() => { wrapper.remove(); restorePendingPopScroll(); });
  }

  // ============================
  // GitHub projects showcase
  // ============================
  function initGithubProjects() {
    const container = document.getElementById('github-projects');
    if (!container) return;

    const CACHE_KEY = 'gh-projects-cache-v1';
    const CACHE_TTL = 60 * 60 * 1000; // 1 hour

    function render(repos) {
      container.innerHTML = repos.map(repo => {
        const lang = repo.language ? `<span class="project-card-lang">${repo.language}</span>` : '';
        const desc = repo.description || '这个仓库没有写描述。';
        const stars = repo.stargazers_count > 0
          ? `<span class="project-card-stars"><i class="fa-solid fa-star"></i>${repo.stargazers_count}</span>` : '';
        const forks = repo.forks_count > 0
          ? `<span><i class="fa-solid fa-code-fork"></i>${repo.forks_count}</span>` : '';
        const updated = `<span><i class="fa-regular fa-clock"></i>${repo.updated_at.slice(0, 10)}</span>`;
        return `
        <a class="project-card" href="${repo.html_url}" target="_blank" rel="noopener noreferrer">
          <div class="project-card-header">
            <div class="project-card-name">
              <i class="fa-brands fa-github"></i>
              <span class="project-repo-name">${repo.name}</span>
            </div>
            ${lang}
          </div>
          <div class="project-card-desc">${esc(desc)}</div>
          <div class="project-card-meta">
            ${stars}${forks}${updated}
          </div>
        </a>`;
      }).join('');
    }

    // 优先用缓存,避免 GitHub API 限流
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (cached && Date.now() - cached.time < CACHE_TTL) {
        render(cached.repos);
        return;
      }
    } catch (e) {}

    const url = 'https://api.github.com/users/sijie-Z/repos?sort=updated&per_page=30&type=source';
    fetch(url, { headers: { 'Accept': 'application/vnd.github+json' } })
      .then(res => {
        if (!res.ok) throw new Error('GitHub API ' + res.status);
        return res.json();
      })
      .then(repos => {
        // 过滤:非 fork、有描述或有过 star、非纯学习仓库
        const interesting = repos
          .filter(r => !r.fork && (r.stargazers_count > 0 || r.description))
          .filter(r => !/^\./.test(r.name))
          .slice(0, 10);
        render(interesting);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ time: Date.now(), repos: interesting }));
        } catch (e) {}
      })
      .catch(err => {
        container.innerHTML = `<div class="projects-error">GitHub 项目加载失败(<span>${esc(err.message)}</span>)。可前往 <a href="https://github.com/sijie-Z" target="_blank" rel="noopener noreferrer">github.com/sijie-Z</a> 查看。</div>`;
      });
  }

  // ============================
  // Initialize all features
  // ============================
  function initSideToolA11y() {
    const top = document.querySelector('.tool-scroll-to-top');
    if (!top || top.dataset.cjA11y) return;
    top.dataset.cjA11y = '1';
    top.setAttribute('role', 'button');
    top.setAttribute('tabindex', '0');
    top.setAttribute('aria-label', '回到顶部');
    top.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        top.click();
      }
    });
  }

  function init() {
    if (window.Odometer && window.Odometer.options) {
      window.Odometer.options.auto = false;
    }
    closeCodeFullscreen();
    document.documentElement.classList.remove('cj-scroll-down');
    window.__cjFloatsHidden = false;
    window.__cjLastScrollY = window.scrollY;
    // 全局监听在整个会话只注册一次(脚本每次换页都会重新执行)
    onceGlobal('smoothScroll', initSmoothScroll);
    onceGlobal('keyboard', initKeyboardShortcuts);
    onceGlobal('marginNotes', initMarginNotes);
    onceGlobal('linkPreviews', initLinkPreviews);
    onceGlobal('mathCopy', initMathCopy);
    onceGlobal('footnotePreview', initFootnotePreview);
    onceGlobal('readingPrefs', initReadingPrefs);
    onceGlobal('citationMenu', initCitationMenu);
    applyReadingPrefs();
    initExternalLinks();
    initAplayerA11y();
    initGiscusA11y();
    onceGlobal('readingProgress', initReadingProgress);
    onceGlobal('readingResume', initReadingResume);
    onceGlobal('scrollHeightCache', initScrollHeightCache);
    onceGlobal('postSidebar', initPostSidebar);
    initGithubProjects();
    initCopyLink();
    initCopyMarkdown();
    initRelatedPosts();
    initSeason();
    initThemeSwitcher();
    initMusicToggle();
    syncBannerTheme();
    // 表格、锚点、滚动入场都不赶在首屏/换页的同一个任务里完成:
    // 先让内容可见,再延后改 DOM 和读位置,避免强制布局把首屏拖长。
    requestAnimationFrame(() => {
      setTimeout(() => {
        initTableScroll();
        initHeadingAnchors();
        initReveal();
        initCodeFullscreen();
        initCodeButtonsA11y();
        initCodeLangBadges();
        initCodeLineLinks();
      }, 60);
    });
    onceGlobal('themeToggle', initThemeToggle);
    onceGlobal('live2dRuntime', initLive2DRuntime);
    initPetToggle();
    initAsideState();
    initMobileToc();
    initImageA11y();
    initNavA11y();
    initSideToolA11y();
    decorateSearchTriggers();
    observeSearchClose();
    onceGlobal('searchNav', initSearchNavGlobals);
    onceGlobal('searchFocus', initSearchFocus);
    initSearchOverlayInert();
    onceGlobal('swupNavPause', initSwupNavPause);
    initMouseFollower();
    initArticleStats();
    initPostStats();
    onceGlobal('like', initLikeHandler);
  }

  // Run on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // data-swup-reload-script 会让本脚本在每次换页时重新执行并调用 init(),
  // 不要再注册 swup 钩子,否则 init 会随换页次数线性叠加。

  // ============================
  // View Transition 主题切换(参考 ericterminal)
  // startViewTransition 快照页面 → ready 后 clip-path 圆形扩散
  // ============================
  function rippleAnim(x, y) {
    const vw = window.innerWidth, vh = window.innerHeight;
    if (!vw || !vh) return;
    const maxR = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y)) + 60;
    const dur = 300;  // 主题切换控制在 300ms 内,避免整页快照拖慢交互
    const clip = [
      'circle(0px at ' + x + 'px ' + y + 'px)',
      'circle(' + maxR + 'px at ' + x + 'px ' + y + 'px)'
    ];
    try {
      const anim = document.documentElement.animate(
        { clipPath: clip },
        {
          duration: dur,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)'
        }
      );
      return anim.finished.catch(() => undefined);
    } catch (e) {
      return Promise.resolve();
    }
  }

  function themeMotionState() {
    return window.__cjThemeMotion = window.__cjThemeMotion || {
      epoch: 0,
      active: null,
      desiredDark: document.documentElement.classList.contains('dark'),
    };
  }

  function resumeLive2DAfterTheme() {
    window.__l2dThemePaused = false;
    if (window.__l2dPaused || window.__l2dReducedMotion || window.__l2dNavPaused || document.hidden) return;
    const waifu = document.querySelector('#waifu');
    if (!waifu || !waifu.classList.contains('waifu-active') || waifu.classList.contains('waifu-hidden')) return;
    if (window.__l2dApp && window.__l2dApp._drawFrameId == null) {
      try { window.__l2dApp.run(); } catch (e) {}
    }
  }

  function finishThemeMotion(active) {
    const state = themeMotionState();
    if (state.active !== active) return;
    state.active = null;
    state.desiredDark = document.documentElement.classList.contains('dark');
    document.documentElement.removeAttribute('data-theme-switching');
    resumeLive2DAfterTheme();
  }

  function switchTheme(applyFn, x, y) {
    const state = themeMotionState();
    const token = ++state.epoch;

    // 快照回调可能延迟到下一次点击之后。旧动画立即收尾,最后一次选择同步落地。
    if (state.active) {
      const active = state.active;
      active.token = token;
      try { active.vt.skipTransition(); } catch (e) {}
      applyFn();
      return;
    }

    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof document.startViewTransition !== 'function') {
      applyFn();
      return;
    }

    document.documentElement.setAttribute('data-theme-switching', 'ripple');
    window.__l2dThemePaused = true;
    try { window.__l2dApp?.stop(); } catch (e) {}
    const active = { token, vt: null, ripple: null };
    try {
      active.vt = document.startViewTransition(() => {
        if (state.epoch !== token) return;
        applyFn();
      });
    } catch (e) {
      document.documentElement.removeAttribute('data-theme-switching');
      applyFn();
      resumeLive2DAfterTheme();
      return;
    }
    state.active = active;
    active.ripple = active.vt.ready.then(() => {
      if (state.epoch !== token || state.active !== active || active.token !== token) return;
      return rippleAnim(x, y);
    }).catch(() => undefined);
    Promise.allSettled([active.vt.finished, active.ripple]).then(() => finishThemeMotion(active));
  }

  // 暗色横幅延迟到真正需要时再下载
  function syncBannerTheme() {
    // 手动季节模式下 applySeason 已经把亮/暗两张图都换成季节图,
    // 不能被主题的 data-src 回退图覆盖。
    if (effectiveSeason() !== 'auto') return;
    const img = document.querySelector('img[data-src*="banner-dark"]');
    if (!img) return;
    const darkMode = document.documentElement.classList.contains('dark');
    if (!darkMode || !img.dataset.src) return;
    if (img.getAttribute('src') !== img.dataset.src) {
      img.src = img.dataset.src;
      if (img.dataset.srcset) img.srcset = img.dataset.srcset;
    }
  }

  function updateThemeControls(dark) {
    const label = dark ? '切换到浅色模式' : '切换到深色模式';
    document.querySelectorAll('.tool-dark-light-toggle').forEach(control => {
      const icon = control.querySelector('i');
      if (icon) icon.className = dark ? 'fa-regular fa-brightness' : 'fa-regular fa-moon';
      if (control.tagName === 'BUTTON') {
        control.setAttribute('aria-label', label);
        control.title = label;
      }
    });
  }

  // 手动切明暗(与 Redefine 的 enableDarkMode/enableLightMode 等效)
  function toggleDarkManually(dark) {
    const html = document.documentElement;
    const body = document.body;
    if (dark) {
      html.classList.remove('light');
      html.classList.add('dark');
      body.classList.remove('light-mode');
      body.classList.add('dark-mode');
    } else {
      html.classList.remove('dark');
      html.classList.add('light');
      body.classList.remove('dark-mode');
      body.classList.add('light-mode');
    }
    updateThemeControls(dark);
    try {
      const key = 'REDEFINE-THEME-STATUS';
      const st = JSON.parse(localStorage.getItem(key) || '{}');
      st.isDark = dark;
      localStorage.setItem(key, JSON.stringify(st));
    } catch (e) {}
    syncBannerTheme();
    // giscus 主题跟随(主题用的是 iframe postMessage,没有 window.giscus 全局)
    const giscusFrame = document.querySelector('iframe.giscus-frame');
    if (giscusFrame && giscusFrame.contentWindow) {
      try {
        giscusFrame.contentWindow.postMessage(
          { giscus: { setConfig: { theme: dark ? 'dark' : 'light' } } },
          'https://giscus.app'
        );
      } catch (e) {}
    }
  }

  // 始终在捕获阶段接管,避免 Redefine 与延迟快照各自切换一次。
  function initThemeToggle() {
    const html = document.documentElement;
    const state = themeMotionState();
    document.addEventListener('click', e => {
      const btn = e.target.closest('.tool-dark-light-toggle');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (!state.active) state.desiredDark = html.classList.contains('dark');
      const next = !state.desiredDark;
      state.desiredDark = next;
      const rect = (!e.clientX && !e.clientY) ? btn.getBoundingClientRect() : null;
      const x = e.clientX || (rect ? rect.left + rect.width / 2 : window.innerWidth / 2);
      const y = e.clientY || (rect ? rect.top + rect.height / 2 : window.innerHeight / 2);
      switchTheme(() => toggleDarkManually(next), x, y);
    }, true);
  }

})();
