/* house-memories.js — 思い出アルバム＋今回の記録（独立モジュール）
 * 注意：この版は実行テストをしていません（未検証）。ブラウザでの動作確認が必要です。 */
(function () {
  'use strict';
  const pgText = (key, fallback, vars = {}) => {
    if (window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };

  var STORAGE_PREFIX = 'sharehouse-love-endings-v1:';
  var MEMORY_PREFIX = 'sharehouse-love-memories-v1:';
  /* 復旧控え。MEMORY_PREFIX とは前方一致しないので旧版として検出されない */
  var RECOVERY_PREFIX = 'sharehouse-love-memories-recovery-v1:';
  var LEGACY_KEY_RE = /^sharehouse-love-memories-v1:([0-9a-fA-F]{64})$/;
  var EXPORT_FORMAT = 'sharehouse-love-memories';
  var EXPORT_FILENAME = 'sharehouse-love-memories.json';
  var RAW_FILENAME = 'sharehouse-love-memories-broken-raw.txt';
  var EMPTY_RECORD = '{"schema":1,"ids":[]}';
  var MAX_IMPORT_BYTES = 262144; // 読込ファイルの上限（256KB）
  var MAX_IDS = 5000;            // ids の件数上限
  var MAX_ID_LENGTH = 200;       // event ID 1件の文字数上限
  var MAX_SIGNATURE_LENGTH = 200;
  var MAX_LISTED = 50;           // 旧版・控えの一覧表示上限
  var uid = 0;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  function logError(e) {
    if (window.console && console.error) console.error('[HouseMemories]', e);
  }

  function safeCall(fn) {
    if (typeof fn !== 'function') return;
    try { fn(); } catch (e) { logError(e); }
  }

  function arr(v) { return Array.isArray(v) ? v : []; }

  function getStorage() {
    try {
      var s = window.localStorage;
      if (!s) throw new Error('unavailable');
      return s;
    } catch (e) { return null; }
  }

  /* 到達済みエンドIDを読む。失敗時は ids を返さず具体的な error を返す */
  function readEndings(signature, data) {
    if (typeof signature !== 'string' || signature === '') {
      return { ids: [], error: '到達済みエンドの記録を読めません：signature が指定されていません。' };
    }
    var storage = getStorage();
    if (!storage) {
      return { ids: [], error: '到達済みエンドの記録を読めません：このブラウザでは保存領域（localStorage）を利用できません。' };
    }
    var raw;
    try {
      raw = storage.getItem(STORAGE_PREFIX + signature);
    } catch (e) {
      return { ids: [], error: '到達済みエンドの記録を読めません：保存領域（localStorage）へのアクセスが拒否されました。' };
    }
    if (raw === null) return { ids: [], error: '' }; // 未到達（正常）
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { ids: [], error: '到達済みエンドの記録が壊れています：JSONとして解釈できません。' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ids: [], error: '到達済みエンドの記録が不正です：オブジェクト形式ではありません。' };
    }
    if (parsed.schema !== 1) {
      return { ids: [], error: '到達済みエンドの記録が不正です：schema が 1 ではありません。' };
    }
    if (!Array.isArray(parsed.ids)) {
      return { ids: [], error: '到達済みエンドの記録が不正です：ids が配列ではありません。' };
    }
    var validEndings = new Set(arr(data && data.lines).filter(function (line) { return line && line.type === 'end'; }).map(function (line) { return String(line.id); }));
    for (var i = 0; i < parsed.ids.length; i++) {
      if (typeof parsed.ids[i] !== 'string' || !validEndings.has(parsed.ids[i])) {
        return { ids: [], error: '結末実績の保存データが壊れているか、現在の物語と一致しません。' };
      }
    }
    return { ids: parsed.ids, error: '' };
  }

  /* data.lines に登録されている event ID の集合 */
  function registeredEvents(data) {
    var map = Object.create(null);
    arr(data && data.lines).forEach(function (ln) {
      if (ln && typeof ln.event === 'string' && ln.event !== '') map[ln.event] = true;
    });
    return map;
  }

  /* ids 配列の構造検証（型・件数・長さ・重複）。現行 data への登録有無は問わない */
  function validateIdsStructure(ids) {
    if (!Array.isArray(ids)) return 'ids が配列ではありません。';
    if (ids.length > MAX_IDS) return 'ids の件数が上限（' + MAX_IDS + '件）を超えています。';
    var seen = Object.create(null);
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      if (typeof id !== 'string' || id === '') return 'ids に文字列ではない値または空の値が含まれています。';
      if (id.length > MAX_ID_LENGTH) return 'ids に長すぎる値が含まれています。';
      if (seen[id] === true) return 'ids に重複があります。';
      seen[id] = true;
    }
    return '';
  }

  /* 保存済みテキスト（{schema:1,ids:[...]}）の構造検証 */
  function checkStoredText(raw) {
    if (typeof raw !== 'string') return { ok: false, ids: [], reason: '文字列として読めません。' };
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e) {
      return { ok: false, ids: [], reason: 'JSONとして解釈できません。' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, ids: [], reason: 'オブジェクト形式ではありません。' };
    }
    if (parsed.schema !== 1) return { ok: false, ids: [], reason: 'schema が 1 ではありません。' };
    var reason = validateIdsStructure(parsed.ids);
    if (reason) return { ok: false, ids: [], reason: reason };
    return { ok: true, ids: parsed.ids.slice(), reason: '' };
  }

  /* 永続化した思い出を読む。構造破損なら corrupt:true と raw（原文）を返す。未登録IDは保持する */
  function readMemories(signature) {
    if (typeof signature !== 'string' || signature === '') {
      return { ids: [], error: '思い出の記録を読めません：signature が指定されていません。', raw: null, corrupt: false };
    }
    var storage = getStorage();
    if (!storage) {
      return { ids: [], error: '思い出の記録を読めません：このブラウザでは保存領域（localStorage）を利用できません。', raw: null, corrupt: false };
    }
    var raw;
    try {
      raw = storage.getItem(MEMORY_PREFIX + signature);
    } catch (e) {
      return { ids: [], error: '思い出の記録を読めません：保存領域（localStorage）へのアクセスが拒否されました。', raw: null, corrupt: false };
    }
    if (raw === null) return { ids: [], error: '', raw: null, corrupt: false }; // 未保存（正常）
    var chk = checkStoredText(raw);
    if (!chk.ok) {
      return { ids: [], error: '思い出の記録が壊れています：' + chk.reason, raw: raw, corrupt: true };
    }
    return { ids: chk.ids, error: '', raw: raw, corrupt: false };
  }

  /* 現在値を再読込して和集合を保存する。未登録IDも落とさない。読めない／壊れている場合は書き込まない */
  function canWrite() { return !window.PgBackup || typeof window.PgBackup.guard !== 'function' || window.PgBackup.guard(); }
  function mergeMemories(signature, newIds) {
    if (!canWrite()) return {ok:false, added:0, error:''};
    var current = readMemories(signature);
    if (current.error) {
      return { ok: false, added: 0, error: current.error + '既存の記録は変更していません。' };
    }
    var have = Object.create(null);
    current.ids.forEach(function (id) { have[id] = true; });
    var merged = current.ids.slice();
    var added = 0;
    arr(newIds).forEach(function (id) {
      if (typeof id !== 'string' || id === '' || id.length > MAX_ID_LENGTH || have[id] === true) return;
      have[id] = true;
      merged.push(id);
      added++;
    });
    if (added === 0) return { ok: true, added: 0, error: '' }; // すでに含むので書き込まない
    if (merged.length > MAX_IDS) {
      return { ok: false, added: 0, error: '思い出の記録を保存できません：件数が上限を超えます。既存の記録は変更していません。' };
    }
    try {
      window.localStorage.setItem(MEMORY_PREFIX + signature, JSON.stringify({ schema: 1, ids: merged }));
    } catch (e) {
      return { ok: false, added: 0, error: '思い出の記録を保存できません：保存領域（localStorage）に書き込めませんでした。既存の記録は変更していません。' };
    }
    return { ok: true, added: added, error: '' };
  }

  /* ids を現在の物語との一致／除外に分け、未追加の件数を数える */
  function classify(ids, data, currentIds) {
    var reg = registeredEvents(data);
    var have = Object.create(null);
    arr(currentIds).forEach(function (id) { have[id] = true; });
    var matched = [], excluded = 0, fresh = 0;
    ids.forEach(function (id) {
      if (reg[id] === true) {
        matched.push(id);
        if (have[id] !== true) fresh++;
      } else {
        excluded++;
      }
    });
    return { matched: matched, excluded: excluded, fresh: fresh };
  }

  function countUnknown(ids, data) {
    var reg = registeredEvents(data), n = 0;
    ids.forEach(function (id) { if (reg[id] !== true) n++; });
    return n;
  }

  /* localStorage のキー一覧（失敗時は null） */
  function listKeys() {
    var storage = getStorage();
    if (!storage) return null;
    var keys = [];
    try {
      for (var i = 0; i < storage.length; i++) {
        var k = storage.key(i);
        if (typeof k === 'string') keys.push(k);
      }
    } catch (e) { return null; }
    return keys;
  }

  function readHistory(getHistory) {
    if (typeof getHistory !== 'function') {
      return { items: [], error: 'プレイ記録を取得できません：getHistory が指定されていません。' };
    }
    var h;
    try { h = getHistory(); } catch (e) {
      return { items: [], error: 'プレイ記録を取得できません：getHistory の実行中にエラーが発生しました。' };
    }
    if (!Array.isArray(h)) {
      return { items: [], error: 'プレイ記録を取得できません：getHistory の戻り値が配列ではありません。' };
    }
    var items = [];
    for (var i = 0; i < h.length; i++) {
      if (h[i] && typeof h[i] === 'object') items.push(h[i]);
    }
    return { items: items, error: '' };
  }

  /* ローカル相対パスのみ許可（ネットワーク参照を防ぐ） */
  function isLocalRelativePath(p) {
    if (typeof p !== 'string' || !p || p !== p.trim() || /[\u0000-\u001f\u007f\\]/.test(p)) return false;
    if (/^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(p) || p.charAt(0) === '/') return false;
    try {
      var decoded = decodeURIComponent(p);
      if (/[\u0000-\u001f\u007f\\]/.test(decoded) || decoded.split('/').some(function (part) { return part === '..'; })) return false;
      var base = new URL('.', document.baseURI), resolved = new URL(p, base);
      return resolved.protocol === base.protocol && resolved.origin === base.origin && resolved.pathname.indexOf(base.pathname) === 0 && !resolved.search && !resolved.hash;
    } catch (_) { return false; }
  }

  function placeholder(label, desc) {
    var ph = el('div', 'hm-ph', label);
    ph.setAttribute('role', 'img');
    ph.setAttribute('aria-label', desc + '（' + label + '）');
    return ph;
  }

  // 画像表示のみ共通化し、解放判定は各アルバムが行う。
  var activeViewer = null;
  function closeArt() {
    if (!activeViewer) return;
    var old = activeViewer; activeViewer = null; old.layer.remove();
    old.siblings.forEach(function (item) { item.node.inert = item.inert; });
    if (old.origin && old.origin.isConnected) old.origin.focus({ preventScroll: true });
  }
  function artKey(e) {
    if (!activeViewer || e.isComposing || e.keyCode === 229) return false;
    if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); e.stopPropagation(); closeArt(); return true; }
    if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); activeViewer.closeBtn.focus(); return true; }
    return false;
  }
  function picture(frame, path, title, cls) {
    if (!isLocalRelativePath(path)) { frame.appendChild(placeholder(path ? pgText("memories.image_missing", "画像未設定") : pgText("memories.image_preparing", "画像準備中"), title)); return; }
    var image = el('img', cls); image.alt = cls === 'pg-art-image' ? title : ''; image.decoding = 'async';
    image.addEventListener('error', function () {
      if (image.parentNode === frame) frame.replaceChild(placeholder(pgText("memories.image_error", "画像を表示できません"), title), image);
    }, { once: true });
    frame.appendChild(image); image.src = path;
  }
  function artThumb(path, title, scene, host) {
    var button = el('button', 'pg-art-thumb'); button.type = 'button';
    button.setAttribute('aria-label', pgText("memories.image_expand", "{{title}}を拡大表示", {title: title}));
    var frame = el('span', 'pg-art-frame'); picture(frame, path, title, 'pg-art-thumbnail'); button.appendChild(frame);
    button.addEventListener('click', function () {
      if (activeViewer) return;
      var layer = el('div', 'pg-art-viewer'); layer.setAttribute('role', 'dialog');
      layer.setAttribute('aria-modal', 'true'); layer.setAttribute('aria-label', pgText("memories.image_viewer", "画像：{{title}}", {title: title}));
      var full = el('div', 'pg-art-full'); picture(full, path, title, 'pg-art-image');
      var header = el('div', 'pg-art-header'), titles = el('div', 'pg-art-titles');
      titles.appendChild(el('strong', '', title)); titles.appendChild(el('span', '', scene || pgText("memories.panel_001", "場面名未設定")));
      var closeBtn = el('button', 'pg-art-close', pgText("memories.panel_002", "閉じる ×")); closeBtn.type = 'button';
      header.appendChild(titles); header.appendChild(closeBtn); layer.appendChild(full); layer.appendChild(header);
      var container = host();
      container.appendChild(layer);
      var siblings = Array.prototype.filter.call(container.children, function (child) { return child !== layer; }).map(function (child) {
        return { node: child, inert: child.inert };
      });
      activeViewer = { layer: layer, origin: button, closeBtn: closeBtn, siblings: siblings };
      siblings.forEach(function (item) { item.node.inert = true; });
      closeBtn.addEventListener('click', closeArt);
      layer.addEventListener('click', function (e) { if (e.target === layer || e.target === full) closeArt(); e.stopPropagation(); });
      closeBtn.focus({ preventScroll: true });
    });
    return button;
  }
  window.HouseMemoryArt = Object.freeze({ thumb: artThumb, key: artKey, close: closeArt });

  function alertP(text) {
    var p = el('p', 'hm-error', text);
    p.setAttribute('role', 'alert');
    return p;
  }

  function collectSeenEvents(data, history, endings, memories) {
    if (!data || !Array.isArray(data.lines)) return [];
    var shown = Object.create(null);
    history.items.forEach(function (h) {
      if (h.type === 'line' && typeof h.id === 'string') shown[h.id] = true;
    });
    var reached = Object.create(null);
    endings.ids.forEach(function (id) { reached[id] = true; });
    var saved = Object.create(null);
    if (!memories.error) {
      memories.ids.forEach(function (id) { saved[id] = true; });
    }

    var seen = Object.create(null);
    var events = [];
    data.lines.forEach(function (ln) {
      if (!ln || typeof ln.id !== 'string') return;
      if (typeof ln.event !== 'string' || ln.event === '' || seen[ln.event]) return;
      var ok = shown[ln.id] === true ||
        (ln.type === 'end' && reached[ln.id] === true) ||
        saved[ln.event] === true;
      if (!ok) return;
      seen[ln.event] = true;
      events.push({ id: ln.event, scene: typeof ln.scene === 'string' ? ln.scene : '' });
    });

    return events;
  }

  /* アルバム本体（警告＋グリッド）。永続化ID・既読行・到達endの和集合のみ表示する */
  function buildAlbumContent(data, history, endings, memories, host) {
    var box = el('div', 'hm-album-content');

    if (endings.error) box.appendChild(alertP(endings.error));
    if (memories.error) {
      box.appendChild(alertP(memories.error + '保存済みの思い出は使わず、今回の履歴と到達済みエンドによる既読分だけを表示します。' +
        (memories.corrupt ? '記録は削除していません。下の「壊れた記録の復旧」から原文の保存と復旧ができます。' : '')));
    }
    if (!data || !Array.isArray(data.lines) || !Array.isArray(data.images)) {
      box.appendChild(alertP(pgText("memories.panel_003", "アルバムを表示できません：ゲームデータ（lines / images）が配列ではありません。")));
      return box;
    }

    if (!memories.error) {
      var unknown = countUnknown(memories.ids, data);
      if (unknown > 0) {
        var note = el('p', 'hm-status', pgText("memories.unknown_count", "現在の物語に存在しないイベントの思い出が {{count}} 件保存されています。表示はしませんが記録は保持しており、書き出しにも含まれます。イベントが物語に戻れば再び表示されます。", {count: unknown}));
        note.setAttribute('role', 'status');
        box.appendChild(note);
      }
    }

    var imageById = Object.create(null);
    data.images.forEach(function (im) { if (im && typeof im.id === 'string') imageById[im.id] = im; });
    var events = collectSeenEvents(data, history, endings, memories);

    if (events.length === 0) {
      box.appendChild(el('p', 'hm-empty', pgText("memories.panel_004", "まだ思い出はありません。")));
      return box;
    }

    var grid = el('ul', 'hm-grid');
    events.forEach(function (event) {
      var im = imageById[event.id];
      var desc = (im && typeof im.description === 'string' && im.description) ? im.description : pgText("memories.panel_005", "思い出の一枚");
      var li = el('li', 'hm-card'), fig = el('figure', 'hm-figure');
      fig.appendChild(artThumb(im ? im.path : '', desc, event.scene, host));
      var caption = el('figcaption', 'hm-caption');
      caption.appendChild(el('strong', '', desc));
      caption.appendChild(el('span', '', event.scene || pgText("memories.panel_006", "場面名未設定")));
      fig.appendChild(caption); li.appendChild(fig); grid.appendChild(li);
    });
    box.appendChild(grid);
    return box;
  }

  function buildRecord(data, history) {
    var sec = el('section', 'hm-section');
    sec.appendChild(el('h3', 'hm-h3', pgText("memories.panel_007", "今回の記録")));
    sec.appendChild(el('p', 'hm-empty', pgText("memories.panel_008", "直近の履歴（最大1000件）に基づく集計です。")));

    if (history.error) {
      sec.appendChild(alertP(history.error));
      return sec;
    }

    var lineById = Object.create(null);
    arr(data && data.lines).forEach(function (ln) {
      if (ln && typeof ln.id === 'string') lineById[ln.id] = ln;
    });
    var nameById = Object.create(null);
    var idByName = Object.create(null);
    arr(data && data.characters).forEach(function (c) {
      if (c && typeof c.id === 'string' && typeof c.name === 'string' && c.name) {
        nameById[c.id] = c.name;
        if (idByName[c.name] === undefined) idByName[c.name] = c.id;
      }
    });

    var lineCount = 0, choiceCount = 0;
    var scenes = Object.create(null), sceneCount = 0;
    var spCount = Object.create(null), spLabel = Object.create(null), spOrder = [];

    function addSpeaker(key, label) {
      if (spCount[key] === undefined) { spCount[key] = 0; spLabel[key] = label; spOrder.push(key); }
      spCount[key]++;
    }

    history.items.forEach(function (h) {
      if (h.type === 'choice') { choiceCount++; return; }
      if (h.type !== 'line') return;
      lineCount++;
      var src = typeof h.id === 'string' ? lineById[h.id] : undefined;
      if (src && typeof src.scene === 'string' && src.scene !== '' && !scenes[src.scene]) {
        scenes[src.scene] = true;
        sceneCount++;
      }
      if (src) {
        if (typeof src.speaker !== 'string' || src.speaker === '') return; // 地の文は除外
        addSpeaker('id:' + src.speaker, nameById[src.speaker] || src.speaker);
        return;
      }
      var sp = (typeof h.speaker === 'string') ? h.speaker : '';
      if (sp === '') return;
      if (nameById[sp] !== undefined) { addSpeaker('id:' + sp, nameById[sp]); return; }
      if (idByName[sp] !== undefined) { addSpeaker('id:' + idByName[sp], sp); return; }
      addSpeaker('raw:' + sp, sp);
    });

    var dl = el('dl', 'hm-stats');
    [[pgText("memories.stat_lines", "既読の会話"), pgText("memories.stat_count", "{{count}}件", {count: lineCount})], [pgText("memories.stat_choices", "選んだ選択肢"), pgText("memories.stat_count", "{{count}}件", {count: choiceCount})], [pgText("memories.stat_scenes", "訪れた場面"), pgText("memories.stat_count", "{{count}}件", {count: sceneCount})]]
      .forEach(function (row) {
        var wrap = el('div', 'hm-stat');
        wrap.appendChild(el('dt', 'hm-stat-label', row[0]));
        wrap.appendChild(el('dd', 'hm-stat-value', row[1]));
        dl.appendChild(wrap);
      });
    sec.appendChild(dl);

    sec.appendChild(el('h4', 'hm-h4', pgText("memories.panel_009", "話した人")));
    if (spOrder.length === 0) {
      sec.appendChild(el('p', 'hm-empty', pgText("memories.panel_010", "まだ誰とも話していません。")));
    } else {
      var ul = el('ul', 'hm-speakers');
      spOrder.forEach(function (key) {
        var li = el('li', 'hm-speaker');
        li.appendChild(el('span', 'hm-speaker-name', spLabel[key]));
        li.appendChild(el('span', 'hm-speaker-count', pgText("memories.speaker_count", "{{count}}件", {count: spCount[key]})));
        ul.appendChild(li);
      });
      sec.appendChild(ul);
    }
    return sec;
  }

  /* 読込JSONテキストの構造検証。署名が違っても拒否せず sameSignature で区別する。既存値には触れない */
  function parseImportText(text, signature) {
    if (typeof text !== 'string') return { ok: false, error: 'ファイルを文字列として読めませんでした。' };
    if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: 'ファイルが大きすぎます（上限 256KB）。' };
    if (typeof signature !== 'string' || signature === '') {
      return { ok: false, error: 'signature が指定されていないため照合できません。' };
    }
    var obj;
    try {
      obj = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: 'ファイルが壊れています（JSONとして解釈できません）。' };
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { ok: false, error: 'ファイルの内容がオブジェクト形式ではありません。' };
    }
    if (obj.format !== EXPORT_FORMAT) {
      return { ok: false, error: 'format が思い出データのものではありません。' };
    }
    if (obj.schema !== 1) {
      return { ok: false, error: 'schema が 1 ではありません。' };
    }
    if (typeof obj.signature !== 'string' || obj.signature === '' || obj.signature.length > MAX_SIGNATURE_LENGTH) {
      return { ok: false, error: 'signature が不正です。' };
    }
    var reason = validateIdsStructure(obj.ids);
    if (reason) return { ok: false, error: reason };
    return { ok: true, ids: obj.ids.slice(), sameSignature: obj.signature === signature, error: '' };
  }

  function create(options) {
    var opt = options || {};
    var isOpen = false;
    var overlay = null;
    var panel = null;
    var prevFocus = null;
    var downOnBackdrop = false;

    /* 進行を止めないため例外は投げず {ok:true} / {ok:false,error} を返す */
    function recordEvent(lineId) {
      try {
        if (typeof lineId !== 'string' || lineId === '') {
          return { ok: false, error: '思い出を記録できません：行IDが文字列で指定されていません。' };
        }
        var data = opt.data;
        if (!data || !Array.isArray(data.lines)) {
          return { ok: false, error: '思い出を記録できません：ゲームデータ（lines）が配列ではありません。' };
        }
        var line = null;
        for (var i = 0; i < data.lines.length; i++) {
          var ln = data.lines[i];
          if (ln && typeof ln.id === 'string' && ln.id === lineId) { line = ln; break; }
        }
        if (!line) {
          return { ok: false, error: '思い出を記録できません：登録されていない行です。' };
        }
        if (typeof line.event !== 'string' || line.event === '') {
          return { ok: false, error: '思い出を記録できません：この行にはイベントがありません。' };
        }
        if (line.event.length > MAX_ID_LENGTH) {
          return { ok: false, error: '思い出を記録できません：イベントIDが長すぎます。' };
        }
        var res = mergeMemories(opt.signature, [line.event]); // 未登録IDも保持した和集合
        if (!res.ok) return { ok: false, error: res.error };
        return { ok: true };
      } catch (e) {
        logError(e);
        return { ok: false, error: '思い出を記録できません：予期しないエラーが発生しました。' };
      }
    }

    function focusables() {
      if (!panel) return [];
      return Array.prototype.slice.call(panel.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (node) { return node.getClientRects().length && !node.closest('[inert]'); });
    }

    function onKeydown(e) {
      if (!isOpen || e.isComposing || e.keyCode === 229) return;
      if (artKey(e)) return;
      e.stopPropagation(); // 背後のゲーム操作へ伝えない
      if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLElement && e.target.closest('button')) { e.preventDefault(); return; }
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === 'Tab') {
        var f = focusables();
        if (f.length === 0) { e.preventDefault(); if (panel) panel.focus(); return; }
        var first = f[0], last = f[f.length - 1], a = document.activeElement;
        var inside = f.indexOf(a) !== -1;
        if (e.shiftKey) {
          if (!inside || a === first) { e.preventDefault(); last.focus(); }
        } else {
          if (!inside || a === last) { e.preventDefault(); first.focus(); }
        }
      }
    }

    function onFocusin(e) {
      if (isOpen && panel && !panel.contains(e.target)) panel.focus();
    }

    function close() {
      if (!isOpen) return;
      closeArt();
      isOpen = false;
      try {
        document.removeEventListener('keydown', onKeydown, true);
        document.removeEventListener('focusin', onFocusin, true);
        if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        overlay = null;
        panel = null;
      } catch (e) {
        logError(e);
      } finally {
        safeCall(opt.onClose);
        if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
        prevFocus = null;
      }
    }

    function safeAlbumContent() {
      try {
        return buildAlbumContent(
          opt.data,
          readHistory(opt.getHistory),
          readEndings(opt.signature, opt.data),
          readMemories(opt.signature),
          function () { return panel; }
        );
      } catch (e) {
        var box = el('div', 'hm-album-content');
        box.appendChild(alertP('表示中にエラーが発生しました：' + (e && e.message ? e.message : pgText("memories.panel_011", "不明なエラー"))));
        return box;
      }
    }

    /* 書出・読込・旧版取込・復旧。表示はすべて textContent、書出は Blob URL（外部アクセスなし） */
    function buildTools(ownerPanel, refreshAlbum) {
      var tools = el('div', 'hm-tools');
      tools.appendChild(el('h4', 'hm-h4', pgText("memories.panel_012", "思い出データの書き出し・読み込み")));
      tools.appendChild(el('p', 'hm-empty', pgText("memories.panel_013", "保存済みの思い出（イベントIDの一覧）だけをJSONファイルにします。画像・Excelは含みません。同じ版のバックアップはそのまま読み込めます。別の版のデータは、現在の物語に存在するイベントIDだけを、件数を確認したうえで追加できます。")));

      var exportBtn = el('button', 'hm-tool-btn', pgText("memories.panel_014", "思い出をJSONで書き出す"));
      exportBtn.type = 'button';
      var importBtn = el('button', 'hm-tool-btn', pgText("memories.panel_015", "思い出をJSONから読み込む"));
      importBtn.type = 'button';
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.hidden = true;
      input.tabIndex = -1;
      input.setAttribute('aria-hidden', 'true');
      var status = el('p', 'hm-status', '');
      status.setAttribute('role', 'status');
      var dyn = el('div', 'hm-tools-extra');

      function isCurrent() { return isOpen && panel === ownerPanel; }

      function setStatus(text, isError) {
        status.className = isError ? 'hm-error' : 'hm-status';
        status.setAttribute('role', isError ? 'alert' : 'status');
        status.textContent = text;
      }

      function askConfirm(msg) {
        try { return window.confirm(msg) === true; } catch (_) { return false; }
      }

      function downloadText(text, filename, mime) {
        var url = URL.createObjectURL(new Blob([text], { type: mime }));
        var a = document.createElement('a');
        a.href = url; // blob: URL（ローカルのみ）
        a.download = filename;
        a.hidden = true;
        tools.appendChild(a);
        try { a.click(); } finally {
          if (a.parentNode === tools) tools.removeChild(a);
          setTimeout(function () {
            try { URL.revokeObjectURL(url); } catch (_) { /* 無視 */ }
          }, 1000);
        }
      }

      function toolBtn(label, handler) {
        var b = el('button', 'hm-tool-btn', label);
        b.type = 'button';
        b.addEventListener('click', function () {
          if (!isCurrent()) return;
          try { handler(); } catch (e) {
            logError(e);
            setStatus(pgText("memories.panel_016", "処理できません：予期しないエラーが発生しました。"), true);
          }
        });
        return b;
      }

      function refreshAll() {
        if (!isCurrent()) return;
        refreshAlbum();
        rebuildDyn();
        if (panel && !panel.contains(document.activeElement)) panel.focus(); // 消えたボタンからフォーカスを戻す
      }

      /* ---- 壊れた現行記録の復旧 ---- */
      function downloadCorruptRaw() {
        var m = readMemories(opt.signature);
        if (!m.corrupt || typeof m.raw !== 'string') {
          setStatus(pgText("memories.panel_017", "現在の記録は壊れていないため、原文のダウンロードは不要です。"), false);
          refreshAll();
          return;
        }
        downloadText(m.raw, RAW_FILENAME, 'text/plain');
        setStatus('壊れた記録の原文（' + m.raw.length + ' 文字）をダウンロード用に書き出しました。記録は変更していません。', false);
      }

      function recoverCorrupt() {
        var m = readMemories(opt.signature);
        if (!m.corrupt || typeof m.raw !== 'string') {
          setStatus(pgText("memories.panel_018", "現在の記録は壊れていないため、復旧は行いませんでした。"), false);
          refreshAll();
          return;
        }
        var raw = m.raw;
        if (!askConfirm(pgText("memories.confirm_recover", "壊れた思い出の記録（{{count}} 文字）の原文を別の保存キーに控えとして保存し、正しく保存できたことを確認できた場合に限り、現在の記録を空に戻します。\n控えは削除されず、この画面からダウンロードできます。先に原文をダウンロードしておくことをおすすめします。\n実行しますか？", {count: raw.length}))) {
          setStatus(pgText("memories.panel_019", "復旧を取り消しました。記録は変更していません。"), false);
          return;
        }
        var key = MEMORY_PREFIX + opt.signature;
        var resetDone = false;
        try {
          var storage = getStorage();
          if (!storage) {
            setStatus(pgText("memories.panel_020", "復旧できません：保存領域（localStorage）を利用できません。元の記録は変更していません。"), true);
            return;
          }
          if (storage.getItem(key) !== raw) {
            setStatus(pgText("memories.panel_021", "復旧を中止しました：確認中に別のタブなどで記録が変更されました。記録は変更していません。"), true);
            refreshAll();
            return;
          }
          var backupKey = '';
          for (var t = 0; t < 5; t++) {
            var cand = RECOVERY_PREFIX + opt.signature + ':' + Date.now() + '-' + (Math.random().toString(36).slice(2, 8) || '0') + t;
            if (storage.getItem(cand) === null) { backupKey = cand; break; }
          }
          if (!backupKey) {
            setStatus(pgText("memories.panel_022", "復旧できません：控え用の保存キーを用意できませんでした。元の記録は変更していません。"), true);
            return;
          }
          try {
            if (!canWrite()) return;
            storage.setItem(backupKey, raw);
          } catch (e) {
            setStatus(pgText("memories.panel_023", "復旧できません：控えを保存できませんでした（容量不足の可能性があります）。元の記録は変更していません。原文のダウンロードをご利用ください。"), true);
            return;
          }
          if (storage.getItem(backupKey) !== raw) {
            try { storage.removeItem(backupKey); } catch (_) { /* 無視 */ }
            setStatus(pgText("memories.panel_024", "復旧できません：控えを読み戻して照合できませんでした（不完全な控えは取り除きました）。元の記録は変更していません。"), true);
            return;
          }
          if (storage.getItem(key) !== raw) {
            setStatus(pgText("memories.panel_025", "復旧を中止しました：控えの保存中に別のタブなどで記録が変更されました。現在の記録は変更していません（作成した控えは残しています）。"), true);
            refreshAll();
            return;
          }
          try {
            if (!canWrite()) return;
            storage.setItem(key, EMPTY_RECORD);
            resetDone = true;
          } catch (e) {
            setStatus(pgText("memories.panel_026", "復旧できません：現在の記録を空に戻せませんでした。元の記録は変更していません（控えは残しています）。"), true);
            refreshAll();
            return;
          }
          setStatus(pgText("memories.panel_027", "原文を控えに保存し、現在の記録を空に戻しました。控えは下の「復旧時の原本控え」からダウンロードできます。"), false);
          refreshAll();
        } catch (e) {
          logError(e);
          setStatus(resetDone
            ? '現在の記録を空に戻しましたが、その後の表示更新でエラーが発生しました。控えは保存済みです。'
            : '復旧を中断しました：保存領域へのアクセス中にエラーが発生しました。現在の記録は空に戻していません。', true);
        }
      }

      /* ---- 旧版（他の署名）の記録の取り込み ---- */
      function importLegacy(sig) {
        var data = opt.data;
        if (sig === opt.signature) return;
        if (!data || !Array.isArray(data.lines)) {
          setStatus(pgText("memories.panel_028", "取り込めません：ゲームデータ（lines）が配列ではないため照合できません。記録は変更していません。"), true);
          return;
        }
        var cur = readMemories(opt.signature);
        if (cur.error) {
          setStatus('取り込めません：' + cur.error + '現在の記録も旧版の記録も変更していません。', true);
          return;
        }
        var storage = getStorage();
        var raw = null;
        try { raw = storage ? storage.getItem(MEMORY_PREFIX + sig) : null; } catch (e) { raw = null; }
        if (raw === null) {
          setStatus(pgText("memories.panel_029", "取り込めません：旧版の記録が見つかりませんでした。記録は変更していません。"), true);
          refreshAll();
          return;
        }
        var chk = checkStoredText(raw);
        if (!chk.ok) {
          setStatus('取り込めません：旧版の記録が壊れています（' + chk.reason + '）。記録は変更していません。', true);
          refreshAll();
          return;
        }
        var c = classify(chk.ids, data, cur.ids);
        if (c.matched.length === 0) {
          setStatus('旧版の記録 ' + chk.ids.length + ' 件に、現在の物語と一致するイベントIDはありませんでした。記録は変更していません。', false);
          return;
        }
        if (c.fresh === 0) {
          setStatus('一致する ' + c.matched.length + ' 件はすべて追加済みです。記録は変更していません。', false);
          return;
        }
        if (!askConfirm(pgText("memories.confirm_legacy", "旧版（{{signature}}…）の思い出 {{total}} 件のうち、\n・現在の物語のイベントIDと一致：{{matched}} 件（うち未追加 {{fresh}} 件）\n・一致せず除外：{{excluded}} 件\n注意：IDが同じでも、旧版と現在とでイベントの内容が異なる場合があります。\n一致した分だけを現在の記録に追加します（旧版の記録は消しません）。よろしいですか？", {signature: sig.slice(0, 12), total: chk.ids.length, matched: c.matched.length, fresh: c.fresh, excluded: c.excluded}))) {
          setStatus(pgText("memories.panel_030", "取り込みを取り消しました。記録は変更していません。"), false);
          return;
        }
        try {
          if (!storage || storage.getItem(MEMORY_PREFIX + sig) !== raw) {
            setStatus(pgText("memories.panel_031", "取り込みを中止しました：旧版の記録が確認後に変更されました。もう一度確認してください。"), true);
            refreshAll(); return;
          }
        } catch (_) { setStatus(pgText("memories.panel_032", "旧版の記録を確認できません。記録は変更していません。"), true); return; }
        var res = mergeMemories(opt.signature, c.matched);
        if (!res.ok) {
          setStatus('取り込めません：' + res.error, true);
          return;
        }
        setStatus('旧版から思い出を ' + res.added + ' 件追加しました（除外 ' + c.excluded + ' 件。旧版の記録はそのまま残しています）。', false);
        refreshAll();
      }

      function rebuildDyn() {
        while (dyn.firstChild) dyn.removeChild(dyn.firstChild);
        try {
          var cur = readMemories(opt.signature);

          if (cur.corrupt) {
            dyn.appendChild(el('h4', 'hm-h4', pgText("memories.panel_033", "壊れた記録の復旧")));
            dyn.appendChild(alertP(pgText("memories.panel_034", "現在の思い出の記録が壊れています。記録は自動では削除・変更しません。原文をダウンロードして保管するか、原文を控えとして保存したうえで記録を空に戻すことができます。")));
            var crow = el('div', 'hm-tool-row');
            crow.appendChild(toolBtn(pgText("memories.panel_035", "壊れた記録の原文をダウンロード"), downloadCorruptRaw));
            crow.appendChild(toolBtn(pgText("memories.panel_036", "原文を控えに保存して記録を空に戻す"), recoverCorrupt));
            dyn.appendChild(crow);
          }

          var keys = listKeys() || [];

          /* 旧版一覧（復旧控えのキーは正規表現に一致しないので含まれない） */
          var legacy = [];
          keys.forEach(function (k) {
            var mm = LEGACY_KEY_RE.exec(k);
            if (mm && mm[1] !== opt.signature) legacy.push(mm[1]);
          });
          if (legacy.length > 0) {
            dyn.appendChild(el('h4', 'hm-h4', pgText("memories.panel_037", "別の版の思い出")));
            dyn.appendChild(el('p', 'hm-empty', 'この端末に別の版の物語の思い出が ' + legacy.length + ' 件見つかりました。自動では取り込みません。取り込む場合は、現在の物語に存在するイベントIDだけを追加します。IDが同じでも内容が異なる場合があります。元の記録は消しません。'));
            if (cur.error) {
              dyn.appendChild(alertP(pgText("memories.panel_038", "現在の記録を読めない／壊れているため、いまは取り込めません。現在の記録は変更しません。")));
            }
            var dataOk = opt.data && Array.isArray(opt.data.lines);
            var ul = el('ul', 'hm-speakers');
            legacy.slice(0, MAX_LISTED).forEach(function (sig) {
              var li = el('li', 'hm-speaker');
              var shortSig = sig.slice(0, 12) + '…';
              var raw = null, chk;
              try { raw = window.localStorage.getItem(MEMORY_PREFIX + sig); } catch (e) { raw = null; }
              chk = raw === null ? { ok: false, ids: [], reason: '読み取れません。' } : checkStoredText(raw);
              if (!chk.ok) {
                li.appendChild(el('span', 'hm-speaker-name', '版 ' + shortSig + '：壊れているため取り込めません（' + chk.reason + '）。データは消していません。'));
              } else if (!dataOk) {
                li.appendChild(el('span', 'hm-speaker-name', '版 ' + shortSig + '：保存 ' + chk.ids.length + ' 件（ゲームデータを照合できません）'));
              } else {
                var c = classify(chk.ids, opt.data, cur.error ? [] : cur.ids);
                li.appendChild(el('span', 'hm-speaker-name', '版 ' + shortSig + '：保存 ' + chk.ids.length + ' 件／一致 ' + c.matched.length + ' 件' + (cur.error ? '' : '（未追加 ' + c.fresh + ' 件）') + '／除外 ' + c.excluded + ' 件'));
                if (!cur.error && c.fresh > 0) {
                  var b = toolBtn(pgText("memories.panel_039", "一致分を取り込む"), function () { importLegacy(sig); });
                  b.setAttribute('aria-label', pgText("memories.legacy_import_aria", "版 {{signature}} の一致分を取り込む", {signature: shortSig}));
                  li.appendChild(b);
                }
              }
              ul.appendChild(li);
            });
            dyn.appendChild(ul);
            if (legacy.length > MAX_LISTED) {
              dyn.appendChild(el('p', 'hm-empty', '（先頭 ' + MAX_LISTED + ' 件のみ表示しています）'));
            }
          }

          /* 復旧時の原本控え */
          var backups = keys.filter(function (k) { return k.indexOf(RECOVERY_PREFIX) === 0; });
          if (backups.length > 0) {
            dyn.appendChild(el('h4', 'hm-h4', pgText("memories.panel_040", "復旧時の原本控え")));
            dyn.appendChild(el('p', 'hm-empty', pgText("memories.panel_041", "復旧の際に保存した、壊れていた記録の原文です。自動では削除しません。ファイルとしてダウンロードできます。")));
            var bl = el('ul', 'hm-speakers');
            backups.slice(0, MAX_LISTED).forEach(function (k, idx) {
              var li = el('li', 'hm-speaker');
              var when = '';
              var tm = /:(\d{10,16})-[0-9a-z]+$/.exec(k);
              if (tm) {
                try { when = new Date(Number(tm[1])).toLocaleString(); } catch (e) { when = ''; }
              }
              var len = null;
              try {
                var v = window.localStorage.getItem(k);
                if (typeof v === 'string') len = v.length;
              } catch (e) { len = null; }
              var mine = k.indexOf(RECOVERY_PREFIX + opt.signature + ':') === 0;
              li.appendChild(el('span', 'hm-speaker-name', len === null ? (mine ? pgText("memories.backup_unreadable", "控え {{number}}{{when}}：読み取れません", {number: idx + 1, when: when ? '（' + when + '）' : ''}) : pgText("memories.backup_other_unreadable", "控え {{number}}{{when}}［別の版］：読み取れません", {number: idx + 1, when: when ? '（' + when + '）' : ''})) : (mine ? pgText("memories.backup_length", "控え {{number}}{{when}}：{{length}} 文字", {number: idx + 1, when: when ? '（' + when + '）' : '', length: len}) : pgText("memories.backup_other_length", "控え {{number}}{{when}}［別の版］：{{length}} 文字", {number: idx + 1, when: when ? '（' + when + '）' : '', length: len}))));
              var b = toolBtn(pgText("memories.panel_044", "原文をダウンロード"), function () {
                var raw = null;
                try { raw = window.localStorage.getItem(k); } catch (e) { raw = null; }
                if (typeof raw !== 'string') {
                  setStatus(pgText("memories.panel_045", "控えを読み取れませんでした。"), true);
                  return;
                }
                downloadText(raw, RAW_FILENAME, 'text/plain');
                setStatus('控えの原文（' + raw.length + ' 文字）を書き出しました。控えは残しています。', false);
              });
              b.setAttribute('aria-label', pgText("memories.backup_download_aria", "控え {{number}} の原文をダウンロード", {number: idx + 1}));
              li.appendChild(b);
              bl.appendChild(li);
            });
            dyn.appendChild(bl);
          }
        } catch (e) {
          logError(e);
          dyn.appendChild(alertP(pgText("memories.panel_046", "旧版・復旧の一覧を表示できません。記録は変更していません。")));
        }
      }

      exportBtn.addEventListener('click', function () {
        try {
          var m = readMemories(opt.signature);
          if (m.error) {
            setStatus('書き出せません：' + m.error + (m.corrupt ? pgText("memories.panel_047", "「壊れた記録の原文をダウンロード」をご利用ください。") : ''), true);
            return;
          }
          /* 未登録IDも落とさずそのまま書き出す */
          var text = JSON.stringify({ format: EXPORT_FORMAT, schema: 1, signature: opt.signature, ids: m.ids });
          downloadText(text, EXPORT_FILENAME, 'application/json');
          var unknown = countUnknown(m.ids, opt.data);
          setStatus('保存済みの思い出 ' + m.ids.length + ' 件を書き出しました' + (unknown > 0 ? '（現在の物語にないID ' + unknown + ' 件を含みます）' : '') + '。画像・Excelは含みません。', false);
        } catch (e) {
          logError(e);
          setStatus(pgText("memories.panel_048", "書き出せません：ファイルの作成に失敗しました。"), true);
        }
      });

      function handleImportText(text) {
        if (!isCurrent()) return;
        try {
          var parsed = parseImportText(text, opt.signature);
          if (!parsed.ok) {
            setStatus('読み込めません：' + parsed.error + '既存の記録は変更していません。', true);
            return;
          }
          var current = readMemories(opt.signature);
          if (current.error) {
            setStatus('読み込めません：' + current.error + '既存の記録は変更していません。', true);
            return;
          }
          var have = Object.create(null);
          current.ids.forEach(function (id) { have[id] = true; });
          var toAdd, msg, excluded = 0;

          if (parsed.sameSignature) {
            /* 現在の版のバックアップ：未登録IDも元データとして保持する */
            toAdd = parsed.ids;
            var fresh = toAdd.filter(function (id) { return have[id] !== true; });
            if (fresh.length === 0) {
              setStatus(pgText("memories.panel_049", "新しい思い出はありませんでした。記録は変更していません。"), false);
              return;
            }
            var unknownFresh = countUnknown(fresh, opt.data);
            msg = unknownFresh > 0 ? pgText("memories.confirm_import_same_unknown", "ファイルの思い出 {{total}} 件のうち、新しい {{fresh}} 件を現在の記録に追加します。\nうち {{unknown}} 件は現在の物語に存在しないIDですが、同じ版のバックアップのため保持します（表示はされません）。\n画像・Excelは含まれません。よろしいですか？", {total: parsed.ids.length, fresh: fresh.length, unknown: unknownFresh}) : pgText("memories.confirm_import_same", "ファイルの思い出 {{total}} 件のうち、新しい {{fresh}} 件を現在の記録に追加します。\n画像・Excelは含まれません。よろしいですか？", {total: parsed.ids.length, fresh: fresh.length});
          } else {
            /* 別の版：現在の物語に存在するIDだけ */
            if (!opt.data || !Array.isArray(opt.data.lines)) {
              setStatus(pgText("memories.panel_050", "読み込めません：別の版のデータですが、ゲームデータ（lines）が配列ではないため照合できません。既存の記録は変更していません。"), true);
              return;
            }
            var c = classify(parsed.ids, opt.data, current.ids);
            excluded = c.excluded;
            toAdd = c.matched;
            if (c.matched.length === 0) {
              setStatus('別の版のデータです。' + parsed.ids.length + ' 件の中に現在の物語と一致するイベントIDはありませんでした。記録は変更していません。', false);
              return;
            }
            if (c.fresh === 0) {
              setStatus('別の版のデータです。一致する ' + c.matched.length + ' 件はすべて追加済みでした（除外 ' + c.excluded + ' 件）。記録は変更していません。', false);
              return;
            }
            msg = pgText("memories.confirm_import_other", "これは別の版の物語の思い出データです。ファイルの {{total}} 件のうち、\n・現在の物語のイベントIDと一致：{{matched}} 件（うち未追加 {{fresh}} 件）\n・一致せず除外：{{excluded}} 件\n注意：IDが同じでも、版によってイベントの内容が異なる場合があります。画像・Excelは含まれません。\n一致した分だけを現在の記録に追加します。よろしいですか？", {total: parsed.ids.length, matched: c.matched.length, fresh: c.fresh, excluded: c.excluded});
          }

          if (!askConfirm(msg)) {
            setStatus(pgText("memories.panel_051", "読み込みを取り消しました。記録は変更していません。"), false);
            return;
          }
          var res = mergeMemories(opt.signature, toAdd); // 確認後に現在値を再読込して和集合
          if (!res.ok) {
            setStatus('読み込めません：' + res.error, true);
            return;
          }
          setStatus('思い出を ' + res.added + ' 件追加しました' + (parsed.sameSignature ? '' : '（別の版のため ' + excluded + ' 件は除外）') + '。', false);
          refreshAll();
        } catch (e) {
          logError(e);
          setStatus(pgText("memories.panel_052", "読み込めません：予期しないエラーが発生しました。"), true);
        }
      }

      importBtn.addEventListener('click', function () {
        try { input.click(); } catch (e) {
          logError(e);
          setStatus(pgText("memories.panel_053", "読み込めません：ファイル選択を開けませんでした。"), true);
        }
      });

      input.addEventListener('change', function () {
        var file = null;
        try {
          file = input.files && input.files[0] ? input.files[0] : null;
          input.value = ''; // 同じファイルを再選択できるようにする
        } catch (e) { logError(e); }
        if (!file) return;
        try {
          if (typeof file.size !== 'number' || file.size > MAX_IMPORT_BYTES) {
            setStatus(pgText("memories.panel_054", "読み込めません：ファイルが大きすぎます（上限 256KB）。既存の記録は変更していません。"), true);
            return;
          }
          var reader = new FileReader();
          reader.onerror = function () {
            if (!isCurrent()) return;
            setStatus(pgText("memories.panel_055", "読み込めません：ファイルを読めませんでした。既存の記録は変更していません。"), true);
          };
          reader.onload = function () {
            handleImportText(typeof reader.result === 'string' ? reader.result : null);
          };
          reader.readAsText(file);
        } catch (e) {
          logError(e);
          setStatus(pgText("memories.panel_056", "読み込めません：ファイルを読めませんでした。既存の記録は変更していません。"), true);
        }
      });

      var row = el('div', 'hm-tool-row');
      row.appendChild(exportBtn);
      row.appendChild(importBtn);
      row.appendChild(input);
      tools.appendChild(row);
      tools.appendChild(status);
      tools.appendChild(dyn);
      rebuildDyn();
      return tools;
    }

    function build() {
      var titleId = 'hm-title-' + (++uid);
      var ov = el('div', 'hm-overlay');
      var p = el('div', 'hm-panel');
      p.setAttribute('role', 'dialog');
      p.setAttribute('aria-modal', 'true');
      p.setAttribute('aria-labelledby', titleId);
      p.tabIndex = -1;

      var head = el('div', 'hm-header');
      var h2 = el('h2', 'hm-title', pgText("memories.panel_057", "思い出と記録"));
      h2.id = titleId;
      var btn = el('button', 'hm-close', pgText("memories.panel_058", "閉じる"));
      btn.type = 'button';
      btn.addEventListener('click', close);
      head.appendChild(h2);
      head.appendChild(btn);
      p.appendChild(head);

      var body = el('div', 'hm-body');
      body.tabIndex = 0;
      body.setAttribute('role', 'region');
      body.setAttribute('aria-label', pgText("memories.panel_059", "思い出アルバムと今回の記録"));

      /* アルバム：見出し＋本体（差し替え可能）＋書出・読込 */
      var albumSec = el('section', 'hm-section');
      albumSec.appendChild(el('h3', 'hm-h3', pgText("memories.panel_060", "思い出アルバム")));
      var content = safeAlbumContent();
      albumSec.appendChild(content);
      try {
        albumSec.appendChild(buildTools(p, function () {
          var next = safeAlbumContent();
          if (content.parentNode === albumSec) albumSec.replaceChild(next, content);
          content = next;
        }));
      } catch (e) {
        albumSec.appendChild(alertP('書き出し・読み込み機能を表示できません：' + (e && e.message ? e.message : pgText("memories.panel_061", "不明なエラー"))));
      }
      body.appendChild(albumSec);

      try {
        body.appendChild(buildRecord(opt.data, readHistory(opt.getHistory)));
      } catch (e) {
        body.appendChild(alertP('表示中にエラーが発生しました：' + (e && e.message ? e.message : pgText("memories.panel_062", "不明なエラー"))));
      }
      p.appendChild(body);
      ov.appendChild(p);

      ov.addEventListener('pointerdown', function (e) {
        downOnBackdrop = (e.target === ov);
        e.stopPropagation();
      });
      ov.addEventListener('pointerup', function (e) {
        var hit = downOnBackdrop && e.target === ov;
        downOnBackdrop = false;
        e.stopPropagation();
        if (hit) close();
      });
      ov.addEventListener('pointercancel', function () { downOnBackdrop = false; });
      ['click', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'wheel'].forEach(function (t) {
        ov.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true });
      });

      return { overlay: ov, panel: p, closeBtn: btn };
    }

    function open() {
      if (isOpen) return;
      isOpen = true;
      downOnBackdrop = false;
      prevFocus = document.activeElement;
      safeCall(opt.onOpen);
      try {
        var b = build();
        overlay = b.overlay;
        panel = b.panel;
        document.body.appendChild(overlay);
        document.addEventListener('keydown', onKeydown, true);
        document.addEventListener('focusin', onFocusin, true);
        b.closeBtn.focus();
      } catch (e) {
        logError(e);
        close(); // 失敗しても onClose で AUTO を再開させる
      }
    }

    function seenEvents() { return collectSeenEvents(opt.data, readHistory(opt.getHistory), readEndings(opt.signature, opt.data), readMemories(opt.signature)); }
    return { open: open, recordEvent: recordEvent, seenEvents: seenEvents };
  }

  window.HouseMemories = Object.freeze({ create: create });
})();
