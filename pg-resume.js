/* つづきからの「前回まで」：題名画面の要約と、再開した直後の小さなカード。
   create() は状態と判断だけ（DOM なし。Node から検査できる）。mount() が画面を作る。
   記録は save-kit.js・pg-quick.js の今の関数で読むだけ（保存の形・検証・進行には触れない。新しい保存キーも持たない）。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgResume = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const QUICK_KEY = 'sharehouse-quick-v1';
  const mounted = new WeakMap();
  const SUMMARY_CHARS = 30;      // 題名画面：最後に読んだ文の頭
  const CARD_CHARS = 46;         // カード：直前の行・質問の文の頭
  const MAX_LINES = 6;
  const MAX_ANSWERS = 8;         // カードに出す「答えた質問」の上限（新しい方から）
  const HOUR = 3600000, MINUTE = 60000, DAY = 86400000;
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const id = x => x === null || x === undefined ? '' : String(x);
  const fill = (value, vars) => String(value).replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (whole, name) => own(vars || {}, name) ? String(vars[name]) : whole);
  const two = n => String(n).padStart(2, '0');
  const timeOf = value => { let ms = NaN; try { ms = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : value && typeof value.getTime === 'function' ? value.getTime() : NaN; } catch (_) {} return typeof ms === 'number' && Number.isFinite(ms) ? ms : NaN; };

  function create(options = {}) {
    const data = object(options.data) ? options.data : {};
    const list = key => Array.isArray(data[key]) ? data[key].filter(object) : [];
    const getSetting = (key, fallback) => { try { return typeof options.settings === 'function' ? options.settings(key, fallback) : object(options.settings) && own(options.settings, key) ? options.settings[key] : fallback; } catch (_) { return fallback; } };
    const t = (key, fallback, vars = {}) => {
      try { if (typeof options.text === 'function') { const value = options.text(key, fallback, vars); if (typeof value === 'string' && value) return value; } } catch (_) {}
      return fill(fallback, vars);
    };
    const nowMs = at => { const given = timeOf(at); if (Number.isFinite(given)) return given; try { if (typeof options.now === 'function') { const v = timeOf(options.now()); if (Number.isFinite(v)) return v; } } catch (_) {} return Date.now(); };
    const characters = new Map(list('characters').map(item => [id(item.id), item]));
    const lines = new Map(list('lines').map(item => [id(item.id), item]));
    const choicesByLine = new Map();
    for (const item of list('choices')) { const key = id(item.line_id); if (!choicesByLine.has(key)) choicesByLine.set(key, []); choicesByLine.get(key).push(item); }
    const startId = id((list('settings').find(item => id(item.key) === 'start_id') || {}).value);
    const startScene = lines.has(startId) ? id(lines.get(startId).scene) : '';
    const personName = key => characters.has(key) ? id(characters.get(key).name) || key : '';
    const displayText = value => id(value).replace(/\{\{([^{}]+)\}\}/g, (token, key) => characters.has(key) ? id(characters.get(key).name) : token);
    const clip = (value, limit) => { const chars = [...id(value).replace(/\s+/g, ' ').trim()]; return chars.length > limit ? chars.slice(0, limit).join('') + t('resume.ellipsis', '…') : chars.join(''); };

    function config() {
      const enabled = getSetting('enable_resume', true) !== false;
      const rawGap = getSetting('resume_gap_hours', 6), rawLines = getSetting('resume_lines', 3);
      const gapHours = typeof rawGap === 'number' && Number.isFinite(rawGap) && rawGap >= 0 ? rawGap : 6;
      const count = typeof rawLines === 'number' && Number.isInteger(rawLines) && rawLines >= 0 && rawLines <= MAX_LINES ? rawLines : 3;
      return {enabled, gapHours, lines: count};
    }

    // ---- 記録を集める（読むだけ） ----
    const playable = lineId => typeof lineId === 'string' && lines.has(lineId) && ['line', 'choice', 'end'].includes(id(lines.get(lineId).type));
    const cleanHistory = history => (Array.isArray(history) ? history : []).filter(h => object(h) && (h.type === 'line' || h.type === 'choice') && typeof h.id === 'string' && typeof h.text === 'string' && typeof h.speaker === 'string').slice(-1000);
    function normalize(kind, slot, savedAt, snapshot) {
      const at = timeOf(savedAt);
      if (!Number.isFinite(at) || !object(snapshot) || !playable(snapshot.lineId)) return null;
      return {kind, slot: kind === 'slot' ? slot : null, savedAt: new Date(at).toISOString(), time: at, snapshot: {lineId: snapshot.lineId, history: cleanHistory(snapshot.history)}};
    }
    function records() {
      const out = [], push = (kind, slot, savedAt, snapshot) => { const r = normalize(kind, slot, savedAt, snapshot); if (r) out.push(r); };
      const kit = options.saveKit, quick = options.quick;
      // 自動保存・手動 3 枠：save-kit.js が「ok」と判定した物だけ（壊れた記録・別の版の記録は status が ok にならない）。
      try { if (kit && typeof kit.autoInfo === 'function') { const info = kit.autoInfo(); if (object(info) && info.status === 'ok') push('auto', null, info.savedAt, info.snapshot); } } catch (_) {}
      try { if (kit && typeof kit.list === 'function') { const rows = kit.list(); for (const row of Array.isArray(rows) ? rows : []) if (object(row) && row.status === 'ok' && [1, 2, 3].includes(row.slot)) push('slot', row.slot, row.savedAt, row.snapshot); } } catch (_) {}
      // クイックセーブ：pg-quick.js の info() が通った物だけ（壊れた値・別署名は null）。中身は同じ値を読む。
      try {
        if (quick && typeof quick.info === 'function') {
          const info = quick.info();
          if (object(info) && info.exists === true) {
            const store = options.storage || (root && root.localStorage);
            const saved = JSON.parse(store.getItem(QUICK_KEY));
            if (object(saved) && saved.when === info.when) push('quick', null, info.when, saved.snapshot);
          }
        }
      } catch (_) {}
      return out;
    }
    const kindOrder = {auto: 0, quick: 1, slot: 2};
    function latest(items) {
      const all = (Array.isArray(items) ? items : records()).filter(r => object(r) && Number.isFinite(r.time));
      if (!all.length) return null;
      return all.slice().sort((a, b) => b.time - a.time || (kindOrder[a.kind] ?? 9) - (kindOrder[b.kind] ?? 9) || (a.slot || 0) - (b.slot || 0))[0];
    }

    // ---- どこまで読んだか ----
    const splitScene = scene => { const m = id(scene).match(/^([^・:：]+)[・:：](.*)$/); return m && characters.has(m[1]) && m[1] !== 'hero' ? {character: m[1], chapter: m[2].trim()} : null; };
    const sceneHasChoice = new Map();
    for (const line of lines.values()) { const scene = id(line.scene); if (id(line.type) === 'choice') sceneHasChoice.set(scene, true); else if (!sceneHasChoice.has(scene)) sceneHasChoice.set(scene, false); }
    function place(lineId) {
      const line = lines.get(id(lineId));
      if (!line) return {kind: 'unknown', character: '', name: '', chapter: '', note: '', label: t('resume.place_unknown', '物語の途中')};
      const scene = id(line.scene), route = splitScene(scene), type = id(line.type);
      let kind, base;
      if (route) {
        const name = personName(route.character);
        kind = 'route';
        base = route.chapter ? t('resume.place_route', '{{name}}のルート・{{chapter}}', {name, chapter: route.chapter}) : t('resume.place_route_only', '{{name}}のルート', {name});
      } else if (!scene || scene === startScene) { kind = 'intro'; base = t('resume.place_intro', 'はじまり'); }
      else { kind = 'other'; base = scene; }
      const note = type === 'choice' ? t('resume.note_question', '質問に答えるところ') : type === 'end' ? t('resume.note_end', 'もうすぐ結末') : '';
      const label = note ? t('resume.place_with_note', '{{place}}（{{note}}）', {place: base, note}) : base;
      return {kind: type === 'choice' ? 'question' : type === 'end' ? 'ending' : kind, area: kind, character: route ? route.character : '', name: route ? personName(route.character) : '', chapter: route ? route.chapter : '', note, base, label};
    }
    // 判定の行（check）は画面に出ないので数えない。
    const edges = line => { const type = id(line.type); return (type === 'end' ? [] : type === 'choice' ? (choicesByLine.get(id(line.id)) || []).map(o => id(o.next)) : type === 'check' ? [id(line.next), id(line.else_next)] : [id(line.next)]).filter(key => key && lines.has(key)); };
    const weight = line => id(line.type) === 'check' ? 0 : 1;
    let depthCache = null; const restCache = new Map();
    function depths() {
      if (depthCache) return depthCache;
      depthCache = new Map();
      if (!lines.has(startId)) return depthCache;
      // 開始行からの最短（読んだ行数）。重みが 0 と 1 だけなので両端キューで足りる。
      const queue = [startId]; depthCache.set(startId, weight(lines.get(startId)));
      for (let head = 0; head < queue.length && head < 200000; head++) {
        const key = queue[head], base = depthCache.get(key);
        for (const next of edges(lines.get(key))) { const d = base + weight(lines.get(next)); if (!depthCache.has(next) || d < depthCache.get(next)) { depthCache.set(next, d); queue.push(next); } }
      }
      return depthCache;
    }
    function rest(lineId) {
      // この行から結末までの、いちばん長い残り（この行は含めない）。循環は 0 として打ち切る。
      const walking = new Set();
      const walk = key => {
        if (restCache.has(key)) return restCache.get(key);
        if (walking.has(key) || walking.size > 5000) return 0;
        walking.add(key);
        let best = 0; for (const next of edges(lines.get(key))) best = Math.max(best, weight(lines.get(next)) + walk(next));
        walking.delete(key); restCache.set(key, best); return best;
      };
      return walk(lineId);
    }
    function percent(lineId) {
      const key = id(lineId); if (!lines.has(key)) return null;
      const read = depths().get(key); if (!Number.isFinite(read)) return null;
      const total = read + rest(key); if (!(total > 0)) return null;
      return Math.max(1, Math.min(100, Math.round(read / total * 100)));
    }

    // ---- 時間の言い方 ----
    function ago(savedAt, at) {
      const then = timeOf(savedAt); if (!Number.isFinite(then)) return '';
      const diff = nowMs(at) - then;
      if (diff < MINUTE) return t('resume.ago_now', 'たった今');
      if (diff < HOUR) return t('resume.ago_minutes', '{{n}}分前', {n: Math.floor(diff / MINUTE)});
      if (diff < DAY) return t('resume.ago_hours', '{{n}}時間前', {n: Math.floor(diff / HOUR)});
      const days = Math.floor(diff / DAY);
      if (days < 30) return t('resume.ago_days', '{{n}}日前', {n: days});
      if (days < 365) return t('resume.ago_months', '{{n}}か月前', {n: Math.floor(days / 30)});
      return t('resume.ago_years', '{{n}}年以上前', {n: Math.floor(days / 365)});
    }
    function dateLabel(savedAt, at) {
      const then = timeOf(savedAt); if (!Number.isFinite(then)) return '';
      const d = new Date(then), n = new Date(nowMs(at));
      const vars = {year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: two(d.getMinutes())};
      return d.getFullYear() === n.getFullYear() ? t('resume.date_same_year', '{{month}}/{{day}} {{hour}}:{{minute}}', vars) : t('resume.date_other_year', '{{year}}/{{month}}/{{day}}', vars);
    }
    // 最後に保存してから決めた時間（既定 6 時間）以上あいたか。0 なら毎回。
    function shouldShow(savedAt, at) {
      const cfg = config(), then = timeOf(savedAt);
      if (!cfg.enabled || !Number.isFinite(then)) return false;
      return cfg.gapHours === 0 || nowMs(at) - then >= cfg.gapHours * HOUR;
    }

    // ---- 文にする ----
    const lineLabel = (speaker, body, limit) => speaker ? t('resume.line', '{{speaker}}「{{text}}」', {speaker, text: clip(body, limit)}) : t('resume.line_narration', '{{text}}', {text: clip(body, limit)});
    const sourceLabel = record => record.kind === 'auto' ? t('resume.source_auto', '自動保存') : record.kind === 'quick' ? t('resume.source_quick', 'クイックセーブ') : t('resume.source_slot', 'セーブ {{slot}}', {slot: record.slot});
    function lastLine(snapshot) {
      const history = cleanHistory(snapshot && snapshot.history);
      for (let i = history.length - 1; i >= 0; i--) if (history[i].type === 'line') return {speaker: history[i].speaker, text: history[i].text};
      const line = lines.get(id(snapshot && snapshot.lineId));
      return line ? {speaker: personName(id(line.speaker)), text: displayText(line.text)} : {speaker: '', text: ''};
    }
    function summarize(record, at) {
      if (!object(record) || !object(record.snapshot) || !playable(record.snapshot.lineId)) return null;
      const where = place(record.snapshot.lineId), last = lastLine(record.snapshot), pct = percent(record.snapshot.lineId);
      const agoText = ago(record.savedAt, at), date = dateLabel(record.savedAt, at);
      return {
        kind: record.kind, slot: record.slot ?? null, source: sourceLabel(record),
        place: where, placeText: where.label,
        last: {speaker: last.speaker, text: clip(last.text, SUMMARY_CHARS), label: last.text ? lineLabel(last.speaker, last.text, SUMMARY_CHARS) : ''},
        percent: pct, progressText: pct === null ? '' : t('resume.progress', '全体の {{percent}}% あたり', {percent: pct}),
        ago: agoText, date, savedText: agoText && date ? t('resume.saved', '{{ago}}（{{date}}）に保存', {ago: agoText, date}) : ''
      };
    }
    function titleSummary(at) {
      if (!config().enabled) return null;
      const record = latest(); return record ? summarize(record, at) : null;
    }
    // 再開した記録から、ここまでのあらすじの材料を作る（履歴が短い・無いときは、ある分だけ）。
    function recap(snapshot, count) {
      const cfg = config(), wanted = typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= MAX_LINES ? count : cfg.lines;
      const history = cleanHistory(snapshot && snapshot.history), current = id(snapshot && snapshot.lineId);
      const here = place(current);
      // 読んだ章：履歴に出てくる場面を順に。質問だけの場面は省く（「答えた質問」に出るため）。
      const scenes = [];
      const addScene = lineId => { const line = lines.get(id(lineId)); if (!line) return; const scene = id(line.scene); if (!scenes.includes(scene)) scenes.push(scene); };
      for (const entry of history) if (entry.type === 'line') addScene(entry.id);
      addScene(current);
      const chapters = scenes.filter(scene => scene === startScene || !sceneHasChoice.get(scene)).map(scene => {
        const route = splitScene(scene);
        if (route) return route.character === here.character || !here.character ? (route.chapter || personName(route.character)) : t('resume.place_route', '{{name}}のルート・{{chapter}}', {name: personName(route.character), chapter: route.chapter});
        return !scene || scene === startScene ? t('resume.place_intro', 'はじまり') : scene;
      }).filter((name, index, all) => name && all.indexOf(name) === index);
      // 直前の行：いま画面に出ている行（履歴の最後）は除く。
      const spoken = history.filter(entry => entry.type === 'line');
      if (spoken.length && spoken[spoken.length - 1].id === current) spoken.pop();
      const recent = (wanted ? spoken.slice(-wanted) : []).map(entry => ({speaker: entry.speaker, text: clip(entry.text, CARD_CHARS), label: lineLabel(entry.speaker, entry.text, CARD_CHARS)}));
      // 答えた質問と、自分の選んだ選択肢。
      const answers = [];
      history.forEach((entry, index) => {
        if (entry.type !== 'choice') return;
        let question = '';
        for (let i = index - 1; i >= 0; i--) if (history[i].type === 'line') { if (history[i].id === entry.id) question = history[i].text; break; }
        if (!question && lines.has(entry.id)) question = displayText(lines.get(entry.id).text);
        const q = clip(question, CARD_CHARS), a = clip(entry.text, CARD_CHARS);
        answers.push({question: q, answer: a, label: q ? t('resume.answer', '{{question}} → {{answer}}', {question: q, answer: a}) : a});
      });
      return {place: here, chapters, lines: recent, answers: answers.slice(-MAX_ANSWERS), answersTotal: answers.length};
    }
    // 再開した直後のカード。出さないときは null（設定 OFF・間隔が短い・全オートやスキップ中）。
    function card(record, state = {}) {
      const cfg = config();
      if (!cfg.enabled || !object(record) || !object(record.snapshot) || !playable(record.snapshot.lineId)) return null;
      const mode = object(state) ? id(state.mode) : '';
      if (mode === 'fullauto' || mode === 'skip' || (object(state) && state.busy === true)) return null;
      const at = object(state) ? state.now : undefined;
      if (!shouldShow(record.savedAt, at)) return null;
      const body = recap(record.snapshot, cfg.lines), agoText = ago(record.savedAt, at);
      return {
        heading: t('resume.card_heading', '前回まで'),
        saved: t('resume.card_saved', '{{ago}}の記録（{{source}}）', {ago: agoText, source: sourceLabel(record)}),
        placeText: body.place.label,
        chaptersLabel: t('resume.card_chapters', '読んだ章'), chapters: body.chapters,
        linesLabel: t('resume.card_lines', '直前の会話'), lines: body.lines,
        answersLabel: t('resume.card_answers', '答えた質問'), answers: body.answers,
        hint: t('resume.card_hint', 'クリックや Enter で、そのまま続きへ'),
        closeLabel: t('resume.card_close', '「前回まで」を閉じる')
      };
    }
    return {config, records, latest, place, percent, ago, dateLabel, shouldShow, lastLine, summarize, titleSummary, recap, card, text: t};
  }

  // 座標はすべてゲームの上端から。会話枠のすぐ上のきずなの表示（約 40px）も空ける。
  function cardLayout(barBottom, stackBottom, dialogueTop, height) {
    const top = Math.ceil(Math.max(0, barBottom, stackBottom) + 8);
    const bottom = Math.floor(Math.min(dialogueTop - 44, height - 8));
    return {top, maxHeight: Math.max(0, bottom - top)};
  }

  // 画面：題名画面の要約と、再開した直後のカード。app.js からはここだけを呼ぶ。
  function mount(options = {}) {
    const none = {refresh() {}, hide() {}, isOpen() { return false; }, destroy() {}, summary: null, card: null, core: null};
    let core;
    try { core = options.resume || create(options); } catch (_) { return none; }
    const game = options.game, doc = game && game.ownerDocument;
    if (!game || !doc) return none;
    if (mounted.has(game)) return mounted.get(game);
    if (!core.config().enabled) return none;
    const view = doc.defaultView || root;
    const t = core.text;
    const el = (tag, cls, value) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (value !== undefined) e.textContent = value; return e; };
    const state = () => { try { const s = typeof options.getState === 'function' ? options.getState() : null; return object(s) ? s : {}; } catch (_) { return {}; } };
    const busy = () => { try { return typeof options.isBusy === 'function' && !!options.isBusy(); } catch (_) { return false; } };
    const titleScreen = options.titleScreen || null, dialogue = options.dialogue || null;

    // ---- 題名画面の要約 ----
    const summaryBox = el('div', 'pg-resume-summary'); summaryBox.id = 'pgResumeSummary';
    summaryBox.setAttribute('role', 'group'); summaryBox.setAttribute('aria-label', t('resume.summary_aria', 'いちばん新しい記録の要約')); summaryBox.hidden = true;
    try {
      const anchor = options.anchor;
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(summaryBox, anchor.nextSibling);
      else if (titleScreen) (titleScreen.firstElementChild || titleScreen).appendChild(summaryBox);
    } catch (_) {}
    let summaryKey = '';
    function refresh() {
      if (!summaryBox.parentNode) return;
      let s = null; try { s = core.titleSummary(); } catch (_) {}
      const key = s ? JSON.stringify([s.source, s.placeText, s.progressText, s.last.label, s.savedText]) : '';
      if (key === summaryKey) return;
      summaryKey = key; summaryBox.replaceChildren(); summaryBox.hidden = !s;
      if (!s) return;
      const head = el('p', 'pg-resume-summary-head');
      head.append(el('span', 'pg-resume-heading', t('resume.summary_heading', '前回はここまで')), el('span', 'pg-resume-source', s.source));
      const where = el('p', 'pg-resume-place'); where.append(el('span', 'pg-resume-place-name', s.placeText));
      if (s.progressText) where.append(el('span', 'pg-resume-progress', s.progressText));
      summaryBox.append(head, where);
      if (s.last.label) summaryBox.append(el('p', 'pg-resume-last', s.last.label));
      if (s.savedText) summaryBox.append(el('p', 'pg-resume-saved', s.savedText));
    }

    // ---- 再開した直後のカード ----
    const cardBox = el('aside', 'pg-resume-card'); cardBox.id = 'pgResumeCard';
    cardBox.setAttribute('role', 'status'); cardBox.setAttribute('aria-live', 'polite'); cardBox.hidden = true;
    game.appendChild(cardBox);
    let open = false, shownAt = 0, watcher = null, sizeWatcher = null;
    const stamp = () => { try { return view.performance.now(); } catch (_) { return 0; } };
    const bar = game.querySelector('.topbar');
    const blockers = '.pg-achieve-toast, #eventImageOnly';
    function position() {
      if (!open) return;
      try {
        const outer = game.getBoundingClientRect(), stack = game.querySelector('.pg-notice-stack');
        const rectOf = e => {
          if (!e || e.hidden || !e.getClientRects().length || view.getComputedStyle?.(e).visibility === 'hidden') return null;
          const rect = e.getBoundingClientRect();
          return rect.height > 0 ? rect : null;
        };
        const barBottom = (rectOf(bar)?.bottom ?? outer.top) - outer.top;
        const stackBottom = (rectOf(stack)?.bottom ?? outer.top) - outer.top;
        const dialogueTop = (rectOf(dialogue)?.top ?? Infinity) - outer.top;
        const mine = cardBox.getBoundingClientRect();
        let occupiedBottom = stackBottom;
        for (const e of game.querySelectorAll?.(blockers) || []) {
          const rect = rectOf(e);
          if (rect && rect.width > 0 && rect.top < outer.top + dialogueTop && rect.right > mine.left && rect.left < mine.right) {
            occupiedBottom = Math.max(occupiedBottom, rect.bottom - outer.top);
          }
        }
        const {top, maxHeight} = cardLayout(barBottom, occupiedBottom, dialogueTop, outer.height);
        cardBox.style.top = `${top}px`;
        cardBox.style.maxHeight = `${maxHeight}px`;
        cardBox.style.visibility = maxHeight < 24 ? 'hidden' : '';
      } catch (_) {}
    }
    function watchPosition() {
      view.addEventListener('resize', position);
      game.addEventListener('animationend', position);
      if (typeof view.MutationObserver === 'function') {
        watcher = new view.MutationObserver(records => {
          if (records.some(({target, attributeName}) => !cardBox.contains(target) &&
              (attributeName !== 'style' || target.matches?.(`.pg-notice-stack, ${blockers}`)))) position();
        });
        watcher.observe(game, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'style']});
      }
      if (typeof view.ResizeObserver === 'function') {
        sizeWatcher = new view.ResizeObserver(position);
        for (const e of [game, bar, dialogue, game.querySelector('.pg-notice-stack')]) if (e) sizeWatcher.observe(e);
      }
    }
    function hide() {
      if (!open) return;
      open = false;
      const hadFocus = cardBox.contains(doc.activeElement);
      cardBox.hidden = true; cardBox.replaceChildren();
      doc.removeEventListener('click', onClick, true); doc.removeEventListener('keydown', onKey, true);
      watcher?.disconnect(); watcher = null;
      sizeWatcher?.disconnect(); sizeWatcher = null;
      view.removeEventListener('resize', position);
      game.removeEventListener('animationend', position);
      if (hadFocus && dialogue && typeof dialogue.focus === 'function') { try { dialogue.focus({preventScroll: true}); } catch (_) {} }
    }
    // 進む操作と同時に消える。操作そのものは止めない（preventDefault も stopPropagation もしない）。
    function onClick(event) { if (event && typeof event.timeStamp === 'number' && event.timeStamp < shownAt) return; hide(); }
    function onKey(event) {
      if (!event || ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(event.key)) return;
      if (typeof event.timeStamp === 'number' && event.timeStamp < shownAt) return;
      hide();
    }
    function show(model) {
      if (!model) return false;
      hide();
      cardBox.replaceChildren(); cardBox.setAttribute('aria-label', model.heading);
      const head = el('div', 'pg-resume-card-head');
      const close = el('button', 'pg-resume-close', '×'); close.type = 'button'; close.setAttribute('aria-label', model.closeLabel); close.title = model.closeLabel;
      head.append(el('strong', 'pg-resume-heading', model.heading), el('span', 'pg-resume-card-saved', model.saved), close);
      cardBox.append(head, el('p', 'pg-resume-place', model.placeText));
      const block = (label, items, cls, tag) => {
        if (!items.length) return;
        const wrap = el('div', 'pg-resume-block'), listBox = el(tag, cls);
        for (const item of items) listBox.append(el('li', '', typeof item === 'string' ? item : item.label));
        wrap.append(el('span', 'pg-resume-label', label), listBox); cardBox.append(wrap);
      };
      block(model.chaptersLabel, model.chapters, 'pg-resume-chapters', 'ol');
      block(model.linesLabel, model.lines, 'pg-resume-lines', 'ul');
      block(model.answersLabel, model.answers, 'pg-resume-answers', 'ul');
      cardBox.append(el('p', 'pg-resume-hint', model.hint));
      cardBox.hidden = false; open = true; shownAt = stamp();
      position();
      doc.addEventListener('click', onClick, true); doc.addEventListener('keydown', onKey, true);
      watchPosition();
      return true;
    }

    // ---- 再開を知る：記録を読む関数（自動保存・手動の枠・クイック）が呼ばれたことを覚え、
    //      その操作が終わった時点で会話が本当に入れ替わっていたらカードを出す。読み込みの結果や例外はそのまま返す。 ----
    const later = fn => { try { if (typeof view.queueMicrotask === 'function') { view.queueMicrotask(fn); return; } } catch (_) {} Promise.resolve().then(fn); };
    let pending = null;
    function note(kind, slot, savedAt, historyBefore) {
      const mine = pending = {kind, slot, savedAt, historyBefore};
      later(() => {
        if (pending !== mine) return;
        pending = null;
        try {
          const s = state();
          // 読み込みが取り消された・失敗したときは履歴が入れ替わっていない。
          if (!s.active || s.overlay || !Array.isArray(s.history) || s.history === mine.historyBefore || busy()) return;
          show(core.card({kind, slot, savedAt, snapshot: {lineId: s.lineId, history: s.history}}, {mode: s.mode}));
        } catch (_) {}
      });
    }
    const restore = [];
    const wrap = (target, name, before) => {
      if (!target || typeof target[name] !== 'function') return;
      const original = target[name];
      const wrapped = function (...args) {
        let info = null, history = null;
        try { info = before(args); history = state().history; } catch (_) { info = null; }
        const result = original.apply(this, args);
        try { if (info && info.savedAt && !(name === 'load' && object(result) && result.ok === false)) note(info.kind, info.slot, info.savedAt, history); } catch (_) {}
        return result;
      };
      try { target[name] = wrapped; restore.push(() => { if (target[name] === wrapped) target[name] = original; }); } catch (_) {}
    };
    const kit = options.saveKit, quick = options.quick;
    wrap(kit, 'loadAuto', () => { const info = kit.autoInfo(); return object(info) && info.status === 'ok' ? {kind: 'auto', slot: null, savedAt: info.savedAt} : null; });
    wrap(kit, 'load', args => { const row = (kit.list() || []).find(r => object(r) && r.slot === args[0] && r.status === 'ok'); return row ? {kind: 'slot', slot: row.slot, savedAt: row.savedAt} : null; });
    wrap(quick, 'load', () => { const info = quick.info(); return object(info) && info.exists ? {kind: 'quick', slot: null, savedAt: info.when} : null; });

    // 題名画面が出るたび（題名へ戻る・パネルを閉じる）と、1 分ごとに要約を合わせる。
    let observer = null, timer = null;
    const titleVisible = () => !titleScreen || !titleScreen.hidden;
    try {
      if (titleScreen && view && typeof view.MutationObserver === 'function') { observer = new view.MutationObserver(() => { if (titleVisible()) refresh(); }); observer.observe(titleScreen, {attributes: true, attributeFilter: ['hidden', 'inert']}); }
      if (view && typeof view.setInterval === 'function') timer = view.setInterval(() => { if (titleVisible() && !doc.hidden) refresh(); }, 60000);
    } catch (_) {}
    refresh();
    function destroy() {
      if (mounted.get(game) !== ui) return;
      mounted.delete(game);
      pending = null;
      hide(); restore.splice(0).forEach(fn => fn());
      try { if (observer) observer.disconnect(); if (timer !== null) view.clearInterval(timer); } catch (_) {}
      summaryBox.remove(); cardBox.remove();
    }
    const ui = {refresh, hide, isOpen: () => open, destroy, summary: summaryBox, card: cardBox, core};
    mounted.set(game, ui);
    return ui;
  }

  return {create, mount, QUICK_KEY, cardLayout};
});
