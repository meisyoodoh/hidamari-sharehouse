(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgQuick = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const KEY = 'sharehouse-quick-v1';
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  const valid = s => object(s) && typeof s.lineId === 'string' && !!s.lineId && s.lineId.length <= 200 &&
    object(s.affection) && Object.values(s.affection).every(v => typeof v === 'number' && Number.isFinite(v)) &&
    typeof s.background === 'string' && s.background.length <= 200 && Array.isArray(s.history) && s.history.length <= 1000 &&
    JSON.stringify(s.history).length <= 250000 && s.history.every(h => object(h) && ['line','choice'].includes(h.type) && typeof h.id === 'string' && h.id.length <= 200 && typeof h.text === 'string' && h.text.length <= 10000 && typeof h.speaker === 'string' && h.speaker.length <= 200);
  function create({storage, signature, snapshot, apply, now, getLap} = {}) {
    const fail = error => ({ok:false,error});
    const store = () => storage || (root && root.localStorage);
    function read() {
      let raw; try { raw = store().getItem(KEY); } catch (_) { return fail('quick.error_storage'); }
      if (raw === null) return fail('quick.error_empty');
      try {
        if (typeof raw !== 'string' || raw.length > 1000000) return fail('quick.error_corrupt');
        const x = JSON.parse(raw);
        if (!object(x) || x.version !== 1 || typeof x.signature !== 'string' || !x.signature || typeof x.when !== 'string' || !Number.isFinite(Date.parse(x.when)) || typeof x.label !== 'string' || x.label.length > 1000 || !valid(x.snapshot)) return fail('quick.error_corrupt');
        if (x.signature !== signature) return fail('quick.error_signature');
        return {ok:true, value:x};
      } catch (_) { return fail('quick.error_corrupt'); }
    }
    function save() {
      try {
        const s = snapshot();
        if (!valid(s) || typeof signature !== 'string' || !signature) return fail('quick.error_snapshot');
        const time = typeof now === 'function' ? now() : new Date();
        const when = new Date(time).toISOString();
        // Optional label is supplied by the caller as a property on snapshot().
        const label = typeof s.label === 'string' ? s.label : s.lineId;
        if (label.length > 1000) return fail('quick.error_snapshot');
        const {label: ignored, ...data} = s;
        const lap = typeof getLap === 'function' ? getLap() : null;
        const raw = JSON.stringify({version:1,signature,when,label,snapshot:data,...(Number.isSafeInteger(lap) && lap > 0 ? {lap} : {})});
        if (raw.length > 1000000) return fail('quick.error_snapshot');
        store().setItem(KEY, raw); return {ok:true,error:''};
      } catch (_) { return fail('quick.error_storage'); }
    }
    function load() {
      const result = read(); if (!result.ok) return result;
      try { if (typeof apply !== 'function') throw new Error(); apply(result.value.snapshot); return {ok:true,error:''}; }
      catch (_) { return fail('quick.error_corrupt'); }
    }
    function info() { const r = read(); return r.ok ? {exists:true,when:r.value.when,label:r.value.label,...(Number.isSafeInteger(r.value.lap) && r.value.lap > 0 ? {lap:r.value.lap} : {})} : null; }
    function clear() { try { store().removeItem(KEY); return {ok:true,error:''}; } catch (_) { return fail('quick.error_storage'); } }
    return {save,load,info,clear};
  }
  return {create};
});
