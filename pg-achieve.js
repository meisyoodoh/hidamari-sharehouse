(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgAchieve = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  // 実績：今ある記録（結末・選択・既読・周回・思い出・統計・設定集・おまけの物語）から判定する。
  // 新しく持つのは「初めて取れた日時」と、記録に残らない足あと（設定集を開いた・おまけの物語を読み終えた）だけ。保存先は sharehouse-achieve-v1（物語の署名つき）。
  const KEY = 'sharehouse-achieve-v1', SIDE_KEY = 'sharehouse-side-v1', GUIDE_KEY = 'sharehouse-guide-preferences-v1';
  function translate(text, key, fallback, vars = {}) {
    try { if (typeof text === 'function') return String(text(key, fallback, vars)); } catch (_) {}
    return fallback.replace(/\{\{([\w.-]+)\}\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m);
  }
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const num = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
  const int = v => Math.floor(num(v));
  const validId = id => typeof id === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(id);
  const validDate = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
  const earlier = (a, b) => !a ? b : !b ? a : Date.parse(a) <= Date.parse(b) ? a : b;
  // 段の決め方：全体が小さくて同じ条件が重なるときは 0（＝その実績は出さない）。
  const part = (total, k) => total > k ? k : 0;
  const half = total => total >= 4 ? Math.ceil(total / 2) : 0;
  const all = total => total > 1 ? total : 0;
  const HOUR = 3600;

  // 実績の表。need(要約) は [今の数, 必要な数]。必要な数が 0 の実績は、この物語では出さない。
  // hidden：取るまで「？？？」。spoiler：ネタバレ度 0 のとき、取るまで条件を伏せる。
  const DEFS = [
    {id:'first_end', name:t => t('achieve.name.first_end', '最初のひだまり'), desc:(t, v) => t('achieve.desc.first_end', 'はじめて結末にたどり着く', v), need:s => [s.endSeen, s.endTotal ? 1 : 0]},
    {id:'lover_1', name:t => t('achieve.name.lover_1', 'はじめての恋'), desc:(t, v) => t('achieve.desc.lover_1', '恋人の結末を {{n}} つ見る', v), need:s => [s.highSeen, s.highTotal ? 1 : 0]},
    {id:'lover_4', name:t => t('achieve.name.lover_4', '四つの恋'), desc:(t, v) => t('achieve.desc.lover_4', '恋人の結末を {{n}} つ見る', v), need:s => [s.highSeen, part(s.highTotal, 4)]},
    {id:'lover_all', spoiler:true, name:t => t('achieve.name.lover_all', 'みんなと恋をした'), desc:(t, v) => t('achieve.desc.lover_all', '恋人の結末をすべて見る（{{n}} つ）', v), need:s => [s.highSeen, all(s.highTotal)]},
    {id:'friend_1', spoiler:true, name:t => t('achieve.name.friend_1', '友だちのはじまり'), desc:(t, v) => t('achieve.desc.friend_1', '友情の結末を {{n}} つ見る', v), need:s => [s.lowSeen, s.lowTotal ? 1 : 0]},
    {id:'friend_4', spoiler:true, name:t => t('achieve.name.friend_4', '四つの友情'), desc:(t, v) => t('achieve.desc.friend_4', '友情の結末を {{n}} つ見る', v), need:s => [s.lowSeen, part(s.lowTotal, 4)]},
    {id:'friend_all', spoiler:true, name:t => t('achieve.name.friend_all', 'みんな友だち'), desc:(t, v) => t('achieve.desc.friend_all', '友情の結末をすべて見る（{{n}} つ）', v), need:s => [s.lowSeen, all(s.lowTotal)]},
    {id:'both_one', hidden:true, spoiler:true, name:t => t('achieve.name.both_one', '恋も、友情も'), desc:(t, v) => t('achieve.desc.both_one', 'ひとりの住人の、恋人と友情の両方の結末を見る', v), need:s => [Math.min(s.routeBoth, 1), s.bothTotal ? 1 : 0]},
    {id:'routes_all', name:t => t('achieve.name.routes_all', '全員にごあいさつ'), desc:(t, v) => t('achieve.desc.routes_all', '住人 {{n}} 人それぞれのルートを結末まで読む', v), need:s => [s.routeAny, all(s.routeTotal)]},
    {id:'ends_half', name:t => t('achieve.name.ends_half', '折り返しの灯り'), desc:(t, v) => t('achieve.desc.ends_half', '結末を {{n}} つ見る', v), need:s => [s.endSeen, half(s.endTotal)]},
    {id:'ends_all', name:t => t('achieve.name.ends_all', 'ひだまりのすべて'), desc:(t, v) => t('achieve.desc.ends_all', '{{n}} の結末をすべて見る', v), need:s => [s.endSeen, all(s.endTotal)]},
    {id:'choices_half', name:t => t('achieve.name.choices_half', '迷うのも楽しい'), desc:(t, v) => t('achieve.desc.choices_half', '質問の選択肢を {{n}} 個選ぶ', v), need:s => [s.choiceSeen, half(s.choiceTotal)]},
    {id:'choices_all', name:t => t('achieve.name.choices_all', 'どちらの答えも'), desc:(t, v) => t('achieve.desc.choices_all', '質問の選択肢 {{n}} 個をすべて選ぶ', v), need:s => [s.choiceSeen, all(s.choiceTotal)]},
    {id:'read_half', name:t => t('achieve.name.read_half', '読書の時間'), desc:(t, v) => t('achieve.desc.read_half', '本編の半分を読む（{{n}} 行）', v), need:s => [s.readSeen, half(s.readTotal)]},
    {id:'read_all', name:t => t('achieve.name.read_all', '一行のこらず'), desc:(t, v) => t('achieve.desc.read_all', '本編をすべて読む（既読 100%・{{n}} 行）', v), need:s => [s.readSeen, all(s.readTotal)]},
    {id:'lap_3', name:t => t('achieve.name.lap_3', '三度目のただいま'), desc:(t, v) => t('achieve.desc.lap_3', '{{n}} 周目をはじめる', v), need:s => [s.lap, s.endTotal ? 3 : 0]},
    {id:'lap_10', hidden:true, name:t => t('achieve.name.lap_10', 'すっかり住人'), desc:(t, v) => t('achieve.desc.lap_10', '{{n}} 周目をはじめる', v), need:s => [s.lap, s.endTotal ? 10 : 0]},
    {id:'events_half', name:t => t('achieve.name.events_half', 'アルバム半分'), desc:(t, v) => t('achieve.desc.events_half', 'イベントの絵を半分見る（{{n}} 枚）', v), need:s => [s.eventSeen, half(s.eventTotal)]},
    {id:'events_all', name:t => t('achieve.name.events_all', 'アルバムいっぱい'), desc:(t, v) => t('achieve.desc.events_all', 'イベントの絵をすべて見る（{{n}} 枚）', v), need:s => [s.eventSeen, all(s.eventTotal)]},
    {id:'settei', name:t => t('achieve.name.settei', '設定集をのぞく'), desc:(t, v) => t('achieve.desc.settei', '設定集を開く', v), need:s => [s.settei, s.setteiTotal ? 1 : 0]},
    {id:'side_start', name:t => t('achieve.name.side_start', 'もうひとつの三日間'), desc:(t, v) => t('achieve.desc.side_start', 'おまけの物語を読みはじめる', v), need:s => [Math.min(s.sideRead, 1), s.sideTotal ? 1 : 0]},
    {id:'side_end', name:t => t('achieve.name.side_end', '三日間のおしまい'), desc:(t, v) => t('achieve.desc.side_end', 'おまけの物語を最後まで読む', v), need:s => [s.sideDone, s.sideTotal ? 1 : 0]},
    {id:'time_1h', unit:'time', name:t => t('achieve.name.time_1h', '一時間のひだまり'), desc:(t, v) => t('achieve.desc.time_1h', '通算 {{n}} 時間あそぶ', v), need:s => [s.playSeconds, s.timeKnown ? HOUR : 0]},
    {id:'time_5h', unit:'time', hidden:true, name:t => t('achieve.name.time_5h', 'ここがわが家'), desc:(t, v) => t('achieve.desc.time_5h', '通算 {{n}} 時間あそぶ', v), need:s => [s.playSeconds, s.timeKnown ? 5 * HOUR : 0]}
  ];
  const DEF_BY_ID = new Map(DEFS.map(d => [d.id, d]));
  const FIELDS = ['endSeen','endTotal','highSeen','highTotal','lowSeen','lowTotal','routeAny','routeBoth','routeTotal','bothTotal','choiceSeen','choiceTotal','readSeen','readTotal','lap','eventSeen','eventTotal','settei','setteiTotal','sideRead','sideTotal','sideDone','playSeconds'];
  // 要約を数だけの形にそろえる（欠けた値・負の値・数でない値は 0）。
  function normalize(summary) {
    const src = obj(summary) ? summary : {}, s = {};
    for (const k of FIELDS) s[k] = k === 'playSeconds' ? num(src[k]) : int(src[k] === true ? 1 : src[k]);
    s.timeKnown = src.timeKnown === true || (src.timeKnown === undefined && typeof src.playSeconds === 'number');
    s.spoiler = [0, 1, 2].includes(src.spoiler) ? src.spoiler : 1;
    return s;
  }
  function needOf(def, s) {
    let pair; try { pair = def.need(s); } catch (_) { pair = [0, 0]; }
    return [num(pair[0]), num(pair[1])];
  }
  // 純粋な判定：要約 → 今の記録で条件を満たしている実績の id（表の順）。
  function evaluate(summary) {
    const s = normalize(summary);
    return DEFS.filter(d => { const [cur, target] = needOf(d, s); return target > 0 && cur >= target; }).map(d => d.id);
  }
  // 各部品の記録を、判定に使う要約へまとめる。読めない物は 0 として扱う。
  //   model：PgAdvice.analyze(data)／meta：PgMeta（endingsSeen・timesChosen・lap を読む。endings・choices・lap を直接渡してもよい）
  //   readIds：既読の行 id／eventsSeen：HouseMemories.seenEvents() の件数
  //   playSeconds：PgStats.summary() の playSeconds（統計が無いときは null）
  //   sideStory：side-data.js の物語／sideSaved：sharehouse-side-v1 の中身／setteiTotal：設定集の画像の数
  function summarize(src) {
    src = obj(src) ? src : {};
    const model = obj(src.model) ? src.model : {}, data = obj(src.data) ? src.data : {};
    const routes = Array.isArray(model.routes) ? model.routes.filter(obj) : [], ends = Array.isArray(model.endings) ? model.endings.filter(obj) : [];
    const meta = obj(src.meta) ? src.meta : null, ask = (name, ...args) => { try { return meta && typeof meta[name] === 'function' ? meta[name](...args) : undefined; } catch (_) { return undefined; } };
    const fromMeta = obj(src.endings) ? null : ask('endingsSeen'), seen = obj(src.endings) ? src.endings : obj(fromMeta) ? fromMeta : {}, has = id => typeof id === 'string' && id !== '' && Object.prototype.hasOwnProperty.call(seen, id) && !!seen[id];
    const s = {};
    s.endTotal = ends.length; s.endSeen = ends.filter(e => has(e.id)).length;
    s.highTotal = routes.filter(r => r.highEnd).length; s.highSeen = routes.filter(r => has(r.highEnd)).length;
    s.lowTotal = routes.filter(r => r.lowEnd).length; s.lowSeen = routes.filter(r => has(r.lowEnd)).length;
    s.routeTotal = routes.filter(r => r.highEnd || r.lowEnd).length; s.routeAny = routes.filter(r => has(r.highEnd) || has(r.lowEnd)).length;
    s.bothTotal = routes.filter(r => r.highEnd && r.lowEnd).length; s.routeBoth = routes.filter(r => has(r.highEnd) && has(r.lowEnd)).length;
    // 選択肢：各ルートの質問の選択肢（人物を選ぶ最初の選択は数えない）。
    const picked = obj(src.choices) ? src.choices : null; s.choiceTotal = 0; s.choiceSeen = 0;
    for (const route of routes) for (const q of Array.isArray(route.questions) ? route.questions : []) {
      const lineId = String(q && q.lineId), row = picked && Object.prototype.hasOwnProperty.call(picked, lineId) && obj(picked[lineId]) ? picked[lineId] : {};
      (Array.isArray(q && q.options) ? q.options : []).forEach((option, i) => { const index = option && Number.isInteger(option.index) ? option.index : i; s.choiceTotal++; if (num(picked ? row[index] : ask('timesChosen', lineId, index)) > 0) s.choiceSeen++; });
    }
    // 既読：記録（pg-stats.js）と同じ数え方（すべての行 id のうち、読んだ物）。
    const lineIds = new Set((Array.isArray(data.lines) ? data.lines : []).filter(x => x && x.id != null).map(x => String(x.id)));
    const read = src.readIds, readList = Array.isArray(read) ? read : read && typeof read.forEach === 'function' ? Array.from(read) : [];
    s.readTotal = lineIds.size; s.readSeen = new Set(readList.map(String).filter(id => lineIds.has(id))).size;
    s.lap = Math.max(1, int(src.lap === undefined ? ask('lap') : src.lap));
    // イベントの絵：思い出（memories.js）と同じ数え方（行に付いた絵の種類）。
    s.eventTotal = new Set((Array.isArray(data.lines) ? data.lines : []).filter(x => x && typeof x.id === 'string' && typeof x.event === 'string' && x.event !== '').map(x => x.event)).size;
    s.eventSeen = Math.min(s.eventTotal, int(src.eventsSeen));
    s.timeKnown = typeof src.playSeconds === 'number' && Number.isFinite(src.playSeconds); s.playSeconds = num(src.playSeconds);
    s.setteiTotal = int(src.setteiTotal); s.settei = src.settei ? 1 : 0;
    // おまけの物語：章の一覧と、読んだ章・読み終えた印（pg-side.js は読み終えると line を空にして保存する）。
    const story = obj(src.sideStory) ? src.sideStory : null, chapters = new Set((story && Array.isArray(story.chapters) ? story.chapters : []).filter(c => c && c.id != null).map(c => String(c.id)));
    const saved = obj(src.sideSaved) ? src.sideSaved : null, sideRead = saved && Array.isArray(saved.read) ? new Set(saved.read.map(String).filter(id => chapters.has(id))).size : 0;
    s.sideTotal = chapters.size; s.sideRead = sideRead; s.sideDone = sideRead > 0 && saved.line === '' ? 1 : 0;
    s.spoiler = [0, 1, 2].includes(src.spoiler) ? src.spoiler : 1;
    return s;
  }
  // 知らせの文：1 件なら名前、まとめて出すときは「ほか n 件」。
  function noticeText(fresh, text) {
    const list = (Array.isArray(fresh) ? fresh : []).filter(x => x && typeof x.name === 'string');
    if (!list.length) return '';
    const t = (k, f, v) => translate(text, k, f, v);
    return list.length === 1 ? t('achieve.notice', '実績：{{name}}', {name:list[0].name}) : t('achieve.notice_many', '実績：{{name}} ほか {{count}} 件', {name:list[0].name, count:list.length - 1});
  }

  function create(options = {}) {
    const signature = typeof options.signature === 'string' ? options.signature : '';
    const enabled = options.enabled !== false;
    const t = (k, f, v) => translate(options.text, k, f, v);
    let storage = options.storage;
    if (storage === undefined && root) { try { storage = root.localStorage; } catch (_) { storage = null; } }
    const now = typeof options.now === 'function' ? options.now : Date.now;
    // earned：この物語で取れた実績 → 初めて取れた日時。legacy：別の署名の記録（同じ条件をもう一度満たしたときだけ、日時を引き継ぐ）。
    const state = {earned:Object.create(null), flags:Object.create(null), legacy:Object.create(null)};
    let dirty = false;
    function stamp() { try { const v = now(), n = v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : v; if (Number.isFinite(n) && Math.abs(n) <= 8640000000000000) return new Date(n).toISOString(); } catch (_) {} return new Date().toISOString(); }
    function load() {
      try {
        if (!storage || typeof storage.getItem !== 'function') return null;
        const data = JSON.parse(storage.getItem(KEY));
        if (!obj(data) || data.version !== 1 || typeof data.signature !== 'string') return null;
        const earned = Object.create(null), flags = Object.create(null);
        if (obj(data.earned)) for (const [id, v] of Object.entries(data.earned)) if (validId(id) && validDate(v)) earned[id] = v;
        if (obj(data.flags)) for (const [id, v] of Object.entries(data.flags)) if (validId(id) && v === true) flags[id] = true;
        return {earned, flags, same:data.signature === signature};
      } catch (_) { return null; }
    }
    // 保存先の今の中身を取り込む（別の画面で取れた実績も、早いほうの日時で合わせる）。
    function absorb() {
      const data = load(); if (!data) return;
      const target = data.same ? state.earned : state.legacy;
      for (const id of Object.keys(data.earned)) target[id] = earlier(target[id], data.earned[id]);
      if (data.same) for (const id of Object.keys(data.flags)) state.flags[id] = true;
    }
    function write() {
      try {
        if (!storage || typeof storage.setItem !== 'function') return false;
        storage.setItem(KEY, JSON.stringify({version:1, signature, earned:state.earned, flags:state.flags}));
        return true;
      } catch (_) { return false; }
    }
    // side_done：おまけの物語を読み終えた印。pg-side.js の「読み終えた」印（line が空）は、読み直すと消えるので、見つけたときにこちらへ残す。
    const withFlags = summary => { const s = normalize(summary); if (state.flags.settei) s.settei = 1; if (state.flags.side_done) s.sideDone = 1; return s; };
    const nameOf = id => { const d = DEF_BY_ID.get(id); return d ? d.name(t) : id; };
    absorb();
    return {
      enabled,
      // 判定して、初めて取れた物だけ日時を記録する。fresh は今回はじめて取れた物（知らせに使う）。
      check(summary) {
        if (!enabled) return {earned:[], fresh:[]};
        absorb();
        const fresh = []; let changed = false;
        for (const id of evaluate(withFlags(summary))) {
          if (Object.prototype.hasOwnProperty.call(state.earned, id)) continue;
          changed = true;
          if (Object.prototype.hasOwnProperty.call(state.legacy, id)) state.earned[id] = state.legacy[id];
          else { state.earned[id] = stamp(); fresh.push({id, name:nameOf(id)}); }
        }
        if (changed || dirty) dirty = !write();
        return {earned:DEFS.filter(d => Object.prototype.hasOwnProperty.call(state.earned, d.id)).map(d => d.id), fresh};
      },
      // 記録に残らない足あと（設定集を開いた、など）を印として持つ。
      note(flag) {
        if (!enabled || !validId(flag)) return false;
        absorb(); if (state.flags[flag]) return false;
        state.flags[flag] = true; dirty = !write(); return true;
      },
      earnedAt(id) { return Object.prototype.hasOwnProperty.call(state.earned, id) ? state.earned[id] : null; },
      // 一覧に出す形。まだの実績は条件のヒントと進み具合、伏せる実績は「？？？」。
      list(summary) {
        if (!enabled) return [];
        const s = withFlags(summary), out = [];
        for (const d of DEFS) {
          const [cur, target] = needOf(d, s), date = Object.prototype.hasOwnProperty.call(state.earned, d.id) ? state.earned[d.id] : null;
          if (!date && target <= 0) continue;
          const shown = d.unit === 'time' ? Math.round(target / HOUR) : target, vars = {n:shown};
          if (date) { out.push({id:d.id, earned:true, date, hidden:false, masked:false, name:d.name(t), desc:d.desc(t, vars), progress:null}); continue; }
          const secret = !!d.hidden, veiled = !secret && !!d.spoiler && s.spoiler === 0;
          const progress = secret || veiled || target <= 1 ? null : d.unit === 'time' ? {current:Math.min(Math.floor(cur / 60), Math.floor(target / 60)), target:Math.floor(target / 60), unit:'time'} : {current:Math.min(cur, target), target, unit:'count'};
          out.push({id:d.id, earned:false, date:null, hidden:secret, masked:secret || veiled,
            name:secret ? t('achieve.hidden_name', '？？？') : d.name(t),
            desc:secret ? t('achieve.hidden_hint', 'ひみつの実績。遊んでいるうちに見つかる') : veiled ? t('achieve.spoiler_hint', '条件はまだひみつ（攻略メモの「ネタバレ度」を上げると見える）') : d.desc(t, vars), progress});
        }
        return out;
      },
      count(summary) { const items = this.list(summary); return {earned:items.filter(x => x.earned).length, total:items.length}; },
      timeCount(summary) { const items = this.list(summary).filter(x => /^time_/.test(x.id)); return {earned:items.filter(x => x.earned).length, total:items.length}; }
    };
  }

  // 画面：一覧のパネル、知らせ、入口のボタン。app.js からはここだけを呼ぶ。
  function mount(options = {}) {
    const {game, text, source, isBusy, canOpen, onOpen, onClose} = options;
    const doc = game && game.ownerDocument || root && root.document || null;
    const buttons = (Array.isArray(options.buttons) ? options.buttons : []).filter(Boolean);
    const on = options.enabled !== false;
    const t = (k, f, v) => translate(text, k, f, v), call = fn => { try { if (typeof fn === 'function') return fn(); } catch (_) {} };
    const core = create({signature:options.signature, storage:options.storage, now:options.now, text, enabled:on});
    let storage = options.storage;
    if (storage === undefined && root) { try { storage = root.localStorage; } catch (_) { storage = null; } }
    const setT = typeof options.setTimeout === 'function' ? options.setTimeout : (fn, ms) => setTimeout(fn, ms);
    const clearT = typeof options.clearTimeout === 'function' ? options.clearTimeout : id => clearTimeout(id);
    const noticeMs = typeof options.noticeMs === 'number' && Number.isFinite(options.noticeMs) ? Math.max(800, Math.min(20000, options.noticeMs)) : 3200;
    const readJson = key => { try { const v = JSON.parse(storage.getItem(key)); return obj(v) ? v : null; } catch (_) { return null; } };
    function summary() {
      let src = null; try { src = typeof source === 'function' ? source() : source; } catch (_) {}
      src = obj(src) ? {...src} : {};
      if (src.sideStory && src.sideSaved === undefined) src.sideSaved = readJson(SIDE_KEY);
      const prefs = readJson(GUIDE_KEY); if (prefs && [0, 1, 2].includes(prefs.advice_spoiler_level)) src.spoiler = prefs.advice_spoiler_level;
      try { return summarize(src); } catch (_) { return summarize({}); }
    }
    // 知らせ：会話をふさがない小さな帯。全オート・スキップ中はためておき、終わってから 1 回にまとめる。
    let pending = [], toast = null, hideTimer = null, waitTimer = null, watcher = null;
    const view = doc && doc.defaultView || root || null;
    // 知らせの置き場所：会話中は上の帯（と、その下に出るほかの知らせ）のすぐ下。題名・結末の画面では、いちばん上の空き（40px）に小さく出す。
    // 上の帯の高さは画面の幅と場面で変わる（59〜138px）ので、決め打ちにしないで測る。測れない環境では CSS の既定の位置のまま。
    function place() {
      if (!toast || !game || typeof game.querySelector !== 'function') return;
      try {
        const visible = e => !!e && !e.hidden && e.getClientRects().length > 0 && (!view || typeof view.getComputedStyle !== 'function' || view.getComputedStyle(e).visibility !== 'hidden');
        const screen = ['#titleScreen', '#endingScreen', '#errorScreen'].some(s => visible(game.querySelector(s)));
        const bar = game.querySelector('.topbar'), stack = game.querySelector('.pg-notice-stack');
        let top = !screen && visible(bar) ? bar.getBoundingClientRect().bottom : 0;
        if (visible(stack) && stack.getBoundingClientRect().height > 0) top = Math.max(top, stack.getBoundingClientRect().bottom);
        toast.classList.toggle('is-compact', screen);
        toast.style.top = `calc(env(safe-area-inset-top, 0px) + ${Math.max(0, Math.round(top)) + (screen ? 4 : 8)}px)`;
      } catch (_) {}
    }
    function unwatch() { if (watcher) { try { watcher.disconnect(); } catch (_) {} watcher = null; } try { if (view && typeof view.removeEventListener === 'function') view.removeEventListener('resize', place); } catch (_) {} }
    // 出ている間に場面が変わったら（イベント画の切り替え・題名から本編へ・ほかの知らせの出入り）、置き直す。
    function watch() {
      unwatch();
      try {
        if (view && typeof view.MutationObserver === 'function') { watcher = new view.MutationObserver(place); watcher.observe(game, {attributes:true, subtree:true, attributeFilter:['class', 'hidden']}); }
        if (view && typeof view.addEventListener === 'function') view.addEventListener('resize', place);
      } catch (_) {}
    }
    function hideToast() { unwatch(); if (hideTimer !== null) { clearT(hideTimer); hideTimer = null; } if (toast) { try { toast.remove(); } catch (_) {} toast = null; } }
    function pump() {
      if (!pending.length) return;
      if (call(isBusy)) { if (waitTimer === null) waitTimer = setT(() => { waitTimer = null; pump(); }, 1000); return; }
      const message = noticeText(pending, text); pending = [];
      if (!message || !doc || !game || typeof game.appendChild !== 'function') return;
      hideToast();
      toast = doc.createElement('div'); toast.className = 'pg-achieve-toast'; toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite'); toast.textContent = message;
      game.appendChild(toast); place(); watch();
      hideTimer = setT(() => { hideTimer = null; hideToast(); }, noticeMs);
    }
    function notify(fresh) { if (!on || !Array.isArray(fresh) || !fresh.length) return; pending.push(...fresh); pump(); }
    function check(opts = {}) {
      if (!on) return {earned:[], fresh:[]};
      let result; try { result = core.check(summary()); } catch (_) { result = {earned:[], fresh:[]}; }
      if (!opts.quiet) notify(result.fresh);
      return result;
    }
    // 一覧のパネル（設定集と同じ作り：#game の上に重ね、Esc で閉じる）。
    let overlay = null, focusReturn = null, filter = 'all', body, countLabel, bar, filters;
    const el = (tag, cls, value) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (value != null) e.textContent = value; return e; };
    const button = (label, cls, action) => { const b = el('button', cls, label); b.type = 'button'; b.addEventListener('click', action); return b; };
    const dateText = value => { const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ja-JP'); };
    function render() {
      const s = summary(), items = core.list(s), earned = items.filter(x => x.earned).length;
      countLabel.textContent = t('achieve.count', '取れた実績 {{earned}} / {{total}}', {earned, total:items.length});
      bar.max = Math.max(1, items.length); bar.value = earned;
      Array.from(filters.children).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
      const list = el('ul', 'pg-achieve-list');
      for (const item of items.filter(x => filter === 'all' || (filter === 'earned') === x.earned)) {
        const li = el('li', 'pg-achieve-item ' + (item.earned ? 'is-earned' : item.hidden ? 'is-locked is-secret' : 'is-locked'));
        const mark = el('span', 'pg-achieve-mark', item.earned ? '★' : '☆'); mark.setAttribute('aria-hidden', 'true');
        const main = el('div', 'pg-achieve-main');
        main.append(el('strong', 'pg-achieve-name', item.name), el('p', 'pg-achieve-desc', item.desc));
        const tag = el('span', 'pg-tag ' + (item.earned ? 'pg-tag-done' : 'pg-tag-seen'),
          item.earned ? t('achieve.earned_on', '{{date}} に達成', {date:dateText(item.date)})
            : !item.progress ? t('achieve.locked', 'まだ')
            : item.progress.unit === 'time' ? t('achieve.progress_time', '{{current}} / {{target}} 分', item.progress) : t('achieve.progress', '{{current}} / {{target}}', item.progress));
        main.appendChild(tag); li.append(mark, main); list.appendChild(li);
      }
      body.replaceChildren(list.children.length ? list : el('p', 'pg-achieve-empty', filter === 'earned' ? t('achieve.empty_earned', 'まだ実績はありません。結末までたどり着くと、最初のひとつが手に入ります。') : t('achieve.empty_locked', 'すべての実績を手に入れました。')));
      body.scrollTop = 0;
    }
    function focusable() { return Array.from(overlay.querySelectorAll('button, [tabindex="0"]')).filter(b => !b.disabled && !b.hidden); }
    function key(event) {
      if (!overlay) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === 'Tab') {
        const list = focusable(); if (!list.length) { event.preventDefault(); return; }
        const i = list.indexOf(doc.activeElement);
        if (event.shiftKey && i <= 0) { event.preventDefault(); list[list.length - 1].focus(); }
        else if (!event.shiftKey && (i < 0 || i === list.length - 1)) { event.preventDefault(); list[0].focus(); }
      }
    }
    function close() {
      if (!overlay) return; doc.removeEventListener('keydown', key, true); const old = overlay; overlay = null; old.remove(); call(onClose);
      if (focusReturn && typeof focusReturn.focus === 'function') { try { focusReturn.focus(); } catch (_) {} }
    }
    function open() {
      if (!on || overlay || !doc || !game || typeof game.appendChild !== 'function') return;
      if (typeof canOpen === 'function' && !call(canOpen)) return;
      check({quiet:true}); hideToast();
      focusReturn = doc.activeElement; filter = 'all';
      overlay = el('div', 'pg-achieve'); overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true'); overlay.setAttribute('aria-label', t('achieve.label', '実績'));
      const head = el('div', 'pg-achieve-head'), titles = el('div', 'pg-achieve-titles');
      countLabel = el('p', 'pg-achieve-count'); titles.append(el('h2', 'pg-achieve-title', t('achieve.label', '実績')), countLabel);
      const closeButton = button(t('achieve.close', '閉じる'), 'pg-achieve-close', close); head.append(titles, closeButton);
      bar = el('progress', 'pg-achieve-bar'); bar.setAttribute('aria-label', t('achieve.bar', '取れた実績の割合'));
      filters = el('div', 'pg-achieve-filters'); filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', t('achieve.filter', '表示する実績'));
      for (const [id, label] of [['all', t('achieve.filter_all', 'すべて')], ['earned', t('achieve.filter_earned', '取れた')], ['locked', t('achieve.filter_locked', 'まだ')]]) {
        const b = button(label, 'pg-achieve-filter', () => { filter = id; render(); }); b.dataset.filter = id; b.setAttribute('aria-pressed', 'false'); filters.appendChild(b);
      }
      body = el('div', 'pg-achieve-body'); body.tabIndex = 0; body.setAttribute('role', 'region'); body.setAttribute('aria-label', t('achieve.list', '実績の一覧'));
      overlay.append(head, bar, filters, body, el('p', 'pg-achieve-note', t('achieve.note', '実績は、今ある記録（結末・選択・既読・周回・思い出など）から数えます。')));
      game.appendChild(overlay); doc.addEventListener('keydown', key, true);
      render(); closeButton.focus(); call(onOpen);
    }
    // おまけの物語を読み終えた印を残す。pg-side.js は読み終えると line を空にして保存するが、そのまま「章を選ぶ」「最初から読む」「前へ」で
    // 読み直すと空でなくなるので、閉じたときの判定だけでは取りこぼす。物語の画面の中で操作があるたびに、保存された印を見る。
    function sideDone() { const saved = readJson(SIDE_KEY); return !!saved && saved.line === '' && Array.isArray(saved.read) && saved.read.length > 0; }
    function sideProbe() {
      try { if (!game || typeof game.querySelector !== 'function' || !game.querySelector('.pg-side')) return; } catch (_) { return; }
      setT(() => { try { if (sideDone()) core.note('side_done'); } catch (_) {} }, 0);   // 操作の処理（保存）が終わってから読む
    }
    if (on && doc && typeof doc.addEventListener === 'function') { doc.addEventListener('click', sideProbe, true); doc.addEventListener('keydown', sideProbe, true); }
    for (const b of buttons) { b.hidden = !on; if (on && typeof b.addEventListener === 'function') b.addEventListener('click', open); }
    return {enabled:on, core, summary, check, notify, open, close, isOpen:() => !!overlay,
      note(flag) { return on ? core.note(flag) : false; },
      count() { return core.count(summary()); }};
  }
  return {KEY, DEFS, summarize, evaluate, noticeText, create, mount};
});
