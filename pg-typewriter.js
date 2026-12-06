(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgTypewriter = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  function create({element, getSpeed, onDone} = {}) {
    if (!element) throw new TypeError('element is required');
    const doc = element.ownerDocument;
    const live = element.closest && element.closest('[aria-live]');
    let timer = null, typing = false, full = '', parts = [], index = 0;
    let oldBusy, oldLiveBusy;
    function attr(node, name, value) {
      if (!node) return;
      if (value === null) node.removeAttribute(name); else node.setAttribute(name, value);
    }
    function restore() {
      attr(element, 'aria-busy', oldBusy);
      attr(live, 'aria-busy', oldLiveBusy);
      // Keep the complete text available as the accessible name.
      attr(element, 'aria-label', full);
    }
    function cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (typing) { typing = false; restore(); }
    }
    function finish() {
      if (!typing) return;
      if (timer !== null) clearTimeout(timer);
      timer = null; typing = false; element.textContent = full; restore();
      if (typeof onDone === 'function') onDone();
    }
    function show(value) {
      cancel(); full = String(value == null ? '' : value);
      oldBusy = element.getAttribute('aria-busy');
      oldLiveBusy = live && live.getAttribute('aria-busy');
      let speed; try { speed = Number(typeof getSpeed === 'function' ? getSpeed() : 0); } catch (_) { speed = 0; }
      let reduced = false;
      try { reduced = !!(root && root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) {}
      if (!Number.isFinite(speed) || speed <= 0 || reduced || (doc && doc.hidden) || !full) {
        element.textContent = full; attr(element, 'aria-label', full);
        if (typeof onDone === 'function') onDone(); return;
      }
      if (typeof Intl !== 'undefined' && Intl.Segmenter) parts = Array.from(new Intl.Segmenter(undefined, {granularity:'grapheme'}).segment(full), x => x.segment);
      else {
        parts = [];
        for (const c of Array.from(full)) {
          if (parts.length && (/\p{Mark}|[\u200d\ufe0e\ufe0f\u{1f3fb}-\u{1f3ff}]/u.test(c) || parts[parts.length - 1].endsWith('\u200d'))) parts[parts.length - 1] += c;
          else parts.push(c);
        }
      }
      index = 0; typing = true;
      attr(live, 'aria-busy', 'true'); attr(element, 'aria-busy', 'true');
      attr(element, 'aria-label', full); element.textContent = '';
      function step() {
        if (!typing) return;
        if (doc && doc.hidden) { finish(); return; }
        const part = parts[index++]; element.textContent += part;
        if (index === parts.length) { finish(); return; }
        timer = setTimeout(step, 1000 / speed + (/[、。！？…]/u.test(part) ? 150 : 0));
      }
      timer = setTimeout(step, 1000 / speed);
    }
    if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', () => { if (doc.hidden) finish(); });
    return {show, finish, cancel, isTyping: () => typing};
  }
  return {create};
});
