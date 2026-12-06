/* 結末のふり返りと次のおすすめ。
   create() は状態と判断だけ（DOM なし。Node から検査できる）。mount() が結末の画面に足す。
   会話の進み方・好感度の計算・結末の判定・記録には触れない（読むだけ）。
   選んだ答えは、その周回の履歴（state.history の type:'choice'）から拾う。
   履歴はセーブに入り、「選択前に戻る」やロードで巻き戻るので、今の周回で実際に通った答えになる。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgRecap = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const GUIDE_KEY = 'sharehouse-guide-preferences-v1';
  const MAX_COMBOS = 4096;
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

  function create(options) {
    options = object(options) ? options : {};
    const data = object(options.data) ? options.data : {};
    const list = key => Array.isArray(data[key]) ? data[key].filter(object) : [];
    const advice = options.advice || (root && root.PgAdvice) || null;
    const fullauto = options.fullauto || (root && root.PgFullAuto) || null;
    const getSetting = (key, fallback) => { try { return typeof options.settings === 'function' ? options.settings(key, fallback) : object(options.settings) && own(options.settings, key) ? options.settings[key] : fallback; } catch (_) { return fallback; } };
    const t = (key, fallback, vars = {}) => {
      try { if (typeof options.text === 'function') { const value = options.text(key, fallback, vars); if (typeof value === 'string' && value) return value; } } catch (_) {}
      return fill(fallback, vars);
    };
    let model = null;
    try { model = object(options.model) ? options.model : advice && typeof advice.analyze === 'function' ? advice.analyze(data) : null; } catch (_) { model = null; }
    const routes = model && Array.isArray(model.routes) ? model.routes.filter(r => object(r) && !blank(r.character) && Array.isArray(r.questions)) : [];
    const endings = model && Array.isArray(model.endings) ? model.endings.filter(e => object(e) && !blank(e.id)) : [];
    const gameSettings = {};
    for (const item of list('settings')) if (!blank(item.key)) gameSettings[id(item.key)] = item.value;
    const gameNumber = (key, fallback) => { const raw = gameSettings[key]; if (blank(raw) || typeof raw === 'boolean') return fallback; const n = Number(raw); return Number.isFinite(n) ? n : fallback; };
    const pick = (value, fallback) => finite(value) ? value : fallback;
    let min = pick(model && model._min, gameNumber('affection_min', 0)), max = pick(model && model._max, gameNumber('affection_max', 100));
    if (min > max) [min, max] = [max, min];
    const clamp = value => Math.max(min, Math.min(max, value));
    const initial = clamp(pick(model && model._initial, gameNumber('initial_affection', 0)));
    const characters = new Map(list('characters').map(item => [id(item.id), item]));
    // 選択肢の文の {{人物id}} は、画面と同じように名前に置き換える。
    const show = value => id(value).replace(/\{\{([^{}]+)\}\}/g, (token, key) => characters.has(key) ? id(characters.get(key).name) : token);
    const routeOf = character => routes.find(r => id(r.character) === id(character)) || null;
    const nameOf = route => !blank(route.name) ? id(route.name) : id(route.character);
    const optionsOf = q => Array.isArray(q && q.options) ? q.options.filter(o => object(o) && Number.isInteger(o.index)) : [];
    const deltaOf = o => finite(Number(o.delta)) && !blank(o.delta) ? Number(o.delta) : 0;
    const endName = kind => kind === 'high' ? t('recap.ending_high', '恋人の結末') : t('recap.ending_low', '友情の結末');
    const seenMap = meta => { try { const map = meta && typeof meta.endingsSeen === 'function' ? meta.endingsSeen() : null; return object(map) ? map : {}; } catch (_) { return {}; } };
    const level = value => [0, 1, 2].includes(value) ? value : 1;

    function config() { return {enabled: getSetting('enable_recap', true) !== false, open: getSetting('recap_open', true) !== false}; }
    // 今いる結末の行から、ルートと結末の種類を求める。
    function where(lineId) {
      const end = endings.find(e => id(e.id) === id(lineId));
      const route = end && routeOf(end.character);
      if (!route || (end.kind !== 'high' && end.kind !== 'low')) return null;
      return {end, route, threshold: finite(route.threshold) ? route.threshold : gameNumber('ending_threshold', 0)};
    }
    // 履歴から、このルートの質問ごとに選んだ答えを拾う。拾えない質問は known:false。
    function picks(input = {}) {
      const at = where(input.lineId);
      if (!at) return null;
      const history = Array.isArray(input.history) ? input.history : [];
      return at.route.questions.map((q, number) => {
        const lineId = id(q && q.lineId), opts = optionsOf(q), none = {number: number + 1, lineId, known: false, index: null, label: '', delta: 0, at: -1};
        let found = -1;
        for (let i = history.length - 1; i >= 0; i--) { const h = history[i]; if (object(h) && h.type === 'choice' && id(h.id) === lineId) { found = i; break; } }
        if (found < 0 || !opts.length) return none;
        const label = id(history[found].text), after = history[found + 1];
        const following = object(after) && after.type === 'line' ? id(after.id) : '';
        let cands = opts.filter(o => show(o.label) === label);
        if (cands.length !== 1 && following) { const byNext = (cands.length ? cands : opts).filter(o => id(o.next) === following); if (byNext.length) cands = byNext; }
        if (!cands.length || cands.some(o => deltaOf(o) !== deltaOf(cands[0]))) return none;
        return {number: number + 1, lineId, known: true, index: cands[0].index, label: show(cands[0].label), delta: deltaOf(cands[0]), at: found};
      });
    }
    const run = (start, deltas) => { let value = start; return deltas.map(d => { const before = value; value = clamp(value + d); return [before, value]; }); };
    const finish = (start, deltas) => deltas.reduce((value, d) => clamp(value + d), start);
    // 周回のはじめの好感度。引き継ぎの値が分かっていて計算が合えばそれ、無ければ最後の値から逆算する。
    function startOf(deltas, final, carried) {
      if (!finite(final)) return {value: null, known: false};
      if (finite(carried) && finish(clamp(carried), deltas) === final) return {value: clamp(carried), known: true};
      const sum = deltas.reduce((a, b) => a + b, 0), tries = [initial, final - sum];
      if (Number.isInteger(min) && Number.isInteger(max) && max - min <= 1000) for (let v = min; v <= max; v++) tries.push(v);
      const fits = [...new Set(tries)].filter(v => finite(v) && v >= min && v <= max && finish(v, deltas) === final);
      if (fits.length === 1) return {value: fits[0], known: true};
      // 上限・下限に当たって決めきれないときは、数字を言わない。
      return {value: null, known: false};
    }
    const stepKind = (delta, before, after) => after > before ? 'up' : after < before ? 'down' : delta > 0 ? 'full' : 'stay';
    const stepWord = kind => kind === 'up' ? t('recap.step_up', '▲ 近づいた') : kind === 'down' ? t('recap.step_down', '▼ 少し離れた')
      : kind === 'full' ? t('recap.step_full', '◆ もう十分に近い') : t('recap.step_stay', '－ そのまま');

    // 「別の答えを選ぶと変わる質問」（ネタバレ度 2）。
    function changes(at, chosen, start, name) {
      const other = at.end.kind === 'high' ? 'low' : 'high', ending = endName(other);
      const reach = value => other === 'high' ? value >= at.threshold : value < at.threshold;
      const questions = at.route.questions, deltas = chosen.map(c => c.delta), out = [];
      questions.forEach((q, i) => {
        for (const o of optionsOf(q)) {
          if (o.index === chosen[i].index) continue;
          const tried = deltas.slice(); tried[i] = deltaOf(o);
          if (reach(finish(start, tried))) out.push({kind: 'one', number: i + 1, index: o.index, text: t('recap.change_one', '{{n}} 問目で「{{label}}」を選ぶと、{{ending}}になる。', {n: i + 1, label: show(o.label), ending, name})});
        }
      });
      if (out.length) return out;
      // 1 問では変わらない：いちばん少ない問数で変わる組み合わせを探す。
      let combos = [[]];
      for (const q of questions) { const next = []; for (const c of combos) for (const o of optionsOf(q)) { if (next.length >= MAX_COMBOS) break; next.push(c.concat(o)); } combos = next; }
      const differs = combo => combo.filter((o, i) => o.index !== chosen[i].index).length;
      const full = combos.filter(c => c.length === questions.length);
      const best = full.filter(c => differs(c) > 0 && reach(finish(start, c.map(deltaOf)))).sort((a, b) => differs(a) - differs(b))[0];
      if (best) {
        const example = best.map((o, i) => o.index === chosen[i].index ? '' : t('recap.change_example', '{{n}} 問目「{{label}}」', {n: i + 1, label: show(o.label)})).filter(Boolean).join('、');
        return [{kind: 'many', count: differs(best), text: t('recap.change_many', '1 問だけ変えても結末は変わらない。{{count}} 問で別の答えを選ぶと、{{ending}}になる（例：{{example}}）。', {count: differs(best), ending, example, name})}];
      }
      if (start !== initial && full.some(c => reach(finish(initial, c.map(deltaOf))))) return [{kind: 'carry', text: t('recap.change_carry', '引き継いだ好感度（はじめから {{start}}）では、{{ending}}に届かない。引き継がずに始めると届く。', {start, ending, name})}];
      return [{kind: 'none', text: t('recap.change_none', 'この物語では、どの答えを選んでも{{ending}}には届かない。', {ending, name})}];
    }

    // ふり返り。出せないとき（結末の行ではない・壊れた入力）は null。
    // input: {lineId, history, affection, anchor, carry, spoiler, meta}
    function recap(input = {}) {
      if (!config().enabled || !object(input)) return null;
      const at = where(input.lineId);
      if (!at) return null;
      const spoiler = level(input.spoiler), character = id(at.route.character), name = nameOf(at.route);
      const chosen = picks(input), allKnown = chosen.every(c => c.known);
      const raw = object(input.affection) && own(input.affection, character) ? input.affection[character] : null;
      const final = finite(raw) ? clamp(raw) : null;
      const carried = object(input.carry) && own(input.carry, character) ? input.carry[character] : null;
      const deltas = chosen.map(c => c.delta);
      // anchor＝「履歴が length 件だったとき、好感度は affection だった」（周回のはじめ・ロード・選択前に戻る の時点）。
      // そこから後ろは足し算だけで正しく追える。手前に答えがあるときだけ逆算する。
      const anchor = object(input.anchor) && object(input.anchor.affection) && Number.isInteger(input.anchor.length) && input.anchor.length >= 0 ? input.anchor : null;
      const mid = anchor && finite(anchor.affection[character]) ? clamp(anchor.affection[character]) : null;
      let before = 0; while (before < chosen.length && chosen[before].known && chosen[before].at < (anchor ? anchor.length : 0)) before++;
      const anchored = allKnown && final !== null && mid !== null && finish(mid, deltas.slice(before)) === final;
      const start = !allKnown ? {value: null, known: false} : anchored ? (before === 0 ? {value: mid, known: true} : startOf(deltas.slice(0, before), mid, carried)) : startOf(deltas, final, carried);
      // 開始値を逆算できなくても、記録にある好感度を起点にした変化は確定する。
      const moves = start.known ? run(start.value, deltas) : [];
      if (anchored) run(mid, deltas.slice(before)).forEach((pair, i) => { moves[before + i] = pair; });
      const steps = chosen.map((c, i) => {
        const number = t('recap.step_number', '{{n}} 問目', {n: c.number});
        if (!c.known) return {number: c.number, known: false, kind: 'unknown', numberText: number, label: '', word: t('recap.step_unknown', '選んだ答えの記録がない'), change: '', text: number + ' ' + t('recap.step_unknown', '選んだ答えの記録がない')};
        const move = moves[i], [before, after] = move || [null, null];
        const kind = move ? stepKind(c.delta, before, after) : c.delta === 0 ? 'stay' : 'unknown';
        const label = t('recap.step_label', '「{{label}}」', {label: c.label}), word = kind === 'unknown' ? '' : stepWord(kind);
        // 数字は変化の前後が確定したときだけ（ネタバレ度 0 では出さない）。
        const change = move && spoiler > 0 ? t('recap.step_change', '（{{before}} → {{after}}）', {before, after}) : '';
        return {number: c.number, known: true, kind, index: c.index, numberText: number, label, word, change, before, after, text: [number, label, word + change].filter(Boolean).join(' ')};
      });
      const ending = endName(at.end.kind);
      const carriedOver = start.known && start.value !== initial;
      const summary = final === null ? t('recap.summary_none', '{{ending}}に着いた。', {ending, name})
        : !start.known ? t('recap.summary_plain', '最後の好感度は {{final}}。{{ending}}に着いた。', {final, ending, name})
        : carriedOver ? t('recap.summary_carry', '前の周回から引き継いだので、はじめから {{start}}。そこから {{final}} になり、{{ending}}に着いた。', {start: start.value, final, ending, name})
        : t('recap.summary', '好感度は {{start}} から {{final}} になり、{{ending}}に着いた。', {start: start.value, final, ending, name});
      const otherEnd = at.end.kind === 'high' ? at.route.lowEnd : at.route.highEnd;
      const otherSeen = !!(otherEnd && seenMap(input.meta)[otherEnd]);
      const other = spoiler === 0 || !otherEnd ? '' : otherSeen ? t('recap.other_seen', '{{name}}のもうひとつの結末は、もう見ている。', {name}) : t('recap.other_unseen', '{{name}}には、まだ見ていないもうひとつの結末がある。', {name});
      const changeList = spoiler === 2 && otherEnd && start.known && allKnown ? changes(at, chosen, start.value, name) : [];
      return {character, name, endId: id(at.end.id), kind: at.end.kind, ending, spoiler, start: start.known ? start.value : null, carried: carriedOver, final,
        title: t('recap.who', '{{name}}との物語', {name}), steps, summary, other, otherSeen, changes: changeList};
    }

    // 次の周回が引き継ぐ好感度（全オートの nextAffection と同じ決め方）。
    function nextAffection(affection) {
      const mode = ['keep', 'half', 'none'].includes(getSetting('carry_mode', 'keep')) ? getSetting('carry_mode', 'keep') : 'keep';
      const on = getSetting('enable_carry', true) !== false && mode !== 'none';
      const rawBonus = Number(getSetting('carry_bonus', 0)), bonus = Number.isFinite(rawBonus) ? rawBonus : 0;
      const values = {};
      for (const r of routes) {
        const raw = object(affection) && own(affection, id(r.character)) ? affection[id(r.character)] : initial, s = clamp(finite(raw) ? raw : initial);
        values[id(r.character)] = on ? clamp((mode === 'half' ? Math.floor(s / 2) : s) + bonus) : initial;
      }
      return {values, on};
    }
    // 次のおすすめ。pg-advice.js の結末後のおすすめ（中で全オートの plan を使う。友情が先・届かないときは引き継がない）をそのまま使う。
    // input: {lineId, affection, spoiler, meta, available:{achieve,settei,side}}
    function next(input = {}) {
      if (!config().enabled || !object(input) || !routes.length || !endings.length || !where(input.lineId)) return null;
      const spoiler = level(input.spoiler), seen = seenMap(input.meta), carry = nextAffection(input.affection);
      if (endings.every(e => !!seen[id(e.id)])) {
        const can = object(input.available) ? input.available : {};
        const links = [['achieve', t('recap.link_achieve', '実績')], ['settei', t('recap.link_settei', '設定集')], ['side', t('recap.link_side', 'おまけの物語')]].filter(x => can[x[0]]).map(x => ({id: x[0], label: x[1]}));
        return {complete: true, title: t('recap.complete', 'すべての結末を見ました。'), detail: links.length ? [t('recap.complete_more', '{{list}}ものぞいてみよう。', {list: links.map(x => x.label).join('・')})] : [], links};
      }
      let found = null;
      const state = {lineId: id(input.lineId), affection: object(input.affection) ? input.affection : {}, nextAffection: carry.values, meta: input.meta};
      try { if (advice && typeof advice.overview === 'function') { const item = advice.overview(model, state, 2).next[0]; if (object(item) && !blank(item.character)) found = {character: id(item.character), kind: item.endingKind, start: item.start, answers: item.answers}; } } catch (_) { found = null; }
      if (!found) try {
        if (fullauto && typeof fullauto.plan === 'function') {
          const plans = fullauto.plan(model, input.meta, {affection: carry.values}), here = where(input.lineId);
          const item = (here && plans.find(p => id(p.character) === id(here.route.character))) || plans[0];
          if (item) found = {character: id(item.character), kind: item.kind, start: item.start, answers: item.answers};
        }
      } catch (_) { found = null; }
      const route = found && routeOf(found.character);
      if (!route || (found.kind !== 'high' && found.kind !== 'low')) return null;
      const here = where(input.lineId), same = !!here && id(here.route.character) === id(route.character), name = nameOf(route);
      const fresh = found.start === 'fresh', ending = endName(found.kind), detail = [];
      if (spoiler > 0) {
        detail.push(found.kind === 'high' ? t('recap.next_aim_high', 'ねらいは恋人の結末。', {name}) : t('recap.next_aim_low', 'ねらいは友情の結末。', {name}));
        if (carry.on) detail.push(fresh ? t('recap.next_fresh_reason', '今の好感度を引き継ぐと{{ending}}に届かないので、引き継がずに始める。', {ending, name}) : t('recap.next_carry_reason', '好感度は引き継いで始めてよい。', {ending, name}));
      }
      if (spoiler === 2 && Array.isArray(found.answers) && found.answers.length === route.questions.length) {
        const stepsText = found.answers.map((index, i) => { const o = optionsOf(route.questions[i]).find(x => x.index === index); return o ? t('recap.change_example', '{{n}} 問目「{{label}}」', {n: i + 1, label: show(o.label)}) : ''; }).filter(Boolean);
        if (stepsText.length === route.questions.length) detail.push(t('recap.next_steps', '答えの例：{{steps}}', {steps: stepsText.join(' → ')}));
      }
      return {complete: false, character: id(route.character), name, same, kind: spoiler > 0 ? found.kind : null, start: fresh ? 'fresh' : 'carry', mode: fresh ? 'none' : 'carry',
        title: same ? t('recap.next_same', '{{name}}の、もうひとつの結末を見る', {name}) : t('recap.next_other', '次は{{name}}と話してみる', {name}), detail,
        button: !carry.on ? t('recap.next_button_plain', 'この周回を始める') : fresh ? t('recap.next_button_fresh', '引き継がずに、この周回を始める') : t('recap.next_button_carry', '好感度を引き継いで、この周回を始める')};
    }
    return {config, picks, recap, next, nextAffection: affection => nextAffection(affection).values, model: () => model};
  }

  // 画面。options: {screen, data, model, meta, settings, text, storage, getState, actions, available}
  // getState() は {lineId, affection, history, carry} を返す。actions.startNextLap(mode) は既存の「次の周回」の流れ。
  // actions.achieve・settei・side は全回収後の案内のボタン（available() が {achieve,settei,side} を返し、使えない物は出さない）。
  function mount(options) {
    options = object(options) ? options : {};
    const none = {show() {}, hide() {}, begin() {}, destroy() {}, element: null, enabled: false};
    let core;
    try { core = options.core || create(options); } catch (_) { return none; }
    const screen = options.screen, doc = screen && screen.ownerDocument;
    if (!screen || !doc || !core.config().enabled) return none;
    const holder = screen.querySelector('.ending-inner') || screen;
    const view = doc.defaultView || root;
    const actions = object(options.actions) ? options.actions : {};
    const t = (key, fallback, vars = {}) => {
      try { if (typeof options.text === 'function') { const value = options.text(key, fallback, vars); if (typeof value === 'string' && value) return value; } } catch (_) {}
      return fill(fallback, vars);
    };
    const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const button = (cls, label, handler) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', handler); return b; };
    let box = null, open = core.config().open, anchor = null;
    const spoiler = () => {
      const fallback = (() => { try { return typeof options.settings === 'function' ? options.settings('advice_spoiler_level', 1) : 1; } catch (_) { return 1; } })();
      let raw = null;
      try { const store = options.storage || (view && view.localStorage); raw = store ? store.getItem(GUIDE_KEY) : null; } catch (_) {}
      return spoilerLevel(raw, fallback);
    };
    const available = () => { const out = {}; let can = null; try { can = typeof options.available === 'function' ? options.available() : null; } catch (_) {} for (const key of ['achieve', 'settei', 'side']) out[key] = typeof actions[key] === 'function' && (!object(can) || !!can[key]); return out; };
    const TAGS = {up: 'pg-tag pg-tag-up', down: 'pg-tag pg-tag-open', full: 'pg-tag pg-tag-done', stay: 'pg-tag pg-tag-seen', unknown: 'pg-tag pg-tag-seen'};
    function hide() { if (box) { box.hidden = true; box.replaceChildren(); } }
    function drawStory(r) {
      const part = el('div', 'pg-recap-part pg-recap-story'), head = el('h3', 'pg-recap-head');
      const body = el('div', 'pg-recap-body'); body.id = 'pgRecapBody';
      const state = el('span', 'pg-recap-toggle-state');
      const toggle = button('pg-recap-toggle', '', () => { open = !open; sync(); });
      toggle.id = 'pgRecapToggle'; toggle.setAttribute('aria-controls', 'pgRecapBody');
      toggle.append(el('span', 'pg-recap-toggle-title', t('recap.title', 'この物語のふり返り')), state);
      const sync = () => { toggle.setAttribute('aria-expanded', String(open)); body.hidden = !open; state.textContent = open ? t('recap.toggle_close', 'たたむ') : t('recap.toggle_open', '開く'); };
      head.append(toggle);
      body.append(el('p', 'pg-recap-who', r.title));
      const steps = el('ol', 'pg-recap-steps');
      for (const s of r.steps) {
        const li = el('li', 'pg-recap-step'); li.dataset.kind = s.kind;
        li.append(el('span', 'pg-recap-step-number', s.numberText));
        if (s.label) li.append(el('span', 'pg-recap-step-label', s.label));
        const result = el('span', 'pg-recap-step-result');
        if (s.word) result.append(el('span', TAGS[s.kind] || TAGS.stay, s.word));
        if (s.change) result.append(el('span', 'pg-recap-step-change', s.change));
        if (s.word || s.change) li.append(result);
        steps.append(li);
      }
      body.append(steps, el('p', 'pg-recap-summary', r.summary));
      if (r.other) body.append(el('p', 'pg-recap-other', r.other));
      if (r.changes.length) { const ul = el('ul', 'pg-recap-changes'); for (const c of r.changes) ul.append(el('li', '', c.text)); body.append(ul); }
      part.append(head, body); sync();
      return part;
    }
    function drawNext(n) {
      const part = el('div', 'pg-recap-part pg-recap-next'); part.id = 'pgRecapNext';
      if (n.complete) part.classList.add('is-complete');
      else part.append(el('h3', 'pg-recap-head pg-recap-next-head', t('recap.next_title', '次のおすすめ')));
      part.append(el('p', 'pg-recap-next-text', n.title));
      for (const line of n.detail) part.append(el('p', 'pg-recap-next-detail', line));
      if (n.complete) {
        if (n.links.length) {
          const row = el('div', 'pg-recap-links');
          for (const link of n.links) { const b = button('secondary-button pg-recap-link', link.label, () => { try { actions[link.id](); } catch (_) {} }); b.dataset.link = link.id; row.append(b); }
          part.append(row);
        }
      } else if (typeof actions.startNextLap === 'function') {
        const b = button('secondary-button pg-recap-next-button', n.button, () => { try { actions.startNextLap(n.mode); } catch (_) {} });
        b.id = 'pgRecapNextButton'; b.dataset.mode = n.mode; part.append(b);
      }
      return part;
    }
    // 結末の画面を出すときに呼ぶ。
    function show() {
      try {
        const s = (() => { try { const value = typeof options.getState === 'function' ? options.getState() : null; return object(value) ? value : {}; } catch (_) { return {}; } })();
        const input = {lineId: s.lineId, history: s.history, affection: s.affection, anchor, carry: s.carry, spoiler: spoiler(), meta: options.meta, available: available()};
        const r = core.recap(input), n = core.next(input);
        if (!r && !n) { hide(); return; }
        if (!box) { box = el('section', 'pg-recap'); box.id = 'pgRecap'; }
        // いつも結末の画面のいちばん後ろに置く（既存のボタンの順を変えない）。
        if (box.parentNode !== holder || holder.lastElementChild !== box) holder.append(box);
        box.setAttribute('aria-label', t('recap.aria', 'ふり返りと次のおすすめ'));
        box.replaceChildren();
        if (r) box.append(drawStory(r));
        if (n) box.append(drawNext(n));
        box.hidden = false;
      } catch (_) { hide(); }
    }
    // 周回のはじめ（length は 0）と、ロード・「選択前に戻る」の直後（length はその時点の履歴の件数）に呼ぶ。
    function begin(affection, length) {
      try { anchor = object(affection) && Number.isInteger(length) && length >= 0 ? {affection: {...affection}, length} : null; } catch (_) { anchor = null; }
    }
    function destroy() { if (box) box.remove(); box = null; }
    return {show, hide, begin, destroy, enabled: true, core, get element() { return box; }};
  }
  return {create, mount, spoilerLevel, GUIDE_KEY};
});
