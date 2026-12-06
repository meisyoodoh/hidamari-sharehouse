(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgSettei = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  // 設定集：画像シートの kind が settei の画像を、人物ごと・区分ごとに並べて見せる。
  // id の決まり：settei_<人物id>_<区分>_<名前>。区分は view（立ち姿）・face（表情）・wear（衣装）。決まりに合わない id は「そのほか」に入る。
  const KINDS = [['view'], ['face'], ['wear'], ['other']];
  function translate(text,key,fallback,vars={}) { try { if (typeof text === 'function') return String(text(key,fallback,vars)); } catch (_) {} return fallback.replace(/\{\{([\w.-]+)\}\}/g,(m,k)=>Object.prototype.hasOwnProperty.call(vars,k)?String(vars[k]):m); }
  // ローカルの相対パスだけを通す（外部通信を起こさない）。
  function safePath(value) {
    const src = String(value == null ? '' : value).trim();
    if (!src || /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(src) || /[\x00-\x1f\x7f?#\\%]/.test(src) || src.split('/').some(part => part === '..')) return '';
    return src;
  }
  // 画像の一覧から、人物ごとの設定集を組み立てる。人物の並びは登場人物の順、画像の並びは画像シートの順。
  function build(images, characters) {
    const people = (Array.isArray(characters) ? characters : []).filter(c => c && c.id != null).map(c => ({id:String(c.id), name:String(c.name || c.id)}));
    const ids = people.map(p => p.id).sort((a,b) => b.length - a.length), byId = new Map(), order = [];
    for (const image of Array.isArray(images) ? images : []) {
      if (!image || image.kind !== 'settei' || image.id == null) continue;
      const src = safePath(image.path); if (!src) continue;
      const id = String(image.id), rest = id.replace(/^settei_/, '');
      const owner = ids.find(x => rest === x || rest.startsWith(x + '_')) || '';
      const tail = owner ? rest.slice(owner.length + 1) : rest, kind = (KINDS.find(k => k[0] !== 'other' && (tail === k[0] || tail.startsWith(k[0] + '_'))) || KINDS[3])[0];
      if (!byId.has(owner)) { byId.set(owner, {id:owner, name:owner ? people.find(p => p.id === owner).name : '', groups:new Map(), count:0}); order.push(owner); }
      const person = byId.get(owner); if (!person.groups.has(kind)) person.groups.set(kind, []);
      person.groups.get(kind).push({id, src, label:String(image.description || '').trim() || id, kind}); person.count++;
    }
    const rank = id => { const i = people.findIndex(p => p.id === id); return i < 0 ? people.length : i; };
    return order.sort((a,b) => rank(a) - rank(b)).map(id => { const p = byId.get(id); return {id:p.id, name:p.name, count:p.count, groups:KINDS.filter(k => p.groups.has(k[0])).map(k => ({kind:k[0], items:p.groups.get(k[0])}))}; });
  }
  function create({game, images = [], characters = [], text, onOpen, onClose} = {}) {
    const doc = game && game.ownerDocument || root && root.document, people = build(images, characters);
    const t = (k,f,v) => translate(text,k,f,v), call = fn => { try { if (typeof fn === 'function') fn(); } catch (_) {} };
    const kindName = kind => kind === 'view' ? t('settei.kind_view', '立ち姿') : kind === 'face' ? t('settei.kind_face', '表情') : kind === 'wear' ? t('settei.kind_wear', '衣装') : t('settei.kind_other', 'そのほか');
    let overlay = null, focusReturn = null, current = 0, viewing = null, tabs, body, viewer, bigImage, caption, status, lastThumb = null;
    const el = (tag, cls, value) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (value != null) e.textContent = value; return e; };
    const button = (label, cls, action) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', action); return b; };
    const personName = p => p.name || t('settei.unknown_person', '人物の決まっていない画像');
    const flat = () => people[current] ? people[current].groups.flatMap(g => g.items) : [];
    function renderList() {
      const person = people[current]; body.replaceChildren();
      Array.from(tabs.children).forEach((b, i) => { b.setAttribute('aria-pressed', String(i === current)); });
      if (!person) { body.appendChild(el('p', 'pg-settei-empty', t('settei.empty', '設定集の画像はまだありません。'))); return; }
      for (const group of person.groups) {
        const section = el('section', 'pg-settei-group'); section.appendChild(el('h3', 'pg-settei-kind', t('settei.kind_count', '{{kind}}（{{count}} 枚）', {kind:kindName(group.kind), count:group.items.length})));
        const grid = el('div', 'pg-settei-grid');
        for (const item of group.items) {
          const thumb = button('', 'pg-settei-thumb', () => { lastThumb = thumb; openViewer(item.id); });
          thumb.setAttribute('aria-label', t('settei.thumb_label', '{{kind}}：{{label}} を大きく見る', {kind:kindName(group.kind), label:item.label}));
          const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = item.src;
          img.addEventListener('error', () => { thumb.classList.add('pg-settei-missing'); img.hidden = true; });
          thumb.append(img, el('span', 'pg-settei-label', item.label)); grid.appendChild(thumb);
        }
        section.appendChild(grid); body.appendChild(section);
      }
      body.scrollTop = 0;
    }
    function showViewer() {
      const list = flat(), index = list.findIndex(x => x.id === viewing), item = list[index]; if (!item) { closeViewer(); return; }
      status.textContent = ''; bigImage.hidden = false; bigImage.alt = t('settei.image_alt', '{{name}} の{{kind}}：{{label}}', {name:personName(people[current]), kind:kindName(item.kind), label:item.label});
      bigImage.onerror = () => { bigImage.hidden = true; status.textContent = t('settei.failed', '画像を読み込めませんでした'); };
      bigImage.src = item.src;
      caption.textContent = t('settei.caption', '{{name}}　{{kind}}：{{label}}　{{current}} / {{total}}', {name:personName(people[current]), kind:kindName(item.kind), label:item.label, current:index + 1, total:list.length});
    }
    function openViewer(id) { viewing = id; viewer.hidden = false; body.hidden = tabs.hidden = true; showViewer(); const b = viewer.querySelector('.pg-settei-back'); if (b) b.focus(); }
    function closeViewer() { if (viewing === null) return; viewing = null; viewer.hidden = true; body.hidden = tabs.hidden = false; bigImage.removeAttribute('src'); if (lastThumb && lastThumb.isConnected) lastThumb.focus(); }
    function move(step) { const list = flat(); if (!list.length || viewing === null) return; const i = list.findIndex(x => x.id === viewing); viewing = list[(i + step + list.length) % list.length].id; showViewer(); }
    function select(index) { if (index < 0 || index >= people.length) return; current = index; renderList(); }
    function focusable() { return Array.from(overlay.querySelectorAll('button')).filter(b => !b.disabled && !b.hidden && !b.closest('[hidden]')); }
    function key(event) {
      if (!overlay) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (viewing !== null) closeViewer(); else close(); }
      else if (viewing !== null && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) { event.preventDefault(); event.stopPropagation(); move(event.key === 'ArrowLeft' ? -1 : 1); }
      else if (event.key === 'Tab') {
        const list = focusable(); if (!list.length) { event.preventDefault(); return; }
        const i = list.indexOf(doc.activeElement);
        if (event.shiftKey && i <= 0) { event.preventDefault(); list[list.length - 1].focus(); }
        else if (!event.shiftKey && (i < 0 || i === list.length - 1)) { event.preventDefault(); list[0].focus(); }
      }
    }
    function close() {
      if (!overlay) return; doc.removeEventListener('keydown', key, true); const old = overlay; overlay = null; viewing = null; old.remove(); call(onClose);
      if (focusReturn && typeof focusReturn.focus === 'function') { try { focusReturn.focus(); } catch (_) {} }
    }
    function open(personId) {
      if (overlay || !doc || !game || typeof game.appendChild !== 'function') return;
      focusReturn = doc.activeElement; viewing = null; lastThumb = null;
      const wanted = people.findIndex(p => p.id === String(personId == null ? '' : personId)); if (wanted >= 0) current = wanted; if (current >= people.length) current = 0;
      overlay = el('div', 'pg-settei'); overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', t('settei.label', '設定集'));
      const head = el('div', 'pg-settei-head'); head.appendChild(el('h2', 'pg-settei-title', t('settei.label', '設定集')));
      const closeButton = button(t('settei.close', '閉じる'), 'pg-settei-close', close); head.appendChild(closeButton);
      tabs = el('div', 'pg-settei-tabs'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', t('settei.people', '人物を選ぶ'));
      people.forEach((p, i) => { const b = button(t('settei.person', '{{name}}（{{count}}）', {name:personName(p), count:p.count}), 'pg-settei-tab', () => select(i)); b.setAttribute('aria-pressed', 'false'); tabs.appendChild(b); });
      body = el('div', 'pg-settei-body');
      viewer = el('div', 'pg-settei-viewer'); viewer.hidden = true;
      bigImage = el('img', 'pg-settei-image'); bigImage.addEventListener('click', event => { const r = bigImage.getBoundingClientRect(); move(event.clientX < r.left + r.width / 2 ? -1 : 1); });
      caption = el('p', 'pg-settei-caption'); status = el('p', 'pg-settei-status'); status.setAttribute('role', 'status');
      const controls = el('div', 'pg-settei-controls');
      controls.append(button(t('settei.previous', '前へ'), 'pg-settei-step', () => move(-1)), button(t('settei.back', '一覧へ戻る'), 'pg-settei-back', closeViewer), button(t('settei.next', '次へ'), 'pg-settei-step', () => move(1)));
      viewer.append(bigImage, caption, status, controls);
      overlay.append(head, tabs, body, viewer); game.appendChild(overlay); doc.addEventListener('keydown', key, true);
      renderList(); (tabs.children[current] || closeButton).focus(); call(onOpen);
    }
    return {open, close, isOpen:() => !!overlay, count:() => people.reduce((n, p) => n + p.count, 0), people:() => people.map(p => ({id:p.id, name:p.name, count:p.count}))};
  }
  return {build, create, safePath};
});
