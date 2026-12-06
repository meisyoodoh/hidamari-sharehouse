/* 周回の近道：共通の導入を 1 回でも最後まで読んだ人は、住人をえらぶ選択の行から始められる。
   create() は状態と判断だけ（DOM なし。Node から検査できる）。mount() が題名画面のボタン・知らせ・結末の画面のひとことを作る。
   飛ばすときは、導入の行を 1 行ずつ app.js の showLine に通す（画面を読み進めたときと同じ道）。
   だから履歴・既読・思い出の絵・背景・自動保存は、読み終えたときと同じになる。新しい保存キーは持たない。
   「導入」と「住人えらびの行」は data.js の形から求める（行の id は決め打ちしない）。求められない物語では何も出さない。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgShortcut = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const MAX_INTRO = 5000;        // 導入として追う行数の上限（これより長い物語では出さない）
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const id = x => x === null || x === undefined ? '' : String(x);
  const blank = x => x === null || x === undefined || String(x).trim() === '';
  const fill = (value, vars) => String(value).replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (whole, name) => own(vars || {}, name) ? String(vars[name]) : whole);

  // 開始行からふつうの行だけをたどり、各選択肢が別々の住人の質問につながる行を探す。
  // 途中に条件分岐（check）・結末・知らない種類の行があるとき、最初の選択が好感度の質問のとき、開始行がそのまま選択のときは ok:false。
  function analyze(data) {
    const fail = reason => ({ok: false, reason, startId: '', targetId: '', path: [], steps: []});
    if (!object(data) || !Array.isArray(data.lines) || !Array.isArray(data.choices) || !Array.isArray(data.settings)) return fail('data');
    const lines = new Map();
    for (const item of data.lines) if (object(item) && !blank(item.id)) lines.set(id(item.id), item);
    let startId = '';
    for (const item of data.settings) if (object(item) && id(item.key) === 'start_id') startId = id(item.value);
    if (!startId || !lines.has(startId)) return fail('start');
    const path = [], seen = new Set();
    let current = startId;
    for (;;) {
      if (seen.has(current)) return fail('cycle');
      if (path.length >= MAX_INTRO) return fail('long');
      const line = lines.get(current);
      if (!line) return fail('missing');
      const type = id(line.type);
      if (type === 'choice') break;
      if (type !== 'line') return fail(type === 'check' ? 'branch' : type === 'end' ? 'end' : 'type');
      seen.add(current); path.push(current);
      current = id(line.next);
      if (!current) return fail('missing');
    }
    if (!path.length) return fail('no_intro');
    const options = data.choices.filter(item => object(item) && id(item.line_id) === current);
    if (options.length < 2) return fail('options');
    const residents = new Set((Array.isArray(data.characters) ? data.characters : [])
      .filter(person => object(person) && !blank(person.id) && id(person.id) !== 'hero')
      .map(person => id(person.id)));
    const routes = new Set();
    for (const option of options) {
      if (!blank(option.character)) return fail('bound');
      if (!lines.has(id(option.next))) return fail('option_target');
    }
    for (const option of options) {
      let first = lines.get(id(option.next));
      const visited = new Set(seen);
      while (first && id(first.type) === 'line') {
        const key = id(first.id);
        if (visited.has(key) || visited.size >= MAX_INTRO) return fail('route');
        visited.add(key);
        first = lines.get(id(first.next));
      }
      if (!first || id(first.type) !== 'choice' || id(first.id) === current) return fail('route');
      const answers = data.choices.filter(answer => object(answer) && id(answer.line_id) === id(first.id));
      const resident = id(answers[0]?.character);
      if (answers.length < 2 || !residents.has(resident) || routes.has(resident) ||
          answers.some(answer => id(answer.character) !== resident || !lines.has(id(answer.next)))) return fail('route');
      routes.add(resident);
    }
    return {ok: true, reason: '', startId, targetId: current, path, steps: path.slice(1).concat(current)};
  }

  function create(options) {
    options = object(options) ? options : {};
    const getSetting = (key, fallback) => { try { return typeof options.settings === 'function' ? options.settings(key, fallback) : object(options.settings) && own(options.settings, key) ? options.settings[key] : fallback; } catch (_) { return fallback; } };
    const t = (key, fallback, vars = {}) => {
      try { if (typeof options.text === 'function') { const value = options.text(key, fallback, vars); if (typeof value === 'string' && value) return value; } } catch (_) {}
      return fill(fallback, vars);
    };
    let shape;
    try { shape = analyze(options.data); } catch (_) { shape = {ok: false, reason: 'error', startId: '', targetId: '', path: [], steps: []}; }
    const plan = () => shape.ok ? {startId: shape.startId, targetId: shape.targetId, path: shape.path.slice(), steps: shape.steps.slice()} : null;

    // enable_shortcut：機能そのもの。lap_shortcut_skip_intro：結末からの次の周回で自動で飛ばす。
    // lap_shortcut_skip_on_retry：「最初から（引き継がない）」のボタンでも自動で飛ばす（既定は飛ばさず、知らせから 1 回押して飛ぶ）。
    function config() {
      return {enabled: getSetting('enable_shortcut', true) !== false, skipIntro: getSetting('lap_shortcut_skip_intro', true) !== false, retry: getSetting('lap_shortcut_skip_on_retry', false) === true};
    }
    const available = () => config().enabled && shape.ok;
    const has = (readIds, key) => {
      try {
        if (!readIds) return false;
        if (typeof readIds.has === 'function') return readIds.has(key) === true;
        if (Array.isArray(readIds)) return readIds.includes(key);
      } catch (_) {}
      return false;
    };
    // 共通の導入を最後まで読んだか：導入の行すべてと、行き先の選択の行が既読。
    function introRead(readIds) {
      return shape.ok && shape.path.every(key => has(readIds, key)) && has(readIds, shape.targetId);
    }
    // 近道を出してよいか（入口のボタン・知らせに共通）。
    function ready(input) {
      input = object(input) ? input : {};
      if (!config().enabled) return {ok: false, reason: 'disabled'};
      if (!shape.ok) return {ok: false, reason: 'shape'};
      if (input.busy === true) return {ok: false, reason: 'busy'};
      if (!introRead(input.readIds)) return {ok: false, reason: 'unread'};
      return {ok: true, reason: ''};
    }
    // 周回が始まった直後（開始行が出たところ）に、何をするか。
    // intent：'title'＝題名の「住人えらびから」／'carry'・'next'・'retry'＝結末の画面のボタン／'start'＝題名の「はじめから」／それ以外（全オートなど）。
    function decide(input) {
      input = object(input) ? input : {};
      const intent = id(input.intent), gate = ready(input);
      if (!gate.ok) return {action: 'none', reason: gate.reason, intent};
      if (own(input, 'lineId') && id(input.lineId) !== shape.startId) return {action: 'none', reason: 'position', intent};
      const cfg = config();
      if (intent === 'title') return {action: 'jump', reason: 'title', intent};
      if (intent === 'carry' || intent === 'next') return cfg.skipIntro ? {action: 'jump', reason: 'auto', intent} : {action: 'offer', reason: 'setting', intent};
      if (intent === 'retry') return cfg.skipIntro && cfg.retry ? {action: 'jump', reason: 'auto', intent} : {action: 'offer', reason: cfg.skipIntro ? 'retry' : 'setting', intent};
      return {action: 'none', reason: 'intent', intent};
    }
    // 導入の残りを 1 行ずつ通して、行き先の選択の行まで進める。actions.showLine(id) は app.js の showLine（記録あり）。
    // current() は今の行の id。途中で進まなくなったら、そこで止める（その行から、ふつうに読み進められる）。
    function run(actions, current) {
      if (!shape.ok || !object(actions) || typeof actions.showLine !== 'function') return {ok: false, reason: 'actions', done: 0};
      const where = () => { try { return typeof current === 'function' ? id(current()) : null; } catch (_) { return null; } };
      const before = where();
      if (before !== null && before !== shape.startId) return {ok: false, reason: 'position', done: 0};
      let done = 0;
      for (const step of shape.steps) {
        try { actions.showLine(step); } catch (_) { return {ok: false, reason: 'error', done, at: step}; }
        const now = where();
        if (now !== null && now !== step) return {ok: false, reason: 'stopped', done, at: step};
        done++;
      }
      try { if (typeof actions.persist === 'function') actions.persist(); } catch (_) {}
      return {ok: true, reason: '', done, skipped: shape.path.length, targetId: shape.targetId};
    }
    // 知らせの中身。kind：'skipped'＝飛ばした／'offer'＝飛ばせる／'reading'＝導入を読み返している。
    function notice(kind) {
      const base = {kind, aria: t('lap_shortcut.notice_aria', '周回の近道'), closeLabel: t('lap_shortcut.close', '知らせを閉じる'), actions: []};
      if (!shape.ok) return null;
      if (kind === 'skipped') return {...base, message: t('lap_shortcut.skipped', '共通の導入（{{n}} 行）を飛ばして、住人えらびから始めた。', {n: shape.path.length}), actions: [{id: 'read', label: t('lap_shortcut.read_intro', '導入から読む')}]};
      if (kind === 'offer') return {...base, message: t('lap_shortcut.offer', '共通の導入は読み終えている。'), actions: [{id: 'jump', label: t('lap_shortcut.jump', '住人えらびへ飛ぶ')}]};
      if (kind === 'reading') return {...base, message: t('lap_shortcut.reading', '導入を読み返している。「次へ」で進むと、住人えらびに戻る。')};
      return null;
    }
    // 題名画面のボタン。
    function titleButton(input) {
      return {show: ready(input).ok, label: t('lap_shortcut.title_button', '住人えらびから始める'), hint: t('lap_shortcut.title_button_hint', '読み終えた共通の導入を飛ばして、住人をえらぶところから始める')};
    }
    // 結末の画面のひとこと（次の周回が導入を飛ばして始まるとき）。出さないときは ''。
    function endingNote(input) {
      const cfg = config();
      if (!ready(input).ok || !cfg.skipIntro) return '';
      return cfg.retry ? t('lap_shortcut.ending_note_all', '次の周回は、読み終えた共通の導入を飛ばして、住人えらびから始まる。')
        : t('lap_shortcut.ending_note', '次の周回は、読み終えた共通の導入を飛ばして、住人えらびから始まる（「最初から」をえらぶと、導入から）。');
    }
    return {config, plan, reason: () => shape.reason, available, introRead, ready, decide, run, notice, titleButton, endingNote, text: t};
  }

  // 座標はすべてゲームの上端から。横が重なる表示だけを blockers に渡す。
  function noticeLayout(barBottom, stackBottom, dialogueTop, height, blockers = [], noticeHeight = 0) {
    let top = Math.ceil(Math.max(0, barBottom, stackBottom) + 8);
    const bottom = Math.floor(Math.min(dialogueTop, height) - 4);
    let best = {top, maxHeight: 0};
    for (const block of blockers) {
      if (block.bottom <= top || block.top >= bottom) continue;
      const maxHeight = Math.max(0, Math.floor(block.top - 6) - top);
      if (maxHeight >= noticeHeight) return {top, maxHeight};
      if (maxHeight > best.maxHeight) best = {top, maxHeight};
      top = Math.ceil(block.bottom + 6);
    }
    const maxHeight = Math.max(0, bottom - top);
    return maxHeight >= noticeHeight || maxHeight > best.maxHeight ? {top, maxHeight} : best;
  }

  // 画面。options: {game, dialogue, titleScreen, endingScreen, startButton, lapButtons:{retry, carry}, data, settings, text,
  //   readIds(), isBusy(), getState() → {active, overlay, lineId, historyLength, viewing},
  //   actions:{startFresh(), showLine(id), persist(), viewFrom(index)}}
  // app.js は、周回の始め（reset で開始行を出した直後）に started() を呼ぶ。
  function mount(options) {
    const none = {started() {}, refresh() {}, hide() {}, arm() {}, destroy() {}, isOpen: () => false, button: null, notice: null, note: null, core: null, enabled: false};
    options = object(options) ? options : {};
    let core;
    try { core = options.core || create(options); } catch (_) { return none; }
    const game = options.game, doc = game && game.ownerDocument;
    if (!game || !doc || !core.available()) return none;
    const view = doc.defaultView || root;
    const t = core.text, plan = core.plan();
    const actions = object(options.actions) ? options.actions : {};
    const dialogue = options.dialogue || null, titleScreen = options.titleScreen || null, endingScreen = options.endingScreen || null, startButton = options.startButton || null;
    const el = (tag, cls, value) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (value !== undefined) e.textContent = value; return e; };
    const state = () => { try { const s = typeof options.getState === 'function' ? options.getState() : null; return object(s) ? s : {}; } catch (_) { return {}; } };
    const busy = () => { try { return typeof options.isBusy === 'function' && !!options.isBusy(); } catch (_) { return false; } };
    const readIds = () => { try { return typeof options.readIds === 'function' ? options.readIds() : options.readIds; } catch (_) { return null; } };
    const input = () => ({readIds: readIds(), busy: busy()});
    const focusDialogue = () => { try { if (dialogue && typeof dialogue.focus === 'function') dialogue.focus({preventScroll: true}); } catch (_) {} };

    // ---- どこから周回を始めたかを覚える（押した操作の中で reset が走る。走らなかったら、すぐ忘れる） ----
    let armed = '', armTimer = null;
    function arm(intent) {
      armed = id(intent);
      try { if (armTimer !== null) view.clearTimeout(armTimer); armTimer = view.setTimeout(() => { armed = ''; armTimer = null; }, 0); } catch (_) {}
    }
    const lapButtons = object(options.lapButtons) ? options.lapButtons : {};
    const inside = (button, target) => !!button && !!target && (button === target || (typeof button.contains === 'function' && button.contains(target)));
    function onEndingClick(event) {
      const target = event && event.target;
      if (!target) return;
      if (inside(lapButtons.carry, target)) arm('carry');
      else if (inside(lapButtons.retry, target)) arm('retry');
      else if (typeof target.closest === 'function' && target.closest('.pg-recap-next-button')) arm('next');
    }
    function onStartClick() { arm('start'); }
    try { if (endingScreen) endingScreen.addEventListener('click', onEndingClick, true); if (startButton) startButton.addEventListener('click', onStartClick, true); } catch (_) {}

    // ---- 題名画面：「はじめから」のすぐ下のボタン ----
    const button = el('button', 'secondary-button pg-shortcut-start'); button.type = 'button'; button.id = 'pgShortcutStart'; button.hidden = true;
    function onTitleClick() {
      if (!core.ready(input()).ok || typeof actions.startFresh !== 'function') { refresh(); return; }
      arm('title');
      try { actions.startFresh(); } catch (_) {}
    }
    button.addEventListener('click', onTitleClick);
    try { if (startButton && startButton.parentNode) startButton.parentNode.insertBefore(button, startButton.nextSibling); else if (titleScreen) (titleScreen.firstElementChild || titleScreen).appendChild(button); } catch (_) {}

    // ---- 結末の画面：次の周回が導入を飛ばして始まることを、先に伝える ----
    const note = el('p', 'pg-shortcut-note'); note.id = 'pgShortcutNote'; note.hidden = true;
    try { const after = lapButtons.retry || lapButtons.carry; if (after && after.parentNode) after.parentNode.insertBefore(note, after.nextSibling); } catch (_) {}

    function refresh() {
      try {
        const info = core.titleButton(input());
        button.textContent = info.label; button.title = info.hint; button.hidden = !info.show || !button.parentNode;
        const words = endingScreen && !endingScreen.hidden && note.parentNode ? core.endingNote(input()) : '';
        note.textContent = words; note.hidden = !words;
      } catch (_) { button.hidden = true; note.hidden = true; }
    }

    // ---- 会話の画面：小さな知らせ（上の帯のすぐ下・左寄せ。実績＝中央、前回まで＝右、きずな＝会話枠の左上とは別の場所） ----
    const box = el('aside', 'pg-shortcut-notice'); box.id = 'pgShortcutNotice';
    box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); box.hidden = true;
    game.appendChild(box);
    let open = false, shownAt = 0, firstIndex = 0, watcher = null, sizeWatcher = null;
    const stamp = () => { try { return view.performance.now(); } catch (_) { return 0; } };
    const visible = e => { try { return !!e && !e.hidden && e.getClientRects().length > 0 && view.getComputedStyle(e).visibility !== 'hidden'; } catch (_) { return false; } };
    const bar = game.querySelector('.topbar');
    const blockers = '.pg-achieve-toast, .pg-event-toggle, .pg-resume-card';
    // 左寄せのまま、帯と会話枠の間で横に重なる表示を避ける。
    function place() {
      if (!open) return;
      try {
        const outer = game.getBoundingClientRect(), stack = game.querySelector('.pg-notice-stack');
        const bottomOf = e => {
          if (!visible(e)) return 0;
          const rect = e.getBoundingClientRect();
          return rect.height > 0 ? rect.bottom - outer.top : 0;
        };
        const mine = box.getBoundingClientRect();
        const noticeHeight = box.scrollHeight
          ? Math.max(mine.height, box.scrollHeight + box.offsetHeight - box.clientHeight) : mine.height;
        const others = [...game.querySelectorAll(blockers)].filter(visible).map(e => e.getBoundingClientRect())
          .filter(r => r.width > 0 && r.height > 0 && r.right > mine.left && r.left < mine.right)
          .map(r => ({top: r.top - outer.top, bottom: r.bottom - outer.top}))
          .sort((a, b) => a.top - b.top);
        const dialogueTop = visible(dialogue) ? dialogue.getBoundingClientRect().top - outer.top : outer.height;
        const {top, maxHeight} = noticeLayout(bottomOf(bar), bottomOf(stack), dialogueTop, outer.height, others, noticeHeight);
        box.style.top = `${top}px`;
        box.style.maxHeight = `${maxHeight}px`;
        box.style.visibility = maxHeight < 16 ? 'hidden' : '';
      } catch (_) {}
    }
    function unwatch() {
      watcher?.disconnect(); watcher = null;
      sizeWatcher?.disconnect(); sizeWatcher = null;
      view.removeEventListener('resize', place);
      game.removeEventListener('animationend', place);
    }
    function hide() {
      if (!open) return;
      open = false;
      const hadFocus = box.contains(doc.activeElement);
      box.hidden = true; box.replaceChildren();
      doc.removeEventListener('click', onClick, true); doc.removeEventListener('keydown', onKey, true);
      unwatch();
      if (hadFocus) focusDialogue();
    }
    // 進む操作と同時に消える。操作そのものは止めない。知らせの中の操作では消さない。
    function onClick(event) {
      if (!event || (event.target && box.contains(event.target))) return;
      if (typeof event.timeStamp === 'number' && event.timeStamp < shownAt) return;
      hide();
    }
    function onKey(event) {
      if (!event || ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(event.key)) return;
      if (typeof event.timeStamp === 'number' && event.timeStamp < shownAt) return;
      if (box.contains(doc.activeElement)) {
        // 知らせの中では Esc で閉じる。Enter・Space はボタンの操作なので、そのまま通す。
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hide(); focusDialogue(); }
        return;
      }
      hide();
    }
    const canReread = () => state().historyLength >= firstIndex + plan.path.length + 1;
    function act(name) {
      if (name === 'read') {
        // 導入から読む：飛ばした行は履歴に入っているので、「前の文章」と同じ見返しで開始行から読める。記録は何も変えない。
        if (!canReread()) { hide(); focusDialogue(); return; }
        let shown = false;
        try { shown = typeof actions.viewFrom === 'function' && actions.viewFrom(firstIndex) === true; } catch (_) { shown = false; }
        if (shown) show('reading'); else hide();
        focusDialogue();
        return;
      }
      if (name === 'jump') {
        const s = state();
        if (!s.active || s.overlay || s.viewing || id(s.lineId) !== plan.startId || !core.ready(input()).ok) { hide(); focusDialogue(); return; }
        if (jump()) show('skipped'); else hide();
        focusDialogue();
        return;
      }
      hide(); focusDialogue();
    }
    function show(kind) {
      const model = core.notice(kind);
      hide();
      if (!model) return false;
      box.replaceChildren(); box.setAttribute('aria-label', model.aria); box.dataset.kind = model.kind;
      box.append(el('span', 'pg-shortcut-message', model.message));
      for (const item of model.actions) {
        // 履歴の件数・容量の上限で開始行が押し出された場合は、冒頭からの見返しを出さない。
        if (item.id === 'read' && (!canReread() || typeof actions.viewFrom !== 'function')) continue;
        const b = el('button', 'pg-shortcut-action', item.label); b.type = 'button'; b.dataset.action = item.id;
        b.addEventListener('click', event => { event.stopPropagation(); act(item.id); });
        box.append(b);
      }
      const close = el('button', 'pg-shortcut-close', '×'); close.type = 'button'; close.setAttribute('aria-label', model.closeLabel); close.title = model.closeLabel;
      close.addEventListener('click', event => { event.stopPropagation(); act('close'); });
      box.append(close);
      box.hidden = false; open = true; shownAt = stamp();
      place();
      doc.addEventListener('click', onClick, true); doc.addEventListener('keydown', onKey, true);
      try {
        view.addEventListener('resize', place);
        game.addEventListener('animationend', place);
        if (typeof view.MutationObserver === 'function') {
          watcher = new view.MutationObserver(records => {
            if (records.some(({target, attributeName}) => !box.contains(target) &&
                (attributeName !== 'style' || target.matches?.(`.pg-notice-stack, ${blockers}`)))) place();
          });
          watcher.observe(game, {subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'style']});
        }
        if (typeof view.ResizeObserver === 'function') {
          sizeWatcher = new view.ResizeObserver(place);
          for (const e of [game, bar, dialogue, game.querySelector('.pg-notice-stack')]) if (e) sizeWatcher.observe(e);
        }
      } catch (_) {}
      return true;
    }
    // 導入を飛ばす。開始行（履歴のいちばん後ろ）の場所を覚えてから進める。
    function jump() {
      const s = state();
      firstIndex = Number.isInteger(s.historyLength) && s.historyLength > 0 ? s.historyLength - 1 : 0;
      let result;
      try { result = core.run({showLine: actions.showLine, persist: actions.persist}, () => state().lineId); } catch (_) { result = {ok: false}; }
      return !!(result && result.ok);
    }
    // 周回の始め（開始行が出た直後）に app.js から呼ばれる。
    function started() {
      const intent = armed; armed = '';
      hide();
      try {
        const s = state();
        if (!s.active || s.overlay) return 'none';
        const d = core.decide({intent, ...input(), lineId: id(s.lineId)});
        if (d.action === 'jump') { if (jump()) { show('skipped'); return 'jump'; } return 'none'; }
        if (d.action === 'offer') { show('offer'); return 'offer'; }
      } catch (_) {}
      return 'none';
    }

    // 題名・結末の画面が出るたびに、ボタンとひとことを合わせる。
    let observer = null;
    try {
      if (typeof view.MutationObserver === 'function') {
        observer = new view.MutationObserver(() => { refresh(); if (open && ((titleScreen && !titleScreen.hidden) || (endingScreen && !endingScreen.hidden))) hide(); });
        for (const screen of [titleScreen, endingScreen]) if (screen) observer.observe(screen, {attributes: true, attributeFilter: ['hidden']});
      }
    } catch (_) {}
    refresh();
    function destroy() {
      hide();
      try { if (observer) observer.disconnect(); if (armTimer !== null) view.clearTimeout(armTimer); } catch (_) {}
      try { if (endingScreen) endingScreen.removeEventListener('click', onEndingClick, true); if (startButton) startButton.removeEventListener('click', onStartClick, true); } catch (_) {}
      button.remove(); note.remove(); box.remove();
    }
    return {started, refresh, hide, arm, destroy, isOpen: () => open, button, notice: box, note, core, enabled: true};
  }

  return {create, mount, analyze, noticeLayout};
});
