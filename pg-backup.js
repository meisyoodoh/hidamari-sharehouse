(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgBackup = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  const LIMIT = 5 * 1024 * 1024;
  const fixed = new Set(['sharehouse-notes-v1', 'sharehouse-achieve-v1', 'sharehouse-love-save-v1', 'sharehouse-meta-v1', 'sharehouse-read-v1', 'sharehouse-guide-preferences-v1', 'sharehouse-view-preferences-v1', 'sharehouse-quick-v1', 'sharehouse-stats-v1', 'sharehouse-backup-last-v1']);
  fixed.add('sharehouse-side-v1');
  const isKey = k => typeof k === 'string' && (fixed.has(k) || /^sharehouse-love-save-v1-[0-9a-f]{64}(?:-auto)?(?:-recovery-[0-9]+-[0-9]+)?$/.test(k) || /^sharehouse-love-endings-v1:[0-9a-f]{64}(?::recovery:[0-9]+-[a-z0-9]*)?$/.test(k) || /^sharehouse-love-memories-v1:[0-9a-fA-F]{64}$/.test(k) || /^sharehouse-love-memories-recovery-v1:[0-9a-fA-F]{64}:[0-9]+-[a-z0-9]+$/.test(k) || k.startsWith('sharehouse-meta-v1.backup.'));
  // この画面の世代を起動時に固定し、別画面の復元後は古いメモリを書かない。
  const EPOCH = 'sharehouse-restore-epoch';
  let sessionStorage = null, epoch, readable = false, blocked = false, restoring = false, onInvalid = null;
  try { if (root) { sessionStorage = root.localStorage; epoch = sessionStorage.getItem(EPOCH); readable = true; } } catch (_) {}
  function invalidate() {
    if (blocked) return;
    blocked = true;
    try { if (onInvalid) onInvalid(); } catch (_) {}
    try { if (root && typeof root.alert === 'function') root.alert(root.PgSystem && typeof root.PgSystem.text === 'function' ? root.PgSystem.text('backup.other_restored', 'ほかの画面で記録が読み込まれました。この画面を再読み込みします') : 'ほかの画面で記録が読み込まれました。この画面を再読み込みします'); } catch (_) {}
    try { if (root && root.location) root.location.reload(); } catch (_) {}
  }
  function guard() {
    if (blocked) return false;
    if (!readable || !sessionStorage) return true;
    try { if (sessionStorage.getItem(EPOCH) !== epoch) { invalidate(); return false; } } catch (_) { return true; }
    return true;
  }
  function setOnInvalid(fn) { onInvalid = typeof fn === 'function' ? fn : null; }
  if (root && typeof root.addEventListener === 'function') root.addEventListener('storage', event => { if (event && (event.key === EPOCH || event.key === null)) guard(); });
  // 担当外の見やすさ・結末部品を含む全保存の直前にも検査する。
  // 当該タブの localStorage とゲームの既知キーだけを対象にする。
  if (root && root.PgCast && root.PgCast.setWriteGuard) {
    root.PgCast.setWriteGuard(k => !isKey(String(k)) || restoring || guard());
  }
  if (sessionStorage && root && root.Storage && root.Storage.prototype) {
    try {
      const proto = root.Storage.prototype, set = proto.setItem, remove = proto.removeItem;
      proto.setItem = function(k, v) { if (this === sessionStorage && isKey(String(k)) && !restoring && !guard()) throw new Error('復元後の再読み込み待ちです。'); return set.call(this,k,v); };
      proto.removeItem = function(k) { if (this === sessionStorage && isKey(String(k)) && !restoring && !guard()) throw new Error('復元後の再読み込み待ちです。'); return remove.call(this,k); };
    } catch (_) { /* 実装が変更を許さない環境では各部品の明示的な検査を使う。 */ }
  }
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const bytes = s => typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s).length : unescape(encodeURIComponent(s)).length;
  function currentSignature() { try { return root.ShareSave.create(root.GAME_DATA).signature; } catch (_) { return null; } }
  function getStorage(s) { if (s !== undefined) return s; if (!root) throw new Error('保存領域を利用できません。'); return root.localStorage; }
  function keys(storage) { const found = []; for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (isKey(k)) found.push(k); } return found.sort(); }
  function parse(raw) { try { return JSON.parse(raw); } catch (_) { return null; } }
  function summarize(items, signature) {
    const save = parse(items['sharehouse-love-save-v1-' + signature]);
    const end = parse(items['sharehouse-love-endings-v1:' + signature]);
    const mem = parse(items['sharehouse-love-memories-v1:' + signature]);
    const meta = parse(items['sharehouse-meta-v1']);
    const read = parse(items['sharehouse-read-v1']);
    return {saves: (obj(save) && obj(save.slots) ? Object.keys(save.slots).length : 0) + (Object.hasOwn(items, 'sharehouse-love-save-v1-' + signature + '-auto') ? 1 : 0), endings: obj(end) && Array.isArray(end.ids) ? end.ids.length : 0, memories: obj(mem) && Array.isArray(mem.ids) ? mem.ids.length : 0, lap: obj(meta) && Number.isFinite(meta.lap) ? meta.lap : 0, read: obj(read) && Array.isArray(read.lines) ? read.lines.length : 0};
  }
  function collect({storage, signature, now} = {}) {
    const s = getStorage(storage), sig = signature === undefined ? currentSignature() : signature;
    if (typeof sig !== 'string' || !sig) throw new Error('物語の署名を確認できません。');
    const date = new Date(typeof now === 'function' ? now() : now === undefined ? Date.now() : now);
    if (!Number.isFinite(date.getTime())) throw new Error('日時を確認できません。');
    const items = {}; for (const k of keys(s)) { const raw = s.getItem(k); if (raw !== null) items[k] = raw; }
    return {format:'sharehouse-backup', version:1, created:date.toISOString(), signature:sig, title:'ひだまりシェアハウス', items, summary:summarize(items,sig)};
  }
  function toFile(backup) {
    const d = new Date(backup.created); if (!Number.isFinite(d.getTime())) throw new Error('日時が不正です。');
    const pad = x => String(x).padStart(2,'0');
    const text = JSON.stringify(backup,null,2);
    if (bytes(text) > LIMIT) throw new Error('ファイルが大きすぎます（最大5MB）。');
    return {name:`ひだまりシェアハウス_記録_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`, text};
  }
  function validate(x, signature, allowMismatch) {
    if (!obj(x) || x.format !== 'sharehouse-backup' || x.version !== 1 || typeof x.created !== 'string' || !Number.isFinite(Date.parse(x.created)) || typeof x.signature !== 'string' || !x.signature || typeof x.title !== 'string' || !obj(x.items)) return 'バックアップの形式または版が不正です。';
    if (Object.entries(x.items).some(([k,v]) => !isKey(k) || typeof v !== 'string')) return '未知のキーまたは不正な値が含まれています。';
    if (typeof signature !== 'string' || !signature) return '現在の物語の署名を確認できません。';
    if (x.signature !== signature && !allowMismatch) return '別の物語のバックアップです。';
    return '';
  }
  function inspect(text, {signature} = {}) {
    const result = {ok:false,error:'',summary:null,sameStory:false,keys:[],warnings:[]};
    if (typeof text !== 'string') { result.error = 'ファイルの形式が不正です。'; return result; }
    try { if (bytes(text) > LIMIT) { result.error = 'ファイルが大きすぎます（最大5MB）。'; return result; } } catch (_) { result.error = 'ファイルの文字が不正です。'; return result; }
    let data; try { data = JSON.parse(text); } catch (_) { result.error = 'JSONを読み取れません。'; return result; }
    const sig = signature === undefined ? currentSignature() : signature;
    if (obj(data) && obj(data.items)) { result.keys = Object.keys(data.items).sort(); result.summary = summarize(data.items, data.signature); }
    result.sameStory = !!(obj(data) && typeof sig === 'string' && sig && data.signature === sig);
    result.error = validate(data,sig,false);
    if (result.error) result.warnings.push(result.error);
    result.ok = !result.error; return result;
  }
  function applySnapshot(s, before) {
    const errors = [];
    let current; try { current = keys(s); } catch (_) { return false; }
    for (const k of current) try { if (!Object.hasOwn(before,k) || s.getItem(k) !== before[k]) s.removeItem(k); } catch (_) { errors.push(k); }
    for (const [k,v] of Object.entries(before)) try { if (s.getItem(k) !== v) s.setItem(k,v); } catch (_) { errors.push(k); }
    return errors.length === 0;
  }
  function restore(backup, {storage, mode, signature, force = false} = {}) {
    let s, before = {}, written = [], skipped = [];
    try {
      s = getStorage(storage);
      if (s === sessionStorage && !guard()) return {ok:false,written,skipped,error:'保存領域を読み取れません。',undo:null};
      const sig = signature === undefined ? currentSignature() : signature;
      const error = validate(backup,sig,force === true);
      if (error) return {ok:false,written,skipped,error,undo:null};
      if (mode !== 'replace' && mode !== 'merge-missing') return {ok:false,written,skipped,error:'読み込み方法が不正です。',undo:null};
      if (bytes(JSON.stringify(backup)) > LIMIT) return {ok:false,written,skipped,error:'ファイルが大きすぎます（最大5MB）。',undo:null};
      for (const k of keys(s)) { const v = s.getItem(k); if (v !== null) before[k] = v; }
      const undo = {items:before};
      try {
        restoring = true;
        if (mode === 'replace') for (const k of Object.keys(before)) if (!Object.hasOwn(backup.items,k)) { s.removeItem(k); written.push(k); }
        for (const [k,v] of Object.entries(backup.items)) {
          if (mode === 'merge-missing' && Object.hasOwn(before,k)) { skipped.push(k); continue; }
          s.setItem(k,v); written.push(k);
        }
        s.setItem(EPOCH, Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2));
      } catch (_) {
        const recovered = applySnapshot(s,before);
        restoring = false;
        return {ok:false,written:[],skipped:[],error: recovered ? '書き込みに失敗したため、元の状態に戻しました。' : '書き込みに失敗し、元の状態への復旧も失敗しました。事前のバックアップを確認してください。',undo};
      }
      restoring = false;
      if (s === sessionStorage) blocked = true;
      return {ok:true,written,skipped,error:'',undo};
    } catch (_) { return {ok:false,written:[],skipped:[],error:'保存領域を読み取れません。',undo:null}; }
  }
  function undo(snapshot, storage) {
    if (!obj(snapshot) || !obj(snapshot.items) || Object.entries(snapshot.items).some(([k,v]) => !isKey(k) || typeof v !== 'string')) return {ok:false,error:'元の記録が不正です。'};
    try { const s = getStorage(storage), current = {}; for (const k of keys(s)) { const v = s.getItem(k); if (v !== null) current[k] = v; }
      if (applySnapshot(s,snapshot.items)) return {ok:true,error:''};
      const recovered = applySnapshot(s,current); return {ok:false,error:recovered ? '元に戻せませんでした。変更前の状態を保持しました。' : '元に戻せず、変更前の状態も復旧できませんでした。'};
    } catch (_) { return {ok:false,error:'保存領域を読み取れません。'}; }
  }
  const LAST = 'sharehouse-backup-last-v1', DAY = 86400000;
  function milliseconds(value) { if (value == null || value === '') return NaN; const n = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value); return Number.isFinite(n) ? n : NaN; }
  function reminderData(storage, now) {
    const record = parse(storage.getItem(LAST)) || {}, candidates = [];
    let played = false;
    const addTime = value => { const n = milliseconds(value); if (Number.isFinite(n) && n <= now) candidates.push(n); };
    const stats = parse(storage.getItem('sharehouse-stats-v1')); if (obj(stats)) addTime(stats.firstPlayed);
    for (const k of keys(storage)) {
      if (k === 'sharehouse-meta-v1') { const raw = storage.getItem(k); if (raw !== null) { played = true; const meta = parse(raw); if (obj(meta) && obj(meta.endings)) for (const e of Object.values(meta.endings)) if (obj(e)) addTime(e.first); } }
      if (k === 'sharehouse-love-save-v1' || /^sharehouse-love-save-v1-[0-9a-f]{64}(?:-auto)?$/.test(k)) {
        const raw = storage.getItem(k); if (raw === null) continue;
        const save = parse(raw); if (!obj(save)) continue;
        if (save.snapshot) { played = true; addTime(save.savedAt); }
        if (obj(save.slots)) for (const entry of Object.values(save.slots)) if (obj(entry)) { played = true; addTime(entry.savedAt); }
      }
    }
    addTime(record.firstSeen);
    return {record,played,first:candidates.length ? Math.min(...candidates) : NaN};
  }
  function shouldRemind({storage, now, days = 14} = {}) {
    try {
      const s = getStorage(storage), time = milliseconds(typeof now === 'function' ? now() : now === undefined ? Date.now() : now);
      if (!Number.isFinite(time) || !Number.isInteger(days) || days < 1 || days > 365) return false;
      const data = reminderData(s,time), last = milliseconds(data.record.lastExport), snooze = milliseconds(data.record.snoozeUntil);
      if (!data.played || (Number.isFinite(snooze) && time < snooze)) return false;
      return Number.isFinite(last) ? time - last > days * DAY : Number.isFinite(data.first) && time - data.first >= days * DAY;
    } catch (_) { return false; }
  }
  function saveReminder(storage, patch) { const old = parse(storage.getItem(LAST)); storage.setItem(LAST,JSON.stringify({...obj(old) ? old : {},...patch})); }
  function mount({container, text, onDone} = {}) {
    if (!container || !container.ownerDocument) return;
    const doc = container.ownerDocument;
    const t = (key, fallback, vars = {}) => { try { if (typeof text === 'function') return String(text(key,fallback,vars)); } catch (_) {} return fallback.replace(/\{\{([\w.]+)\}\}/g, (m,k) => Object.hasOwn(vars,k) ? String(vars[k]) : m); };
    const displayError = error => {
      const map = {
        'バックアップの形式または版が不正です。': ['backup.error_format','バックアップの形式または版が不正です。'],
        '未知のキーまたは不正な値が含まれています。': ['backup.error_keys','未知のキーまたは不正な値が含まれています。'],
        '現在の物語の署名を確認できません。': ['backup.error_signature','現在の物語の署名を確認できません。'],
        '別の物語のバックアップです。': ['backup.error_story','別の物語のバックアップです。'],
        'ファイルが大きすぎます（最大5MB）。': ['backup.too_large','ファイルが大きすぎます（最大5MB）。'],
        'ファイルの形式が不正です。': ['backup.error_file','ファイルの形式が不正です。'],
        'ファイルの文字が不正です。': ['backup.error_encoding','ファイルの文字が不正です。'],
        'JSONを読み取れません。': ['backup.error_json','JSONを読み取れません。'],
        '読み込み方法が不正です。': ['backup.error_mode','読み込み方法が不正です。'],
        '書き込みに失敗したため、元の状態に戻しました。': ['backup.error_rolled_back','書き込みに失敗したため、元の状態に戻しました。'],
        '書き込みに失敗し、元の状態への復旧も失敗しました。事前のバックアップを確認してください。': ['backup.error_rollback','書き込みに失敗し、元の状態への復旧も失敗しました。事前のバックアップを確認してください。'],
        '保存領域を読み取れません。': ['backup.error_storage','保存領域を読み取れません。']
      }; const pair = map[error]; return pair ? t(pair[0],pair[1]) : t('backup.error_unknown','不明なエラーです。');
    };
    const add = (tag, parent, value) => { const e = doc.createElement(tag); if (value !== undefined) e.textContent = value; parent.append(e); return e; };
    const button = (parent,label,fn) => { const b = add('button',parent,label); b.type='button'; b.addEventListener('click',fn); return b; };
    let reminder = null;
    if (container.id === 'titleBackup') try {
      const storage = getStorage(), time = Date.now(), data = reminderData(storage,time);
      // 日時のない古い記録は、確認した日から数える。
      if (data.played && !Number.isFinite(data.first) && guard()) saveReminder(storage,{firstSeen:new Date(time).toISOString()});
      let days = 14; try { if (root.PgSystem && typeof root.PgSystem.get === 'function') days = root.PgSystem.get('backup_remind_days',14); } catch (_) {}
      if (shouldRemind({storage,now:time,days}) && container.parentNode) {
        reminder = doc.createElement('p'); reminder.className = 'pg-backup-reminder'; reminder.setAttribute('role','status');
        const last = milliseconds(data.record.lastExport);
        const when = Number.isFinite(last) ? t('backup.remind_days','{{days}} 日前',{days:Math.max(0,Math.floor((time-last)/DAY))}) : t('backup.remind_never','まだ一度もありません');
        add('span',reminder,t('backup.remind','記録の書き出しをおすすめします（最後の書き出し：{{when}}）',{when}));
        button(reminder,t('backup.later','あとで'),() => { try { if (!guard()) return; saveReminder(storage,{snoozeUntil:new Date(Date.now()+7*DAY).toISOString()}); reminder.remove(); } catch (_) {} });
        container.parentNode.insertBefore(reminder,container.nextSibling);
      }
    } catch (_) {}
    add('p',container,t('backup.description','セーブ、結末、思い出、周回、既読、設定を一つのファイルに保存します。画像とExcelは含みません。'));
    const status = add('p',container); status.setAttribute('role','status');
    function download() { const file = toFile(collect()); const blob = new Blob([file.text],{type:'application/json'}); const url = URL.createObjectURL(blob); try { const a = add('a',container); a.href=url; a.download=file.name; a.click(); a.remove(); try { if (guard()) saveReminder(getStorage(),{lastExport:new Date().toISOString(),snoozeUntil:null}); } catch (_) {} if (reminder) { reminder.remove(); reminder=null; } } finally { setTimeout(() => URL.revokeObjectURL(url),1000); } }
    button(container,t('backup.export','記録をまるごと書き出す'),() => { try { download(); status.textContent=t('backup.exported','書き出しを開始しました。'); } catch (_) { status.textContent=t('backup.export_failed','書き出せませんでした。保存領域やダウンロード設定を確認してください。'); } });
    const label=add('label',container,t('backup.import','記録を読み込む')); const input=add('input',label); input.type='file'; input.setAttribute('aria-label',t('backup.import_file','読み込むバックアップファイル')); input.accept='.json,application/json';
    const preview=add('div',container); let selected=null, generation=0;
    input.addEventListener('change', async () => { const gen=++generation; selected=null; preview.replaceChildren(); status.textContent=''; const file=input.files && input.files[0]; if (!file) return;
      if (file.size > LIMIT) { status.textContent=t('backup.too_large','ファイルが大きすぎます（最大5MB）。'); return; }
      try { const raw=await file.text(); if (gen !== generation) return; const check=inspect(raw); if (!check.ok) { status.textContent=t('backup.invalid','読み込めません：{{error}}',{error:displayError(check.error)}); return; } selected=JSON.parse(raw);
        const sum=check.summary; add('p',preview,t('backup.summary','セーブ {{saves}} 件（自動保存を含む）／結末 {{endings}} 件／思い出 {{memories}} 件／{{lap}} 周目／既読 {{read}} 件',sum));
        add('p',preview,t('backup.summary_note','要約は読み取れる現在の物語の記録から計算した目安です。破損した値や旧版の記録も文字列のまま保存されます。'));
        add('p',preview,t('backup.close_other_tabs','このゲームをほかのタブやウィンドウで開いている場合は、先に閉じてください'));
        add('p',preview,t('backup.key_count','保存キー：{{count}} 件',{count:check.keys.length}));
        check.warnings.forEach(w => add('p',preview,displayError(w)));
        const ask=add('label',preview); const checkbox=add('input',ask); checkbox.type='checkbox'; checkbox.setAttribute('aria-label',t('backup.before','読み込む前に現在の記録を書き出す')); checkbox.checked=true; add('span',ask,t('backup.before','読み込む前に現在の記録を書き出す'));
        const run=mode => { if (!selected) return; if (checkbox.checked) { try { download(); } catch (_) { status.textContent=t('backup.before_failed','事前の書き出しに失敗したため、読み込みを中止しました。'); return; } }
          const result=restore(selected,{mode}); if (!result.ok) { status.textContent=t('backup.restore_failed','読み込めません：{{error}}',{error:displayError(result.error)}); return; }
          preview.replaceChildren(); input.disabled=true; status.textContent=t('backup.done','読み込みました。画面を再読み込みします。');
          try { if (typeof onDone === 'function') onDone(result); } finally { root.location.reload(); }
        };
        button(preview,t('backup.replace','置き換える'),() => run('replace'));
        button(preview,t('backup.merge','足りない分だけ足す'),() => run('merge-missing'));
        button(preview,t('backup.cancel','やめる'),() => { selected=null; ++generation; input.value=''; preview.replaceChildren(); status.textContent=t('backup.cancelled','読み込みを取り消しました。'); });
      } catch (_) { if (gen === generation) status.textContent=t('backup.read_failed','ファイルを読み取れませんでした。'); }
    });
  }
  return Object.freeze({collect,toFile,inspect,restore,undo,mount,guard,setOnInvalid,shouldRemind});
});
