/* 選択の手ごたえ：選んだ直後の短い知らせと、きずなゲージ。
   create() は状態と判断だけ（DOM なし。Node から検査できる）。mount() が画面を作る。
   好感度の計算・結末の判定には触れない（読むだけ）。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgBond = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const GUIDE_KEY = 'sharehouse-guide-preferences-v1';
  const AUTO_NOTICE_MS = 1200;   // AUTO 中は知らせを短くする
  const MAX_NOTICE_MS = 20000;
  const MAX_PIPS = 12;           // これより段が多いときは帯で描く
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const id = x => x === null || x === undefined ? '' : String(x);
  const finite = x => typeof x === 'number' && Number.isFinite(x);
  const blank = x => x === null || x === undefined || String(x).trim() === '';
  const fill = (value, vars) => String(value).replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (whole, name) => own(vars || {}, name) ? String(vars[name]) : whole);

  // 攻略メモの保存値からネタバレ度（0〜2）を読む。壊れていれば既定値。
  function spoilerLevel(raw, fallback) {
    const base = [0, 1, 2].includes(Number(fallback)) && !blank(fallback) ? Number(fallback) : 1;
    try {
      const saved = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (object(saved) && [0, 1, 2].includes(saved.advice_spoiler_level)) return saved.advice_spoiler_level;
    } catch (_) {}
    return base;
  }

  function create(options = {}) {
    const data = object(options.data) ? options.data : {};
    const list = key => Array.isArray(data[key]) ? data[key].filter(object) : [];
    const getSetting = (key, fallback) => { try { return typeof options.settings === 'function' ? options.settings(key, fallback) : object(options.settings) && own(options.settings, key) ? options.settings[key] : fallback; } catch (_) { return fallback; } };
    const t = (key, fallback, vars = {}) => {
      try { if (typeof options.text === 'function') { const value = options.text(key, fallback, vars); if (typeof value === 'string' && value) return value; } } catch (_) {}
      return fill(fallback, vars);
    };
    const gameSettings = {};
    for (const item of list('settings')) if (!blank(item.key)) gameSettings[id(item.key)] = item.value;
    const gameNumber = (key, fallback) => { const raw = gameSettings[key]; if (blank(raw) || typeof raw === 'boolean') return fallback; const n = Number(raw); return Number.isFinite(n) ? n : fallback; };
    const min = gameNumber('affection_min', 0), max = gameNumber('affection_max', 100);
    const initial = gameNumber('initial_affection', 0), baseThreshold = gameNumber('ending_threshold', 0);
    const characters = new Map(list('characters').map(item => [id(item.id), item]));
    const lines = new Map(list('lines').map(item => [id(item.id), item]));
    const choicesByLine = new Map();
    for (const item of list('choices')) { const key = id(item.line_id); if (!choicesByLine.has(key)) choicesByLine.set(key, []); choicesByLine.get(key).push(item); }
    const scoring = option => object(option) && !blank(option.character) && !blank(option.delta) && typeof option.delta !== 'boolean' && Number.isFinite(Number(option.delta)) && characters.has(id(option.character)) && id(option.character) !== 'hero';

    // 行ごとに「どの住人のルートか」を求める。先に進んだとき好感度に関わる住人がちょうど 1 人ならその人。
    // 何も残っていない行（結末の文など）は、手前の行から引き継ぐ。
    const edges = line => {
      const out = [];
      if (line.type === 'choice') for (const option of choicesByLine.get(id(line.id)) || []) out.push(id(option.next));
      else { out.push(id(line.next)); if (line.type === 'check') out.push(id(line.else_next)); }
      return out.filter(next => next && lines.has(next));
    };
    const direct = line => {
      const set = new Set();
      if (line.type === 'choice') for (const option of choicesByLine.get(id(line.id)) || []) if (scoring(option)) set.add(id(option.character));
      if (line.type === 'check' && characters.has(id(line.condition_character))) set.add(id(line.condition_character));
      return set;
    };
    const ahead = new Map();
    for (const [key, line] of lines) ahead.set(key, direct(line));
    for (let round = 0, changed = true; changed && round <= lines.size; round++) {
      changed = false;
      for (const [key, line] of lines) { const mine = ahead.get(key); for (const next of edges(line)) for (const who of ahead.get(next)) if (!mine.has(who)) { mine.add(who); changed = true; } }
    }
    const route = new Map();
    for (const [key, set] of ahead) if (set.size === 1) route.set(key, [...set][0]);
    for (let round = 0, changed = true; changed && round <= lines.size; round++) {
      changed = false;
      for (const [key, line] of lines) {
        const who = route.get(key); if (!who) continue;
        for (const next of edges(line)) if (!route.has(next) && ahead.get(next).size === 0) { route.set(next, who); changed = true; }
      }
    }
    const thresholds = new Map();
    for (const line of lines.values()) {
      if (line.type !== 'check') continue;
      const who = id(line.condition_character); if (!who || thresholds.has(who)) continue;
      const value = blank(line.condition_min) ? baseThreshold : Number(line.condition_min);
      thresholds.set(who, Number.isFinite(value) ? value : baseThreshold);
    }

    function config() {
      const rawMs = getSetting('bond_notice_ms', 2600);
      const ms = finite(rawMs) && rawMs >= 0 ? Math.min(MAX_NOTICE_MS, rawMs) : 2600;
      return {enabled: getSetting('enable_bond', true) !== false, gauge: getSetting('bond_gauge', true) !== false, noticeMs: ms, min, max, threshold: baseThreshold};
    }
    const routeOf = lineId => route.get(id(lineId)) || '';
    // from の行から読み進めて、次に画面へ出る行が to になりうるか（判定の行は画面に出ないので通り抜ける）。
    // 「選択前に戻る」やロードで別の場所へ移ったことを見分けるのに使う。
    function follows(from, to) {
      const target = id(to), start = lines.get(id(from));
      if (!start || !target) return false;
      const seen = new Set(), queue = [...edges(start)];
      while (queue.length) {
        const key = queue.shift(); if (seen.has(key)) continue; seen.add(key);
        if (key === target) return true;
        const line = lines.get(key); if (line && line.type === 'check') queue.push(...edges(line));
      }
      return false;
    }
    const thresholdFor = who => thresholds.has(id(who)) ? thresholds.get(id(who)) : baseThreshold;
    const nameOf = who => { const person = characters.get(id(who)); return person && !blank(person.name) ? String(person.name) : ''; };
    const clamp = value => Math.max(min, Math.min(max, value));

    // 選んだ選択肢が好感度にどう響いたか。対象外なら null。
    function judge(input = {}) {
      const option = input.option;
      if (!scoring(option)) return null;
      const who = id(option.character), delta = Number(option.delta);
      let after = finite(input.after) ? input.after : null, before = finite(input.before) ? input.before : null;
      if (after === null && before !== null) after = clamp(before + delta);
      if (before === null && after !== null) before = after - delta;
      if (before === null || after === null) { before = initial; after = clamp(initial + delta); }
      const kind = after > before ? 'up' : after < before ? 'down' : delta > 0 ? 'full' : 'stay';
      return {character: who, name: nameOf(who), kind, before, after, delta};
    }
    // 知らせ。出さないときは null。mode は 'manual'・'auto'・'skip'・'fullauto'。
    function notice(input = {}) {
      const c = config();
      if (!c.enabled || c.noticeMs <= 0) return null;
      const mode = id(input.mode) || 'manual';
      if (mode === 'fullauto' || mode === 'skip') return null;
      const result = judge(input);
      if (!result || !result.name) return null;
      const vars = {name: result.name};
      const message = result.kind === 'up' ? t('bond.up', '{{name}}との距離が近づいた', vars)
        : result.kind === 'down' ? t('bond.down', '{{name}}との距離が少し開いた', vars)
        : result.kind === 'full' ? t('bond.full', '{{name}}とは、もう十分に通じ合っている', vars)
        : t('bond.stay', '{{name}}は少し考えこんでいる', vars);
      return {text: message, kind: result.kind, character: result.character, after: result.after, ms: mode === 'auto' ? Math.min(c.noticeMs, AUTO_NOTICE_MS) : c.noticeMs};
    }
    // きずなゲージ。出さないときは null。spoiler は 0＝伏せる／1＝目安／2＝選択肢。
    function gauge(input = {}) {
      const c = config();
      if (!c.enabled || !c.gauge) return null;
      const level = [0, 1, 2].includes(input.spoiler) ? input.spoiler : 1;
      if (level === 0) return null;
      const who = routeOf(input.lineId), name = nameOf(who);
      if (!who || !name || !(max > min)) return null;
      const raw = object(input.affection) && own(input.affection, who) ? input.affection[who] : initial;
      const value = clamp(finite(raw) ? raw : initial);
      const threshold = thresholdFor(who), range = max - min;
      const pips = Number.isInteger(range) && Number.isInteger(min) && range >= 1 && range <= MAX_PIPS ? range : 0;
      const lineVisible = threshold > min && threshold <= max;
      const percent = value => Math.max(0, Math.min(100, (value - min) / range * 100));
      const reached = value >= threshold, remaining = Math.max(0, threshold - value);
      const showNumber = level === 2;
      const vars = {name, value: value - min, max: range, n: remaining};
      return {character: who, name, level, value, min, max, threshold, pips, filled: pips ? Math.max(0, Math.min(pips, Math.floor(value - min))) : 0,
        linePip: pips && lineVisible ? Math.max(0, Math.min(pips, Math.ceil(threshold - min))) : 0, lineVisible,
        percent: percent(value), linePercent: percent(threshold), reached, remaining, showNumber,
        label: t('bond.gauge_name', '{{name}}', vars),
        valueText: showNumber ? t('bond.value', '{{value}} / {{max}}', vars) : '',
        remainText: showNumber ? (reached ? t('bond.reached', '恋人の結末に届いている', vars) : t('bond.remaining', '恋人の結末まであと {{n}}', vars)) : '',
        aria: showNumber ? t('bond.gauge_aria_number', '{{name}}とのきずな：{{max}} のうち {{value}}', vars) : t('bond.gauge_aria', '{{name}}とのきずな', vars)};
    }
    return {config, routeOf, follows, thresholdFor, nameOf, judge, notice, gauge};
  }

  // 画面。options: {game, dialogue, data, settings, text, getState, storage}
  // getState() は {active, lineId, affection, mode} を返す。
  function mount(options = {}) {
    const none = {choose() {}, refresh() {}, destroy() {}, element: null};
    let bond;
    try { bond = options.bond || create(options); } catch (_) { return none; }
    const game = options.game, doc = game && game.ownerDocument;
    if (!game || !doc || !bond.config().enabled) return none;
    const dialogue = options.dialogue || game.querySelector('#dialogue');
    const view = doc.defaultView || root;
    const el = (tag, cls) => { const e = doc.createElement(tag); if (cls) e.className = cls; return e; };
    const box = el('div', 'pg-bond'); box.id = 'pgBond';
    const noticeBox = el('div', 'pg-bond-notice'); noticeBox.id = 'pgBondNotice';
    noticeBox.setAttribute('role', 'status'); noticeBox.setAttribute('aria-live', 'polite'); noticeBox.setAttribute('aria-atomic', 'true'); noticeBox.hidden = true;
    const gaugeBox = el('div', 'pg-bond-gauge'); gaugeBox.id = 'pgBondGauge'; gaugeBox.setAttribute('role', 'img'); gaugeBox.hidden = true;
    box.append(noticeBox, gaugeBox); game.append(box);
    let timer = null, shown = null, last = {}, lastKey = '', frame = 0;
    const state = () => { try { const s = typeof options.getState === 'function' ? options.getState() : null; return object(s) ? s : {}; } catch (_) { return {}; } };
    const spoiler = () => {
      const fallback = (() => { try { return typeof options.settings === 'function' ? options.settings('advice_spoiler_level', 1) : 1; } catch (_) { return 1; } })();
      let raw = null;
      try { const store = options.storage || (view && view.localStorage); raw = store ? store.getItem(GUIDE_KEY) : null; } catch (_) {}
      return spoilerLevel(raw, fallback);
    };
    const hideNotice = () => { if (timer !== null) { clearTimeout(timer); timer = null; } shown = null; noticeBox.hidden = true; noticeBox.textContent = ''; };
    const position = () => {
      try {
        if (!dialogue || !dialogue.getClientRects().length) return;
        const outer = game.getBoundingClientRect(), inner = dialogue.getBoundingClientRect();
        box.style.left = `${Math.max(0, inner.left - outer.left)}px`;
        box.style.bottom = `${Math.max(0, outer.bottom - inner.top + 6)}px`;
        box.style.maxWidth = `${Math.max(120, inner.width)}px`;
      } catch (_) {}
    };
    const requestPosition = () => { if (!view || typeof view.requestAnimationFrame !== 'function') { position(); return; } view.cancelAnimationFrame(frame); frame = view.requestAnimationFrame(position); };
    function drawGauge(g) {
      const key = JSON.stringify([g.character, g.level, g.value, g.max, g.min, g.threshold, g.label, g.valueText, g.remainText]);
      if (key === lastKey) return;
      const grew = lastKey && own(last, g.character) && g.value > last[g.character];
      lastKey = key;
      gaugeBox.replaceChildren();
      gaugeBox.setAttribute('aria-label', g.aria);
      gaugeBox.classList.toggle('is-reached', g.reached);
      const name = el('span', 'pg-bond-name'); name.textContent = g.label;
      const track = el('span', g.pips ? 'pg-bond-track' : 'pg-bond-track pg-bond-bar');
      if (g.pips) {
        for (let i = 0; i < g.pips; i++) {
          if (g.lineVisible && i === g.linePip) track.append(el('span', 'pg-bond-line'));
          track.append(el('span', i < g.filled ? 'pg-bond-pip is-on' : 'pg-bond-pip'));
        }
        if (g.lineVisible && g.linePip === g.pips) track.append(el('span', 'pg-bond-line'));
      } else {
        const fillBar = el('span', 'pg-bond-fill'); fillBar.style.width = `${g.percent}%`; track.append(fillBar);
        if (g.lineVisible) { const mark = el('span', 'pg-bond-line'); mark.style.left = `${g.linePercent}%`; track.append(mark); }
      }
      gaugeBox.append(name, track);
      if (g.showNumber) {
        const value = el('span', 'pg-bond-value'); value.textContent = g.valueText;
        const remain = el('span', 'pg-bond-remain'); remain.textContent = g.remainText;
        gaugeBox.append(value, remain);
      }
      gaugeBox.classList.remove('is-up');
      if (grew) { void gaugeBox.offsetWidth; gaugeBox.classList.add('is-up'); }
    }
    function refresh() {
      try {
        const s = state();
        const affection = object(s.affection) ? s.affection : {};
        // 「選択前に戻る」やロードで値か場所が変わったら、古い知らせは消す。
        // 値だけを見ると、好感度が動かない選択（上がらない・すでに最大）のあとに戻ったとき、知らせが残る。
        if (shown) {
          const here = id(s.lineId);
          if (!s.active || affection[shown.character] !== shown.after) hideNotice();
          else if (shown.line && here !== shown.line) { if (bond.follows(shown.line, here)) shown.line = here; else hideNotice(); }
        }
        const g = s.active ? bond.gauge({lineId: s.lineId, affection, spoiler: spoiler()}) : null;
        if (g) drawGauge(g); else lastKey = '';
        gaugeBox.hidden = !g;
        last = {...affection};
        requestPosition();
      } catch (_) { gaugeBox.hidden = true; }
    }
    // 選択が確定した直後に呼ぶ（好感度を足したあと、次の行を出す前）。
    function choose(option, affection) {
      try {
        const s = state(), who = object(option) ? id(option.character) : '';
        const after = object(affection) && own(affection, who) ? affection[who] : undefined;
        const n = bond.notice({option, before: own(last, who) ? last[who] : undefined, after, mode: s.mode});
        hideNotice();
        if (!n) return;
        noticeBox.textContent = n.text; noticeBox.dataset.kind = n.kind; noticeBox.hidden = false;
        shown = {character: n.character, after: n.after, line: id(s.lineId)};   // line：知らせを出したときの行（選択の行）。読み進めるたびに refresh が更新する
        timer = setTimeout(hideNotice, n.ms);
        requestPosition();
      } catch (_) {}
    }
    let observer = null;
    try { if (view && view.ResizeObserver && dialogue) { observer = new view.ResizeObserver(requestPosition); observer.observe(game); observer.observe(dialogue); } } catch (_) {}
    // 攻略メモでネタバレ度を変えたら、すぐゲージに映す。
    const onChange = () => setTimeout(refresh, 0);
    doc.addEventListener('change', onChange);
    function destroy() { hideNotice(); if (observer) observer.disconnect(); doc.removeEventListener('change', onChange); box.remove(); }
    refresh();
    return {choose, refresh, destroy, element: box};
  }
  return {create, mount, spoilerLevel, GUIDE_KEY};
});
