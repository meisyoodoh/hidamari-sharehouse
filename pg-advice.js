(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgAdvice = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  // 文言の正本。Excel スキーマにも同じ既定値を収録する。
  const messages = {
    'advice.person.intro': ['人物', '人物紹介', '{{name}}について：{{description}}'],
    'advice.question.answer': ['質問', '今回の選択', '「{{label}}」を選ぶと好感度が上がります。'],
    'advice.question.can_skip': ['質問', '今回の選択を見送る', 'ここで変わらない方を選んでも、まだ恋人エンドに間に合います。'],
    'advice.question.cannot_skip': ['質問', '今回の選択を見送る', 'ここで変わらない方を選ぶと、恋人エンドには間に合いません。'],
    'advice.question.last': ['質問', '最後の機会', 'この選択が好感度を上げる最後の機会です。'],
    'advice.end.first': ['結末', '初めての結末', 'この結末は初めてです。'],
    'advice.end.repeat': ['結末', '結末の回数', 'この結末は{{count}}回目です。'],
    'advice.collection.plan': ['回収', '回収の目安', '友情→恋人の順で1人2周、全員で16周が目安です。'],
    'advice.collection.missing': ['回収', '未回収の結末', 'まだ見ていない結末：{{list}}'],
    'advice.collection.item_high': ['回収', '未回収の恋人エンド', '{{name}}：恋人エンド'],
    'advice.collection.item_low': ['回収', '未回収の友情エンド', '{{name}}：友情エンド'],
    'advice.strategy.low_first': ["攻略", "友情を先に回収", "友情エンドを先に見ると、引き継ぎで恋人エンドが楽になり、回収が早くなります。"],
    'advice.strategy.fresh': ["攻略", "友情のため引き継がない", "この人物は今の好感度では友情エンドに届きません。友情エンドが未回収なら、次の周回は「最初から（引き継がない）」で始めましょう。"],
    'advice.reachable.both': ["攻略", "到達できる結末", "到達できる結末：友情エンド・恋人エンド。"],
    'advice.reachable.high': ["攻略", "到達できる結末", "到達できる結末：恋人エンド。"],
    'advice.reachable.low': ["攻略", "到達できる結末", "到達できる結末：友情エンド。"],
    'advice.reachable.none': ["攻略", "到達できる結末", "到達できる結末を判定できません。"],
    'advice.start.operation': ['はじめに', '操作案内', 'クリックか Enter で物語を進められます。'],
    'advice.start.save': ['はじめに', 'セーブ案内', '手動セーブは３枠。大切な場面の前に保存できます。'],
    'advice.start.back': ['はじめに', '戻る案内', '戻るで前の文章を読み返せます。'],
    'advice.start.view': ['はじめに', '見やすさ案内', '見やすさの調整で文字や背景の濃さを変えられます。'],
    'advice.start.auto': ['はじめに', 'オート案内', 'オートで文章を自動で進められます。'],
    'advice.route.unseen': ['ルート選択', '未回収の人物', '{{name}}にはまだ見ていない結末があります。'],
    'advice.route.high_unseen': ['ルート選択', '恋人エンド未回収', '{{name}}の恋人エンドはまだ見ていません。'],
    'advice.route.carry': ['ルート選択', '引き継ぎが有利な人物', '{{name}}は好感度を{{score}}引き継いでいます。'],
    'advice.route.progress': ['ルート選択', '全員の回収状況', '結末は{{seen}}／{{total}}回収しました。'],
    'advice.route.complete': ['ルート選択', '全回収済みの人物', '{{name}}の結末はどちらも見ています。'],
    'advice.question.change': ['質問', '好感度が変わる質問', 'この選択で好感度が変わることがあります。'],
    'advice.question.remaining': ['質問', '残り質問数', 'この質問を含めて、残り{{count}}問です。'],
    'advice.question.score': ['質問', '現在値と目標', '今の好感度は{{score}}、恋人エンドに必要な値は{{threshold}}です。'],
    'advice.question.need': ['質問', '恋人エンドへの残り回数', 'あと{{count}}回、好感度が上がる選択をすると恋人エンドに届きます。'],
    'advice.question.secured': ['質問', '恋人エンド確定', 'もう恋人エンドは確定。好きな方を選んでよいですよ。'],
    'advice.question.unreachable': ['質問', '恋人エンドに届かない', 'このままだと友情エンド。未回収ならこのまま進むのも手です。'],
    'advice.question.general': ['質問', 'ネタバレを伏せた助言', '選択を楽しみながら、気になる答えを選んでみましょう。'],
    'advice.choice.up': ['質問', '上がる選択肢', '好感度が上がります。'],
    'advice.choice.same': ['質問', '変わらない選択肢', '好感度は変わりません。'],
    'advice.choice.down': ['質問', '下がる選択肢', '好感度が下がります。'],
    'advice.choice.seen': ['質問', '選択済み', '前に選んだことがあります。'],
    'advice.choice.new': ['質問', '初めての選択', '初めての選択肢です。'],
    'advice.choice.toward_high': ['質問', '未回収の恋人エンドに近づく', '未回収の恋人エンドに近づきます。'],
    'advice.choice.toward_low': ['質問', '未回収の友情エンドに近づく', '未回収の友情エンドに近づきます。'],
    'advice.end.high': ['結末', '恋人エンド直前', 'この先は恋人エンドです。'],
    'advice.end.low': ['結末', '友情エンド直前', 'この先は友情エンドです。'],
    'advice.end.other_low': ['結末', '友情エンドへの再挑戦', 'もう一方を見るには、引き継がずに始め、好感度が上がらない答えも選んでみましょう。'],
    'advice.end.other_high': ['結末', '恋人エンドへの再挑戦', 'もう一方を見るには、好感度が上がる答えを選ぶか、好感度を引き継いでみましょう。'],
    'advice.end.count': ['結末', '結末後の回収数', '結末を{{seen}}／{{total}}回収しました。'],
    'advice.end.next': ['結末', '結末後のおすすめ', '次は{{name}}のまだ見ていない結末がおすすめです。'],
    'advice.end.carry': ['結末', '結末後の引き継ぎ', '引き継ぐと次の周回に好感度が残り、恋人エンドが楽になります。'],
    'advice.end.friendship': ['結末', '友情エンドを目指す', '友情エンドは引き継がずに始めるか、好感度が変わらない答えを選んでみましょう。'],
    'advice.lap.number': ['周回', '現在の周回数', '今は{{lap}}周目です。'],
    'advice.lap.carry': ['周回', '引き継いだ好感度', '{{name}}の好感度を{{score}}引き継ぎました。'],
    'advice.lap.all': ['周回', '全結末回収', 'おめでとうございます！ 全ての結末を見ました。'],
    'advice.lap.replay': ['周回', '全回収後の見返し', '全オートで物語を見返すこともできます。'],
    'advice.memo.high_general': ['攻略メモ', '恋人エンドの一般案内', '{{name}}と交流しながら、いろいろな答えを試してみましょう。'],
    'advice.memo.low_general': ['攻略メモ', '友情エンドの一般案内', '別の答えも試すと、違う結末に出会えるかもしれません。'],
    'advice.memo.high_hint': ['攻略メモ', '恋人エンドの選び方', '好感度が上がる答えを選び、{{threshold}}以上を目指しましょう。'],
    'advice.memo.low_hint': ['攻略メモ', '友情エンドの選び方', '好感度を{{threshold}}未満に保ちましょう。引き継ぎなしも試せます。'],
    'advice.memo.step': ['攻略メモ', '具体的な選択手順', '{{number}}問目：「{{label}}」'],
    'advice.memo.steps': ['攻略メモ', '選択手順の結合', '{{steps}}'],
    'advice.memo.impossible': ['攻略メモ', '現在の値では届かない結末', '今の好感度からはこの結末に届きません。引き継がずに始めて試してください。'],
    'advice.memo.recommend_high': ['攻略メモ', '未回収の恋人エンドのおすすめ', '{{name}}の恋人エンドを目指してみましょう。'],
    'advice.memo.recommend_low': ['攻略メモ', '未回収の友情エンドのおすすめ', '{{name}}の友情エンドを目指してみましょう。'],
    'advice.memo.recommend_general': ['攻略メモ', 'ネタバレを伏せたおすすめ', '{{name}}のまだ見ていない結末を探してみましょう。']
  };
  const arr = x => Array.isArray(x) ? x.filter(v => v && typeof v === 'object') : [];
  const id = x => x == null ? '' : String(x);
  const num = (x, fallback = 0) => x === '' || x == null || !Number.isFinite(Number(x)) ? fallback : Number(x);
  function text(key, vars = {}) {
    const fallback = messages[key] ? messages[key][2] : '';
    try { if (root && root.PgSystem && typeof root.PgSystem.text === 'function') return root.PgSystem.text(key, fallback, vars); } catch (_) {}
    return fallback.replace(/\{\{([\w.-]+)\}\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m);
  }
  function advice(key, vars = {}, level = 'tip', kind = key.split('.')[1]) { return {kind, level, text: text(key, vars), key, vars}; }
  function analyze(data) {
    data = data && typeof data === 'object' ? data : {};
    const lines = new Map(arr(data.lines).filter(x => id(x.id)).map(x => [id(x.id), x]));
    const people = new Map(arr(data.characters).filter(x => id(x.id)).map(x => [id(x.id), x]));
    const settings = Object.fromEntries(arr(data.settings).map(x => [id(x.key), x.value]));
    const choices = new Map();
    for (const c of arr(data.choices)) { const key = id(c.line_id); if (!choices.has(key)) choices.set(key, []); choices.get(key).push(c); }
    function edges(line) {
      if (!line || line.type === 'end') return [];
      if (line.type === 'choice') return (choices.get(id(line.id)) || []).map(c => id(c.next)).filter(Boolean);
      return [id(line.next), ...(line.type === 'check' ? [id(line.else_next)] : [])].filter(Boolean);
    }
    function walk(start, stopAtCheck) {
      const queue = [id(start)], seen = new Set(), found = [];
      for (let i = 0; i < queue.length; i++) {
        const key = queue[i]; if (!key || seen.has(key)) continue;
        seen.add(key); const line = lines.get(key); if (!line) continue;
        found.push(line); if (!(stopAtCheck && line.type === 'check')) queue.push(...edges(line));
      }
      return found;
    }
    // 人物ごとに異なる check へつながる選択をルート選択として検出。
    let routeChoiceId = '', best = 0;
    for (const [key, options] of choices) {
      const checks = options.map(o => walk(o.next, true).find(x => x.type === 'check'));
      const distinct = new Set(checks.filter(Boolean).map(x => id(x.condition_character)).filter(Boolean));
      if (options.length > 1 && checks.every(Boolean) && distinct.size === options.length && distinct.size > best) { best = distinct.size; routeChoiceId = key; }
    }
    const routes = [], endings = [], lineRoute = Object.create(null), lineKind = Object.create(null);
    for (const option of choices.get(routeChoiceId) || []) {
      const path = walk(option.next, true), check = path.find(x => x.type === 'check'); if (!check) continue;
      const character = id(check.condition_character) || id(option.character), person = people.get(character) || {};
      const threshold = num(check.condition_min, num(settings.ending_threshold, 0));
      const questions = path.filter(x => x.type === 'choice' && id(x.id) !== routeChoiceId).map(x => ({lineId:id(x.id), options:(choices.get(id(x.id)) || []).map((c, index) => ({index, label:id(c.label), delta:id(c.character) === character ? num(c.delta) : 0, next:id(c.next)}))}));
      function ending(start, kind) {
        const branch = walk(start, false); for (const l of branch) { lineRoute[id(l.id)] = character; lineKind[id(l.id)] = kind; }
        const end = branch.find(l => l.type === 'end');
        if (!end) return null;
        const entry = {id:id(end.id), character, kind, scene:id(end.scene)}; endings.push(entry); return entry.id;
      }
      for (const l of path) lineRoute[id(l.id)] = character;
      const highEnd = ending(check.next, 'high'), lowEnd = ending(check.else_next, 'low');
      const maxGain = questions.reduce((n, q) => n + Math.max(0, ...q.options.map(o => o.delta)), 0);
      routes.push({character, name:id(person.name) || character, description:id(person.description), portrait:id(person.portrait), questions, checkId:id(check.id), threshold, highEnd, lowEnd, maxGain});
    }
    return {routes, routeChoiceId, endings, _people:people, _lines:lines, _choices:choices, _lineRoute:lineRoute, _lineKind:lineKind,
      _start:id(settings.start_id), _min:num(settings.affection_min, 0), _max:num(settings.affection_max, 100), _initial:num(settings.initial_affection, 0)};
  }
  const score = (model, state, r) => num(state.affection && state.affection[r.character], num(state.carry && state.carry[r.character], model._initial || 0));
  const clamp = (model, n) => Math.max(model._min, Math.min(model._max, n));
  function seenMap(state) { try { return state.meta && typeof state.meta.endingsSeen === 'function' ? state.meta.endingsSeen() || {} : {}; } catch (_) { return {}; } }
  function chosen(state, lineId, index) { try { return !!(state.meta && typeof state.meta.timesChosen === 'function' && state.meta.timesChosen(lineId, index) > 0); } catch (_) { return false; } }
  function spoiler(state, level) { return Math.max(0, Math.min(2, num(level == null ? state.spoiler : level, 1))); }
  function progress(model, state) { const map = seenMap(state); return {map, seen:model.endings.filter(e => !!map[e.id]).length, total:model.endings.length}; }
  function routeAt(model, lineId) { return model.routes.find(r => r.character === model._lineRoute[id(lineId)]); }
  // 同じ人物の選択肢を実際に辿り、到達可能な好感度を列挙する。
  function outcomes(model, route, startIndex, initial) {
    let states = [{value:clamp(model, initial), answers:[]}];
    for (const q of route.questions.slice(startIndex)) {
      const next = [];
      for (const s of states) for (const o of q.options) next.push({value:clamp(model, s.value + o.delta), answers:s.answers.concat(o)});
      states = next.slice(0, 4096); if (!states.length) break;
    }
    return states;
  }
  // 外部データは壊れている場合もあるため、型とネタバレ度を確認する。
  function authorHints(model, lineId, level) {
    try {
      if (!root || !root.PgSystem || typeof root.PgSystem.hints !== 'function') return [];
      const rows = root.PgSystem.hints(lineId);
      if (!Array.isArray(rows)) return [];
      return rows.filter(x => x && typeof x.text === 'string' && x.text.trim() &&
        Number.isInteger(x.level) && x.level >= 0 && x.level <= 2 && x.level <= level)
        .map(x => ({kind:'author', level:'tip', text:x.text.replace(/\{\{([^{}]+)\}\}/g, (token, key) => {
          const person = model._people && model._people.get(key);
          return person && typeof person.name === 'string' ? person.name : token;
        })}));
    } catch (_) { return []; }
  }
  function forLine(model, state = {}) {
    if (!model || !Array.isArray(model.routes)) return [];
    const current = id(state.lineId), p = progress(model, state), result = [], level = spoiler(state), r = routeAt(model, current);
    const add = (key, vars, priority) => result.push(advice(key, vars, priority));
    let lap = 1; try { if (state.meta && typeof state.meta.lap === 'function') lap = num(state.meta.lap(), 1); } catch (_) {}
    if (p.total && p.seen === p.total) { add('advice.lap.all', {}, 'warn'); add('advice.lap.replay', {}, 'tip'); }
    if (current === model._start) {
      const tips = ['advice.start.operation','advice.start.save','advice.start.back','advice.start.view','advice.start.auto'];
      add(tips[Math.max(0, lap - 1) % tips.length], {}, 'tip');
    }
    const strategy = route => {
      if (!route || level === 0 || p.map[route.lowEnd]) return;
      const value = score(model,state,route);
      const paths = outcomes(model,route,0,value);
      if (paths.length && !paths.some(x => x.value < route.threshold)) add('advice.strategy.fresh', {}, 'warn');
      else if (!p.map[route.highEnd]) add('advice.strategy.low_first', {}, 'warn');
    };
    if (current === model.routeChoiceId) {
      const selected = recommendation(model,state,p);
      strategy(selected && model.routes.find(x => x.character === selected.character));
      const missing = model.routes.find(x => !p.map[x.highEnd] || !p.map[x.lowEnd]);
      if (missing) { add('advice.route.unseen', {name:missing.name}, 'warn'); if (level > 0 && !p.map[missing.highEnd]) add('advice.route.high_unseen', {name:missing.name}, 'tip'); }
      const complete = model.routes.find(x => p.map[x.highEnd] && p.map[x.lowEnd]);
      if (complete) add('advice.route.complete', {name:complete.name}, 'info');
      add('advice.route.progress', {seen:p.seen,total:p.total}, 'info');
      const carried = model.routes.find(x => num(state.carry && state.carry[x.character]) > 0);
      if (carried) add('advice.route.carry', {name:carried.name,score:num(state.carry[carried.character])}, 'warn');
    }
    if (r) {
      const line = model._lines.get(current);
      if (!model._lineKind[current] && r.description) add('advice.person.intro', {name:r.name,description:r.description}, 'tip');
      const qi = r.questions.findIndex(q => q.lineId === current || (line && line.type === 'line' && q.lineId === id(line.next)));
      let remaining = qi;
      if (remaining < 0) {
        let cursor = current; const visited = new Set();
        while (cursor && !visited.has(cursor)) {
          visited.add(cursor);
          const index = r.questions.findIndex(q => q.lineId === cursor);
          if (index >= 0) { remaining = index; break; }
          const step = model._lines.get(cursor);
          if (!step || step.type === 'check' || step.type === 'end' || step.type === 'choice') break;
          cursor = id(step.next);
        }
        if (remaining < 0) remaining = r.questions.length;
      }
      const branch = model._lineKind[current];
      const possibilities = branch ? [] : outcomes(model,r,remaining,score(model,state,r));
      const high = branch ? branch === 'high' : possibilities.some(x => x.value >= r.threshold);
      const low = branch ? branch === 'low' : possibilities.some(x => x.value < r.threshold);
      add('advice.reachable.' + (high && low ? 'both' : high ? 'high' : low ? 'low' : 'none'), {}, 'required');
      if (qi >= 0) {
        if (level && !p.map[r.lowEnd] && !low) add('advice.strategy.fresh', {}, 'warn');
        else if (level && !p.map[r.lowEnd] && !p.map[r.highEnd] && low) add('advice.strategy.low_first', {}, 'warn');
        if (!level) add('advice.question.general', {}, 'tip');
        else {
          const s = score(model,state,r), paths = outcomes(model,r,qi,s), allHigh = paths.length && paths.every(x => x.value >= r.threshold), noHigh = paths.length && paths.every(x => x.value < r.threshold);
          if (allHigh) add('advice.question.secured', {}, 'warn');
          else if (noHigh) add('advice.question.unreachable', {}, 'warn');
          else {
            const high = paths.filter(x => x.value >= r.threshold);
            if (high.length) { const count = Math.min(...high.map(x => x.answers.filter(o => o.delta > 0).length)); add('advice.question.need', {count}, 'warn'); }
          }
          const question = r.questions[qi], unchanged = question.options.filter(o => o.delta === 0);
          if (unchanged.length) {
            const can = unchanged.some(o => outcomes(model,r,qi+1,clamp(model,s+o.delta)).some(x => x.value >= r.threshold));
            add(can ? 'advice.question.can_skip' : 'advice.question.cannot_skip', {}, 'tip');
          }
          if (qi === r.questions.length - 1) add('advice.question.last', {}, 'tip');
          const positive = question.options.find(o => o.delta > 0);
          if (positive) add('advice.question.answer',{label:positive.label},'tip');
          if (qi > 0) add('advice.question.remaining', {count:r.questions.length - qi}, 'tip');
          add('advice.question.score', {score:s,threshold:r.threshold}, 'tip');
          if (qi === 0) add('advice.question.remaining', {count:r.questions.length - qi}, 'info');
          add('advice.question.change', {}, 'info');
        }
      } else if (level && line && line.type === 'line' && (id(line.next) === r.checkId || model.endings.some(e => e.id === id(line.next)))) {
        const kind = id(line.next) === r.checkId ? (score(model,state,r) >= r.threshold ? 'high' : 'low') : model._lineKind[current];
        const upcoming = kind === 'high' ? r.highEnd : r.lowEnd;
        const count = (Number(p.map[upcoming] && p.map[upcoming].count) || 0) + 1;
        add(count === 1 ? 'advice.end.first' : 'advice.end.repeat', {count}, 'warn');
        add(kind === 'high' ? 'advice.end.high' : 'advice.end.low', {}, 'warn');
        add(kind === 'high' ? 'advice.end.other_low' : 'advice.end.other_high', {}, 'tip');
      }
    }
    if (model.endings.some(e => e.id === current)) {
      const entry = p.map[current], count = entry && Number(entry.count) || 0;
      const endKind = model._lineKind[current];
      if (level && endKind) add(endKind === 'high' ? 'advice.end.other_low' : 'advice.end.other_high', {}, 'tip');
      add('advice.end.carry', {}, 'tip');
      add(count <= 1 ? 'advice.end.first' : 'advice.end.repeat', {count}, 'warn');
      const nextTarget = recommendation(model,state,p);
      strategy(nextTarget && model.routes.find(x => x.character === nextTarget.character));
      add('advice.end.count', {seen:p.seen,total:p.total}, 'warn');
      const next = model.routes.find(x => !p.map[x.highEnd] || !p.map[x.lowEnd]);
      if (next && p.seen % 3 === 1) add('advice.end.next', {name:next.name}, 'tip');
      else if (p.seen % 3 === 2) add('advice.end.friendship', {}, 'tip');
      else add('advice.end.carry', {}, 'tip');
    }
    if (lap > 1) add('advice.lap.number', {lap}, 'info');
    if (r && num(state.carry && state.carry[r.character]) > 0) add('advice.lap.carry', {name:r.name,score:num(state.carry[r.character])}, 'info');
    const priority = {required:-1,warn:0,tip:1,info:2};
    const automatic = result.sort((a,b) => priority[a.level] - priority[b.level]).filter((x,i,a) => a.findIndex(y => y.key === x.key) === i).map(x => x.level === 'required' ? {...x,level:'info'} : x);
    return [...authorHints(model, current, level), ...automatic];
  }
  function forChoice(model, state = {}, lineId) {
    if (!model || !model._choices) return [];
    lineId = id(lineId); const route = routeAt(model, lineId), q = route && route.questions.find(x => x.lineId === lineId), opts = model._choices.get(lineId) || [], level = spoiler(state), map = seenMap(state);
    return opts.map((o,index) => {
      const was = chosen(state,lineId,index), d = q ? q.options[index].delta : 0;
      const badge = was ? 'seen' : level && q ? (d > 0 ? 'up' : d === 0 ? 'same' : 'new') : 'new';
      let key = was ? 'advice.choice.seen' : 'advice.choice.new';
      if (level && q) {
        key = d > 0 ? 'advice.choice.up' : d < 0 ? 'advice.choice.down' : 'advice.choice.same';
        const qi = route.questions.indexOf(q), possible = outcomes(model,route,qi+1,clamp(model,score(model,state,route)+d));
        if (d > 0 && map[route.lowEnd] && !map[route.highEnd] && possible.some(x => x.value >= route.threshold)) key = 'advice.choice.toward_high';
        if (d === 0 && !map[route.lowEnd] && possible.some(x => x.value < route.threshold)) key = 'advice.choice.toward_low';
      }
      const out = {index,badge,hint:text(key),key,vars:{}};
      if (level && q) out.delta = d;
      return out;
    });
  }
  function recommendation(model, state, p) {
    const planState = {affection:state.nextAffection || state.affection || state.carry || {}};
    if (root && root.PgFullAuto && typeof root.PgFullAuto.plan === 'function') {
      const plans = root.PgFullAuto.plan(model,state.meta,planState);
      const current = model.endings.find(e => e.id === id(state.lineId));
      return (current && plans.find(x => x.character === current.character)) || plans[0] || null;
    }
    const current = model.endings.find(e => e.id === id(state.lineId));
    const order = model.routes.map((_, index) => index);
    order.sort((a,b) => Number(model.routes[b].character === current?.character) - Number(model.routes[a].character === current?.character));
    for (const index of order) {
      const r = model.routes[index];
      for (const kind of ['low','high']) {
        const endId = kind === 'low' ? r.lowEnd : r.highEnd;
        if (!endId || p.map[endId]) continue;
        const match = x => kind === 'low' ? x.value < r.threshold : x.value >= r.threshold;
        const ordered = {...r, questions:r.questions.map(q => ({...q, options:q.options.slice().sort((a,b) => kind === 'low' ? a.delta-b.delta : b.delta-a.delta)}))};
        let start = 'carry', path = outcomes(model,ordered,0,score(model,planState,r)).find(match);
        if (!path) { start = 'fresh'; path = outcomes(model,ordered,0,model._initial || 0).find(match); }
        if (path) return {character:r.character,kind,answers:path.answers.map(o => o.index),start,index,endId};
      }
    }
    return null;
  }
  function overview(model, state = {}, level) {
    if (!model || !Array.isArray(model.routes)) return {seen:0,total:0,perCharacter:[],next:[],endings:[]};
    const p = progress(model,state), visible = spoiler(state,level), next = [];
    const perCharacter = model.routes.map(r => {
      const affection = score(model,state,r), high = !!p.map[r.highEnd], low = !!p.map[r.lowEnd];
      const bestFirst = {...r, questions:r.questions.map(q => ({...q, options:q.options.slice().sort((a,b) => b.delta-a.delta)}))};
      function guide(kind) {
        if (!visible) return text(kind === 'high' ? 'advice.memo.high_general' : 'advice.memo.low_general', {name:r.name});
        const hint = text(kind === 'high' ? 'advice.memo.high_hint' : 'advice.memo.low_hint', {name:r.name,threshold:r.threshold});
        if (visible < 2) return hint;
        const path = outcomes(model,kind === 'high' ? bestFirst : r,0,affection).find(x => kind === 'high' ? x.value >= r.threshold : x.value < r.threshold);
        if (!path) return text('advice.memo.impossible');
        return hint + ' ' + text('advice.memo.steps', {steps:path.answers.map((o,i) => text('advice.memo.step',{number:i+1,label:o.label})).join(' → ')});
      }
      const authored = r.questions.flatMap(q => authorHints(model, q.lineId, visible)).map(x => x.text);
      const out = {character:r.character,name:r.name,description:r.description,portrait:r.portrait,high,low,affection,need:Math.max(0,r.threshold-affection),highGuide:[...authored, guide('high')].join(' '),lowGuide:guide('low'),highSteps:visible === 2 ? (outcomes(model,bestFirst,0,affection).find(x => x.value >= r.threshold) || {answers:[]}).answers.map(o => o.label) : [],lowSteps:visible === 2 ? (outcomes(model,r,0,affection).find(x => x.value < r.threshold) || {answers:[]}).answers.map(o => o.label) : []};
      if (!visible) delete out.need;
      return out;
    });
    const recommended = recommendation(model,state,p), target = recommended && model.routes.find(r => r.character === recommended.character);
    if (target) {
      const key = !visible ? 'advice.memo.recommend_general' : recommended.kind === 'high' ? 'advice.memo.recommend_high' : 'advice.memo.recommend_low';
      const item = {...advice(key,{name:target.name}), character:recommended.character, endingKind:recommended.kind, start:recommended.start};
      if (visible === 2) item.answers = recommended.answers;
      next.push(item);
      if (visible && recommended.start === 'fresh') next.push(advice('advice.strategy.fresh',{},'warn'));
      else if (visible && recommended.kind === 'low' && !p.map[target.highEnd]) next.push(advice('advice.strategy.low_first',{},'tip'));
    }
    if (visible) {
      next.push(advice('advice.collection.plan'));
      const missing = model.endings.filter(e => !p.map[e.id]).slice(0,5).map(e => {
        const person = model.routes.find(r => r.character === e.character);
        return text(e.kind === 'high' ? 'advice.collection.item_high' : 'advice.collection.item_low',{name:person ? person.name : e.character});
      });
      if (missing.length) next.push(advice('advice.collection.missing',{list:missing.join('、')}));
    }
    return {seen:p.seen,total:p.total,perCharacter,next,endings:model.endings.map(e => ({id:e.id,character:e.character,kind:visible || p.map[e.id] ? e.kind : null,scene:visible || p.map[e.id] ? e.scene : '',seen:!!p.map[e.id]}))};
  }
  return {analyze,forLine,forChoice,overview};
});
