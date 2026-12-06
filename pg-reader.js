(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgReader = api;
})(typeof window === 'undefined' ? null : window, function () {
  'use strict';
  const text = (key, fallback, vars = {}) => {
    if (typeof window !== 'undefined' && window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };

  // Read settings through PgSystem, or use defaults.
  const get = (key, fallback) => typeof window !== 'undefined' && window.PgSystem && typeof window.PgSystem.get === 'function' ? window.PgSystem.get(key, fallback) : fallback;
  function fixedOptions() {
    const fallback = '0.1,0.2,0.3,0.5,1,2,3';
    const raw = get('auto_fixed_options', fallback);
    const parse = value => typeof value === 'string' ? value.split(',').map(x => x.trim()).filter(x => /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(x)).map(Number).filter(n => n >= 0.1 && n <= 10) : [];
    const values = parse(raw);
    return [...new Set((values.length ? values : parse(fallback)).map(n => 'f' + n))];
  }
  function autoDelay({textLength, settings = {}, choice} = {}) {
    if (typeof choice === 'string' && /^f(?:\d+(?:\.\d+)?|\.\d+)$/.test(choice)) {
      const seconds = Number(choice.slice(1));
      if (Number.isFinite(seconds) && seconds >= 0.1 && seconds <= 10) return Math.max(100, seconds * 1000);
    }
    const finite = (n, fallback) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : fallback;
    const length = finite(textLength, 0), base = finite(settings.base, 1500), char = finite(settings.char, 75), max = finite(settings.max, 7000);
    const multiplier = typeof choice === 'number' && Number.isFinite(choice) && choice > 0 ? choice : 1;
    return Math.max(100, Math.min(max, base + length * char) * multiplier);
  }
  function viewConfig() {
    const nums = (prefix, defaults) => defaults.map((v, i) => get(prefix + (i + 1), v));
    const choices = {font: nums('font_option_', [20,24,28]), alpha: nums('alpha_option_', [0.22,0.5,0.85]), autoSpeed: nums('auto_speed_option_', [1.6,1,0.6])};
    const requested = {font:get('default_font_px',24), alpha:get('default_dialog_alpha',0.22), autoSpeed:get('default_auto_speed',1)};
    const fixedDefault = get('default_auto_fixed', '');
    if (fixedOptions().includes('f' + fixedDefault) && fixedDefault !== '') requested.autoSpeed = 'f' + fixedDefault;
    // Keep the configured default selectable even when absent from the options.
    for (const k of Object.keys(choices)) if (!choices[k].includes(requested[k]) && !(k === 'autoSpeed' && typeof requested[k] === 'string')) choices[k].push(requested[k]);
    const defaults = { ...requested };
    return {choices, defaults};
  }
  function reconcileView(stored, choices, defaults) {
    return Object.fromEntries(Object.keys(choices).map(k => [k, stored && (choices[k].includes(stored[k]) || (k === 'autoSpeed' && fixedOptions().includes(stored[k]))) ? stored[k] : defaults[k]]));
  }
  function resolveShortcuts() {
    const defs = [['shortcut_auto','a','autoButton'],['shortcut_history','h','historyButton'],['shortcut_memories','m','memoriesButton'],['shortcut_save','s','saveButton'],['shortcut_view','v','viewButton'],['shortcut_image_only','i','eventImageOnly'],['shortcut_skip','k','skipButton'],['shortcut_guide','g','guideButton'],['shortcut_fullauto','f','fullAutoButton'],['shortcut_quicksave','q','quickSaveButton'],['shortcut_quickload','l','quickLoadButton']];
    const result = {}, duplicates = [];
    for (const [name, fallback, target] of defs) {
      const value = get(name, fallback);
      const key = typeof value === 'string' && [...value].length === 1 && !/[\s\u0000-\u001f\u007f]/u.test(value) ? value.toLowerCase() : fallback;
      if (Object.prototype.hasOwnProperty.call(result, key)) duplicates.push({key, name});
      else result[key] = [target];
    }
    return {shortcuts:result, duplicates};
  }
  function imageStyles(id, kind, globalFit = 'cover') {
    const cfg = typeof window !== 'undefined' && window.PgSystem && typeof window.PgSystem.image === 'function' ? window.PgSystem.image(String(id || '')) : {};
    const out = {};
    if (kind === 'background') { if (cfg.fit) out.backgroundSize = cfg.fit; if (cfg.position) out.backgroundPosition = cfg.position; }
    if (kind === 'event') { if (cfg.fit || globalFit !== 'cover') out.objectFit = cfg.fit || globalFit; if (cfg.position) out.objectPosition = cfg.position; }
    if (kind === 'cast') {
      if (cfg.scale !== undefined && cfg.scale !== 100) out.scale = cfg.scale / 100;
      if (cfg.offset_x !== undefined && cfg.offset_x !== 0) out.offsetX = cfg.offset_x;
      if (cfg.offset_y !== undefined && cfg.offset_y !== 0) out.offsetY = cfg.offset_y;
    }
    return out;
  }
  const id = value => String(value ?? '');
  function lineEntries(history, lines) {
    return history.map((entry, index) => ({entry, index, line: lines.get(id(entry.id))}))
      .filter(item => item.entry.type === 'line' && item.line);
  }
  function previousIndex(history, lines, cursor, currentId) {
    const entries = lineEntries(history, lines);
    if (cursor !== null) return entries.filter(x => x.index < cursor).at(-1)?.index ?? null;
    const last = entries.at(-1);
    return (last && id(last.line.id) === id(currentId) ? entries.at(-2) : last)?.index ?? null;
  }
  function nextIndex(history, lines, cursor) {
    return lineEntries(history, lines).find(x => x.index > cursor)?.index ?? null;
  }
  function backgroundAt(history, lines, index) {
    for (let i = index; i >= 0; i--) {
      const entry = history[i];
      if (entry.type !== 'line') continue;
      const line = lines.get(id(entry.id));
      if (line && line.background) return id(line.background);
    }
    return '';
  }
  function prepareProgress(data) {
    const options = new Map();
    for (const choice of data.choices) {
      const key = id(choice.line_id);
      if (!options.has(key)) options.set(key, []);
      options.get(key).push(id(choice.next));
    }
    const graph = new Map();
    for (const line of data.lines) {
      let next = [line.next];
      if (line.type === 'end') next = [];
      if (line.type === 'choice') next = options.get(id(line.id)) || [];
      if (line.type === 'check') next = [line.next, line.else_next];
      graph.set(id(line.id), {scene:id(line.scene), visible:line.type !== 'check', next:[...new Set(next.map(id).filter(Boolean))]});
    }
    // Count the positions reachable on simple paths once per loaded script.
    // In a merged scene different counts indicate that the reader's history is needed.
    const start = id(data.settings.find(x => x.key === 'start_id')?.value);
    const positions = new Map(), path = new Set(), stack = [{key:start, scene:null, count:0}];
    while (stack.length) {
      const frame = stack.pop();
      if (frame.exit) { path.delete(frame.key); continue; }
      const line = graph.get(frame.key);
      if (!line || path.has(frame.key)) continue;
      const count = (line.scene === frame.scene ? frame.count : 0) + Number(line.visible);
      if (!positions.has(frame.key)) positions.set(frame.key, count);
      else if (positions.get(frame.key) !== count) positions.set(frame.key, -1);
      path.add(frame.key);
      stack.push({key:frame.key, exit:true});
      for (const key of line.next) stack.push({key, scene:line.scene, count});
    }
    function remaining(key, scene) {
      let count = 0;
      const seen = new Set();
      while (!seen.has(key)) {
        seen.add(key);
        const next = graph.get(key).next;
        if (next.length > 1) return next.every(k => graph.has(k) && graph.get(k).scene !== scene) ? count : null;
        if (!next.length) return count;
        key = next[0];
        const line = graph.get(key);
        if (!line) return null;
        if (line.scene !== scene) return count;
        count += Number(line.visible);
      }
      return null;
    }
    return (currentId, history, historyIndex) => {
      const key = id(currentId), current = graph.get(key);
      if (!current) return '';
      const position = positions.get(key);
      let n = position > 0 ? position : 0;
      if (!n && historyIndex != null) {
        for (let i = historyIndex; i >= 0; i--) {
          const entry = history[i];
          if (entry.type !== 'line') continue;
          if (graph.get(id(entry.id))?.scene !== current.scene) break;
          n++;
        }
      }
      n = n || 1;
      const rest = position === -1 ? null : remaining(key, current.scene);
      return rest === null ? text("reader.progress_unknown", "この場面 {{n}}", {n}) : text("reader.progress", "この場面 {{n}} / {{total}}", {n, total:n + rest});
    };
  }
  function progress(data, currentId, history, historyIndex) {
    return prepareProgress(data)(currentId, history, historyIndex);
  }
  // images: {images: Map, characters: Map}; arrays and maps are also accepted.
  function upcomingImages(lines, choices, images, lineId, depth = 2) {
    const asMap = (value, key) => value instanceof Map ? value : new Map((Array.isArray(value) ? value : []).map(x => [String(x[key]), x]));
    const lm = asMap(lines, 'id'), im = asMap(images && images.images || images, 'id');
    const chars = asMap(images && images.characters, 'id');
    const cm = choices instanceof Map ? choices : new Map();
    if (Array.isArray(choices)) for (const c of choices) { const k = String(c.line_id); if (!cm.has(k)) cm.set(k, []); cm.get(k).push(c); }
    const edges = l => l.type === 'end' ? [] : l.type === 'choice' ? (cm.get(String(l.id)) || []).map(c => c.next) : l.type === 'check' ? [l.next, l.else_next] : [l.next];
    const result = new Set(), visited = new Set([String(lineId)]), start = lm.get(String(lineId));
    const limit = Number.isInteger(depth) ? Math.max(1, Math.min(3, depth)) : 2;
    const queue = start ? edges(start).map(id => [id, 1]) : [];
    const add = ref => { if (ref == null || ref === '') return; const item = im.get(String(ref)); const path = item ? item.path : ref; if (typeof path === 'string' && path) result.add(path); };
    while (queue.length) {
      const [id, n] = queue.shift(), key = String(id || '');
      if (!key || visited.has(key) || n > limit) continue;
      visited.add(key); const line = lm.get(key); if (!line) continue;
      add(line.background); add(line.event);
      for (const cid of String(line.cast || '').split(',').map(x => x.trim()).filter(Boolean)) {
        const person = chars.get(cid); if (person) add(cid === String(line.speaker || '') && person.smile ? person.smile : person.portrait);
      }
      if (n < limit) for (const target of edges(line)) queue.push([target, n + 1]);
    }
    return [...result];
  }
  function shouldPersist({automatic, elapsed, lineType, beforeChoice, force} = {}) {
    return !!force || !automatic || lineType === 'choice' || lineType === 'end' || !!beforeChoice || elapsed >= 5000;
  }
  return {upcomingImages, shouldPersist, lineEntries, previousIndex, nextIndex, backgroundAt, progress, prepareProgress, viewConfig, reconcileView, fixedOptions, autoDelay, resolveShortcuts, imageStyles};
});
