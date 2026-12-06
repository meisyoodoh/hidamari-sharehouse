(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgSide = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  // おまけの物語：side-data.js（おまけ物語.xlsx から作る）を、本編とは別の画面で読む。本編の進み具合・好感度・結末には関わらない。
  const STORAGE_KEY = 'sharehouse-side-v1';
  function translate(text,key,fallback,vars={}) { try { if (typeof text === 'function') return String(text(key,fallback,vars)); } catch (_) {} return fallback.replace(/\{\{([\w.-]+)\}\}/g,(m,k)=>Object.prototype.hasOwnProperty.call(vars,k)?String(vars[k]):m); }
  // ローカルの相対パスだけを通す（外部通信を起こさない）。
  function safePath(value) {
    const src = String(value == null ? '' : value).trim();
    if (!src || /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(src) || /[\x00-\x1f\x7f?#\\%]/.test(src) || src.split('/').some(part => part === '..')) return '';
    return src;
  }
  // データを確かめて、読める形にする。使えなければ null。
  function build(story) {
    if (!story || typeof story !== 'object' || !story.lines || typeof story.lines !== 'object') return null;
    const lines = new Map();
    for (const [id, raw] of Object.entries(story.lines)) {
      if (!raw || typeof raw.t !== 'string') continue;
      lines.set(id, {id, chapter:String(raw.c || ''), speaker:String(raw.s || ''), text:raw.t, image:String(raw.i || ''), next:String(raw.n || ''), options:Array.isArray(raw.o) ? raw.o.filter(o => o && o.l && o.n).map(o => ({label:String(o.l), next:String(o.n)})) : []});
    }
    for (const line of lines.values()) { if (line.next && !lines.has(line.next)) line.next = ''; line.options = line.options.filter(o => lines.has(o.next)); }
    const start = lines.has(String(story.start)) ? String(story.start) : '';
    if (!start) return null;
    const images = new Map();
    for (const [id, raw] of Object.entries(story.images || {})) { const src = safePath(raw && raw.path); if (src) images.set(id, {src, description:String(raw.description || '')}); }
    const chapters = (Array.isArray(story.chapters) ? story.chapters : []).filter(c => c && lines.has(String(c.start))).map(c => ({id:String(c.id), group:String(c.group || ''), title:String(c.title || c.id), start:String(c.start)}));
    return {title:String(story.title || ''), description:String(story.description || ''), start, lines, images, chapters};
  }
  function create({game, story, characters = [], text, storage, onOpen, onClose} = {}) {
    const doc = game && game.ownerDocument || root && root.document, model = build(story);
    const t = (k,f,v) => translate(text,k,f,v), call = fn => { try { if (typeof fn === 'function') fn(); } catch (_) {} };
    const names = new Map((Array.isArray(characters) ? characters : []).filter(c => c && c.id != null).map(c => [String(c.id), String(c.name || c.id)]));
    const show = value => String(value == null ? '' : value).replace(/\{\{([\w-]+)\}\}/g, (m, id) => names.has(id) ? names.get(id) : m);
    const store = storage === undefined ? (() => { try { return root && root.localStorage; } catch (_) { return null; } })() : storage;
    function load() { try { const v = JSON.parse(store.getItem(STORAGE_KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (_) { return {}; } }
    function save() { try { store.setItem(STORAGE_KEY, JSON.stringify({line:finished ? '' : current, read:Array.from(read)})); } catch (_) {} }
    let overlay = null, focusReturn = null, current = '', finished = false, trail = [], read = new Set(), listOpen = false;
    let chapterLabel, image, speaker, body, choices, nextButton, prevButton, reader, list, listButton, endBox;
    const el = (tag, cls, value) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (value != null) e.textContent = value; return e; };
    const button = (label, cls, action) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', action); return b; };
    const chapterOf = id => model.chapters.find(c => c.id === id);
    function render() {
      const line = model.lines.get(current); if (!line) return;
      const ch = chapterOf(line.chapter); chapterLabel.textContent = ch ? t('side.chapter', '{{group}}　{{title}}', {group:ch.group, title:ch.title}) : '';
      if (ch) read.add(ch.id);
      const pic = model.images.get(line.image);
      if (pic) { if (image.getAttribute('src') !== pic.src) { image.hidden = false; image.src = pic.src; } image.alt = pic.description; } else { image.hidden = true; image.removeAttribute('src'); }
      speaker.textContent = line.speaker ? show('{{' + line.speaker + '}}') : ''; speaker.hidden = !line.speaker;
      body.textContent = show(line.text); choices.replaceChildren(); endBox.hidden = true;
      const ending = !line.options.length && !line.next;
      for (const option of line.options) choices.appendChild(button(show(option.label), 'pg-side-choice', () => go(option.next)));
      choices.hidden = !line.options.length; nextButton.hidden = !!line.options.length; prevButton.disabled = !trail.length;
      nextButton.textContent = ending ? t('side.finish', 'おしまい') : t('side.next', '次へ');
      save();
      const target = line.options.length ? choices.firstChild : nextButton; if (target && !listOpen) target.focus();
    }
    function go(id) { if (!model.lines.has(id)) return; trail.push(current); if (trail.length > 300) trail.shift(); current = id; finished = false; render(); }
    function next() { const line = model.lines.get(current); if (!line || line.options.length) return; if (line.next) go(line.next); else finish(); }
    function previous() { if (!trail.length) return; current = trail.pop(); finished = false; render(); }
    function finish() { finished = true; save(); endBox.hidden = false; nextButton.hidden = true; choices.hidden = true; const b = endBox.querySelector('button'); if (b) b.focus(); }
    function jump(id) { trail = []; current = id; finished = false; toggleList(false); render(); }
    function renderList() {
      list.replaceChildren(); list.appendChild(el('p', 'pg-side-about', model.description));
      const top = el('div', 'pg-side-list-top');
      const saved = load().line; if (saved && model.lines.has(saved) && saved !== current) top.appendChild(button(t('side.resume', 'つづきから'), 'pg-side-jump', () => jump(saved)));
      top.appendChild(button(t('side.restart', '最初から読む'), 'pg-side-jump', () => jump(model.start))); list.appendChild(top);
      let group = null, row = null;
      for (const ch of model.chapters) {
        if (ch.group !== group) { group = ch.group; list.appendChild(el('h3', 'pg-side-group', group)); row = el('div', 'pg-side-chapters'); list.appendChild(row); }
        const b = button(read.has(ch.id) ? t('side.chapter_read', '{{title}}（既読）', {title:ch.title}) : ch.title, 'pg-side-jump', () => jump(ch.start)); row.appendChild(b);
      }
    }
    function toggleList(open) {
      listOpen = open; list.hidden = !open; reader.hidden = open; listButton.textContent = open ? t('side.back_to_story', '物語へ戻る') : t('side.chapters', '章を選ぶ');
      if (open) { renderList(); const b = list.querySelector('button'); if (b) b.focus(); } else if (overlay) { const line = model.lines.get(current); const target = finished ? endBox.querySelector('button') : line && line.options.length ? choices.firstChild : nextButton; if (target) target.focus(); }
    }
    function focusable() { return Array.from(overlay.querySelectorAll('button')).filter(b => !b.disabled && !b.hidden && !b.closest('[hidden]')); }
    function key(event) {
      if (!overlay) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (listOpen) toggleList(false); else close(); }
      else if (!listOpen && event.key === 'ArrowRight') { event.preventDefault(); event.stopPropagation(); if (!finished) next(); }
      else if (!listOpen && event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); previous(); }
      else if (event.key === 'Tab') {
        const items = focusable(); if (!items.length) { event.preventDefault(); return; }
        const i = items.indexOf(doc.activeElement);
        if (event.shiftKey && i <= 0) { event.preventDefault(); items[items.length - 1].focus(); }
        else if (!event.shiftKey && (i < 0 || i === items.length - 1)) { event.preventDefault(); items[0].focus(); }
      }
    }
    function close() {
      if (!overlay) return; doc.removeEventListener('keydown', key, true); save(); const old = overlay; overlay = null; old.remove(); call(onClose);
      if (focusReturn && typeof focusReturn.focus === 'function') { try { focusReturn.focus(); } catch (_) {} }
    }
    function open() {
      if (overlay || !model || !doc || !game || typeof game.appendChild !== 'function') return;
      focusReturn = doc.activeElement; const saved = load(); read = new Set(Array.isArray(saved.read) ? saved.read.map(String) : []);
      current = saved.line && model.lines.has(saved.line) ? saved.line : model.start; finished = false; trail = []; listOpen = false;
      overlay = el('div', 'pg-side'); overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', model.title || t('side.label', 'おまけの物語'));
      const head = el('div', 'pg-side-head'), titles = el('div', 'pg-side-titles');
      chapterLabel = el('span', 'pg-side-chapter'); titles.append(el('h2', 'pg-side-title', model.title || t('side.label', 'おまけの物語')), chapterLabel);
      listButton = button(t('side.chapters', '章を選ぶ'), 'pg-side-tool', () => toggleList(!listOpen));
      head.append(titles, listButton, button(t('side.close', '閉じる'), 'pg-side-tool pg-side-close', close));
      reader = el('div', 'pg-side-reader');
      image = el('img', 'pg-side-image'); image.decoding = 'async'; image.addEventListener('error', () => { image.hidden = true; });
      const box = el('div', 'pg-side-box'); speaker = el('p', 'pg-side-speaker'); body = el('p', 'pg-side-text'); body.setAttribute('aria-live', 'polite');
      choices = el('div', 'pg-side-choices'); choices.setAttribute('role', 'group'); choices.setAttribute('aria-label', t('side.choices', '選択肢'));
      endBox = el('div', 'pg-side-end'); endBox.hidden = true;
      endBox.append(el('p', 'pg-side-end-text', t('side.end', 'この物語は、ここまでです。')), button(t('side.chapters', '章を選ぶ'), 'pg-side-jump', () => toggleList(true)), button(t('side.restart', '最初から読む'), 'pg-side-jump', () => jump(model.start)), button(t('side.close', '閉じる'), 'pg-side-jump', close));
      const controls = el('div', 'pg-side-controls'); prevButton = button(t('side.previous', '前へ'), 'pg-side-step', previous); nextButton = button(t('side.next', '次へ'), 'pg-side-step pg-side-next', next);
      controls.append(prevButton, nextButton); box.append(speaker, body, choices, endBox, controls); reader.append(image, box);
      list = el('div', 'pg-side-list'); list.hidden = true;
      overlay.append(head, reader, list); game.appendChild(overlay); doc.addEventListener('keydown', key, true);
      call(onOpen); render();
    }
    return {open, close, isOpen:() => !!overlay, available:() => !!model, count:() => model ? model.lines.size : 0, current:() => current};
  }
  return {build, create, safePath, STORAGE_KEY};
});
