(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgGuide = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const KEY = 'sharehouse-guide-preferences-v1';
  function resolvePortrait(data, portrait) {
    if (!portrait || !data || !Array.isArray(data.images)) return '';
    const image = data.images.find(item => item && String(item.id) === String(portrait));
    return image && typeof image.path === 'string' ? image.path.trim() : '';
  }
  function create(options = {}) {
    const {game, model, meta, getState, text, settings, canOpen, onOpen, onClose, onBackupRestored} = options;
    const actions = options.actions || {};
    const extra = options.extra || {};
    const doc = game && game.ownerDocument || (root && root.document);
    const find = selector => game && game.querySelector ? game.querySelector(selector) : null;
    const button = find('#guideButton'), bar = find('#hintBar');
    const get = (key, fallback) => { try { return typeof settings === 'function' ? settings(key, fallback) : settings && Object.prototype.hasOwnProperty.call(settings,key) ? settings[key] : fallback; } catch (_) { return fallback; } };
    const t = (key, fallback, vars = {}) => {
      try { if (typeof text === 'function') return String(text(key, fallback, vars)); } catch (_) {}
      return fallback.replace(/\{\{([\w.-]+)\}\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m);
    };
    const defaults = {enable_hints: get('enable_hints', true) !== false, advice_spoiler_level: Number(get('advice_spoiler_level', 1))};
    if (![0, 1, 2].includes(defaults.advice_spoiler_level)) defaults.advice_spoiler_level = 1;
    let prefs = {...defaults}, overlay = null, focusReturn = null, dismissed = null, closed = {}, sections = {}, shown = {};
    const restore = raw => { try { const p = JSON.parse(raw); if (p && typeof p === 'object') { prefs = {...defaults}; if (typeof p.enable_hints === 'boolean') prefs.enable_hints = p.enable_hints; if ([0, 1, 2].includes(p.advice_spoiler_level)) prefs.advice_spoiler_level = p.advice_spoiler_level; if (p.closed && typeof p.closed === 'object') closed = p.closed; if (p.sections && typeof p.sections === 'object') sections = p.sections; if (p.shown && typeof p.shown === 'object') shown = p.shown; } } catch (_) {} };
    let hadPreferences = false, featureShown = {}, activeTip = null, activeTipLine = null;
    try { const raw = root.localStorage.getItem(KEY); hadPreferences = raw !== null; if (raw) { restore(raw); const saved = JSON.parse(raw); if (saved && saved.featureShown && typeof saved.featureShown === 'object') featureShown = saved.featureShown; } } catch (_) {}
    function save() { if (root.PgBackup && typeof root.PgBackup.guard === 'function' && !root.PgBackup.guard()) return; try { root.localStorage.setItem(KEY, JSON.stringify({...prefs,closed,sections,shown,featureShown})); } catch (_) {} }
    function state() { let s = {}; try { s = typeof getState === 'function' ? getState() || {} : {}; } catch (_) {} return {...s, meta, spoiler:prefs.advice_spoiler_level}; }
    function advice(name, fallback, ...args) { try { const api = root && root.PgAdvice; return api && typeof api[name] === 'function' ? api[name](...args) : fallback; } catch (_) { return fallback; } }
    function call(obj, name, fallback, ...args) { try { return obj && typeof obj[name] === 'function' ? obj[name](...args) : fallback; } catch (_) { return fallback; } }
    const element = (tag, cls, content) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (content !== undefined) e.textContent = content; return e; };
    const add = (parent, tag, cls, content) => { const e = element(tag, cls, content); parent.append(e); return e; };
    const actionButton = (parent, label, handler, cls = '') => { const b = add(parent, 'button', cls, label); b.type = 'button'; b.addEventListener('click', handler); return b; };
    function formatAdvice(item) { if (!item || typeof item !== 'object') return ''; return item.key ? t(item.key, String(item.text || ''), item.vars || {}) : String(item.text || ''); }
    function featureTips(s) {
      const history = Array.isArray(s.history) ? s.history : [];
      const n = history.filter(x => x && x.type === 'line').length;
      const has = id => { const el = find('#' + id); return !!el && !el.hidden; };
      const lap = Number(s.lap || call(meta,'lap',1));
      return [
        ['image', !!(s.line && s.line.event) && has('eventImageOnly'), t('guide.feature_image', "イベント画は「画像のみ」で大きく楽しめます。")],
        ['skip', lap > 1 && has('skipButton'), t('guide.feature_skip', "スキップボタンや K キーで既読部分を進められます。")],
        ['fullauto', lap > 1 && has('fullAutoButton'), t('guide.feature_fullauto', "全オートなら選択と周回も自動で進められます。")],
        ['save', history.some(x => x && x.type === 'choice') && has('saveButton'), t('guide.feature_save', "セーブしておくと別の選択を試せます。")],
        ['back', n >= 5 && has('previousButton'), t('guide.feature_back', "「戻る」で前の文章を読み返せます。")],
        ['history', n >= 7 && has('historyButton'), t('guide.feature_history', "「履歴」からこれまでの会話を読み返せます。")],
        ['view', n >= 9 && has('viewButton'), t('guide.feature_view', "「見やすさ」で文字や背景の濃さを調整できます。")],
        ['speed', n >= 11 && has('autoButton') && has('viewButton'), t('guide.feature_speed', "「見やすさ」でオートの速さを選べます。")],
        ['shortcuts', n >= 13 && get('enable_shortcuts',true) !== false, t('guide.feature_shortcuts', "ショートカットを攻略メモの操作の早見表で確認できます。")]
      ].filter(x => x[1]);
    }
    function featureHint(s) {
      if (activeTipLine !== s.lineId) { activeTip = null; activeTipLine = s.lineId; }
      if (activeTip) return activeTip;
      const item = featureTips(s).find(x => !featureShown[x[0]]);
      if (!item) return null;
      activeTip = {text:item[2], feature:item[0]}; return activeTip;
    }
    function endingTips() {
      const screen = find('#endingScreen');
      if (!screen || screen.hidden || state().fullAuto || !prefs.enable_hints) return;
      const holder = screen.querySelector('.ending-inner') || screen;
      let box = holder.querySelector('.pg-guide-ending-tips');
      const items = [
        ['endings',find('#endGalleryButton'),t('guide.feature_endings',"「結末アルバム」で回収した結末を見返せます。")],
        ['memories',find('#endMemoriesButton'),t('guide.feature_memories',"「思い出」でイベント画を見返せます。")]
      ].filter(x => !featureShown[x[0]] && x[1] && !x[1].hidden);
      if (!items.length) return;
      if (!box) { box = add(holder,'div','pg-guide-ending-tips'); box.setAttribute('role','status'); }
      items.forEach(x => { paragraph(box,x[2]); featureShown[x[0]] = true; }); save();
    }
    function renderHints() {
      if (!bar || !doc) return;
      const s = state();
      if (dismissed !== null && dismissed !== s.lineId) dismissed = null;
      const lap = String(s.lap || call(meta,'lap',1));
      const scopeKey = x => lap + ':' + (x.key || x.text) + (/^advice\.(question|end)\./.test(x.key || '') ? ':' + s.lineId : '');
      let hints = (advice('forLine', [], model, s) || []).filter(x => !closed[lap + ':' + (x.key || x.text)] && (!shown[scopeKey(x)] || shown[scopeKey(x)] === s.lineId));
      Object.keys(closed).forEach(k => { if (!k.startsWith(lap + ':')) delete closed[k]; });
      Object.keys(shown).forEach(k => { if (!k.startsWith(lap + ':')) delete shown[k]; });
      bar.replaceChildren();
      if (!prefs.enable_hints || s.fullAuto || s.viewing || dismissed === s.lineId || !Array.isArray(hints)) { bar.hidden = true; return; }
      const feature = featureHint(s); if (feature) hints = [feature, ...hints];
      if (!hints.length) { bar.hidden = true; return; }
      const lines = hints.slice(0, 1).map(formatAdvice).filter(Boolean);
      if (!lines.length) { bar.hidden = true; return; }
      hints.slice(0,1).forEach(x => { if (x.feature) featureShown[x.feature] = true; else shown[scopeKey(x)] = s.lineId; }); save();
      bar.hidden = false; bar.classList.add('pg-hint-bar');
      add(bar, 'span', 'pg-hint-label', t('guide.hint_label', 'ヒント'));
      const list = add(bar, 'div', 'pg-hint-lines');
      lines.forEach(line => { const full = actionButton(list, line, () => { const expanded = full.getAttribute('aria-expanded') === 'true'; full.setAttribute('aria-expanded', String(!expanded)); }, 'pg-hint-text'); full.setAttribute('aria-expanded', 'false'); });
      const openButton = actionButton(bar, hints.length > 1 ? t('guide.hint_more', 'ほか {{count}} 件', {count:hints.length-1}) : t('guide.hint_open', '攻略メモを開く'), () => { open(); const target = overlay && overlay.querySelector('#pg-guide-recommendations'); if (target) { target.open = true; if (target.scrollIntoView) target.scrollIntoView({block:'start'}); } }, 'pg-hint-open');
      openButton.disabled = !button;
      const x = actionButton(bar, t('guide.hint_close', '×'), () => { dismissed = s.lineId; hints.slice(0,1).forEach(x => { if (!x.feature) closed[lap + ':' + (x.key || x.text)] = true; }); activeTip = null; save(); renderHints(); }, 'pg-hint-close');
      x.setAttribute('aria-label', t('guide.hint_close_aria', 'このヒントを閉じる'));
    }
    function decorateChoices(lineId, buttons) {
      const choices = advice('forChoice', [], model, state(), lineId);
      const data = Array.isArray(choices) ? choices : [];
      let list; try { list = Array.from(buttons || []); } catch (_) { return; }
      list.forEach((b, index) => {
        if (!b || !b.querySelectorAll) return;
        b.querySelectorAll('.pg-choice-badge').forEach(x => x.remove());
        if (b.hasAttribute('data-pg-guide-label')) { const old = b.getAttribute('data-pg-guide-label'); if (old) b.setAttribute('aria-label', old); else b.removeAttribute('aria-label'); b.removeAttribute('data-pg-guide-label'); }
        b.classList.remove('pg-choice-seen');
        const c = data.find(x => x && x.index === index) || {};
        const seen = call(meta, 'timesChosen', 0, lineId, index) > 0 || c.badge === 'seen';
        const last = call(meta, 'lastChosen', null, lineId);
        const marks = [], kinds = [], mark = (label, kind) => { marks.push(label); kinds.push(kind); };
        const marking = get('enable_chosen_mark', true) !== false;
        const anySeen = marking && list.some((_, i) => call(meta, 'timesChosen', 0, lineId, i) > 0);
        if (seen && marking) { b.classList.add('pg-choice-seen'); if (last === index) mark(t('guide.choice_last', '前回'), 'last'); else mark(t('guide.choice_seen', '選択済み'), 'seen'); }
        else if (anySeen) mark(t('guide.choice_new', '未選択'), 'new');
        try {
          const option = ((root && root.GAME_DATA && root.GAME_DATA.choices) || []).filter(x => x && String(x.line_id) === String(lineId))[index];
          const who = option && /^(c\d+)_/.exec(String(option.next || ''));
          if (who && !String(option.character || '') && marking) {
            const seenEnds = call(meta, 'endingsSeen', {}); const ends = Array.isArray(seenEnds) ? seenEnds : Object.keys(seenEnds || {});
            const hi = ends.some(e => String(e).startsWith(who[1] + '_high')), lo = ends.some(e => String(e).startsWith(who[1] + '_low'));
            if (hi) mark(t('guide.tag_lover', '恋人エンド済'), 'lover');
            if (lo) mark(t('guide.tag_friend', '友情エンド済'), 'friend');
            if (ends.length && !(hi && lo)) mark(t('guide.tag_open', '未回収あり'), 'open');
          }
        } catch (_) {}
        if (prefs.advice_spoiler_level >= 1 && typeof c.delta === 'number') mark(c.delta > 0 ? t('guide.choice_up', '好感度↑') : c.delta < 0 ? t('guide.choice_down', '好感度↓') : t('guide.choice_same', '変化なし'), c.delta > 0 ? 'up' : c.delta < 0 ? 'down' : 'same');
        if (prefs.advice_spoiler_level >= 1 && (c.key === 'advice.choice.toward_high' || c.key === 'advice.choice.toward_low')) mark(t('guide.choice_unseen', '未回収へ'), 'open');
        if (!marks.length) return;
        const original = b.getAttribute('aria-label');
        const base = original || b.textContent.trim();
        b.setAttribute('data-pg-guide-label', original || '');
        const TAGS = {seen:'pg-tag-seen', last:'pg-tag-last', new:'pg-tag-new', lover:'pg-tag-lover', friend:'pg-tag-friend', open:'pg-tag-open', done:'pg-tag-done', up:'pg-tag-up', down:'pg-tag-down', same:'pg-tag-same'};
        marks.forEach((label, i) => add(b, 'span', 'pg-choice-badge pg-tag ' + TAGS[kinds[i]], label));
        b.setAttribute('aria-label', [base, ...marks].join('、'));
      });
    }
    function close({restoreFocus = true} = {}) {
      if (!overlay) return;
      const old = overlay; overlay = null;
      doc.removeEventListener('keydown', keydown, true); old.remove();
      if (button) button.setAttribute('aria-expanded', 'false');
      call({onClose}, 'onClose');
      const target = focusReturn || button; focusReturn = null;
      if (restoreFocus && target && target.isConnected && !target.inert) target.focus({preventScroll:true});
    }
    function keydown(event) {
      if (!overlay || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab') return;
      const nodes = Array.from(overlay.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href]')).filter(x => !x.hidden && !(x.closest && x.closest('details:not([open])')));
      if (!nodes.length) { event.preventDefault(); return; }
      const i = nodes.indexOf(doc.activeElement);
      if (i < 0 || (!event.shiftKey && i === nodes.length - 1) || (event.shiftKey && i === 0)) { event.preventDefault(); nodes[event.shiftKey ? nodes.length - 1 : 0].focus(); }
    }
    function section(parent, title, id) { const s = add(parent, 'details', 'pg-guide-section'); s.id = 'pg-guide-' + id; s.open = sections[id] !== false; add(s, 'summary', '', title); s.addEventListener('toggle', () => { sections[id] = s.open; save(); }); return s; }
    function paragraph(parent, content) { return add(parent, 'p', '', content); }
    function populate() {
      if (!overlay) return;
      const body = overlay.querySelector('.pg-guide-body'); body.replaceChildren();
      const s = state(), level = prefs.advice_spoiler_level;
      let overview = advice('overview', {}, model, s, level); if (!overview || typeof overview !== 'object') overview = {};
      const per = Array.isArray(overview.perCharacter) ? overview.perCharacter : [];
      const endings = Array.isArray(overview.endings) ? overview.endings : [];
      const nav = add(body,'nav','pg-guide-nav'); nav.setAttribute('aria-label',t('guide.contents','章の目次'));
      const intro = section(body,t('guide.beginner','はじめての方へ'),'beginner');
      actionButton(intro,t('guide.welcome_reopen',"はじめての案内を読む"),() => { close({restoreFocus:false}); openWelcome(true); });
      paragraph(intro,t('guide.beginner_features','戻る・履歴で読み返し、セーブで分岐前を保存できます。見やすさで文字と背景を調整できます。'));
      paragraph(intro,t('guide.beginner_more','AUTOの速さを選べます。全オートは選択と周回も進めます。画像のみ、思い出、結末アルバムやショートカットも使えます。'));
      const optionsSection = section(body, t('guide.settings', '表示設定'),'settings');
      const hintLabel = add(optionsSection, 'label', 'pg-guide-setting');
      const checkbox = add(hintLabel, 'input'); checkbox.type = 'checkbox'; checkbox.setAttribute('aria-label', t('guide.show_hints', 'ヒントを表示する')); checkbox.checked = prefs.enable_hints;
      add(hintLabel, 'span', '', t('guide.show_hints', 'ヒントを表示する'));
      checkbox.addEventListener('change', () => { prefs.enable_hints = checkbox.checked; save(); renderHints(); });
      const spoilerLabel = add(optionsSection, 'label', 'pg-guide-setting'); add(spoilerLabel, 'span', '', t('guide.spoiler', 'ネタバレ度'));
      const select = add(spoilerLabel, 'select');
      [[0,t('guide.spoiler_0', '0：内容を伏せる')],[1,t('guide.spoiler_1', '1：攻略の目安')],[2,t('guide.spoiler_2', '2：選択肢まで表示')]].forEach(([value,label]) => { const o = add(select, 'option', '', label); o.value = String(value); });
      select.value = String(level); select.addEventListener('change', () => { prefs.advice_spoiler_level = Number(select.value); save(); renderHints(); populate(); const x = overlay && overlay.querySelector('.pg-guide-setting select'); if (x) x.focus(); });
      actionButton(optionsSection,t('guide.hints_reset',"ヒントをもう一度出す"),() => { featureShown = {}; closed = {}; shown = {}; activeTip = null; dismissed = null; save(); renderHints(); });
      const recommended = section(body,t('guide.recommendations','いまのおすすめ'),'recommendations'); recommended.id = 'pg-guide-recommendations';
      paragraph(recommended, t('guide.recommendations_intro', '気になるものから試してみましょう。好きな順番で進められます。'));
      const currentHints = advice('forLine', [], model, s);
      const tips = [...(Array.isArray(overview.next) ? overview.next : []), ...(Array.isArray(currentHints) ? currentHints : [])];
      if (!tips.length) paragraph(recommended, t('guide.no_recommendations', '今の場面への助言はまだありません。物語を進めてみましょう。'));
      else { const ul = add(recommended, 'ul'); tips.forEach(x => add(ul, 'li', '', formatAdvice(x))); }
      const speed = Number(get('fullauto_speed',0.3));
      if (model && model._lines && model._choices && model._start && endings.length && Number.isFinite(speed)) {
        // 各結末までの経路に含まれる行数を合計する。実際の自動操作や描画の所要時間は含めない。
        const distance = target => {
          const queue = [[model._start,1]], visited = new Set();
          for (let i = 0; i < queue.length; i++) {
            const [id,n] = queue[i]; if (visited.has(id)) continue; visited.add(id);
            if (id === target) return n;
            const line = model._lines.get(id); if (!line) continue;
            const edges = line.type === 'choice' ? (model._choices.get(id) || []).map(c => c.next) : [line.next, ...(line.type === 'check' ? [line.else_next] : [])];
            edges.filter(Boolean).forEach(next => queue.push([String(next),n+1]));
          }
          return null;
        };
        const counts = endings.map(e => distance(e.id));
        if (counts.every(Number.isFinite)) {
          const lines = counts.reduce((a,b) => a+b,0), seconds = Math.max(0.1,Math.min(10,speed));
          const minutes = Math.round(lines * seconds / 60 * 10) / 10;
          paragraph(recommended,t('guide.auto_estimate_paths','各結末へ1周ずつ進む経路の合計 {{lines}} 行、全オートの待ち時間 {{speed}} 秒なら約 {{minutes}} 分です。選択・描画などの時間は含まない目安です。',{lines,speed:seconds,minutes}));
        }
      }
      if (typeof extra.openSlideshow === 'function') actionButton(recommended,t('guide.slideshow','イベント画を見る'),() => { close({restoreFocus:false}); call(extra,'openSlideshow'); });
      if (typeof extra.mapState === 'function' && root && root.PgMap && typeof root.PgMap.mount === 'function') {
        let map; try { const mapState = extra.mapState(); if (mapState && typeof mapState === 'object') { map = section(body,t('guide.map','進行マップ'),'map'); root.PgMap.mount({container:add(map,'div'),model,getState:() => mapState,text:t,spoiler:level}); } } catch (_) { if (map) map.remove(); }
      }
      if (typeof extra.statsSummary === 'function' && root && root.PgStats && typeof root.PgStats.mount === 'function') {
        let stats; try { const summary = extra.statsSummary(); if (summary && typeof summary === 'object') { stats = section(body,t('guide.stats','プレイの記録'),'stats'); root.PgStats.mount({container:add(stats,'div'),summary,text:t}); } } catch (_) { if (stats) stats.remove(); }
      }
      const collection = section(body,t('guide.endings','結末の回収'),'endings');
      const seen = Number.isFinite(overview.seen) ? overview.seen : 0, total = Number.isFinite(overview.total) ? overview.total : 0;
      paragraph(collection, t('guide.progress', '{{seen}}／{{total}} 件を回収しました。', {seen,total}));
      const progress = add(collection, 'progress'); progress.max = Math.max(1,total); progress.value = seen; progress.setAttribute('aria-label', t('guide.progress_aria', '結末の回収状況'));
      const table = add(collection, 'table', 'pg-guide-table'); const head = add(table, 'thead'); const hr = add(head, 'tr');
      [t('guide.person', '人物'), t('guide.kind', '結末'), t('guide.status', '回収'), t('guide.scene', '場面')].forEach(x => add(hr,'th','',x));
      const tbody = add(table, 'tbody');
      endings.forEach(e => { if (!e || typeof e !== 'object') return; const row = add(tbody,'tr'); const person = per.find(p => p && p.character === e.character); const original = model && Array.isArray(model.endings) && model.endings.find(x => x && x.id === e.id); const kind = e.kind || (original && original.kind); add(row,'td','',person ? person.name : String(e.character || '')); add(row,'td','',kind === 'high' ? t('guide.high', '恋人') : kind === 'low' ? t('guide.low', '友情') : t('guide.hidden', '未公開')); add(row,'td',e.seen ? 'pg-guide-seen' : 'pg-guide-unseen',e.seen ? t('guide.seen', '済') : t('guide.unseen', '未')); add(row,'td','',kind ? t('guide.scene_name','{{name}}：{{ending}}エンド',{name:person ? person.name : String(e.character || ''), ending:kind === 'high' ? t('guide.high','恋人') : t('guide.low','友情')}) : t('guide.hidden_scene','伏せています')); });
      if (endings.some(e => e && e.seen)) paragraph(collection,t('guide.album_prompt',"回収した結末は「結末アルバムで見る」ことができます。"));
      if (!endings.length) paragraph(collection, t('guide.no_endings', '結末の情報を読み込めませんでした。'));
      const affection = section(body,t('guide.affection','人物ごとの好感度'),'affection');
      paragraph(affection, t('guide.affection_intro', '引き継ぎ値は、現在の周回で確認できる場合に表示します。'));
      per.filter(p => p && typeof p === 'object').forEach(p => { const row = add(affection,'div','pg-guide-person'); const path = resolvePortrait(root && root.GAME_DATA, p.portrait); if (path) { const img = add(row,'img','pg-guide-portrait'); img.alt = ''; img.addEventListener('error', () => { img.remove(); }); img.src = path; } add(row,'strong','',String(p.name || p.character)); const meter = add(row,'progress'); meter.max = Math.max(1,Number(model && model._max) || 6); meter.value = Math.max(0,Number(p.affection) || 0); meter.setAttribute('aria-label',t('guide.affection_value','今の好感度：{{value}}',{value:p.affection})); if (p.description) paragraph(row,p.description); paragraph(row,t('guide.affection_value','今の好感度：{{value}}', {value:p.affection})); paragraph(row,t('guide.carry_value','引き継いだ値：{{value}}', {value:s.carry && Object.prototype.hasOwnProperty.call(s.carry,p.character) ? s.carry[p.character] : t('guide.unknown','不明')})); if (level && Number.isFinite(p.need)) paragraph(row,t('guide.need','恋人エンドまであと {{value}}', {value:p.need})); paragraph(row,t('guide.both_status','恋人：{{high}}／友情：{{low}}', {high:p.high ? t('guide.seen','済') : t('guide.unseen','未'),low:p.low ? t('guide.seen','済') : t('guide.unseen','未')})); paragraph(row, !p.low ? t('guide.next_low','次の一手：友情エンドを目指す。') : !p.high ? t('guide.next_high','次の一手：恋人エンドを目指す。') : t('guide.next_done','両方の結末を回収済みです。')); });
      const routes = section(body,t('guide.routes','進め方'),'routes');
      paragraph(routes,t('guide.routes_intro','人物を選び、質問への答えで好感度が変わります。ネタバレ度を上げると詳しく見られます。'));
      per.filter(p => p && typeof p === 'object').forEach(p => { add(routes,'h4','',String(p.name || p.character)); if (p.description) paragraph(routes,p.description); paragraph(routes,t('guide.high_route','恋人：{{route}}',{route:p.highGuide || t('guide.no_route','情報がありません')})); if (level === 2 && p.highSteps && p.highSteps.length) { const list = add(routes,'ol'); p.highSteps.forEach(x => add(list,'li','',x)); } paragraph(routes,t('guide.low_route','友情：{{route}}',{route:p.lowGuide || t('guide.no_route','情報がありません')})); if (level === 2 && p.lowSteps && p.lowSteps.length) { const list = add(routes,'ol'); p.lowSteps.forEach(x => add(list,'li','',x)); } });
      const lap = section(body,t('guide.lap','周回と引き継ぎ'),'lap');
      paragraph(lap,t('guide.lap_number','今は {{lap}} 周目です。',{lap:s.lap || call(meta,'lap',1)}));
      paragraph(lap,t('guide.lap_explain','結末の後、好感度を引き継いで次の周回を始められます。引き継ぎ方はゲームの設定によって変わります。'));
      per.filter(p => s.carry && Number(s.carry[p.character]) >= (model.routes.find(r => r.character === p.character) || {}).threshold).forEach(p => paragraph(lap,t('guide.carry_block','{{name}}は引き継ぎ値が判定値以上のため、この周回では友情エンドに届きません。友情を見たいときは「最初から（引き継がない）」で始めてください。',{name:p.name})));
      paragraph(lap,t('guide.friendship_tip','友情エンドを見たいときは、引き継ぎなしで始めるか、好感度が上がらない答えを選ぶ方法があります。'));
      paragraph(lap,t('guide.save_tip','分岐の前に手動セーブしておくと、別の答えを試しやすくなります。'));
      const auto = section(body,t('guide.auto','オートと全オート'),'auto');
      paragraph(auto,t('guide.auto_explain','AUTO は文章を自動で送ります。見やすさの調整で、文章に合わせる速さや 1 行ごとの待ち時間を選べます。'));
      paragraph(auto,t('guide.fullauto_explain','全オートは選択や周回も自動で進めます。開始前の確認画面を読み、途中で止めたいときは画面操作か全オートのボタンを使ってください。'));
      const full = actionButton(auto,t('guide.fullauto_start','全オートを切り替える'),() => { close({restoreFocus:false}); call(actions,'toggleFullAuto'); }); full.disabled = typeof actions.toggleFullAuto !== 'function';
      const keys = section(body,t('guide.keys','操作の早見表'),'keys');
      paragraph(keys,t('guide.key_navigation_v2','会話中：クリック／右矢印／Enter／Space で次へ。左矢印／Backspace で戻る（戻るが有効な場合）。矢印はボタンにフォーカス中も使えます。Enter／Space はボタンを操作し、Backspace はボタン上では戻れません。入力欄では使えません。'));
      paragraph(keys,t('guide.key_panels_v2','Esc：開いているパネルを閉じる。Tab：ボタンや入力欄を移動する。'));
      if (typeof extra.openSlideshow === 'function') paragraph(keys,t('guide.key_slideshow_v2','スライドショーでは ←／→ で前後、Space で自動送り、Esc で閉じます。')); 
      const enabled = get('enable_shortcuts',true) !== false;
      paragraph(keys, enabled ? t('guide.keys_enabled','ショートカットは、入力欄の外で使えます。同じキーが重なると後の操作は無効になります。') : t('guide.keys_disabled','ショートカットは設定で無効になっています。'));
      if (enabled && root && root.PgReader && typeof root.PgReader.resolveShortcuts === 'function') {
        const resolved = root.PgReader.resolveShortcuts();
        Object.entries(resolved.shortcuts || {}).forEach(([key, targets]) => {
          const target = Array.isArray(targets) && find('#' + targets[0]);
          if (!target || (target.hidden && targets[0] !== 'eventImageOnly')) return;
          const name = (targets[0] === 'autoButton' && target.firstElementChild ? target.firstElementChild.textContent : target.textContent || '').trim();
          if (name) paragraph(keys,t('guide.key_row','{{key}}：{{name}}{{suffix}}',{key:key.toUpperCase(),name,suffix:''}));
        });
      }
      const records = section(body,t('guide.records','記録の管理'),'records');
      if (typeof extra.quickInfo === 'function') { try { const info = extra.quickInfo(); if (info && info.exists && info.when && info.label) { const date = new Date(info.when); if (Number.isFinite(date.getTime())) paragraph(records,t('guide.quick_info','クイックセーブ：{{when}}／{{scene}}',{when:date.toLocaleString('ja-JP'),scene:String(info.label)})); } } catch (_) {} }
      if (root && root.PgBackup && typeof root.PgBackup.mount === 'function') root.PgBackup.mount({container:records, text:t, onDone:onBackupRestored});
      paragraph(records,t('guide.records_intro','周回・選択・結末の記録を JSON で書き出し、同じゲームに読み込めます。手動セーブとは別の記録です。'));
      const status = add(records,'p','pg-guide-status'); status.setAttribute('role','status');
      const output = add(records,'textarea','pg-guide-json'); output.setAttribute('aria-label',t('guide.json_label','記録の JSON')); output.rows = 5;
      actionButton(records,t('guide.export','記録を書き出す'),() => { const result = call(meta,'exportJSON',null); if (typeof result === 'string') { output.value = result; status.textContent = t('guide.export_done','記録を表示しました。コピーして保存できます。'); output.focus(); output.select(); } else status.textContent = t('guide.records_error','記録を利用できません。'); });
      actionButton(records,t('guide.import','記録を読み込む'),() => { const result = call(meta,'importJSON',null,output.value); status.textContent = result && result.ok ? t('guide.import_done','記録を読み込みました。既存の記録と統合されます。') : t('guide.import_failed','読み込めませんでした：{{error}}',{error: result && result.error || t('guide.records_error','記録を利用できません。')}); if (result && result.ok) renderHints(); });
      actionButton(records,t('guide.reset','記録を消去する'),() => { let confirmed = false; try { confirmed = root.confirm(t('guide.reset_confirm','周回・選択・結末の記録を消去します。元には戻せません。よろしいですか？')); } catch (_) {} if (!confirmed) return; if (!meta || typeof meta.reset !== 'function') { status.textContent = t('guide.records_error','記録を利用できません。'); return; } try { meta.reset(); status.textContent = t('guide.reset_done','記録を消去しました。'); renderHints(); } catch (_) { status.textContent = t('guide.records_error','記録を利用できません。'); } });
      Array.from(body.querySelectorAll('.pg-guide-section')).forEach(sec => { const label = sec.querySelector('summary'); if (!label) return; actionButton(nav,label.textContent,() => { sec.open = true; if (sec.scrollIntoView) sec.scrollIntoView({block:'start'}); }); });
    }
    function open() {
      if (overlay || !game || !button || !doc || (typeof canOpen === 'function' && !call({canOpen}, 'canOpen', false))) return;
      overlay = element('div','pg-guide-overlay'); const panel = add(overlay,'div','pg-guide-panel'); panel.setAttribute('role','dialog'); panel.setAttribute('aria-modal','true'); panel.setAttribute('aria-labelledby','pgGuideTitle');
      const header = add(panel,'div','pg-guide-header'); const title = add(header,'h2','',t('guide.title','攻略メモ')); title.id = 'pgGuideTitle';
      const closeButton = actionButton(header,t('guide.close','閉じる'),() => close(),'pg-guide-close'); closeButton.setAttribute('aria-label',t('guide.close_aria','攻略メモを閉じる'));
      add(panel,'div','pg-guide-body'); game.append(overlay); populate();
      let pointer = null; overlay.addEventListener('pointerdown', e => { pointer = e.target === overlay ? e.pointerId : null; }); overlay.addEventListener('pointerup', e => { const yes = pointer !== null && pointer === e.pointerId && e.target === overlay; pointer = null; if (yes) close(); }); overlay.addEventListener('pointercancel', () => { pointer = null; });
      button.setAttribute('aria-expanded','true'); doc.addEventListener('keydown',keydown,true); call({onOpen},'onOpen'); closeButton.focus({preventScroll:true});
    }
    function openWelcome(replay = false) {
      if (overlay || !game || !doc || (typeof canOpen === 'function' && !call({canOpen},'canOpen',false))) return false;
      const previous = doc.activeElement; focusReturn = previous && previous.isConnected ? previous : button;
      overlay = element('div','pg-guide-overlay'); const panel = add(overlay,'div','pg-guide-panel pg-welcome-panel');
      panel.setAttribute('role','dialog'); panel.setAttribute('aria-modal','true'); panel.setAttribute('aria-labelledby','pgWelcomeTitle');
      const header = add(panel,'div','pg-guide-header'); const title = add(header,'h2','',t('guide.welcome_title',"はじめての方へ")); title.id = 'pgWelcomeTitle';
      const body = add(panel,'div','pg-guide-body'); const message = add(body,'p','pg-welcome-message'); message.setAttribute('aria-live','polite');
      const progress = add(body,'p','pg-welcome-progress'); const footer = add(body,'div','pg-welcome-actions');
      const pages = [t('guide.welcome_1',"クリックか Enter で進みます。"),t('guide.welcome_2',"選択肢で好感度が変わり、結末が変わります。"),t('guide.welcome_3',"迷ったらヒントと攻略メモを見てみましょう。"),t('guide.welcome_4',"オート・全オートで楽に読めます。") + (find('#skipButton') ? ' ' + t('guide.welcome_skip_available',"スキップも使えます。") : '')];
      let index = 0; const draw = () => { message.textContent = pages[index]; progress.textContent = t('guide.welcome_progress',"{{current}}／{{total}}", {current:index+1,total:pages.length}); next.textContent = index === pages.length - 1 ? t('guide.welcome_finish',"はじめる") : t('guide.welcome_next',"次へ"); };
      const next = actionButton(footer,'',() => { if (++index >= pages.length) { close(); } else draw(); },'pg-welcome-next');
      actionButton(footer,t('guide.welcome_skip',"スキップ（もう表示しない）"),() => { close(); },'pg-welcome-skip');
      game.append(overlay); draw(); doc.addEventListener('keydown',keydown,true); call({onOpen},'onOpen'); next.focus({preventScroll:true});
      if (!replay) { hadPreferences = true; featureShown.welcome = true; save(); }
      return true;
    }
    function showWelcomeIfFirst() { if (get('enable_welcome',true) === false || hadPreferences) return false; return openWelcome(false); }
    function refresh() { renderHints(); endingTips(); if (overlay && overlay.querySelector('.pg-guide-body') && !overlay.querySelector('.pg-welcome-panel')) populate(); }
    const endingScreen = find('#endingScreen');
    if (endingScreen && root && typeof root.MutationObserver === 'function') {
      const observer = new root.MutationObserver(endingTips); observer.observe(endingScreen,{attributes:true,attributeFilter:['hidden']});
    }

    const imageButton = find('#eventImageOnly');
    if (imageButton && root && typeof root.MutationObserver === 'function') {
      const observer = new root.MutationObserver(() => { if (!imageButton.hidden && state().line && state().line.event && !featureShown.image) { activeTip = null; renderHints(); } });
      observer.observe(imageButton,{attributes:true,attributeFilter:['hidden']});
    }
    let printState = null;
    if (root && typeof root.addEventListener === 'function') {
      root.addEventListener('beforeprint', () => {
        if (!overlay) return;
        printState = Array.from(overlay.querySelectorAll('details')).map(el => [el,el.open]);
        printState.forEach(([el]) => { el.open = true; });
      });
      root.addEventListener('afterprint', () => {
        if (!printState) return;
        printState.forEach(([el,wasOpen]) => { el.open = wasOpen; }); printState = null;
      });
    }
    if (button) button.addEventListener('click',open);
    if (bar) bar.addEventListener('click', event => event.stopPropagation());
    return {open, close, isOpen:() => !!overlay, renderHints, decorateChoices, refresh, showWelcomeIfFirst};
  }
  return Object.freeze({create, resolvePortrait});
});
