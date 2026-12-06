(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgFullAuto = api;
})(typeof window === 'undefined' ? null : window, function (root) {
  'use strict';
  const routes = model => Array.isArray(model && model.routes) ? model.routes : [];
  const seenMap = meta => meta && typeof meta.endingsSeen === 'function' ? (meta.endingsSeen() || {}) : (meta || {});
  const seen = (map, id) => !!(id && map[id]);
  const number = (value, fallback) => value == null || value === '' || !Number.isFinite(Number(value)) ? fallback : Number(value);
  const clamp = (model, value) => Math.max(number(model._min, 0), Math.min(number(model._max, 100), value));
  const initial = model => clamp(model, number(model._initial, 0));
  const scoreOf = (model, state, route) => clamp(model, number(state && state.affection && state.affection[route.character], initial(model)));
  // まだ選んだことのない選択肢か（meta に選んだ回数の記録がなければ、区別しない）。
  const untried = (meta, lineId, index) => !!(meta && typeof meta.timesChosen === 'function') && !(Number(meta.timesChosen(String(lineId), index)) > 0);
  // まだ選んだことのない選択肢の一覧（道の選択を先に、続けて道ごとの質問の順）。
  function pendingChoices(model, meta) {
    const result = [];
    if (!meta || typeof meta.timesChosen !== 'function') return result;
    routes(model).forEach((route, routeIndex) => {
      if (model.routeChoiceId != null && untried(meta, model.routeChoiceId, routeIndex)) result.push({routeIndex, lineId:model.routeChoiceId, index:routeIndex});
      for (const q of route.questions || []) for (const o of q.options || []) if (untried(meta, q.lineId, o.index)) result.push({routeIndex, lineId:q.lineId, index:o.index});
    });
    return result;
  }
  // 友情は低い増分から、恋人は高い増分から探索する。prefer を渡すと、目当ての結末に届く範囲で、まだ選んでいない選択肢を先に試す。
  function answers(model, route, start, score, kind, prefer) {
    const questions = route.questions || [], threshold = Number(route.threshold);
    if (!Number.isFinite(threshold)) return null;
    function walk(i, value) {
      if (i === questions.length) return (kind === 'high' ? value >= threshold : value < threshold) ? [] : null;
      let options = (questions[i].options || []).filter(o => Number.isFinite(Number(o.delta))).slice().sort((a,b) => kind === 'low' ? Number(a.delta)-Number(b.delta) : Number(b.delta)-Number(a.delta));
      if (prefer) options = options.filter(o => prefer(questions[i].lineId, o.index)).concat(options.filter(o => !prefer(questions[i].lineId, o.index)));
      for (const option of options) {
        const tail = walk(i + 1, clamp(model, value + Number(option.delta)));
        if (tail) return [option.index, ...tail];
      }
      return null;
    }
    return walk(start, clamp(model, score));
  }
  // state.affection は予定する周回の開始時点の値。省略時は初期値。
  function plan(model, meta, state = {}) {
    const endings = seenMap(meta), result = [];
    routes(model).forEach((route, index) => {
      for (const kind of ['low', 'high']) {
        const endId = kind === 'high' ? route.highEnd : route.lowEnd;
        if (!endId || seen(endings, endId)) continue;
        let start = 'carry', path = answers(model, route, 0, scoreOf(model, state, route), kind);
        if (!path) { start = 'fresh'; path = answers(model, route, 0, initial(model), kind); }
        if (path) result.push({endId, character:route.character, kind, answers:path, start, index});
      }
    });
    return result;
  }
  function nextRoute(model, meta, state = {}) { return plan(model, meta, state)[0] || null; }
  function choose(model, state, policy = 'unseen_first') {
    const lineId = state && (state.lineId ?? (state.line && state.line.id));
    const found = routes(model).map(r => [r, (r.questions || []).findIndex(q => q.lineId === lineId)]).find(x => x[1] >= 0);
    if (!found) return null;
    const [route, index] = found, options = route.questions[index].options || [];
    if (!options.length) return null;
    if (policy === 'first') return options[0].index;
    if (policy === 'random') {
      const value = state && typeof state.random === 'number' && Number.isFinite(state.random) ? state.random : 0;
      return options[Math.min(options.length - 1, Math.max(0, Math.floor(value * options.length)))].index;
    }
    if (policy === 'best') return options.reduce((a,b) => Number(b.delta) > Number(a.delta) ? b : a).index;
    const endings = seenMap(state && state.meta);
    const prefer = state && state.preferUnchosen && state.meta && typeof state.meta.timesChosen === 'function' ? (line, i) => untried(state.meta, line, i) : null;
    for (const kind of ['low', 'high']) {
      if (seen(endings, kind === 'high' ? route.highEnd : route.lowEnd)) continue;
      const path = answers(model, route, index, scoreOf(model, state, route), kind, prefer);
      if (path) return path[0];
    }
    // この周回で未回収に届かなくても、途中で中断せず既存の結末まで進む。まだ選んでいない選択肢があれば、それを選ぶ。
    const fresh = prefer && options.find(o => prefer(lineId, o.index));
    return (fresh || options[0]).index;
  }
  function createController({model, meta, getState, actions, settings = {}}) {
    let replay = false, on = false, laps = 0, lastId = null, repeated = 0, lastReason = null, lastEnd = null, endStreak = 0, waitingChoice = 0, leftBefore = null, toured = false;
    const maxLaps = Number.isInteger(settings.fullauto_max_laps) && settings.fullauto_max_laps >= 1 && settings.fullauto_max_laps <= 200 ? settings.fullauto_max_laps : 40;
    const maxSame = Number.isInteger(settings.fullauto_repeat_limit) && settings.fullauto_repeat_limit >= 2 && settings.fullauto_repeat_limit <= 200 ? settings.fullauto_repeat_limit : 3;
    const policy = ['unseen_first','best','first','random'].includes(settings.fullauto_policy) ? settings.fullauto_policy : 'unseen_first';
    const carryMode = ['keep','half','none'].includes(settings.carry_mode) ? settings.carry_mode : 'keep';
    // 未回収を優先する方針のときだけ、まだ選んでいない選択肢も優先する（ほかの方針は、その方針どおりに選ぶ）。
    const preferUnchosen = settings.fullauto_prefer_unchosen !== false && policy === 'unseen_first';
    const allEndingsSeen = () => !routes(model).some(r => !seen(seenMap(meta),r.lowEnd) || !seen(seenMap(meta),r.highEnd));
    function nextAffection(state) {
      const values = {};
      for (const r of routes(model)) {
        const s = scoreOf(model, state, r), bonus = number(settings.carry_bonus, 0);
        values[r.character] = carryMode === 'none' || settings.enable_carry === false ? initial(model) : clamp(model, (carryMode === 'half' ? Math.floor(s / 2) : s) + bonus);
      }
      return values;
    }
    function stop(reason = 'user') {
      if (!on) return lastReason;
      on = false; lastReason = reason;
      let message;
      if (reason === 'repeated_ending') {
        const fallback = '方針を「未回収を優先」にすると全部見られます。';
        message = root && root.PgSystem && typeof root.PgSystem.text === 'function' ? root.PgSystem.text('fullauto.repeat_hint', fallback) : fallback;
      }
      if (actions && typeof actions.stop === 'function') actions.stop(reason, message);
      return reason;
    }
    function tick() {
      if (!on) return lastReason;
      try {
        const state = getState();
        if (!state || !actions) return stop('error');
        if (state.overlay || state.panelOpen) return stop('panel');
        if (state.userIntervened) return stop('user');
        const line = state.line || {}, id = String(state.lineId ?? line.id ?? ''), type = state.type || line.type;
        if (!id || !type) return stop('error');
        if (type === 'choice' && state.choiceReady === false) {
          if (++waitingChoice > 300) return stop('stuck');
          return 'wait';
        }
        waitingChoice = 0;
        repeated = id === lastId ? repeated + 1 : 0; lastId = id;
        if (repeated >= 2) return stop('stuck');
        if (type === 'end') {
          if (replay) return stop('replay_complete');
          const next = nextRoute(model, meta, {affection:nextAffection(state)});
          if (!next && preferUnchosen && allEndingsSeen()) {
            // 結末はすべて見た。まだ選んでいない選択肢が残っていて、前の周回で減っていれば、もう 1 周する。
            const left = pendingChoices(model, meta).length;
            if (!left) return stop(toured ? 'choices_complete' : 'complete');
            if (leftBefore !== null && left >= leftBefore) return stop('complete');
            if (laps >= maxLaps) return stop('max_laps');
            leftBefore = left; toured = true; laps++; actions.startNextLap('carry'); return 'startNextLap';
          }
          if (!next) return stop(plan(model, meta).length ? 'unreachable' : !allEndingsSeen() ? 'unreachable' : 'complete');
          endStreak = id === lastEnd ? endStreak + 1 : 1; lastEnd = id;
          if (policy !== 'unseen_first' && endStreak >= maxSame) return stop('repeated_ending');
          if (laps >= maxLaps) return stop('max_laps');
          laps++; actions.startNextLap(policy === 'unseen_first' ? next.start : 'carry'); return 'startNextLap';
        }
        if (type === 'choice') {
          let index;
          if (id === model.routeChoiceId) {
            let next = replay ? {index:0} : nextRoute(model, meta, state);
            if (!next && preferUnchosen && allEndingsSeen()) {
              const left = pendingChoices(model, meta);
              if (left.length) { next = {index:left[0].routeIndex}; toured = true; }
            }
            if (!next) return stop(!allEndingsSeen() ? 'unreachable' : toured ? 'choices_complete' : 'complete');
            // fresh が必要でも今の周回は最後まで進める。
            index = next.index;
          } else index = choose(model, {...state, lineId:id, meta, preferUnchosen, random:policy === 'random' ? Math.random() : state.random}, replay ? 'first' : policy);
          if (index === null || index === undefined) return stop('unreachable');
          actions.choose(index); return 'choose';
        }
        if (type !== 'line') return stop('error');
        actions.advance(); return 'advance';
      } catch (_) { return stop('error'); }
    }
    return {start(options = {}) { if (on) return; replay = options.replay === true; on = true; laps = 1; lastId = null; repeated = 0; lastReason = null; lastEnd = null; endStreak = 0; waitingChoice = 0; leftBefore = null; toured = false; }, stop, isOn: () => on, tick, prefersUnchosen: () => preferUnchosen};
  }
  return {choose, nextRoute, plan, pendingChoices, createController};
});
