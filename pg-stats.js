(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgStats = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const KEY = 'sharehouse-stats-v1';
  function translate(text, key, fallback, vars = {}) {
    try { if (typeof text === 'function') return String(text(key, fallback, vars)); } catch (_) {}
    return fallback.replace(/\{\{([\w.-]+)\}\}/g, (m, k) => Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m);
  }
  const nonnegative = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
  function create(options = {}) {
    const signature = typeof options.signature === 'string' ? options.signature : '';
    let storage = options.storage;
    if (storage === undefined && root) { try { storage = root.localStorage; } catch (_) {} }
    const now = typeof options.now === 'function' ? options.now : Date.now;
    let state = {version:1, signature, playSeconds:0, firstPlayed:null, lastPlayed:null}, lastWrite = -Infinity, dirty = false, pendingSeconds = 0;
    function read() {
      try { const data = JSON.parse(storage.getItem(KEY)); if (data && data.version === 1 && typeof data.signature === 'string') return {
        version:1, signature, playSeconds:nonnegative(data.playSeconds),
        firstPlayed: validDate(data.firstPlayed) ? data.firstPlayed : null,
        lastPlayed: validDate(data.lastPlayed) ? data.lastPlayed : null
      }; } catch (_) {} return null;
    }
    function validDate(v) { return (typeof v === 'string' && !Number.isNaN(Date.parse(v))) || (typeof v === 'number' && Number.isFinite(v)); }
    function earlier(a,b) { return !a ? b : !b ? a : new Date(a).getTime() <= new Date(b).getTime() ? a : b; }
    function later(a,b) { return !a ? b : !b ? a : new Date(a).getTime() >= new Date(b).getTime() ? a : b; }
    state = read() || state;
    function time() { try { const v = now(); const n = v instanceof Date ? v.getTime() : typeof v === 'string' ? Date.parse(v) : v; return Number.isFinite(n) && Math.abs(n) <= 8640000000000000 ? n : Date.now(); } catch (_) { return Date.now(); } }
    function save(force) {
      const n = time(); if (!dirty || (!force && n >= lastWrite && n - lastWrite < 30000)) return;
      try { if (storage && typeof storage.setItem === 'function') {
        const latest = read() || {playSeconds:Math.max(0,state.playSeconds-pendingSeconds),firstPlayed:null,lastPlayed:null};
        const merged = {version:1,signature,playSeconds:latest.playSeconds+pendingSeconds,firstPlayed:earlier(latest.firstPlayed,state.firstPlayed),lastPlayed:later(latest.lastPlayed,state.lastPlayed)};
        storage.setItem(KEY, JSON.stringify(merged)); state=merged; pendingSeconds=0; lastWrite=n; dirty=false;
      } } catch (_) {}
    }
    function touch() { const n = time(); const stamp = new Date(n).toISOString(); state.firstPlayed = earlier(state.firstPlayed,stamp); state.lastPlayed = later(state.lastPlayed,stamp); dirty = true; save(false); }
    return {
      tick(seconds) { if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return; state.playSeconds += seconds; pendingSeconds += seconds; touch(); },
      recordLine(lineId) { if (lineId !== null && lineId !== undefined && String(lineId)) touch(); },
      flush() { save(true); },
      summary(model, meta, readIds) {
        const latest = read(); if (latest) { state.playSeconds = latest.playSeconds + pendingSeconds; state.firstPlayed = earlier(latest.firstPlayed,state.firstPlayed); state.lastPlayed = later(latest.lastPlayed,state.lastPlayed); }
        model = model || {}; const ids = new Set(Array.isArray(readIds) ? readIds.map(String) : readIds && typeof readIds.forEach === 'function' ? Array.from(readIds, String) : []);
        const lines = model._lines && typeof model._lines.keys === 'function' ? Array.from(model._lines.keys(), String) : Array.isArray(model.lines) ? model.lines.filter(x => x && x.id != null).map(x => String(x.id)) : [];
        const unique = new Set(lines), linesRead = Array.from(ids).filter(id => unique.has(id)).length;
        let seen = {}, laps = 1, choicesMade = 0;
        try { if (meta && typeof meta.endingsSeen === 'function') seen = meta.endingsSeen() || {}; } catch (_) {}
        try { if (meta && typeof meta.lap === 'function') laps = Math.max(1, nonnegative(meta.lap())); } catch (_) {}
        // PgMeta の公開 exportJSON は全選択を含む（人物選択も含める）。
        try { const raw = meta && typeof meta.exportJSON === 'function' ? JSON.parse(meta.exportJSON()) : null; if (raw && raw.choices && typeof raw.choices === 'object') for (const values of Object.values(raw.choices)) if (values && typeof values === 'object') for (const v of Object.values(values)) choicesMade += nonnegative(v); } catch (_) {}
        const endings = Array.isArray(model.endings) ? model.endings : [];
        return {playSeconds:state.playSeconds, linesRead, linesTotal:unique.size, readPercent:unique.size ? Math.min(linesRead < unique.size ? 99 : 100, Math.round(linesRead * 100 / unique.size)) : 0, endingsSeen:endings.filter(e => e && seen[e.id]).length, endingsTotal:endings.length, laps, choicesMade, firstPlayed:state.firstPlayed, lastPlayed:state.lastPlayed};
      }
    };
  }
  function mount({container, summary = {}, text} = {}) {
    if (!container || !container.ownerDocument) return;
    const doc = container.ownerDocument, t = (k,f,v) => translate(text,k,f,v), s = summary;
    const date = value => { if (value == null) return t('stats.unknown','未記録'); const d = new Date(value); return Number.isNaN(d.getTime()) ? t('stats.unknown','未記録') : d.toLocaleDateString('ja-JP'); };
    const mins = Math.floor(nonnegative(s.playSeconds) / 60), pct = Math.max(0,Math.min(100,nonnegative(s.readPercent)));
    const rows = [[t('stats.play_time','プレイ時間'),t('stats.duration','{{hours}} 時間 {{minutes}} 分',{hours:Math.floor(mins/60),minutes:mins%60})],[t('stats.read','既読率'),t('stats.read_value','{{read}} / {{total}} 行（{{percent}}%）',{read:s.linesRead||0,total:s.linesTotal||0,percent:pct})],[t('stats.endings','結末'),t('stats.ratio','{{seen}} / {{total}}',{seen:s.endingsSeen||0,total:s.endingsTotal||0})],[t('stats.laps','周回'),String(s.laps||1)],[t('stats.choices','選択した回数'),String(s.choicesMade||0)],[t('stats.first','はじめて遊んだ日'),date(s.firstPlayed)],[t('stats.last','最後に遊んだ日'),date(s.lastPlayed)]];
    const table = doc.createElement('table'); table.className = 'pg-stats';
    rows.forEach(([label,value],i) => { const tr=doc.createElement('tr'), th=doc.createElement('th'), td=doc.createElement('td'); th.scope='row'; th.textContent=label; td.textContent=value; if (i===1) { const bar=doc.createElement('progress'); bar.max=100; bar.value=pct; bar.setAttribute('aria-label',label); td.appendChild(bar); } tr.append(th,td); table.appendChild(tr); });
    const note=doc.createElement('p'); note.textContent=t('stats.unsaved_interval','強制終了時は、最後の保存から最大 30 秒分の記録が失われることがあります。');
    container.replaceChildren(table,note);
  }
  return {create,mount};
});
