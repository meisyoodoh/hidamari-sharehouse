/* 周回をまたぐ記録。既存のセーブ・結末アルバムとは別の保存先を使う。 */
(function (host, factory) {
  const api = factory(host);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (host) host.PgMeta = api;
})(typeof window === 'object' ? window : null, function (host) {
  'use strict';
  const KEY = 'sharehouse-meta-v1';
  const MAX = Number.MAX_SAFE_INTEGER;
  const obj = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const count = (value, fallback = 0) => finite(value) ? Math.min(MAX, Math.max(0, Math.floor(value))) : fallback;
  const validId = value => typeof value === 'string' && value.length > 0 && value !== 'prototype' && !Object.hasOwn(Object.prototype, value);
  const index = value => Number.isSafeInteger(value) && value >= 0;
  const clone = value => JSON.parse(JSON.stringify(value));
  const stamp = value => typeof value === 'string' || finite(value) ? value : null;
  const earlier = (a, b) => a === null ? b : b === null ? a : a <= b ? a : b;
  const later = (a, b) => a === null ? b : b === null ? a : a >= b ? a : b;

  function create(options = {}) {
    const signature = typeof options.signature === 'string' ? options.signature : '';
    const data = options.data;
    const catalog = obj(data) && Array.isArray(data.choices) && Array.isArray(data.lines) ? new Map() : null;
    const endIds = catalog ? new Set(data.lines.filter(x => x.type === 'end').map(x => String(x.id))) : null;
    const characterIds = catalog && Array.isArray(data.characters) ? new Set(data.characters.map(x => String(x.id))) : null;
    if (catalog) for (const option of data.choices) {
      const id = String(option.line_id);
      if (!catalog.has(id)) catalog.set(id, []);
      catalog.get(id).push({next: String(option.next ?? ''), label: String(option.label ?? '')});
    }
    let storage = options.storage;
    if (storage === undefined && host) { try { storage = host.localStorage; } catch (_) { storage = null; } }
    const now = typeof options.now === 'function' ? options.now : Date.now;
    const blank = () => ({ version: 1, signature, choices: {}, last: {}, endings: {}, lap: 1, carry: null, clears: 0 });
    function normalize(source) {
      const result = { ...source, version: 1, signature, choices: {}, last: {}, endings: {},
        lap: Math.max(1, count(source.lap, 1)), carry: null, clears: count(source.clears) };
      if (obj(source.choices)) for (const [id, values] of Object.entries(source.choices)) {
        if (!validId(id) || !obj(values)) continue;
        const entries = { ...values };
        for (const [i, value] of Object.entries(values)) if (/^(0|[1-9]\d*)$/.test(i)) {
          if (index(Number(i))) entries[i] = count(value);
          else delete entries[i];
        }
        result.choices[id] = entries;
      }
      if (obj(source.last)) for (const [id, value] of Object.entries(source.last)) if (validId(id) && index(value)) result.last[id] = value;
      if (obj(source.endings)) for (const [id, value] of Object.entries(source.endings)) {
        if (validId(id) && obj(value)) result.endings[id] = { ...value, count: count(value.count), first: stamp(value.first), last: stamp(value.last) };
      }
      if (obj(source.carry)) {
        result.carry = {};
        for (const [id, value] of Object.entries(source.carry)) if (validId(id) && finite(value)) result.carry[id] = value;
      }
      return result;
    }
    // 旧版に識別情報がなければ並べ替えの前後を区別できない。
    // 同じ署名なら現在の順序を記録し、異なる署名では照合できる記録だけ移す。
    function reconcile(source, changed) {
      const result = normalize(source), refs = obj(source.choiceRefs) ? source.choiceRefs : {};
      result.choiceRefs = {};
      if (!catalog) return result;
      result.choices = {}; result.last = {};
      for (const [id, options] of catalog) {
        const old = obj(source.choices?.[id]) ? source.choices[id] : {};
        const oldRefs = obj(refs[id]) ? refs[id] : {};
        const mapped = {}, newRefs = {}, last = source.last?.[id];
        for (const [key, value] of Object.entries(old)) {
          if (!/^(0|[1-9]\d*)$/.test(key) || !index(Number(key))) continue;
          const ref = oldRefs[key];
          let target = -1;
          if (obj(ref) && typeof ref.next === 'string' && typeof ref.label === 'string') {
            const matches = options.map((x, i) => x.next === ref.next && x.label === ref.label ? i : -1).filter(i => i >= 0);
            if (matches.length === 1) target = matches[0];
            else if (matches.length === 0 && ref.next) {
              const sameNext = options.map((x, i) => x.next === ref.next ? i : -1).filter(i => i >= 0);
              if (sameNext.length === 1) target = sameNext[0];
            }
          } else if (!changed && Number(key) < options.length) target = Number(key);
          if (target < 0 || Object.hasOwn(mapped, target)) continue;
          mapped[target] = count(value); newRefs[target] = options[target];
          if (last === Number(key)) result.last[id] = target;
        }
        if (Object.keys(mapped).length) { result.choices[id] = mapped; result.choiceRefs[id] = newRefs; }
      }
      for (const id of Object.keys(result.endings)) if (!endIds.has(id)) delete result.endings[id];
      if (result.carry && characterIds) for (const id of Object.keys(result.carry)) if (!characterIds.has(id)) delete result.carry[id];
      return result;
    }
    function merge(local, remote, preferLocalCarry = false) {
      const result = { ...local, ...remote, choices: {}, choiceRefs: {}, last: { ...local.last, ...remote.last }, endings: {},
        lap: Math.max(local.lap, remote.lap), clears: Math.max(local.clears, remote.clears) };
      for (const id of new Set([...Object.keys(local.choices), ...Object.keys(remote.choices)])) {
        const a = local.choices[id] || {}, b = remote.choices[id] || {}, values = { ...a, ...b };
        for (const i of new Set([...Object.keys(a), ...Object.keys(b)])) if (/^(0|[1-9]\d*)$/.test(i) && index(Number(i))) values[i] = Math.max(a[i] || 0, b[i] || 0);
        result.choices[id] = values;
        result.choiceRefs[id] = { ...(local.choiceRefs?.[id] || {}), ...(remote.choiceRefs?.[id] || {}) };
      }
      for (const id of new Set([...Object.keys(local.endings), ...Object.keys(remote.endings)])) {
        const a = local.endings[id], b = remote.endings[id];
        result.endings[id] = !a ? { ...b } : !b ? { ...a } : { ...a, ...b, count: Math.max(a.count, b.count), first: earlier(a.first, b.first), last: later(a.last, b.last) };
      }
      result.carry = local.lap > remote.lap || (local.lap === remote.lap && preferLocalCarry) ? local.carry : remote.carry;
      return result;
    }
    let state = blank(), dirty = false;
    const guard = () => !host || !host.PgBackup || typeof host.PgBackup.guard !== 'function' || host.PgBackup.guard();
    function read() {
      if (!guard()) return null;
      try {
        if (!storage || typeof storage.getItem !== 'function') return null;
        const raw = storage.getItem(KEY);
        if (raw === null || raw === undefined) return null;
        let parsed;
        try { parsed = JSON.parse(raw); } catch (_) { return null; }
        if (!obj(parsed)) return null;
        if (parsed.version !== 1 || typeof parsed.signature !== 'string') return null;
        if (parsed.signature !== signature) {
          // 移行前の原本を必ず保持。既存の退避を上書きしない。
          let backup = KEY + '.backup.' + parsed.signature.slice(0, 8), n = 0;
          while (storage.getItem(backup) !== null && storage.getItem(backup) !== raw) backup = KEY + '.backup.' + parsed.signature.slice(0, 8) + '.' + (++n);
          if (storage.getItem(backup) === null) storage.setItem(backup, raw);
          if (storage.getItem(backup) !== raw || storage.getItem(KEY) !== raw) return null;
          const migrated = catalog ? reconcile(parsed, true) : blank();
          storage.setItem(KEY, JSON.stringify(migrated));
          return migrated;
        }
        return catalog ? reconcile(parsed, false) : normalize(parsed);
      } catch (_) { return null; }
    }
    function sync() {
      const remote = read();
      if (remote) state = merge(state, remote, dirty);
      return clone(state);
    }
    function save() {
      if (!guard()) return false;
      try {
        if (!storage || typeof storage.setItem !== 'function') { dirty = true; return false; }
        const current = storage.getItem(KEY);
        if (current !== null) {
          let parsed; try { parsed = JSON.parse(current); } catch (_) { parsed = null; }
          if (obj(parsed) && typeof parsed.signature === 'string' && parsed.signature !== signature) { dirty = true; return false; }
        }
        storage.setItem(KEY, JSON.stringify(state));
        dirty = false;
        return true;
      } catch (_) { dirty = true; return false; }
    }
    sync();
    // 旧版で識別子未保存の選択肢に、現在の選択肢情報を付ける。
    if (catalog && Object.keys(state.choices).length) save();
    if (host && typeof host.addEventListener === 'function') host.addEventListener('storage', event => {
      if (event && (event.key === KEY || event.key === null)) sync();
    });
    return {
      sync,
      recordChoice(lineId, optionIndex) {
        if (!validId(lineId) || !index(optionIndex)) return;
        sync();
        if (!state.choices[lineId]) state.choices[lineId] = {};
        state.choices[lineId][optionIndex] = Math.min(MAX, count(state.choices[lineId][optionIndex]) + 1);
        if (catalog && catalog.get(lineId)?.[optionIndex]) {
          if (!obj(state.choiceRefs)) state.choiceRefs = {};
          if (!obj(state.choiceRefs[lineId])) state.choiceRefs[lineId] = {};
          state.choiceRefs[lineId][optionIndex] = catalog.get(lineId)[optionIndex];
        }
        state.last[lineId] = optionIndex;
        save();
      },
      timesChosen(lineId, optionIndex) { return validId(lineId) && index(optionIndex) && state.choices[lineId] ? count(state.choices[lineId][optionIndex]) : 0; },
      lastChosen(lineId) { return validId(lineId) && Object.hasOwn(state.last, lineId) ? state.last[lineId] : null; },
      recordEnding(endLineId, affection) {
        if (!validId(endLineId)) return;
        sync();
        let time; try { const value = now(); time = value instanceof Date ? value.toISOString() : stamp(value); } catch (_) { time = null; }
        const old = state.endings[endLineId];
        state.endings[endLineId] = old ? { ...old, count: Math.min(MAX, old.count + 1), first: old.first === null ? time : old.first, last: time } : { count: 1, first: time, last: time };
        state.clears = Math.min(MAX, state.clears + 1);
        save();
      },
      endingsSeen() {
        const endings = clone(state.endings);
        try {
          const ids = typeof options.legacyEndings === 'function' ? options.legacyEndings() : [];
          if (Array.isArray(ids)) for (const id of ids) if (validId(id) && !Object.hasOwn(endings, id)) endings[id] = { count: 1, first: null, last: null };
        } catch (_) { /* 既存実績の読み取り失敗は独立して扱う */ }
        return endings;
      },
      lap() { return state.lap; },
      prepareNextLap(affection, opts = {}) {
        sync();
        if (!obj(opts)) opts = {};
        const mode = ['keep', 'half', 'none'].includes(opts.mode) ? opts.mode : 'keep';
        let min = finite(opts.min) ? opts.min : 0, max = finite(opts.max) ? opts.max : 6;
        if (min > max) [min, max] = [max, min];
        const bonus = finite(opts.bonus) ? opts.bonus : 0;
        let carry = null;
        if (mode !== 'none') {
          carry = {};
          if (obj(affection)) for (const [id, value] of Object.entries(affection)) {
            if (validId(id) && finite(value)) {
              const base = mode === 'half' ? Math.floor(value / 2) : value;
              carry[id] = Math.min(max, Math.max(min, base + bonus));
            }
          }
        }
        state.lap = Math.min(MAX, state.lap + 1);
        state.carry = carry;
        save();
        return carry === null ? null : clone(carry);
      },
      takeCarry() {
        sync();
        const carry = state.carry === null ? null : clone(state.carry);
        if (carry !== null) { state.carry = null; save(); }
        return carry;
      },
      // 呼び出し側で利用者に確認すること。
      reset() { state = blank(); save(); },
      exportJSON() { sync(); return JSON.stringify(state, null, 2); },
      importJSON(text, mode = 'merge') {
        if (obj(mode)) mode = mode.mode || 'merge';
        if (mode !== 'merge' && mode !== 'replace') return { ok: false, error: '読込方法が不正です。' };
        let parsed;
        try { parsed = JSON.parse(text); } catch (_) { return { ok: false, error: 'JSONの形式が不正です。' }; }
        if (!obj(parsed) || parsed.version !== 1 || typeof parsed.signature !== 'string') return { ok: false, error: '記録の形式またはバージョンが不正です。' };
        if (parsed.signature !== signature) return { ok: false, error: '署名が一致しません。' };
        sync();
        const incoming = normalize(parsed);
        state = mode === 'replace' ? incoming : merge(state, incoming, true);
        const saved = save();
        return saved ? { ok: true, error: null } : { ok: false, error: 'ブラウザーに保存できません。記録はこのページ内にあります。' };
      }
    };
  }
  return Object.freeze({ create });
});
