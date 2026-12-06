(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgDiagnose = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  const row = (group, name, ok, detail) => ({group, name, ok, detail});
  function checkData(data) {
    const out = [], add = (name, errors) => out.push(row('データ', name, errors.length === 0, errors.length ? errors.join('、') : '問題なし'));
    const fields = ['settings','characters','images','lines','choices'];
    const bad = fields.filter(k => !data || !Array.isArray(data[k]));
    add('配列', bad.map(k => k + ' がありません'));
    if (bad.length) return out;
    const ids = new Set(data.lines.map(x => x.id)), imgs = new Set(data.images.map(x => x.id)), chars = new Set(data.characters.map(x => x.id));
    const duplicates = data.lines.map(x => x.id).filter((x,i,a) => !x || a.indexOf(x) !== i);
    add('行 ID の重複', duplicates);
    const edges = [];
    for (const l of data.lines) for (const k of ['next','else_next']) if (l[k] && !ids.has(l[k])) edges.push(l.id + ' ' + k + ': ' + l[k]);
    for (const c of data.choices) if (!ids.has(c.next)) edges.push(c.line_id + ' next: ' + c.next);
    add('行き先', edges);
    const start = data.settings.find(x => x.key === 'start_id');
    add('開始行', start && ids.has(start.value) ? [] : [String(start && start.value)]);
    add('結末', data.lines.some(x => x.type === 'end') ? [] : ['end 行がありません']);
    const refs = [];
    for (const c of data.characters) for (const k of ['portrait','smile']) if (c[k] && !imgs.has(c[k])) refs.push(c.id + ' ' + k + ': ' + c[k]);
    for (const l of data.lines) {
      for (const k of ['background','event']) if (l[k] && !imgs.has(l[k])) refs.push(l.id + ' ' + k + ': ' + l[k]);
      for (const c of String(l.cast || '').split(',').map(x => x.trim()).filter(Boolean)) if (!chars.has(c)) refs.push(l.id + ' cast: ' + c);
    }
    add('画像・人物の参照', refs);
    return out;
  }
  function media(path, type) {
    return new Promise(resolve => {
      if (!path) { resolve({ok:false, detail:'パスが空です'}); return; }
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(path)) { resolve({ok:false, detail:'外部パスは確認しません: ' + path}); return; }
      let item, timer;
      const finish = (ok, detail) => { clearTimeout(timer); if (item) { item.onload = item.onerror = item.onloadedmetadata = null; } resolve({ok, detail}); };
      try {
        item = type === '画像' ? new root.Image() : new root.Audio();
        timer = setTimeout(() => finish(false, path + '：読み込みタイムアウト'), 15000);
        item.onerror = () => finish(false, path + '：読み込み失敗');
        if (type === '画像') item.onload = () => finish(true, path + '：' + item.naturalWidth + '×' + item.naturalHeight);
        else { item.onloadedmetadata = () => finish(true, path + '：読み込み成功'); item.preload = 'metadata'; }
        item.src = path;
        if (type !== '画像') item.load();
      } catch (e) { finish(false, path + '：' + e.message); }
    });
  }
  async function run(options = {}) {
    const doc = options.document || root.document, data = root.GAME_DATA, results = checkData(data);
    const add = (group, name, ok, detail) => results.push(row(group, name, ok, String(detail)));
    const images = data && Array.isArray(data.images) ? data.images : [];
    let index = 0; const loaded = new Array(images.length);
    await Promise.all(Array.from({length:Math.min(6, images.length)}, async () => {
      while (index < images.length) { const i = index++; const x = images[i]; loaded[i] = await media(x.path, '画像'); }
    }));
    images.forEach((x,i) => add('画像', x.id, loaded[i].ok, loaded[i].detail));
    const system = root.GAME_SYSTEM;
    add('生成物', 'system.js', !!system && typeof system === 'object', system ? 'version: ' + system.version : 'GAME_SYSTEM がありません');
    if (system && typeof system === 'object') {
      for (const key of ['system','text','design','images','hints','characters','audio']) {
        const value = system[key]; add('生成物', key, value && typeof value === 'object' ? null : false, value && typeof value === 'object' ? Object.keys(value).length + ' 件' : 'ありません');
      }
      for (const [id,sound] of Object.entries(system.audio && system.audio.sounds || {})) { const result = await media(sound.path, '音'); add('音', id, result.ok, result.detail); }
    }
    let fetchText = options.fetchText;
    if (!fetchText && root.fetch) fetchText = async path => { const r = await root.fetch(path); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); };
    try {
      if (!fetchText || !doc || !root.DOMParser) throw new Error('利用できません');
      const html = await fetchText('game.html');
      const parsed = new root.DOMParser().parseFromString(html, 'text/html');
      for (const el of parsed.querySelectorAll('script[src], link[href]')) {
        const path = el.getAttribute(el.tagName.toLowerCase() === 'script' ? 'src' : 'href');
        if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(path)) { add('ゲームの部品', path, false, '外部パスは確認しません'); continue; }
        try { await fetchText(path); add('ゲームの部品', path, true, '読み込み成功'); }
        catch(e) { add('ゲームの部品', path, false, '読み込み失敗: ' + e.message); }
      }
    } catch (e) { add('ゲームの部品', '一覧', null, 'このブラウザーではファイルの一覧を確認できません'); }
    try {
      const storage = options.storage !== undefined ? options.storage : root.localStorage;
      let key; do { key = 'pg-diagnose-temp-' + Date.now() + '-' + Math.random().toString(36).slice(2); } while (storage.getItem(key) !== null);
      try { storage.setItem(key, 'test'); if (storage.getItem(key) !== 'test') throw new Error('読取値が違います'); add('保存領域','試し書き',true,'一時キーを読み書きしました'); }
      finally { storage.removeItem(key); }
      const known = ['sharehouse-meta-v1','sharehouse-quick-v1','sharehouse-stats-v1','sharehouse-read-v1','sharehouse-view-preferences-v1','sharehouse-guide-preferences-v1','sharehouse-backup-last-v1','sharehouse-love-save-v1'];
      for (const k of known) if (storage.getItem(k) === null) add('\u4fdd\u5b58\u9818\u57df', k, null, '\u4fdd\u5b58\u306a\u3057');
      let total = 0, found = 0;
      for (let i=0; i<storage.length; i++) {
        const k = storage.key(i); if (!k || !/^sharehouse-/.test(k)) continue;
        const value = storage.getItem(k); if (value === null) continue;
        found++; total += value.length;
        try { const parsed = JSON.parse(value); add('保存領域', k, true, value.length + ' 文字、JSON 読取可' + (parsed && parsed.signature ? '、署名比較は未実施' : '')); }
        catch(e) { add('保存領域', k, null, value.length + ' 文字、JSON ではありません（文字列形式の設定の場合あり）'); }
      }
      add('保存領域','合計',null,found + ' キー、' + total + ' 文字。未登録のキーは保存なし。署名の比較は未実施');
    } catch (e) { add('保存領域','確認',false,e.message || '利用できません'); }
    const nav = root.navigator || {}, screen = root.screen || {}, loc = root.location || {};
    add('環境','ブラウザー',null,nav.userAgent || '不明');
    add('環境','画面',null,(screen.width || '?') + '×' + (screen.height || '?'));
    add('環境','プロトコル',null,loc.protocol || '不明');
    add('環境','日時',null,new Date().toLocaleString());
    return results;
  }
  return {run, checkData};
});
