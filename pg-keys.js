(() => {
  'use strict';
  const text = (key, fallback, vars = {}) => {
    if (window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };

  let shortcuts = {};
  let live, timer;
  function clearNotice() { clearTimeout(timer); timer = null; if (live) { live.hidden = true; live.textContent = ''; } }
  function announce(message) {
    if (!live) return;
    live.textContent = message;
    live.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { live.hidden = true; live.textContent = ''; }, window.PgSystem && typeof window.PgSystem.get === 'function' ? window.PgSystem.get('notice_duration_ms', 4500) : 4500);
  }
  function setup({ canUse }) {
    const resolved = window.PgReader.resolveShortcuts();
    shortcuts = {...resolved.shortcuts};
    // PgReader が追加キーを含めて順に解決する。
    resolved.duplicates.forEach(item => console.warn(`\u30b7\u30e7\u30fc\u30c8\u30ab\u30c3\u30c8\u304c\u91cd\u8907\u3057\u3066\u3044\u307e\u3059: ${item.name} (${item.key}) \u306f\u7121\u52b9\u3067\u3059`));
    const enabled = !window.PgSystem || typeof window.PgSystem.get !== 'function' || window.PgSystem.get('enable_shortcuts', true);
    const game = document.getElementById('game');
    const stack = document.createElement('div');
    stack.className = 'pg-notice-stack';
    live = document.createElement('div');
    live.id = 'pgAutoNotice';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    live.hidden = true;
    stack.append(document.getElementById('autoWarning'), document.getElementById('saveNotice'), live);
    game.append(stack);
    const topbar = game.querySelector('.topbar');
    const dialogue = document.getElementById('dialogue');
    const toggle = document.getElementById('eventImageOnly');
    const position = () => {
      const box = game.getBoundingClientRect();
      const visible = el => !el.hidden && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length;
      let top = visible(topbar) ? topbar.getBoundingClientRect().bottom - box.top : 0;
      if (visible(toggle) && !dialogue.contains(toggle)) top = Math.max(top, toggle.getBoundingClientRect().bottom - box.top);
      const bottom = visible(dialogue) ? dialogue.getBoundingClientRect().top - box.top : box.height;
      top = Math.max(0, top + 8);
      stack.style.top = `${top}px`;
      stack.style.maxHeight = `${Math.max(0, bottom - top - 8)}px`;
    };
    let frame = 0;
    const requestPosition = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(position); };
    if (window.ResizeObserver) { const observer = new ResizeObserver(requestPosition); [game, topbar, dialogue, toggle].forEach(el => observer.observe(el)); }
    new MutationObserver(requestPosition).observe(game, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(requestPosition).observe(toggle, { attributes: true, attributeFilter: ['hidden', 'style'] });
    window.addEventListener('resize', requestPosition);
    requestPosition();
    if (!enabled) return;
    Object.entries(shortcuts).forEach(([key, [id]]) => {
      const button = document.getElementById(id);
      if (!button) return;
      const name = id === 'autoButton' && button.firstElementChild ? button.firstElementChild.textContent.trimEnd() : button.textContent;
      button.title = text("shortcut.title", "{{name}}（{{key}}）", {name, key: key.toUpperCase()});
      button.setAttribute('aria-keyshortcuts', key.toUpperCase());
    });
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || event.altKey || event.ctrlKey || event.metaKey || (event.shiftKey && /^[a-z]$/i.test(event.key))) return;
      const target = event.target;
      if (target instanceof Element && (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') || target.isContentEditable)) return;
      const entry = shortcuts[event.key.toLowerCase()];
      if (!entry || !canUse(entry[0])) return;
      const button = document.getElementById(entry[0]);
      if (!button || button.disabled || button.hidden || button.closest('[inert]') || getComputedStyle(button).visibility === 'hidden') return;
      const collapsed = !button.getClientRects().length && button.closest('#moreTools');
      if (!button.getClientRects().length && !collapsed) return;
      event.preventDefault();
      if (!collapsed) button.focus({ preventScroll: true });
      button.click();
    });
  }
  window.PgKeys = { setup, announce, clearNotice };
})();
