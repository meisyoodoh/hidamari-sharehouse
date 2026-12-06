(() => {
  'use strict';
  const LEGACY_KEY = 'sharehouse-love-save-v1';
  const MAX_SIZE = 1000000, MAX_HISTORY = 1000, MAX_HISTORY_SIZE = 250000;
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  function stable(x) {
    if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
    if (object(x)) return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}';
    if (x === null || typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) return JSON.stringify(x);
    throw new Error('ゲームデータに保存できない値があります。');
  }
  // SHA-256 over UTF-8: stable across browsers, independent of property order.
  function sha256(text) {
    const bytes = Array.from(new TextEncoder().encode(text)), bitLen = bytes.length * 8;
    bytes.push(128); while (bytes.length % 64 !== 56) bytes.push(0);
    const high = Math.floor(bitLen / 4294967296), low = bitLen >>> 0;
    for (let i = 3; i >= 0; i--) bytes.push((high >>> (i * 8)) & 255);
    for (let i = 3; i >= 0; i--) bytes.push((low >>> (i * 8)) & 255);
    const primes = []; for (let n = 2; primes.length < 64; n++) if (primes.every(p => n % p)) primes.push(n);
    const frac = n => ((n - Math.floor(n)) * 4294967296) >>> 0;
    const h = primes.slice(0, 8).map(p => frac(Math.sqrt(p))), k = primes.map(p => frac(Math.cbrt(p)));
    const rr = (x,n) => (x >>> n) | (x << (32-n));
    for (let offset = 0; offset < bytes.length; offset += 64) {
      const w = new Array(64);
      for (let i=0;i<16;i++) w[i] = ((bytes[offset+4*i]<<24)|(bytes[offset+4*i+1]<<16)|(bytes[offset+4*i+2]<<8)|bytes[offset+4*i+3]) >>> 0;
      for (let i=16;i<64;i++) { const a=w[i-15],b=w[i-2]; w[i]=((rr(a,7)^rr(a,18)^(a>>>3))+w[i-16]+(rr(b,17)^rr(b,19)^(b>>>10))+w[i-7])>>>0; }
      let [a,b,c,d,e,f,g,q]=h;
      for (let i=0;i<64;i++) {
        const t1=(q+(rr(e,6)^rr(e,11)^rr(e,25))+((e&f)^(~e&g))+k[i]+w[i])>>>0;
        const t2=((rr(a,2)^rr(a,13)^rr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;
        q=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;
      }
      [a,b,c,d,e,f,g,q].forEach((v,i)=>{h[i]=(h[i]+v)>>>0;});
    }
    return h.map(n=>n.toString(16).padStart(8,'0')).join('');
  }
  function storageError(e) { return new Error(e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED') ? '保存容量が足りません。データを整理してください。' : 'ブラウザーの保存領域を利用できません。設定や空き容量を確認してください。'); }
  function create(data) {
    if (!object(data) || !['settings','characters','images','lines','choices'].every(k=>Array.isArray(data[k]))) throw new Error('ゲームデータの形式が不正です。');
    const settings = Object.fromEntries(data.settings.map(x => [String(x.key), x.value]));
    const setting = (key, fallback) => settings[key] === undefined || settings[key] === '' ? fallback : settings[key];
    const min = Number(setting('affection_min',0)), max = Number(setting('affection_max',100));
    const initial = Number(setting('initial_affection',0)), threshold = Number(setting('ending_threshold',0));
    if (![min,max,initial,threshold].every(Number.isFinite) || min > max || initial < min || initial > max) throw new Error('好感度の設定が不正です。');
    // Only progression rules participate: editable prose, names, artwork and presentation settings do not.
    const str = x => x == null ? '' : String(x);
    const progression = {
      version: 'progression-v2',
      characters: data.characters.map(x => str(x.id)).sort(),
      startId: str(setting('start_id','')), min, max, initial, threshold,
      lines: data.lines.map(x => ({id:str(x.id),type:str(x.type),next:str(x.next),
        conditionCharacter:str(x.condition_character),conditionMin: x.condition_min == null || str(x.condition_min).trim() === '' ? null : Number(x.condition_min),elseNext:str(x.else_next)}))
        .sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      choices: data.choices.map(x => ({lineId:str(x.line_id),next:str(x.next),character:str(x.character),delta:Number(x.delta)||0}))
        .sort((a,b) => {const x=stable(a),y=stable(b);return x<y?-1:x>y?1:0;})
    };
    // 新組は分岐構造が同じでも旧組のセーブや書き出しと混同しない。
    if (typeof window !== 'undefined' && window.PgCast && window.PgCast.id === 2) progression.cast = 'cast2';
    const progressionHash = sha256(stable(progression));
    // 続編の追加版と本編への統合版は、同じ行IDで旧セーブを再開できる。
    const signature = [
      '8024676c8a437fee38ec62adc0f9d23ae0119f20f0a3dff6e92982827925ff39',
      '1e5ab2d4c74a5cc34bc5eb95846e9c8a819fa8eb08f7e3ccf7d04a490543457e',
      'b88cadbcae44abc4cd31355736f1923723d55052b822fcfb46e79873eebcf858',
      '90d3922e0ef056e3dd3ff66cf0c18ad498b15d99362d1a909641f07a3e1a0cfb',
      'ea2eb3b091c3b839d244ca6cb9d66fd27c28b841840eaca5730e9ab58baf8979',
      '362c1f436eb0527feb8175e2a21ef4db83f37e9ddc91dc615ad89d1c25ce25d8',
      'd1db7690ffe9bc3101d4a3e77089b4fac4748309e55bd7a1472069108b0798fb',
      'c4ede9868394d2905f805bacf6730072bbbcf841bb94fd949376a500db25491d',
      '945f1f2decec7563e3707c0e6e927db2e2c4b61f11afd2bc40e062189f10bd1f'
    ].includes(progressionHash)
      ? '5f33ed0a3e288d76c80652d1b305f39a14b064ddd96bfb533bfb10fd5ac4bee3'
      : progressionHash === 'db2c433618d844e0eecb8435db13e1a31d1a991e9f738f5d6cc3559150a9d038' ? 'f0db9860038c8652e92aad327a0127750b57e8a492ecbc78066b6bc338cccbf0' : progressionHash;
    const KEY = LEGACY_KEY + '-' + signature;
    const AUTO_KEY = KEY + '-auto';
    const residents = data.characters.filter(x=>String(x.id)!=='hero').map(x=>String(x.id));
    const lineMap = new Map(data.lines.map(x=>[String(x.id),x]));
    const backgrounds = new Set(data.images.filter(x=>x.kind === 'background').map(x=>String(x.id)).filter(Boolean));
    if (!residents.length || new Set(residents).size !== residents.length || lineMap.size !== data.lines.length) throw new Error('登場人物またはシナリオのIDが不正です。');
    function checkLine(id) { return typeof id === 'string' && lineMap.has(id) && ['line','choice','end'].includes(lineMap.get(id).type); }
    function validate(snapshot, allowMissingBackground=false) {
      if (!object(snapshot) || !checkLine(snapshot.lineId)) throw new Error('保存先のシナリオ行が不正です。');
      if (!object(snapshot.affection) || Object.keys(snapshot.affection).length !== residents.length || !residents.every(id=>own(snapshot.affection,id) && typeof snapshot.affection[id] === 'number' && Number.isFinite(snapshot.affection[id]) && snapshot.affection[id] >= min && snapshot.affection[id] <= max)) throw new Error('保存された好感度が不正です。');
      if (typeof snapshot.background !== 'string' || snapshot.background.length > 200 || (!allowMissingBackground && snapshot.background !== '' && !backgrounds.has(snapshot.background))) throw new Error('保存された背景画像IDが不正です。');
      if (!Array.isArray(snapshot.history) || snapshot.history.length > MAX_HISTORY) throw new Error('会話履歴は最大1000件です。');
      const history = snapshot.history.map(h => {
        if (!object(h) || !['line','choice'].includes(h.type) || typeof h.id !== 'string' || h.id.length > 200 || !checkLine(h.id) ||
          (h.type === 'choice' && (lineMap.get(h.id).type !== 'choice' || !data.choices.some(c=>String(c.line_id)===h.id))) ||
          typeof h.text !== 'string' || h.text.length > 10000 || typeof h.speaker !== 'string' || h.speaker.length > 200) throw new Error('保存された会話履歴が不正です。');
        // Preserve the text the player actually saw, including before later edits to names or dialogue.
        return {type:h.type,id:h.id,text:h.text,speaker:h.speaker};
      });
      if (JSON.stringify(history).length > MAX_HISTORY_SIZE) throw new Error('会話履歴が大きすぎます（1枠あたり最大250,000文字）。');
      return {lineId:snapshot.lineId, affection:Object.fromEntries(residents.map(id=>[id,snapshot.affection[id]])), background:snapshot.background && backgrounds.has(snapshot.background) ? snapshot.background : '', history};
    }
    const empty = () => ({schema:1,signature,slots:{}});
    function readRaw() {
      try {
        const current = window.localStorage.getItem(KEY);
        if (current !== null) return current;
        // Read the shared-key save only when it identifies this exact data version.
        // The first subsequent write copies it to this version's key; the original remains untouched.
        const legacy = window.localStorage.getItem(LEGACY_KEY);
        if (legacy !== null && legacy.length <= MAX_SIZE) {
          try { if (JSON.parse(legacy)?.signature === signature) return legacy; } catch { /* Preserve unidentifiable legacy data. */ }
        }
        return null;
      } catch(e) { throw storageError(e); }
    }
    function revision(raw) { return raw === null ? 'empty' : sha256(raw); }
    function parse(raw) {
      if (raw === null) return empty();
      if (typeof raw !== 'string' || raw.length > MAX_SIZE) throw new Error('保存データが破損しているか、大きすぎます。元のデータは保持しています。');
      let x; try { x=JSON.parse(raw); } catch { throw new Error('保存データが破損しています。元のデータは保持しています。'); }
      if (!object(x) || x.schema !== 1 || (typeof x.signature !== 'string' || !/^[0-9a-f]{64}$/.test(x.signature)) || !object(x.slots) || Object.keys(x.slots).some(k=>!['1','2','3'].includes(k))) throw new Error('保存データの形式が不正です。元のデータは保持しています。');
      if (x.signature !== signature) throw new Error('ゲームデータの版が異なるため、このセーブは読み込めません。元のデータは保持しています。');
      return x;
    }
    function entry(x) {
      if (!object(x) || typeof x.savedAt !== 'string' || !Number.isFinite(Date.parse(x.savedAt))) throw new Error('保存日時が不正です。');
      const snapshot=validate(x.snapshot,true);
      const warnings=x.snapshot.background && snapshot.background === '' ? ['保存時の背景画像IDが現在のデータにないため、背景なしで再開します。'] : [];
      return {savedAt:x.savedAt,snapshot,warnings};
    }
    function validateAll(data) { for (const k of Object.keys(data.slots)) entry(data.slots[k]); }
    function numberSlot(slot) { if (![1,2,3].includes(slot)) throw new Error('保存枠は1〜3を指定してください。'); return String(slot); }
    function write(oldRaw, x, opts={}) {
      const raw=JSON.stringify(x);
      if (raw.length > MAX_SIZE) throw new Error('保存データが大きすぎます。元のデータは保持しています。');
      if (opts.expectedRevision !== undefined && opts.expectedRevision !== revision(oldRaw)) throw new Error('保存枠が更新されています。もう一度確認してください。');
      if (readRaw() !== oldRaw) throw new Error('別の画面で保存が更新されました。もう一度確認してください。');
      try { window.localStorage.setItem(KEY, raw); } catch(e) { throw storageError(e); }
    }
    function list() {
      const raw=readRaw(), rev=revision(raw); let data;
      try { data=parse(raw); } catch(e) {
        const status=e.message.includes('版が異なる')?'incompatible':'corrupt';
        return [1,2,3].map(slot=>({slot,status,message:e.message,revision:rev}));
      }
      return [1,2,3].map(slot=>{
        const v=data.slots[String(slot)];
        if (v === undefined) return {slot,status:'empty',revision:rev};
        try { return {slot,status:'ok',...entry(v),revision:rev}; } catch(e) { return {slot,status:'corrupt',message:e.message,revision:rev}; }
      });
    }
    function load(slot) { const key=numberSlot(slot), data=parse(readRaw()); if (!own(data.slots,key)) throw new Error('この保存枠は空です。'); return entry(data.slots[key]).snapshot; }
    function save(slot,snapshot,opts={}) {
      const key=numberSlot(slot), cleaned=validate(snapshot), raw=readRaw(), data=parse(raw);
      if (own(data.slots,key)) entry(data.slots[key]);
      if (own(data.slots,key) && !opts.overwrite) throw new Error('この保存枠は使用中です。内容を確認してから上書きしてください。');
      data.slots[key]={savedAt:new Date().toISOString(),snapshot:cleaned}; write(raw,data,opts);
    }
    function remove(slot,opts={}) {
      const key=numberSlot(slot), raw=readRaw(), data=parse(raw);
      if (!own(data.slots,key)) throw new Error('この保存枠は空です。');
      entry(data.slots[key]); // A corrupt target is preserved; other slots remain usable.
      if (!opts.confirm) throw new Error('削除内容を確認してください。');
      delete data.slots[key]; write(raw,data,opts);
    }
    function autoRaw() { try { return window.localStorage.getItem(AUTO_KEY); } catch(e) { throw storageError(e); } }
    function autoEntry(raw) {
      if (raw === null) return null;
      if (typeof raw !== 'string' || raw.length > MAX_SIZE) throw new Error('自動保存が破損しているか、大きすぎます。元のデータは保持しています。');
      let x; try { x=JSON.parse(raw); } catch { throw new Error('自動保存が破損しています。元のデータは保持しています。'); }
      if (!object(x) || x.schema !== 1 || x.signature !== signature) throw new Error('自動保存の形式またはデータ版が不正です。元のデータは保持しています。');
      try { return entry(x); } catch { throw new Error('自動保存の内容が不正です。元のデータは保持しています。'); }
    }
    function autoInfo() {
      const raw=autoRaw(), rev=revision(raw);
      try { const result=autoEntry(raw); return result === null ? {status:'empty',revision:rev} : {status:'ok',revision:rev,...result}; }
      catch(e) { return {status:'corrupt',revision:rev,message:e.message}; }
    }
    function loadAuto() {
      const result=autoEntry(autoRaw());
      if (result === null) throw new Error('自動保存はまだありません。');
      return result.snapshot;
    }
    function saveAuto(snapshot, opts={}) {
      const cleaned=validate(snapshot), oldRaw=autoRaw();
      if (opts.expectedRevision !== undefined && opts.expectedRevision !== revision(oldRaw)) throw new Error('別の画面で自動保存が更新されました。現在の進行を保護し、保存内容を確認してください。');
      autoEntry(oldRaw); // Do not replace a damaged or incompatible save.
      const raw=JSON.stringify({schema:1,signature,savedAt:new Date().toISOString(),snapshot:cleaned});
      if (raw.length > MAX_SIZE) throw new Error('自動保存データが大きすぎます。元のデータは保持しています。');
      if (autoRaw() !== oldRaw) throw new Error('別の画面で自動保存が更新されました。もう一度確認してください。');
      try { window.localStorage.setItem(AUTO_KEY,raw); } catch(e) { throw storageError(e); }
      return revision(raw);
    }
    function exportData() {
      const data=parse(readRaw());
      return JSON.stringify({format:'sharehouse-love-save',schema:1,note:'手動3枠のみです。自動保存、画像・Excelは含まれません。破損した枠がある場合、このバックアップはそのまま復元できません。',data},null,2);
    }
    function importData(payload,opts={}) {
      let x=payload;
      if (typeof payload === 'string') { if (new TextEncoder().encode(payload).length > 4000000) throw new Error('読込データが大きすぎます（最大4MB）。'); try { x=JSON.parse(payload); } catch { throw new Error('JSONの形式が不正です。'); } }
      if (!object(x) || x.format!=='sharehouse-love-save' || x.schema!==1 || !object(x.data)) throw new Error('読込ファイルの形式が不正です。');
      let json; try { json=JSON.stringify(x.data); } catch { throw new Error('読込データの形式が不正です。'); }
      const candidate=parse(json); validateAll(candidate);
      const raw=readRaw(), current=parse(raw); validateAll(current);
      if (Object.keys(current.slots).length && !opts.overwrite) throw new Error('現在の保存枠が置き換わります。内容を確認してから読み込んでください。');
      write(raw,candidate,opts);
    }
    // Recovery never replays old rules under new rules.
    function recoveryKey(key) {
      return typeof key === 'string' && (key === LEGACY_KEY || /^sharehouse-love-save-v1-[0-9a-f]{64}(-auto)?(-recovery-[0-9]+-[0-9]+)?$/.test(key));
    }
    function storedSignature(key,raw) {
      if (key !== LEGACY_KEY) return key.slice(LEGACY_KEY.length+1,LEGACY_KEY.length+65);
      // A damaged legacy key may be the only copy of current data. Never guess its identity.
      if (raw.length > MAX_SIZE) return null;
      try { const x=JSON.parse(raw); return object(x) && typeof x.signature === 'string' && /^[0-9a-f]{64}$/.test(x.signature) ? x.signature : null; }
      catch { return null; }
    }
    function listStoredVersions() {
      try {
        const store=window.localStorage, results=[];
        for (let i=0;i<store.length;i++) {
          const key=store.key(i); if (!recoveryKey(key)) continue;
          const raw=store.getItem(key); if (raw === null) continue;
          const legacy=key===LEGACY_KEY, backup=key.includes('-recovery-'), auto=!legacy && /-auto(?:-recovery-.*)?$/.test(key);
          const dataSignature=storedSignature(key,raw);
          results.push({key,kind:backup?'backup':legacy?'legacy':auto?'auto':'manual',signature:dataSignature,
            current:dataSignature === signature,removable:backup || (dataSignature !== null && dataSignature !== signature),
            revision:revision(raw),characters:raw.length});
        }
        return results.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
      } catch(e) { throw storageError(e); }
    }
    function exportStoredVersion(key) {
      if (!recoveryKey(key)) throw new Error('保存データの指定が不正です。');
      let raw; try { raw=window.localStorage.getItem(key); } catch(e) { throw storageError(e); }
      if (raw === null) throw new Error('指定された保存データは見つかりません。');
      return JSON.stringify({format:'sharehouse-love-raw-backup',schema:1,note:'復旧用の生データです。通常の保存JSONとして読み込めません。画像・Excelは含まれません。',key,raw},null,2);
    }
    function restoreStoredVersion(payload,opts={}) {
      if (opts.confirm !== true) throw new Error('復旧用JSONの内容を確認してください。');
      if (opts.expectedRevision !== 'empty') throw new Error('復元先が空であることを確認してください。');
      let x=payload;
      if (typeof payload === 'string') {
        if (new TextEncoder().encode(payload).length > 8000000) throw new Error('復旧用JSONが大きすぎます（最大8MB）。');
        try { x=JSON.parse(payload); } catch { throw new Error('復旧用JSONの形式が不正です。'); }
      }
      if (!object(x) || x.format !== 'sharehouse-love-raw-backup' || x.schema !== 1 || !recoveryKey(x.key) || typeof x.raw !== 'string' || x.raw.length > MAX_SIZE) throw new Error('復旧用JSONの内容またはサイズが不正です。');
      const sourceSig=storedSignature(x.key,x.raw), backup=x.key.includes('-recovery-');
      // Never write a live current key, or the shared legacy key, even if it is empty.
      if (x.key === KEY || x.key === AUTO_KEY || x.key === LEGACY_KEY) {
        const base=LEGACY_KEY+'-'+(sourceSig || sha256(x.raw)) + (x.key === AUTO_KEY ? '-auto' : '');
        const backupKey=backupRaw(base,x.raw);
        return {key:backupKey,kind:'backup',revision:revision(x.raw)};
      }
      let existing; try { existing=window.localStorage.getItem(x.key); } catch(e) { throw storageError(e); }
      if (existing !== null) throw new Error('復元先が使用中です。既存データは変更していません。');
      try {
        if (window.localStorage.getItem(x.key) !== null) throw new Error('復元先が更新されました。既存データは変更していません。');
        window.localStorage.setItem(x.key,x.raw);
        if (window.localStorage.getItem(x.key) !== x.raw) throw new Error('復元データの読み戻しに失敗しました。');
      } catch(e) {
        if (e && (e.message.startsWith('復元先が更新') || e.message.startsWith('復元データの読み戻し'))) throw e;
        throw storageError(e);
      }
      return {key:x.key,kind:backup?'backup':x.key.endsWith('-auto')?'auto':'manual',revision:revision(x.raw)};
    }
    function removeStoredVersion(key,opts={}) {
      if (!recoveryKey(key)) throw new Error('保存データの指定が不正です。');
      if (opts.confirm !== true) throw new Error('削除する保存データを確認してください。');
      if (typeof opts.expectedRevision !== 'string' || !opts.expectedRevision) throw new Error('削除前に保存データの一覧を確認してください。');
      let raw;
      try { raw=window.localStorage.getItem(key); } catch(e) { throw storageError(e); }
      if (raw === null) throw new Error('指定された保存データは見つかりません。');
      if (revision(raw) !== opts.expectedRevision) throw new Error('保存データが更新されています。一覧を開き直して確認してください。');
      const stored=storedSignature(key,raw);
      if (stored === null) throw new Error('旧形式の保存データの版を識別できないため、削除できません。');
      if (stored === signature && !key.includes('-recovery-')) throw new Error('現在のゲーム版の保存データは削除できません。');
      let latest;
      try { latest=window.localStorage.getItem(key); } catch(e) { throw storageError(e); }
      if (latest !== raw) throw new Error('保存データが更新されています。一覧を開き直して確認してください。');
      try { window.localStorage.removeItem(key); } catch(e) { throw storageError(e); }
    }
    function oldVersion(key, expectedRevision) {
      if (!recoveryKey(key)) throw new Error('移行元の保存データの指定が不正です。');
      if (key === KEY || key === AUTO_KEY) throw new Error('現在のゲーム版の本体は移行元に指定できません。');
      if (typeof expectedRevision !== 'string' || !expectedRevision) throw new Error('移行元の保存データを一覧で確認してください。');
      let raw; try { raw=window.localStorage.getItem(key); } catch(e) { throw storageError(e); }
      if (raw === null) throw new Error('移行元の保存データが見つかりません。');
      if (revision(raw) !== expectedRevision) throw new Error('移行元が更新されています。一覧を開き直してください。');
      if (raw.length > MAX_SIZE) throw new Error('移行元のデータが大きすぎます。原本は保持しています。');
      const sourceSignature=storedSignature(key,raw);
      if (!sourceSignature) throw new Error('移行元の署名を識別できません。原本は保持しています。');
      let source; try { source=JSON.parse(raw); } catch { throw new Error('移行元のデータが破損しています。原本は保持しています。'); }
      if (!object(source) || source.schema !== 1 || source.signature !== sourceSignature) throw new Error('移行元の形式または署名が不正です。原本は保持しています。');
      const auto=/-auto(?:-recovery-[0-9]+-[0-9]+)?$/.test(key);
      if (!auto && !object(source.slots)) throw new Error('移行元の保存枠が不正です。原本は保持しています。');
      return {raw,source,kind:auto?'auto':'manual',differentVersion:sourceSignature !== signature};
    }
    function inspectStoredVersion(key,opts={}) {
      const old=oldVersion(key,opts.expectedRevision);
      const items=old.kind === 'auto' ? [{slot:null,value:old.source}] : [1,2,3].map(slot=>({slot,value:old.source.slots[String(slot)]}));
      return {kind:old.kind,differentVersion:old.differentVersion,revision:opts.expectedRevision,slots:items.map(({slot,value})=>{
        if (value === undefined) return {slot,status:'empty'};
        try { return {slot,status:'ok',...entry(value)}; }
        catch(e) { return {slot,status:'corrupt',message:'現在のデータでは読み込めません。'+e.message}; }
      })};
    }
    function migrateStoredVersion(key,slot,opts={}) {
      const destination=numberSlot(slot);
      if (opts.confirm !== true) throw new Error('移行元と移行先を確認してください。');
      if (typeof opts.expectedDestinationRevision !== 'string' || !opts.expectedDestinationRevision) throw new Error('移行先の保存枠を確認してください。');
      const old=oldVersion(key,opts.expectedRevision);
      let value;
      if (old.kind === 'manual') {
        const sourceSlot=numberSlot(opts.sourceSlot);
        if (!own(old.source.slots,sourceSlot)) throw new Error('移行元の保存枠は空です。');
        value=old.source.slots[sourceSlot];
      } else value=old.source;
      const candidate=entry(value); // Check every saved field against the current data.
      const raw=readRaw(), data=parse(raw);
      if (revision(raw) !== opts.expectedDestinationRevision) throw new Error('移行先が更新されています。保存枠を開き直してください。');
      if (own(data.slots,destination)) throw new Error('移行先は空き枠を選んでください。');
      let latest; try { latest=window.localStorage.getItem(key); } catch(e) { throw storageError(e); }
      if (latest !== old.raw) throw new Error('移行元が更新されています。移行を取り消しました。');
      data.slots[destination]={savedAt:new Date().toISOString(),snapshot:candidate.snapshot};
      write(raw,data,{expectedRevision:opts.expectedDestinationRevision});
      return {slot,differentVersion:old.differentVersion,sourceRevision:opts.expectedRevision,destinationRevision:revision(JSON.stringify(data)),warnings:candidate.warnings};
    }
    function requireRecovery(opts, raw) {
      if (opts.confirm !== true) throw new Error('破損データの復旧内容を確認してください。');
      if (typeof opts.expectedRevision !== 'string' || !opts.expectedRevision) throw new Error('復旧前に保存データの状態を確認してください。');
      if (raw === null) throw new Error('復旧する保存データがありません。');
      if (revision(raw) !== opts.expectedRevision) throw new Error('保存データが更新されています。画面を開き直して確認してください。');
    }
    function backupRaw(sourceKey, raw) {
      let backupKey;
      try {
        for (let i=0;i<10;i++) {
          const candidate=sourceKey+'-recovery-'+Date.now()+'-'+String(Math.random()).replace(/[^0-9]/g,'');
          if (window.localStorage.getItem(candidate) === null) { backupKey=candidate; break; }
        }
        if (!backupKey) throw new Error('復旧用の退避先を確保できません。');
        window.localStorage.setItem(backupKey,raw);
        if (window.localStorage.getItem(backupKey) !== raw) throw new Error('復旧用原本を確認できません。');
      } catch(e) {
        if (e && (e.message === '復旧用の退避先を確保できません。' || e.message === '復旧用原本を確認できません。')) throw e;
        throw storageError(e);
      }
      return backupKey;
    }
    function recoverCorruptSlot(slot,opts={}) {
      const key=numberSlot(slot), raw=readRaw(); requireRecovery(opts,raw);
      const data=parse(raw); // The complete record and its data version must be identifiable.
      if (!own(data.slots,key)) throw new Error('この保存枠は空です。');
      let corrupt=false; try { entry(data.slots[key]); } catch { corrupt=true; }
      if (!corrupt) throw new Error('正常な保存枠はこの方法では復旧できません。');
      const backupKey=backupRaw(KEY,raw);
      if (readRaw() !== raw) throw new Error('保存データが更新されました。原本を退避し、変更は行っていません。');
      delete data.slots[key]; write(raw,data,{expectedRevision:opts.expectedRevision});
      return {backupKey,revision:revision(JSON.stringify(data))};
    }
    function recoverCorruptManual(opts={}) {
      const raw=readRaw(); requireRecovery(opts,raw);
      let parsed, failed=false;
      try { parsed=JSON.parse(raw); } catch { failed=true; }
      if (object(parsed) && typeof parsed.signature === 'string' && parsed.signature !== signature) throw new Error('現在のゲーム版と異なる保存データは復旧できません。');
      try { parse(raw); } catch { failed=true; }
      if (!failed) throw new Error('手動保存全体は正常です。破損した枠ごとに復旧してください。');
      const backupKey=backupRaw(KEY,raw);
      if (readRaw() !== raw) throw new Error('保存データが更新されました。原本を退避し、変更は行っていません。');
      const data=empty(), preserved=[], warnings=[];
      if (object(parsed) && parsed.signature === signature && object(parsed.slots)) {
        for (const k of ['1','2','3']) if (own(parsed.slots,k)) {
          try { const valid=entry(parsed.slots[k]); data.slots[k]={savedAt:valid.savedAt,snapshot:valid.snapshot}; preserved.push(Number(k)); warnings.push(...valid.warnings.map(w=>`保存枠${k}: ${w}`)); } catch { /* Keep invalid fields in the raw backup. */ }
        }
      }
      write(raw,data,{expectedRevision:opts.expectedRevision});
      return {backupKey,revision:revision(JSON.stringify(data)),preserved,warnings};
    }
    function recoverCorruptAuto(opts={}) {
      const raw=autoRaw(); requireRecovery(opts,raw);
      let parsed; try { parsed=JSON.parse(raw); } catch { /* A damaged JSON value is recoverable. */ }
      if (object(parsed) && typeof parsed.signature === 'string' && parsed.signature !== signature) throw new Error('現在のゲーム版と異なる自動保存は復旧できません。');
      let corrupt=false; try { autoEntry(raw); } catch { corrupt=true; }
      if (!corrupt) throw new Error('正常な自動保存はこの方法では復旧できません。');
      const backupKey=backupRaw(AUTO_KEY,raw);
      if (autoRaw() !== raw) throw new Error('自動保存が更新されました。原本を退避し、変更は行っていません。');
      try { window.localStorage.removeItem(AUTO_KEY); } catch(e) { throw storageError(e); }
      return {backupKey,revision:'empty'};
    }
    return {signature,list,save,load,remove,exportData,importData,saveAuto,loadAuto,autoInfo,listStoredVersions,exportStoredVersion,removeStoredVersion,restoreStoredVersion,recoverCorruptSlot,recoverCorruptManual,recoverCorruptAuto,inspectStoredVersion,migrateStoredVersion};
  }
  window.ShareSave = {create};
})();



