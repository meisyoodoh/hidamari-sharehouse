(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgNotes = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  // 住人ノート：読み進めるほど、住人のことが少しずつ分かっていく一覧。中身は notes-data.js（window.NOTES_DATA）。
  // 解禁は今ある記録から判定する（既読の行の集合と、見た結末）。新しく持つのは「見た印」だけ（NEW を消すため）。
  // 保存先は sharehouse-notes-v1（物語の署名つき）。壊れた値・別の署名・保存できない環境でも落ちない。
  const KEY = 'sharehouse-notes-v1', GUIDE_KEY = 'sharehouse-guide-preferences-v1';
  function translate(text, key, fallback, vars = {}) {
    try { if (typeof text === 'function') return String(text(key, fallback, vars)); } catch (_) {}
    return fallback.replace(/\{\{([\w.-]+)\}\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m);
  }
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const filled = v => typeof v === 'string' && v.trim() !== '';
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9][\w.-]{0,63}$/.test(id);
  const toSet = v => { try { return new Set((Array.isArray(v) ? v : v && typeof v.forEach === 'function' ? Array.from(v) : []).map(String)); } catch (_) { return new Set(); } };
  // ローカルの相対パスだけを通す（外部通信を起こさない）。
  function safePath(value) {
    const src = String(value == null ? '' : value).trim();
    if (!src || /^(?:[a-z][a-z0-9+.-]*:|[\\/])/i.test(src) || /[\x00-\x1f\x7f?#\\%]/.test(src) || src.split('/').some(part => part === '..')) return '';
    return src;
  }
  // 本文の中の {{hero}}・{{c1}} などを、登場人物の名前に置き換える（知らない名前はそのまま残す）。
  const expand = (value, names) => String(value).replace(/\{\{([\w.-]+)\}\}/g, (m, k) => has(names, k) ? names[k] : m);

  // ノートの中身と data.js を突き合わせて、出せる項目だけにする。
  // 出さない物（skipped）：形が違う、id が重なる、data.js に無い人物・場面・結末を指している。
  function build(notesData, data) {
    data = obj(data) ? data : {};
    const scenes = new Map(), endIds = new Set();
    for (const line of Array.isArray(data.lines) ? data.lines : []) {
      if (!obj(line) || line.id == null || !filled(line.scene)) continue;
      const id = String(line.id);
      if (!scenes.has(line.scene)) scenes.set(line.scene, {lines:[], ends:[]});
      const scene = scenes.get(line.scene);
      if (line.type === 'line' || line.type === 'end') scene.lines.push(id);   // 選択肢・判定の行は「読む行」に数えない
      if (line.type === 'end') { scene.ends.push(id); endIds.add(id); }
    }
    const images = new Map();
    for (const image of Array.isArray(data.images) ? data.images : []) if (obj(image) && image.id != null) images.set(String(image.id), safePath(image.path));
    const names = Object.create(null), people = [], byId = new Map();
    for (const c of Array.isArray(data.characters) ? data.characters : []) {
      if (!obj(c) || c.id == null || byId.has(String(c.id))) continue;
      const person = {id:String(c.id), name:String(c.name || c.id), face:images.get(String(c.portrait)) || '', items:[]};
      names[person.id] = person.name; byId.set(person.id, person); people.push(person);
    }
    const items = [], skipped = [], used = new Set();
    const skip = (note, reason) => skipped.push({id:obj(note) && typeof note.id === 'string' ? note.id : '', reason});
    for (const note of obj(notesData) && Array.isArray(notesData.notes) ? notesData.notes : []) {
      if (!obj(note) || !validId(note.id) || !filled(note.title) || !filled(note.body) || !obj(note.unlock)) { skip(note, 'shape'); continue; }
      if (used.has(note.id)) { skip(note, 'duplicate'); continue; }
      const person = byId.get(String(note.character));
      if (!person) { skip(note, 'character'); continue; }
      const u = note.unlock; let unlock = null;
      if (u.type === 'always') unlock = {type:'always'};
      else if (u.type === 'scene') {
        const scene = scenes.get(u.scene);
        if (scene && scene.lines.length) unlock = {type:'scene', scene:u.scene, need:scene.lines.slice(), label:filled(u.label) ? u.label : String(u.scene).split('・').pop()};
      } else if (u.type === 'ending') {
        // 結末は「その場面にある結末の行」か、結末の行の id（ending）で指す。
        const ends = filled(u.ending) ? (endIds.has(u.ending) ? [u.ending] : []) : scenes.get(u.scene) ? scenes.get(u.scene).ends.slice() : [];
        if (ends.length) unlock = {type:'ending', scene:filled(u.scene) ? u.scene : '', ends, kind:u.kind === 'high' || u.kind === 'low' ? u.kind : ''};
      }
      if (!unlock) { skip(note, 'unlock'); continue; }
      used.add(note.id);
      const item = {id:note.id, character:person.id, section:filled(note.section) ? note.section : '', title:expand(note.title, names), body:expand(note.body, names), unlock};
      items.push(item); person.items.push(item);
    }
    return {people:people.filter(p => p.items.length), items, skipped};
  }
  // 解禁の判定：always はいつでも／scene はその場面の行をすべて読んだ／ending はその結末を見た。
  function isUnlocked(item, read, endings) {
    const u = item && item.unlock; if (!u) return false;
    if (u.type === 'always') return true;
    if (u.type === 'scene') return u.need.length > 0 && u.need.every(id => read.has(id));
    if (u.type === 'ending') return u.ends.some(id => {
      const count = has(endings, id) ? endings[id]?.count : 0;
      return Number.isSafeInteger(count) && count > 0;
    });
    return false;
  }
  // まだの項目に出すヒント。ネタバレ度 0 のときは、条件を言わない。
  function hintOf(item, spoiler, text) {
    const t = (k, f, v) => translate(text, k, f, v), u = item.unlock;
    if (spoiler === 0) return t('notes.hint_hidden', 'まだ分からない');
    if (u.type === 'scene') return t('notes.hint_scene', '（{{chapter}}を読むと分かる）', {chapter:u.label});
    if (u.kind === 'high') return t('notes.hint_high', '（恋人の結末を見ると分かる）');
    if (u.kind === 'low') return t('notes.hint_low', '（友情の結末を見ると分かる）');
    return t('notes.hint_ending', '（結末を見ると分かる）');
  }

  function create(options = {}) {
    const signature = typeof options.signature === 'string' ? options.signature : '';
    const enabled = options.enabled !== false;
    const built = build(options.notes, options.data);
    let storage = options.storage;
    if (storage === undefined && root) { try { storage = root.localStorage; } catch (_) { storage = null; } }
    const ask = fn => { try { return typeof fn === 'function' ? fn() : fn; } catch (_) { return undefined; } };
    // seen：見た項目の id（この物語の署名の物だけ）。
    const seen = new Set(); let dirty = false;
    function load() {
      try {
        if (!storage || typeof storage.getItem !== 'function') return null;
        const data = JSON.parse(storage.getItem(KEY));
        if (!obj(data) || data.version !== 1 || data.signature !== signature || !Array.isArray(data.seen)) return null;
        return data.seen.filter(validId);
      } catch (_) { return null; }
    }
    // 保存先の今の中身を取り込む（別の画面で見た印も合わせる）。
    function absorb() { const list = load(); if (list) for (const id of list) seen.add(id); }
    function write() {
      try {
        if (!storage || typeof storage.setItem !== 'function') return false;
        storage.setItem(KEY, JSON.stringify({version:1, signature, seen:Array.from(seen).sort()}));
        return true;
      } catch (_) { return false; }
    }
    function snapshot() {
      const endings = ask(options.getEndings), spoiler = ask(options.getSpoiler);
      return {read:toSet(ask(options.getRead)), endings:obj(endings) ? endings : {}, spoiler:[0, 1, 2].includes(spoiler) ? spoiler : 1};
    }
    // NEW：解禁されていて、まだ見ていない項目。はじめから見える項目（always）には付けない。
    const isNew = (item, open) => open && item.unlock.type !== 'always' && !seen.has(item.id);
    absorb();
    return {
      enabled, skipped:built.skipped,
      // 画面に出す形。まだの項目は本文を渡さない（見出しとヒントだけ）。
      view() {
        if (!enabled) return {people:[], unlocked:0, total:0, fresh:0};
        absorb();
        const s = snapshot(); let unlocked = 0, total = 0, fresh = 0;
        const people = built.people.map(p => {
          const items = p.items.map(item => {
            const open = isUnlocked(item, s.read, s.endings);
            return {id:item.id, section:item.section, title:item.title, unlocked:open, isNew:isNew(item, open), body:open ? item.body : '', hint:open ? '' : hintOf(item, s.spoiler, options.text)};
          });
          const row = {id:p.id, name:p.name, face:p.face, items, unlocked:items.filter(x => x.unlocked).length, total:items.length, fresh:items.filter(x => x.isNew).length};
          unlocked += row.unlocked; total += row.total; fresh += row.fresh;
          return row;
        });
        return {people, unlocked, total, fresh};
      },
      freshCount() { return this.view().fresh; },
      // 見た印を付ける（解禁されている項目だけ）。今は解禁されていない項目の印は外す（記録を消したあと、読み直せばまた NEW になる）。
      markSeen(ids) {
        if (!enabled) return 0;
        absorb();
        const s = snapshot(), open = new Set(built.items.filter(item => item.unlock.type !== 'always' && isUnlocked(item, s.read, s.endings)).map(item => item.id));
        let added = 0, changed = false;
        for (const id of Array.isArray(ids) ? ids : []) if (open.has(id) && !seen.has(id)) { seen.add(id); added++; changed = true; }
        for (const id of Array.from(seen)) if (!open.has(id)) { seen.delete(id); changed = true; }
        if (changed || dirty) dirty = !write();
        return added;
      },
      markPerson(characterId) {
        const person = this.view().people.find(p => p.id === String(characterId));
        return person ? this.markSeen(person.items.filter(x => x.isNew).map(x => x.id)) : 0;
      }
    };
  }

  // 画面：一覧のパネルと入口のボタン。app.js からはここだけを呼ぶ。
  function mount(options = {}) {
    const {game, text, canOpen, onOpen, onClose} = options;
    const doc = game && game.ownerDocument || root && root.document || null;
    const buttons = (Array.isArray(options.buttons) ? options.buttons : []).filter(Boolean);
    const t = (k, f, v) => translate(text, k, f, v), call = fn => { try { if (typeof fn === 'function') return fn(); } catch (_) {} };
    let storage = options.storage;
    if (storage === undefined && root) { try { storage = root.localStorage; } catch (_) { storage = null; } }
    const setT = typeof options.setTimeout === 'function' ? options.setTimeout : (fn, ms) => setTimeout(fn, ms);
    // ネタバレ度：攻略メモで変えた値（保存されている設定）があればそれを使う。
    const spoiler = () => {
      try { const prefs = JSON.parse(storage.getItem(GUIDE_KEY)); if (obj(prefs) && [0, 1, 2].includes(prefs.advice_spoiler_level)) return prefs.advice_spoiler_level; } catch (_) {}
      return call(options.getSpoiler);
    };
    const core = create({notes:options.notes, data:options.data, signature:options.signature, storage, text, enabled:options.enabled !== false, getRead:options.getRead, getEndings:options.getEndings, getSpoiler:spoiler});
    const on = core.enabled && core.view().people.length > 0;
    const plain = t('notes.button', '住人ノート'), marked = t('notes.button_new', '住人ノート（新しく分かったことあり）');
    // 入口の小さな印：まだ見ていない NEW があるとき。
    function refresh() {
      if (!on) return 0;
      let fresh = 0; try { fresh = core.freshCount(); } catch (_) {}
      for (const b of buttons) {
        try { if (b.classList) b.classList.toggle('pg-notes-has-new', fresh > 0); if (typeof b.setAttribute === 'function') b.setAttribute('aria-label', fresh > 0 ? marked : plain); } catch (_) {}
      }
      return fresh;
    }
    let overlay = null, focusReturn = null, current = '', countLabel, tabs, body;
    const el = (tag, cls, value) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (value != null) e.textContent = value; return e; };
    const button = (label, cls, action) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', action); return b; };
    function face(src, cls) {
      const frame = el('span', cls); frame.setAttribute('aria-hidden', 'true');
      if (src) { const img = el('img'); img.alt = ''; img.decoding = 'async'; img.addEventListener('error', () => { img.hidden = true; }); img.src = src; frame.appendChild(img); }
      return frame;
    }
    function render() {
      const view = core.view(), person = view.people.find(p => p.id === current) || view.people[0];
      countLabel.textContent = t('notes.count', '分かったこと {{unlocked}} / {{total}}', {unlocked:view.unlocked, total:view.total});
      tabs.replaceChildren();
      for (const p of view.people) {
        const tab = button('', 'pg-notes-tab', () => select(p.id));
        tab.dataset.person = p.id; tab.setAttribute('aria-pressed', String(!!person && p.id === person.id));
        const vars = {name:p.name, unlocked:p.unlocked, total:p.total};
        tab.setAttribute('aria-label', p.fresh ? t('notes.tab_label_new', '{{name}}（{{unlocked}} / {{total}}・新しく分かったことあり）', vars) : t('notes.tab_label', '{{name}}（{{unlocked}} / {{total}}）', vars));
        tab.append(face(p.face, 'pg-notes-face'), el('span', 'pg-notes-tab-name', p.name));
        if (p.fresh) { tab.classList.add('is-new'); const dot = el('span', 'pg-notes-dot'); dot.setAttribute('aria-hidden', 'true'); tab.appendChild(dot); }
        tabs.appendChild(tab);
      }
      if (!person) { body.replaceChildren(el('p', 'pg-notes-empty', t('notes.empty', '住人ノートはまだありません。'))); return; }
      current = person.id;
      body.setAttribute('aria-label', t('notes.list', '{{name}}のノート', {name:person.name}));
      const head = el('div', 'pg-notes-person'), names = el('div', 'pg-notes-person-main');
      names.append(el('h3', 'pg-notes-name', person.name), el('p', 'pg-notes-person-count', t('notes.person_count', 'この人について分かったこと {{unlocked}} / {{total}}', {unlocked:person.unlocked, total:person.total})));
      head.append(face(person.face, 'pg-notes-portrait'), names);
      const list = el('ul', 'pg-notes-list');
      for (const item of person.items) {
        const li = el('li', 'pg-notes-item ' + (item.unlocked ? 'is-open' : 'is-locked')), title = el('h4', 'pg-notes-item-title', item.title);
        li.dataset.note = item.id;
        if (item.isNew) { li.classList.add('is-new'); title.appendChild(el('span', 'pg-tag pg-tag-new pg-notes-new', t('notes.new', 'NEW'))); }
        li.append(title, item.unlocked ? el('p', 'pg-notes-item-body', item.body) : el('p', 'pg-notes-item-hint', item.hint));
        list.appendChild(li);
      }
      body.replaceChildren(head, list); body.scrollTop = 0;
      // いま出した NEW には見た印を付ける（印は、この表示のあいだは残る。次に開いたときには消えている）。
      const shown = person.items.filter(x => x.isNew).map(x => x.id);
      if (shown.length) { try { core.markSeen(shown); } catch (_) {} }
    }
    function select(id, focus) {
      current = id; render();
      if (focus) { const tab = Array.from(tabs.children).find(b => b.dataset.person === current); if (tab) tab.focus(); }
    }
    function focusable() { return Array.from(overlay.querySelectorAll('button, [tabindex="0"]')).filter(b => !b.disabled && !b.hidden); }
    function key(event) {
      if (!overlay) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && doc.activeElement && doc.activeElement.parentNode === tabs) {
        // 住人のボタンの上では、左右の矢印で隣の住人へ。
        const list = Array.from(tabs.children), i = list.indexOf(doc.activeElement), next = list[(i + (event.key === 'ArrowLeft' ? -1 : 1) + list.length) % list.length];
        event.preventDefault(); event.stopPropagation(); if (next) select(next.dataset.person, true);
      } else if (event.key === 'Tab') {
        const list = focusable(); if (!list.length) { event.preventDefault(); return; }
        const i = list.indexOf(doc.activeElement);
        if (event.shiftKey && i <= 0) { event.preventDefault(); list[list.length - 1].focus(); }
        else if (!event.shiftKey && (i < 0 || i === list.length - 1)) { event.preventDefault(); list[0].focus(); }
      }
    }
    function close() {
      if (!overlay) return; doc.removeEventListener('keydown', key, true); const old = overlay; overlay = null; old.remove(); refresh(); call(onClose);
      if (focusReturn && typeof focusReturn.focus === 'function') { try { focusReturn.focus(); } catch (_) {} }
    }
    function open() {
      if (!on || overlay || !doc || !game || typeof game.appendChild !== 'function') return;
      if (typeof canOpen === 'function' && !call(canOpen)) return;
      focusReturn = doc.activeElement;
      // はじめに出す住人：NEW がある人 → 前に見ていた人 → 先頭。
      const view = core.view(), firstNew = view.people.find(p => p.fresh > 0);
      if (firstNew) current = firstNew.id; else if (!view.people.some(p => p.id === current)) current = view.people[0] ? view.people[0].id : '';
      overlay = el('div', 'pg-notes'); overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', t('notes.label', '住人ノート'));
      const head = el('div', 'pg-notes-head'), titles = el('div', 'pg-notes-titles');
      countLabel = el('p', 'pg-notes-count'); titles.append(el('h2', 'pg-notes-title', t('notes.label', '住人ノート')), countLabel);
      const closeButton = button(t('notes.close', '閉じる'), 'pg-notes-close', close); head.append(titles, closeButton);
      tabs = el('div', 'pg-notes-tabs'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', t('notes.tabs', '住人を選ぶ'));
      body = el('div', 'pg-notes-body'); body.tabIndex = 0; body.setAttribute('role', 'region');
      overlay.append(head, tabs, body, el('p', 'pg-notes-note', t('notes.note', '物語を読み進めると、住人のことが少しずつ分かっていく。')));
      game.appendChild(overlay); doc.addEventListener('keydown', key, true);
      render(); closeButton.focus(); call(onOpen);
    }
    for (const b of buttons) { b.hidden = !on; if (on && typeof b.addEventListener === 'function') b.addEventListener('click', open); }
    // 入口の印は、押すたびに今の記録で付け直す（読み進めたあと・題名へ戻ったあとに合う）。操作の処理が終わってから見る。
    if (on && doc && typeof doc.addEventListener === 'function') doc.addEventListener('click', () => { setT(() => { if (!overlay) refresh(); }, 0); }, true);
    refresh();
    if (on && typeof options.onProgress === 'function') options.onProgress(refresh);
    return {enabled:on, core, open, close, refresh, isOpen:() => !!overlay, count() { const v = core.view(); return {unlocked:v.unlocked, total:v.total, fresh:v.fresh}; }};
  }
  return {KEY, build, isUnlocked, hintOf, create, mount};
});
