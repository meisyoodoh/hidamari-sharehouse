/* 題名画面から開く達成度。既存の記録を読むだけ。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root && root.document) root.PgComplete = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';

  const categories = [
    {id:'endings', name:'結末', weight:30, count:'endSeen', total:'endTotal', label:t => t('complete.item.endings', '結末'), go:t => t('complete.go.endings', '結末アルバム')},
    {id:'choices', name:'選択肢', weight:15, count:'choiceSeen', total:'choiceTotal', label:t => t('complete.item.choices', '選択肢'), go:t => t('complete.go.choices', '攻略メモ')},
    {id:'read', name:'本編の既読', short:'既読', weight:15, count:'readSeen', total:'readTotal', label:t => t('complete.item.read', '本編の既読'), go:t => t('complete.go.read', 'プレイの記録')},
    {id:'events', name:'イベントの絵', short:'絵', weight:15, count:'eventSeen', total:'eventTotal', label:t => t('complete.item.events', 'イベントの絵'), go:t => t('complete.go.events', '思い出')},
    {id:'settei', name:'設定集', weight:0, label:t => t('complete.item.settei', '設定集'), go:t => t('complete.go.settei', '設定集')},
    {id:'side', name:'おまけの物語', short:'おまけ', weight:5, count:'sideRead', total:'sideTotal', label:t => t('complete.item.side', 'おまけの物語'), go:t => t('complete.go.side', 'おまけの物語')},
    {id:'achieve', name:'実績', weight:10, label:t => t('complete.item.achieve', '実績'), go:t => t('complete.go.achieve', '実績')},
    {id:'notes', name:'住人ノート', short:'ノート', weight:10, label:t => t('complete.item.notes', '住人ノート'), go:t => t('complete.go.notes', '住人ノート')}
  ];
  const defaults = Object.fromEntries(categories.map(row => [row.id, row.weight]));
  const weightNames = new Map(categories.flatMap(row => [[row.name, row.id], [row.short || row.name, row.id]]));
  const defaultWeights = '結末:30,選択肢:15,既読:15,絵:15,ノート:10,実績:10,おまけ:5,設定集:0';

  function parseWeights(value) {
    const weights = {...defaults};
    if (typeof value !== 'string' || !value.trim()) return weights;
    const used = new Set();
    for (const entry of value.split(',')) {
      const pair = /^([^:]+):\s*(\d+(?:\.\d+)?)\s*$/.exec(entry);
      const id = pair && weightNames.get(pair[1].trim());
      const weight = pair && Number(pair[2]);
      if (!id || used.has(id) || !Number.isFinite(weight) || weight > Number.MAX_SAFE_INTEGER) return {...defaults};
      weights[id] = weight;
      used.add(id);
    }
    return Object.values(weights).some(weight => weight > 0) ? weights : {...defaults};
  }

  function ask(fn, ...args) {
    try { return typeof fn === 'function' ? fn(...args) : fn; } catch (_) { return undefined; }
  }

  function progress(rows, weights) {
    let numerator = 0, denominator = 0, complete = true;
    for (const row of rows) {
      const weight = weights[row.id];
      const count = row.scoreTotal ? row.scoreCount : row.count, total = row.scoreTotal || row.total;
      if (!(weight > 0) || total <= row.initial) continue;
      numerator += weight * ((count - row.initial) / (total - row.initial));
      denominator += weight;
      if (count !== total) complete = false;
    }
    if (!denominator) return 0;
    return complete ? 100 : Math.min(99, Math.round(100 * (numerator / denominator)));
  }

  const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  function create(options = {}) {
    const system = root && root.PgSystem;
    const settings = options.settings || ((key, fallback) => system ? system.get(key, fallback) : fallback);
    const enabled = settings('enable_complete', true) !== false;
    function snapshot() {
      if (!enabled) return {rows:[], percent:0, visible:false};
      const available = ask(options.available) || {};
      const needsSummary = categories.some(category => available[category.id] && category.id !== 'notes');
      const summary = (needsSummary && ask(options.summary)) || {};
      const counts = {
        settei: () => [ask(options.setteiOpened) || summary.settei ? 1 : 0, summary.setteiTotal > 0 ? 1 : 0],
        achieve: () => { const value = ask(options.achieveCount, summary) || {}; return [value.earned, value.total, 0, [integer(value.earned) - integer(value.timeEarned), integer(value.total) - integer(value.timeTotal)]]; },
        notes: () => { const value = ask(options.notesCount) || {}; return [value.unlocked, value.total, value.initial]; }
      };
      const rows = [];
      for (const category of categories) {
        const {id} = category;
        if (!available[id]) continue;
        const [current, maximum, baseline, score] = category.total
          ? [summary[category.count], summary[category.total]]
          : ask(counts[id]);
        const total = integer(maximum);
        if (!total) continue;
        const count = Math.min(total, integer(current));
        const row = {id, count, total, initial:Math.min(count, integer(baseline))};
        if (Array.isArray(score) && score[1] > 0 && score[1] <= total) { row.scoreCount = Math.min(score[0], score[1]); row.scoreTotal = score[1]; }   // 割合の計算に使う数（時間の実績を除く）
        rows.push(row);
      }
      const percent = progress(rows, parseWeights(settings('complete_weights', defaultWeights)));
      return {rows, percent, visible:percent > 0};
    }
    return {enabled, snapshot};
  }

  function mount(options = {}) {
    const core = create(options);
    const {game, anchor} = options;
    if (!core.enabled || !game || !anchor || !anchor.parentElement) return null;
    const doc = game.ownerDocument;
    const t = (key, fallback, vars = {}) => {
      if (options.text) return options.text(key, fallback, vars);
      if (root && root.PgSystem) return root.PgSystem.text(key, fallback, vars);
      return fallback.replace(/\{\{(\w+)\}\}/g, (whole, name) => Object.hasOwn(vars, name) ? vars[name] : whole);
    };
    const el = (tag, className, label) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (label !== undefined) node.textContent = label;
      return node;
    };
    const button = (className, label, action) => {
      const node = el('button', className, label);
      node.type = 'button';
      node.addEventListener('click', action);
      return node;
    };
    const overall = percent => t('complete.overall', '達成度 {{percent}}%', {percent});
    let overlay = null;
    const entry = button('pg-complete-entry', '', open);
    entry.id = 'pgCompleteButton';
    entry.hidden = true;
    entry.setAttribute('aria-haspopup', 'dialog');
    entry.setAttribute('aria-expanded', 'false');
    anchor.insertAdjacentElement('afterend', entry);

    function refresh() {
      const state = core.snapshot();
      entry.hidden = !state.visible;
      entry.textContent = state.visible ? overall(state.percent) : '';
    }

    function onKey(event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (event.key === 'Tab') {
        const buttons = [...overlay.querySelectorAll('button:not([disabled])')];
        const index = buttons.indexOf(doc.activeElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === buttons.length - 1)) {
          event.preventDefault();
          buttons[event.shiftKey ? buttons.length - 1 : 0].focus();
        }
      }
    }

    function close(restoreFocus = true) {
      if (!overlay) return;
      doc.removeEventListener('keydown', onKey, true);
      overlay.remove();
      overlay = null;
      entry.setAttribute('aria-expanded', 'false');
      options.onClose?.();
      if (restoreFocus) {
        const target = entry.hidden ? options.fallbackFocus : entry;
        target?.focus({preventScroll:true});
      }
    }

    function open() {
      if (overlay || (options.canOpen && !options.canOpen())) return;
      const state = core.snapshot();
      if (!state.visible) return;
      const panel = el('section', 'pg-complete');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      panel.setAttribute('aria-labelledby', 'pgCompleteHeading');
      const title = el('h2', null, overall(state.percent));
      title.id = 'pgCompleteHeading';
      const exit = button('pg-complete-button', t('complete.close', '閉じる'), () => close());
      const head = el('header', 'pg-complete-head');
      head.append(title, exit);
      const body = el('div', 'pg-complete-body');
      if (state.percent === 100) body.append(el('p', 'pg-complete-congrats', t('complete.congrats', 'すべて集めたね。おめでとう！')));
      for (const row of state.rows) {
        const category = categories.find(category => category.id === row.id);
        const name = category.label(t);
        const item = el('div', 'pg-complete-row');
        item.dataset.category = row.id;
        const heading = el('h3', null, name);
        const count = el('span', 'pg-complete-count', t('complete.count', '{{count}} / {{total}}', row));
        const bar = el('progress', 'pg-complete-bar');
        bar.setAttribute('aria-label', name);
        bar.max = row.total;
        bar.value = row.count;
        const target = options.targets?.[row.id];
        const go = button('pg-complete-button', category.go(t), () => {
          close(false);
          target.focus({preventScroll:true});
          target.click();
        });
        go.disabled = !target || target.hidden || target.disabled;
        item.append(heading, count, bar, go);
        body.append(item);
      }
      panel.append(head, body);
      overlay = el('div', 'pg-complete-overlay');
      overlay.append(panel);
      overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
      options.onOpen?.();
      game.append(overlay);
      entry.setAttribute('aria-expanded', 'true');
      doc.addEventListener('keydown', onKey, true);
      exit.focus();
    }
    return {core, refresh, open, close, isOpen:() => !!overlay};
  }

  return {create, mount, parseWeights};
});
