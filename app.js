(() => {
  'use strict';
  const text = (key, fallback, vars = {}) => {
    if (window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };
  if (window.PgSystem && typeof window.PgSystem.applyTextAttributes === 'function') window.PgSystem.applyTextAttributes(document);
  document.querySelectorAll('[data-pg-aria-label], [data-pg-title]').forEach(node => {
    for (const attr of ['aria-label', 'title']) { const key = node.getAttribute('data-pg-' + attr); if (key) node.setAttribute(attr, text(key, node.getAttribute(attr) || '')); }
  });
  const $ = id => document.getElementById(id);
  const sys = (key, fallback) => window.PgSystem && typeof window.PgSystem.get === 'function' ? window.PgSystem.get(key, fallback) : fallback;
  const enabled = {
    back: sys('enable_back', true), progress: sys('enable_progress', true),
    view: sys('enable_view', true), auto: sys('enable_auto', true),
    memories: sys('enable_memories', true), endings: sys('enable_endings', true), history: sys('enable_history', true),
    stats: sys('enable_stats', true), map: sys('enable_map', true), slideshow: sys('enable_slideshow', true), quick: sys('enable_quick', true), settei: sys('enable_settei', true), side: sys('enable_side', true)
  };
  for (const [flag, ids] of Object.entries({back:['previousButton'],progress:['readerProgress'],view:['viewButton'],auto:['autoButton'],memories:['memoriesButton','titleMemoriesButton','endMemoriesButton'],endings:['galleryButton','titleGalleryButton','endGalleryButton'],history:['historyButton']}))
    if (!enabled[flag]) ids.forEach(id => { $(id).hidden = true; });
  const data = window.GAME_DATA;
  const fail = message => { $('errorText').textContent = message;
$('errorScreen').hidden = false;
};
  if (!data || !['settings', 'characters', 'images', 'lines', 'choices'].every(key => Array.isArray(data[key]))) {
    fail(text("error.data", "data.js のゲームデータを確認してください。"));
    return;
  }
  const missingModule = ['PgEvent', 'PgView', 'PgReader', 'PgKeys', 'PgMeta', 'PgAdvice', 'PgFullAuto'].find(name => !window[name]);
  if (missingModule) {
    fail(text("error.module", "{{module}} を読み込めませんでした。ゲームのファイルを確認してください。", {module: missingModule}));
    return;
  }
  const readerProgress = window.PgReader.prepareProgress(data);
  const settings = Object.fromEntries(data.settings.map(item => [String(item.key), item.value]));
  const characters = new Map(data.characters.map(item => [String(item.id), item]));
  const displayText = value => String(value ?? '').replace(/\{\{([^{}]+)\}\}/g, (token, id) => characters.has(id) ? String(characters.get(id).name ?? '') : token);
  const images = new Map(data.images.map(item => [String(item.id), item]));
  const lines = new Map(data.lines.map(item => [String(item.id), item]));
  const choices = new Map();
  for (const item of data.choices) {
    const key = String(item.line_id);
    if (!choices.has(key)) choices.set(key, []);
    choices.get(key).push(item);
  }
  const setting = (key, fallback) => settings[key] === undefined || settings[key] === '' ? fallback : settings[key];
  const numberSetting = (key, fallback) => { const n = Number(setting(key, fallback));
return Number.isFinite(n) ? n : fallback;
};
  const min = numberSetting('affection_min', 0), max = numberSetting('affection_max', 100);
  const startId = String(setting('start_id', ''));
  const residents = data.characters.filter(item => String(item.id) !== 'hero');
  const state = { line: null, affection: {}, auto: false, timer: null, active: false, overlay: false, background: '', history: [] };
  let readerCursor = null;
  let skipping = false, skipWasRead = false, readTimer = null, undoChoice = null, undoRemaining = 0;
  let manualSaved = null, discardCarry = false;
  const canWrite = () => !window.PgBackup || typeof window.PgBackup.guard !== 'function' || window.PgBackup.guard();
  const readKey = 'sharehouse-read-v1';
  let readLines = new Set();
  const updateMode = () => {
    $('modeStatus').textContent = fullOn() ? text('mode.fullauto', '全オート動作中') : skipping ? text('mode.skip', '既読スキップ中') : state.auto ? text('mode.auto', 'AUTO 動作中') : text('mode.manual', '手動');
    $('skipButton').setAttribute('aria-pressed', String(skipping));
    $('undoChoiceButton').hidden = readerCursor !== null || !undoChoice || undoRemaining <= 0 || fullOn() || skipping || !sys('enable_undo_choice', true);
    $('skipButton').querySelector('span:last-child').textContent = skipping ? text('auto.on', 'ON') : text('auto.off', 'OFF');
  };
  const stopSkip = reason => { if (!skipping) return; skipping = false; clearTimer(); persistAuto(true); flushRead(); updateMode(); if (reason) window.PgKeys.announce(reason); };
  const flushRead = () => { if (readTimer !== null) { clearTimeout(readTimer); readTimer = null; } if (backupRestored || !readDirty || !canWrite()) return; try { if (storage) { storage.setItem(readKey, JSON.stringify({version:1,signature:saveKit.signature,lines:[...readLines]})); readDirty = false; } } catch (_) {} };
  let readDirty = false, backupRestored = false, stats = null, audio = null, typewriter = null, quick = null, slideshow = null, settei = null, side = null;
  let renderGeneration = 0;
  let achieve = null;
  let complete = null;
  let shortcut = null;
  let refreshNotes = null;
  const markRead = id => {
    if (stats && canWrite() && !backupRestored) stats.recordLine(id);
    if (readLines.has(id)) return;
    readLines.add(id); readDirty = true;
    if (readTimer !== null) return;
    readTimer = setTimeout(flushRead, (fullOn() || skipping) ? 5000 : 1000);
  };

  let saveKit;
  try { saveKit = window.ShareSave.create(data);
} catch (error) { fail(text("error.save_init", "セーブ機能の初期化に失敗しました。") + (error?.message || text("error.check_data", "ゲームデータを確認してください。")));
return;
}
  let storage = null;
  try { storage = window.localStorage; } catch (_) { /* メモリ上で利用する */ }
  // HouseExtras は実績IDの読み取りAPIを公開していない。
  const meta = window.PgMeta.create({signature: saveKit.signature, storage, data});
  try { const saved = JSON.parse(storage && storage.getItem(readKey)); if (saved && saved.version === 1 && saved.signature === saveKit.signature && Array.isArray(saved.lines)) readLines = new Set(saved.lines.filter(id => typeof id === 'string' && lines.has(id))); } catch (_) {}
  const model = window.PgAdvice.analyze(data);
  // 保護失効後は部品内の遅延書込みも遮断する。
  const guardedStorage = {getItem: key => { if (!storage) throw new Error('storage'); return storage.getItem(key); }, setItem: (key, value) => { if (!storage || backupRestored || !canWrite()) throw new Error('storage'); storage.setItem(key,value); }, removeItem: key => { if (!storage || backupRestored || !canWrite()) throw new Error('storage'); storage.removeItem(key); }};
  if (enabled.stats && window.PgStats && typeof window.PgStats.create === 'function') stats = window.PgStats.create({storage: guardedStorage, signature:saveKit.signature});
  setInterval(() => { if (stats && state.active && !document.hidden && !state.overlay && !backupRestored && canWrite()) stats.tick(1); }, 1000);
  const flushStats = () => { if (stats && !backupRestored && canWrite()) stats.flush(); };
  const featureSettings = {
    enable_carry: sys('enable_carry', true), enable_chosen_mark: sys('enable_chosen_mark', true),
    enable_fullauto: sys('enable_fullauto', true), carry_mode: sys('carry_mode', 'keep'),
    carry_bonus: sys('carry_bonus', 0), fullauto_speed: sys('fullauto_speed', 0.3),
    fullauto_policy: sys('fullauto_policy', 'unseen_first'), fullauto_max_laps: sys('fullauto_max_laps', 40),
    fullauto_prefer_unchosen: sys('fullauto_prefer_unchosen', true),
    enable_hints: sys('enable_hints', true), advice_spoiler_level: sys('advice_spoiler_level', 1)
  };
  $('carryButton').hidden = !featureSettings.enable_carry;
  $('fullAutoButton').hidden = !featureSettings.enable_fullauto;
  let guide = null, controller = null, automaticAction = false, currentCarry = null;
  const fullOn = () => !!controller && controller.isOn();
  const bond = window.PgBond && typeof window.PgBond.mount === 'function' ? window.PgBond.mount({game: $('game'), dialogue: $('dialogue'), data, settings: sys, text, storage, getState: () => ({active: state.active, lineId: state.line ? String(state.line.id) : '', affection: state.affection, mode: fullOn() ? 'fullauto' : skipping ? 'skip' : state.auto ? 'auto' : 'manual'})}) : null;
  const recap = window.PgRecap && typeof window.PgRecap.mount === 'function' ? window.PgRecap.mount({screen: $('endingScreen'), data, model, meta, text, storage, settings: (key, fallback) => Object.hasOwn(featureSettings, key) ? featureSettings[key] : sys(key, fallback), getState: () => ({lineId: state.line ? String(state.line.id) : '', affection: state.affection, history: state.history, carry: currentCarry}), available: () => ({achieve: !!(achieve && achieve.enabled), settei: !$('titleSetteiButton').hidden, side: !$('titleSideButton').hidden}), actions: {startNextLap: mode => startNextLap(mode), achieve: () => { if (achieve) achieve.open(); }, settei: () => openSettei(), side: () => openSide()}}) : null;
  const updateLap = () => { const lap = meta.lap(); $('lapLabel').hidden = lap < 2; $('lapLabel').textContent = text('lap.label', '{{n}} 周目', {n: lap}); };
  const guideState = () => ({lineId: readerCursor !== null ? String(state.history[readerCursor]?.id || '') : state.line ? String(state.line.id) : '',
    line: readerCursor !== null ? lines.get(String(state.history[readerCursor]?.id)) : state.line,
    affection: state.affection, history: state.history, lap: meta.lap(), carry: currentCarry,
    fullAuto: fullOn(), viewing: readerCursor !== null, meta});
  const collectionOverview = () => window.PgAdvice.overview(model, guideState());
  updateLap();
  let autoRevision = null, autoConflict = false, storageUnavailable = false;
  const notifyAuto = (error, label = text("notice.auto_unavailable", "自動保存を利用できません。")) => { $('saveNotice').dataset.kind = 'warning';
$('saveNoticeText').textContent = text("notice.prefix", "注意：") + label + (error?.message || text("notice.check_storage", "保存領域を確認してください。"));
$('saveNotice').hidden = false;
};
  const snapshotNow = () => state.active && state.line ? {lineId:String(state.line.id),affection:{...state.affection},background:state.background,history:state.history.map(x=>({...x}))} : null;
  const originalSave = saveKit.save.bind(saveKit);
  saveKit.save = (...args) => { const result = originalSave(...args); manualSaved = JSON.stringify(snapshotNow()); if (audio) audio.playSe('save'); return result; };
  const hasUnsaved = () => !!snapshotNow() && JSON.stringify(snapshotNow()) !== manualSaved;
  let lastAutoSave = 0, pendingAutoTimer = null;
  const persistAuto = (force = false) => { const snap = snapshotNow();
 if (backupRestored || !snap || autoConflict || !canWrite()) return;
 const automatic = fullOn() || skipping, next = lines.get(String(state.line.next || ''));
 const beforeChoice = !!next && (next.type === 'choice' || (next.type === 'check' && [next.next, next.else_next].some(id => lines.get(String(id))?.type === 'choice')));
 if (!window.PgReader.shouldPersist({automatic, elapsed: Date.now() - lastAutoSave, lineType: state.line.type, beforeChoice, force})) {
   if (pendingAutoTimer === null) pendingAutoTimer = setTimeout(() => { pendingAutoTimer = null; persistAuto(true); flushRead(); }, Math.max(0, 5000 - (Date.now() - lastAutoSave)));
   return;
 }
 if (pendingAutoTimer !== null) { clearTimeout(pendingAutoTimer); pendingAutoTimer = null; }
 try { autoRevision = saveKit.saveAuto(snap, {expectedRevision:autoRevision}); lastAutoSave = Date.now(); manualSaved = JSON.stringify(snap);
} catch(error) { autoConflict = true;
$('autoWarning').hidden = false;
notifyAuto(new Error((error?.message || text("notice.check_storage", "保存領域を確認してください。")) + text("notice.auto_stopped", " 自動保存を停止しました。手動保存してから再読み込みしてください。")));
 if (fullOn()) controller.stop('error');
} };
  const addHistory = item => { state.history.push(item);
    while (state.history.length > sys('history_limit', 1000) || JSON.stringify(state.history).length > 200000) {
      // End-of-route recaps still need the three answers after a long epilogue.
      const firstLine = state.history.findIndex((entry, i) => entry.type === 'line' && i < state.history.length - 1);
      state.history.splice(firstLine < 0 ? 0 : firstLine, 1);
    }
};
  let eventKey = null, eventGeneration = 0;
  const setUnderlayInert = value => { document.querySelector('.topbar').inert = value;
$('dialogue').inert = value;
$('eventImageOnly').inert = value;
};
  const imagePath = reference => {
    if (reference === null || reference === undefined || reference === '') return '';
    const image = images.get(String(reference));
    const path = String(image ? (image.path || '') : reference);
    if (!path || path !== path.trim() || /[\u0000-\u001f\u007f\\]/.test(path) || /^[a-zA-Z][a-zA-Z0-9+.\-]*:/.test(path) || path[0] === '/') return '';
    try {
      const decoded = decodeURIComponent(path);
      if (/[\u0000-\u001f\u007f\\]/.test(decoded) || decoded.split('/').some(part => part === '..')) return '';
      const base = new URL('.', document.baseURI), resolved = new URL(path, base);
      return resolved.protocol === base.protocol && resolved.origin === base.origin && resolved.pathname.startsWith(base.pathname) && !resolved.search && !resolved.hash ? path : '';
    } catch (_) { return '';
}
  };
  const preloadSeen = new Set(), preloadQueue = []; let preloadActive = 0;
  const pumpPreload = () => { while (preloadActive < 6 && preloadQueue.length) {
    const path = preloadQueue.shift(); preloadActive++; const img = new Image();
    img.onload = img.onerror = () => { img.onload = img.onerror = null; preloadActive--; pumpPreload(); };
    try { img.src = path; } catch (_) { preloadActive--; }
  } };
  const preloadNext = line => {
    if (sys('enable_preload', true) !== true) return;
    const raw = sys('preload_depth', 2), depth = Number.isInteger(raw) && raw >= 1 && raw <= 3 ? raw : 2;
    for (const candidate of window.PgReader.upcomingImages(lines, choices, {images, characters}, line.id, depth)) {
      const path = imagePath(candidate); if (path && !preloadSeen.has(path)) { preloadSeen.add(path); preloadQueue.push(path); }
    }
    pumpPreload();
  };
  const clearTimer = () => { if (state.timer !== null) clearTimeout(state.timer);
state.timer = null;
};
  const updateAuto = () => {
    updateMode();
    $('autoButton').setAttribute('aria-pressed', String(state.auto));
    $('autoButton').querySelector('span:last-child').textContent = state.auto ? text("auto.on", "ON") : text("auto.off", "OFF");
  };
  const stopAuto = reason => { const wasAuto = state.auto;
state.auto = false;
clearTimer();
updateAuto();
if (wasAuto && reason) window.PgKeys.announce(text("auto.stopped", "AUTO OFF：{{reason}}", {reason}));
};
  const scheduleAuto = () => {
    clearTimer();
    if (document.hidden || state.overlay || !state.line) return;
    if (fullOn()) {
      if (!state.active && $('endingScreen').hidden) return;
      const seconds = Number(featureSettings.fullauto_speed);
      const delay = Number.isFinite(seconds) ? Math.max(0.1, Math.min(10, seconds)) * 1000 : 300;
      state.timer = setTimeout(() => { state.timer = null; controller.tick(); if (fullOn() && state.timer === null) scheduleAuto(); }, delay);
      return;
    }
    if (skipping) {
      if (!state.active || state.line.type !== 'line' || !skipWasRead) { stopSkip(text('skip.stopped_unread', '未読の文章・選択肢・結末でスキップを停止しました。')); return; }
      state.timer = setTimeout(() => { state.timer = null; advance(); }, 50);
      return;
    }
    if (!state.auto || !state.active || (typewriter && typewriter.isTyping())) return;
    if (state.line.type === 'choice') { window.PgKeys.announce(text("auto.paused_choice", "AUTO ON：選択肢で一時停止中"));
return;
}
    const delay = window.PgReader.autoDelay({textLength: displayText(state.line.text).length, settings: {base: numberSetting('auto_base_ms', 1500), char: numberSetting('auto_char_ms', 75), max: numberSetting('auto_max_ms', 7000)}, choice: viewPanel.getAutoSpeed()});
    state.timer = setTimeout(() => { state.timer = null;
advance();
}, Math.max(0, delay));
  };
  const eventView = window.PgEvent.create({
    canEnter: () => state.active && !state.overlay,
    onEnter: () => { if (fullOn()) controller.stop('user'); stopSkip(); window.PgKeys.clearNotice(); state.overlay = 'event-image';
clearTimer();
if (state.auto) window.PgKeys.announce(text("auto.paused_image", "AUTO 一時停止：画像のみ"));
},
    onExit: () => { if (state.overlay === 'event-image') { state.overlay = false;
scheduleAuto();
} }
  });
  const reset = () => {
    viewPanel.close({ restoreFocus: false });
    window.PgKeys.clearNotice();
    readerCursor = null;
stopSkip(); undoChoice = null; undoRemaining = 0; manualSaved = null;
clearTimer();
state.auto = false;
updateAuto();
state.active = true;
state.overlay = false;
state.line = null;
state.background = '';
state.history = [];
    state.affection = Object.fromEntries(residents.map(person => [String(person.id), numberSetting('initial_affection', 0)]));
    currentCarry = meta.takeCarry();
    if (achieve) achieve.check();
    if (discardCarry) { currentCarry = null; discardCarry = false; }
    if (currentCarry) for (const id of Object.keys(state.affection)) if (Object.hasOwn(currentCarry, id)) state.affection[id] = currentCarry[id];
    if (recap) recap.begin(state.affection, 0);
    updateLap();
    if ($('titleBackup')) $('titleBackup').open = false;
    $('titleScreen').hidden = true;
$('endingScreen').hidden = true;
$('residentsOverlay').hidden = true;
setUnderlayInert(false);
    showLine(startId);
    if (shortcut) shortcut.started();
    $('dialogue').focus({ preventScroll: true });
  };
  const paintBackground = id => {
    const path = imagePath(id), el = $('background');
    const styles = window.PgReader.imageStyles(id, 'background');
    const image = path ? `url(${JSON.stringify(path)})` : '';
    if (el.dataset.pgBackground !== image) { el.style.backgroundImage = image; el.dataset.pgBackground = image; }
    if (el.style.backgroundSize !== (styles.backgroundSize || '')) el.style.backgroundSize = styles.backgroundSize || '';
    if (el.style.backgroundPosition !== (styles.backgroundPosition || '')) el.style.backgroundPosition = styles.backgroundPosition || '';
  };
  const showBackground = line => {
    if (line.background) state.background = String(line.background);
    paintBackground(state.background);
  };
  const showCast = line => {
    const stage = $('stage');
    stage.classList.toggle('ensemble', Boolean(line.slots));
    const ids = [...new Set(String(line.cast || '').split(',').map(s => s.trim()).filter(Boolean))].filter(id => characters.has(id));
    const existing = new Map([...stage.querySelectorAll('.portrait')].map(img => [img.dataset.castId, img]));
    const wanted = [];
    ids.forEach((id, index) => {
      const person = characters.get(id), active = id === String(line.speaker || '');
      const smiling = line.expressions ? line.expressions[id] === 'smile' : active;
      const imageId = smiling && person.smile ? person.smile : person.portrait, path = imagePath(imageId);
      if (!path) return;
      const placement = window.PgReader.imageStyles(imageId, 'cast');
      let img = existing.get(id);
      if (!img) { img = document.createElement('img'); img.dataset.castId = id; img.alt = ''; img.addEventListener('error', () => { img.hidden = true; }); }
      if (img.dataset.imagePath !== path) { img.dataset.imagePath = path; img.hidden = false; img.src = path; }
      img.className = 'portrait' + (active ? ' active' : '');
      img.style.left = `${(line.slots?.[id] ?? (ids.length === 1 ? 50 : 20 + index * 60 / (ids.length - 1))) + (placement.offsetX || 0)}%`;
      img.style.transform = placement.scale ? `translateX(-50%) scale(${placement.scale})` : 'translateX(-50%)';
      img.style.transformOrigin = placement.scale ? 'center bottom' : '';
      img.style.translate = placement.offsetY ? `0 ${placement.offsetY}dvh` : '';
      wanted.push(img);
    });
    for (const img of [...stage.children]) if (!wanted.includes(img)) img.remove();
    wanted.forEach((img, index) => { if (stage.children[index] !== img) stage.insertBefore(img, stage.children[index] || null); });
  };
  const showEvent = line => {
    const frame = $('eventFrame'), img = $('eventImage'), placeholder = $('eventPlaceholder');
    frame.hidden = !line.event;
    const placement = window.PgReader.imageStyles(line.event, 'event', sys('event_image_fit', 'cover'));
    img.style.objectFit = placement.objectFit || '';
    img.style.objectPosition = placement.objectPosition || '';
    if (!line.event) { eventGeneration++;
eventKey = null;
img.removeAttribute('src');
img.hidden = true;
placeholder.hidden = false;
eventView.sync();
return;
}
    const path = imagePath(line.event), key = path;
    if (eventKey === key) { eventView.sync();
return;
}
    eventKey = key;
const generation = ++eventGeneration;
    img.hidden = true;
placeholder.hidden = false;
img.removeAttribute('src');
    eventView.sync();
    if (!path) return;
    const loader = new Image();
    loader.onload = () => { if (generation === eventGeneration) { img.onerror = () => { if (generation === eventGeneration) { eventKey = null;
img.hidden = true;
placeholder.hidden = false;
eventView.sync();
} };
img.src = path;
img.hidden = false;
placeholder.hidden = true;
eventView.sync();
} };
    loader.onerror = () => { if (generation === eventGeneration) { eventKey = null;
img.hidden = true;
placeholder.hidden = false;
eventView.sync();
} };
    loader.src = path;
  };
  const renderReader = (line, viewing = false, entry = null) => {
    $('autoButton').disabled = viewing || fullOn();
    $('undoChoiceButton').hidden = viewing || !undoChoice || undoRemaining <= 0 || fullOn() || skipping || !sys('enable_undo_choice', true);
    if (viewing) {
      paintBackground(window.PgReader.backgroundAt(state.history, lines, readerCursor));
    } else showBackground(line);
    showCast(line);
showEvent(line);
    // 場面名の先頭が内部の人物 id（『c1・第1章』）のときは、人物の名前に置き換えて見せる（『朝倉 美緒・第1章』）。
    const sceneName = String(line.scene || ''), sceneMatch = sceneName.match(/^([^・:：]+)([・:：].*)$/), scenePerson = sceneMatch && characters.get(sceneMatch[1]);
    $('sceneLabel').textContent = (scenePerson ? String(scenePerson.name || sceneMatch[1]) + sceneMatch[2] : sceneName) || text("top.scene_default", "STORY");
    $('speaker').textContent = entry ? entry.speaker : (characters.get(String(line.speaker || ''))?.name || '');
    const characterStyle = window.PgSystem && typeof window.PgSystem.character === 'function' ? window.PgSystem.character(String(line.speaker || '')) : null;
    $('speaker').style.backgroundColor = characterStyle && characterStyle.color || '';
    const body = entry ? entry.text : displayText(line.text);
    ++renderGeneration;
    if (typewriter && !viewing && !fullOn() && !skipping && viewPanel.getTypewriterSpeed() > 0) typewriter.show(body);
    else { if (typewriter) typewriter.cancel(); $('dialogueText').textContent = body; $('dialogueText').setAttribute('aria-label', dialogueLabel); }
    if (!viewing && audio) audio.onLine(line);
    $('dialogueText').scrollTop = 0;
    $('choices').scrollTop = 0;
    $('choices').replaceChildren();
    $('dialogue').classList.toggle('has-choices', line.type === 'choice');
    const nextButton = $('nextButton');
    if (!viewing && line.type === 'choice' && document.activeElement === nextButton) $('dialogue').focus({ preventScroll: true });
    nextButton.hidden = !viewing && line.type === 'choice';
    nextButton.disabled = !viewing && line.type === 'choice';
    nextButton.textContent = !viewing && line.type === 'end' ? text("reader.result", "結果を見る") : text("reader.next", "次へ");
    $('lineHint').textContent = line.type === 'choice' && !viewing ? text("reader.choose", "選択肢を選んでください") : text("reader.hint", "クリック / Enter で次へ");
    if (line.type === 'choice') {
      const options = choices.get(String(line.id)) || [];
      if (!options.length) { state.active = false; if (fullOn()) controller.stop('error');
fail(text("error.choice", "選択肢「{{id}}」が見つかりません。", {id: line.id}));
return;
}
      const choiceReadyAt = performance.now() + sys('choice_guard_ms', 350);
      const buttons = [];
      options.forEach((option, index) => {
        const button = document.createElement('button');
button.className = 'choice';
button.type = 'button';
button.textContent = displayText(option.label);
        button.disabled = viewing;
        button.addEventListener('click', event => {
          event.stopPropagation();
          if (readerCursor !== null) return;
          if (event.detail !== 0 && performance.now() < choiceReadyAt) return;
          if (typewriter && typewriter.isTyping()) { typewriter.finish(); return; }
          clearTimer();
          if (typewriter) typewriter.cancel(); if (audio && !fullOn() && !skipping) audio.playSe('choice');
          if (sys('enable_undo_choice', true) && !fullOn()) { undoChoice = snapshotNow(); undoRemaining = 4; }
          meta.recordChoice(String(line.id), index);
          addHistory({type:'choice',id:String(line.id),text:displayText(option.label),speaker:''});
          const character = String(option.character || '');
          if (Object.hasOwn(state.affection, character)) state.affection[character] = Math.max(min, Math.min(max, state.affection[character] + (Number(option.delta) || 0)));
          if (bond) bond.choose(option, state.affection);
          showLine(option.next);
$('dialogue').focus({ preventScroll: true });
        });
        $('choices').append(button);
        buttons.push(button);
        if (featureSettings.enable_chosen_mark && meta.timesChosen(String(line.id), index) > 0) button.classList.add('pg-choice-seen');
      });
      if (guide) guide.decorateChoices(String(line.id), buttons);
      if (!featureSettings.enable_chosen_mark) buttons.forEach(button => button.classList.remove('pg-choice-seen'));
    }
    const currentHistoryIndex = viewing ? readerCursor : window.PgReader.lineEntries(state.history, lines).at(-1)?.index;
    $('readerProgress').textContent = viewing ? text("reader.history", "前の文章を表示中") : readerProgress(line.id, state.history, currentHistoryIndex);
    $('previousButton').disabled = window.PgReader.previousIndex(state.history, lines, readerCursor, state.line.id) === null;
    if (guide) guide.renderHints();
    if (bond) bond.refresh();
  };
  const leaveReader = () => {
    if (readerCursor === null) return;
    readerCursor = null;
    renderReader(state.line);
  };
  const readerBack = () => {
    if (!enabled.back || !state.active || state.overlay || !state.line) return;
    const index = window.PgReader.previousIndex(state.history, lines, readerCursor, state.line.id);
    if (index === null) return;
    stopSkip(text('skip.stopped_user', '操作によりスキップを停止しました。')); stopAuto();
readerCursor = index;
    const entry = state.history[index];
renderReader(lines.get(String(entry.id)), true, entry);
  };
  const readerNext = () => {
    if (readerCursor === null) { if (typewriter && typewriter.isTyping()) { typewriter.finish(); return; } advance();
return;
}
    const next = window.PgReader.nextIndex(state.history, lines, readerCursor);
    const last = window.PgReader.lineEntries(state.history, lines).at(-1);
    if (next === null || (next === last?.index && String(last.line.id) === String(state.line.id))) { leaveReader();
return;
}
    readerCursor = next;
    const entry = state.history[next];
renderReader(lines.get(String(entry.id)), true, entry);
  };
  const showLine = (id, options = {}) => {
    if (!canWrite()) return;
    clearTimer();
    let nextId = String(id || '');
    const visited = new Set();
    while (true) {
      const line = lines.get(nextId);
      if (!line) { stopSkip(); persistAuto(true); flushRead(); state.active = false; if (fullOn()) controller.stop('error');
fail(text("error.line", "シナリオの行「{{id}}」が見つかりません。", {id: nextId}));
return;
}
      if (line.type !== 'check') {
        if (!['line', 'choice', 'end'].includes(line.type)) { stopSkip(); persistAuto(true); flushRead(); state.active = false; if (fullOn()) controller.stop('error');
          fail(text("error.line_type", "未対応の行の種類です: {{type}}", {type: line.type}));
          return;
        }
        state.line = line; break;
      }
      if (visited.has(nextId)) { stopSkip(); persistAuto(true); flushRead(); state.active = false; if (fullOn()) controller.stop('error');
fail(text("error.cycle", "条件分岐が循環しています。シナリオの接続を確認してください。"));
return;
}
      visited.add(nextId);
      if (options.record !== false) markRead(String(line.id));
      const score = state.affection[String(line.condition_character)] ?? numberSetting('initial_affection', 0);
      const rawMin = line.condition_min;
      const threshold = rawMin === null || rawMin === undefined || String(rawMin).trim() === '' ? numberSetting('ending_threshold', 0) : Number(rawMin);
      nextId = String(score >= threshold ? line.next : line.else_next);
    }
    const line = state.line;
    if (!['line', 'choice', 'end'].includes(line.type)) { stopSkip(); state.active = false; if (fullOn()) controller.stop('error');
fail(text("error.line_type", "未対応の行の種類です: {{type}}", {type: line.type}));
return;
}
    skipWasRead = readLines.has(String(line.id));
    if (options.record !== false) markRead(String(line.id));
    if (undoRemaining > 0 && line.type === 'line') undoRemaining--;
    if (line.type === 'choice' || line.type === 'end') { undoChoice = null; undoRemaining = 0; }
    if (options.record !== false) addHistory({type:'line',id:String(line.id),text:displayText(line.text),speaker:characters.get(String(line.speaker || ''))?.name || ''});
    if (line.event && options.record !== false) { const result = memories.recordEvent(String(line.id));
if (!result.ok) notifyAuto(new Error(result.error), text("notice.memories_failed", "思い出を保存できませんでした。"));
}
    if (line.type === 'end' && options.record !== false) { extras.recordEnding(String(line.id)); meta.recordEnding(String(line.id), state.affection); }
    if (achieve && line.type === 'end' && options.record !== false) achieve.check();
    if (refreshNotes && options.record !== false) refreshNotes();
    renderReader(line);
    preloadNext(line);
    if (options.persist !== false) persistAuto();
    scheduleAuto();
  };
  const advance = () => {
    if (!state.active || state.overlay || !state.line || state.line.type === 'choice') return;
    clearTimer();
    if (audio && !fullOn() && !skipping) audio.playSe('next');
    if (state.line.type === 'end') { showEnding();
return;
}
    showLine(state.line.next);
  };
  const showEnding = () => {
    flushStats(); if (audio && !fullOn() && !skipping) audio.playSe('ending');
    viewPanel.close({ restoreFocus: false });
    stopSkip(); stopAuto(); window.PgKeys.clearNotice();
state.active = false;
setUnderlayInert(true);
showEvent({ event: '' });
    const ranked = [...residents].sort((a, b) => state.affection[String(b.id)] - state.affection[String(a.id)]);
    $('endingMessage').textContent = displayText(state.line.text);
    const overview = collectionOverview();
    const count = meta.endingsSeen()[String(state.line.id)]?.count || 0;
    $('endingCollection').textContent = (count === 1 ? text('ending.first', '今回の結末は初めてです。') : text('ending.count', '今回の結末は {{n}} 回目です。', {n:count})) + ' ' + text('collection.count', '結末 {{seen}} / {{total}}', {seen:overview.seen,total:overview.total});
    $('endingAdvice').textContent = overview.next[0]?.text || '';
    if (recap) recap.show();
    $('endingFullAutoButton').hidden = !featureSettings.enable_fullauto || !overview.total;
    $('endingScores').replaceChildren();
    for (const person of ranked) {
      const row = document.createElement('div');
row.className = 'score-row';
      const name = document.createElement('span'), score = document.createElement('span');
name.textContent = person.name;
score.textContent = `♥ ${state.affection[String(person.id)]}`;
const facePath = imagePath(person.portrait);
if (facePath) { const face = document.createElement('img'); face.className = 'score-thumb'; face.alt = ''; face.addEventListener('error', () => face.remove()); face.src = facePath; name.prepend(face); }
row.append(name, score);
$('endingScores').append(row);
    }
    $('endingScreen').hidden = false;
$('endingHeading').focus({ preventScroll: true });
    scheduleAuto();
  };
  const showResidents = () => {
    if (!state.active) return;
    if (audio) audio.playSe('open');
    stopSkip(text('skip.stopped_panel', 'パネルを開いたためスキップを停止しました。'));
    if (fullOn()) controller.stop('panel');
    closeMenu();
    leaveReader();
clearTimer();
window.PgKeys.clearNotice();
state.overlay = 'residents';
setUnderlayInert(true);
$('residentList').replaceChildren();
    for (const person of residents) {
      const card = document.createElement('article');
card.className = 'resident-card';
      const name = document.createElement('div');
name.className = 'resident-name';
name.textContent = person.name;
      const description = document.createElement('p');
description.className = 'resident-description';
description.textContent = person.description || '';
      const label = document.createElement('div');
label.className = 'affection-label';
const left = document.createElement('span'), right = document.createElement('span');
left.textContent = text("residents.affection", "好感度");
right.textContent = String(state.affection[String(person.id)]);
label.append(left, right);
      const meter = document.createElement('div');
meter.className = 'meter';
const fill = document.createElement('span');
fill.style.width = `${max > min ? Math.max(0, Math.min(100, (state.affection[String(person.id)] - min) / (max - min) * 100)) : 0}%`;
meter.append(fill);
const thumbPath = imagePath(person.portrait);
if (thumbPath) { const thumb = document.createElement('img'); thumb.className = 'resident-thumb'; thumb.alt = ''; thumb.loading = 'lazy'; thumb.addEventListener('error', () => { thumb.remove(); card.classList.remove('has-thumb'); }); thumb.src = thumbPath; card.classList.add('has-thumb'); card.append(thumb); }
const tags = document.createElement('div'); tags.className = 'resident-tags';
{ const seenEnds = meta.endingsSeen(); const ends = Array.isArray(seenEnds) ? seenEnds : Object.keys(seenEnds || {}); const pid = String(person.id);
  const hi = ends.some(e => String(e).startsWith(pid + '_high')), lo = ends.some(e => String(e).startsWith(pid + '_low'));
  const tag = (label, kind) => { const s = document.createElement('span'); s.className = 'pg-tag pg-tag-' + kind; s.textContent = label; tags.append(s); };
  if (state.line && String(state.line.id).startsWith(pid + '_')) tag(text('residents.tag_current', '進行中'), 'last');
  if (hi) tag(text('guide.tag_lover', '恋人エンド済'), 'lover');
  if (lo) tag(text('guide.tag_friend', '友情エンド済'), 'friend');
  if (!hi && !lo) tag(text('residents.tag_none', '結末未回収'), 'new'); else if (!(hi && lo)) tag(text('guide.tag_open', '未回収あり'), 'open'); else tag(text('residents.tag_done', '全結末回収'), 'done'); }
card.append(name, tags, description, label, meter);
$('residentList').append(card);
    }
    $('residentsOverlay').hidden = false;
$('closeResidents').focus({ preventScroll: true });
  };
  const closeResidents = () => { state.overlay = false;
$('residentsOverlay').hidden = true;
window.PgKeys.clearNotice();
setUnderlayInert(false);
focusPanelOrigin($('residentsButton'));
scheduleAuto();
};
  let panelOrigin = null;
  const focusPanelOrigin = origin => { const usable = el => el && el.isConnected && el.getClientRects().length && !el.closest('[inert]'); const target = usable(origin) ? origin : usable($('menuButton')) ? $('menuButton') : $('dialogue'); target?.focus({preventScroll:true}); };
  const pauseForPanel = kind => { if (kind !== 'slideshow' && slideshow && slideshow.isOpen()) slideshow.close(); if (typewriter) typewriter.finish(); if (audio) audio.playSe('open'); closeMenu(); if (fullOn()) controller.stop('panel'); stopSkip(text('skip.stopped_panel', 'パネルを開いたためスキップを停止しました。')); leaveReader();
state.overlay = kind;
clearTimer();
window.PgKeys.clearNotice();
setUnderlayInert(true);
$('titleScreen').inert = true;
$('endingScreen').inert = true;
$('saveNotice').style.visibility = 'hidden';
};
  const resumeFromPanel = () => { const origin = panelOrigin; panelOrigin = null; state.overlay = false; if (achieve) achieve.check();
window.PgKeys.clearNotice();
$('titleScreen').inert = false;
$('endingScreen').inert = false;
$('saveNotice').style.visibility = '';
setUnderlayInert(!state.active);
 if (origin) queueMicrotask(() => { if (!state.overlay) focusPanelOrigin(origin); });
    if (!$('titleScreen').hidden && complete) complete.refresh();
scheduleAuto();
};
  const audioData = window.PgSystem && typeof window.PgSystem.audio === 'function' ? window.PgSystem.audio() : {sounds:{},assign:[]};
  const viewPanel = window.PgView.create({game: $('game'), button: $('viewButton'), canOpen: () => enabled.view && state.active && !state.overlay, onOpen: () => pauseForPanel('view'), onClose: resumeFromPanel, hasAudio:!!(audioData && audioData.sounds && Object.keys(audioData.sounds).length), onAudioChange: value => { if (audio) { audio.setEnabled(value.enabled); audio.setVolume(value.volume); } }});
  if (window.PgAudio && typeof window.PgAudio.create === 'function') { audio = window.PgAudio.create({getSettings:()=>viewPanel.getAudioSettings(), sounds:audioData?.sounds || {}, assign:audioData?.assign || []}); const prefs = viewPanel.getAudioSettings(); audio.setEnabled(prefs.enabled); audio.setVolume(prefs.volume); }
  const dialogueLabel = $('dialogueText').getAttribute('aria-label') || '';
  if (window.PgTypewriter && typeof window.PgTypewriter.create === 'function') typewriter = window.PgTypewriter.create({element:$('dialogueText'), getSpeed:()=>readerCursor !== null || fullOn() || skipping ? 0 : viewPanel.getTypewriterSpeed(), onDone:()=>{ const generation = renderGeneration; queueMicrotask(()=>{ if (generation === renderGeneration && typewriter && !typewriter.isTyping() && state.auto && !fullOn() && !skipping) scheduleAuto(); }); }});
  const extras = window.HouseExtras.create({data,signature:saveKit.signature,getHistory:()=>state.history,onOpen:()=>pauseForPanel('extras'),onClose:resumeFromPanel});
  const memories = window.HouseMemories.create({data,signature:saveKit.signature,getHistory:()=>state.history,onOpen:()=>pauseForPanel('memories'),onClose:resumeFromPanel});
  const applySnapshot = snapshot => { stopSkip(); undoChoice = null; undoRemaining = 0; discardCarry = false; if (fullOn()) controller.stop('user'); currentCarry = null; viewPanel.close({ restoreFocus: false });
readerCursor = null;
stopAuto();
state.active=true;
state.affection={...snapshot.affection};
state.background=snapshot.background;
state.history=snapshot.history.map(x=>({...x}));
if (recap) recap.begin(state.affection, state.history.length);
if ($('titleBackup')) $('titleBackup').open = false;
$('titleScreen').hidden=true;
$('endingScreen').hidden=true;
showLine(snapshot.lineId,{record:false,persist:false});
};
  const validSnapshot = s => {
    const obj = x => x && typeof x === 'object' && !Array.isArray(x);
    const validLine = id => typeof id === 'string' && lines.has(id) && ['line','choice','end'].includes(lines.get(id).type);
    const ids = residents.map(x=>String(x.id));
    if (!obj(s) || !validLine(s.lineId) || !obj(s.affection) || Object.keys(s.affection).length !== ids.length || !ids.every(id=>Object.hasOwn(s.affection,id) && typeof s.affection[id] === 'number' && Number.isFinite(s.affection[id]) && s.affection[id] >= min && s.affection[id] <= max)) return false;
    if (typeof s.background !== 'string' || s.background.length > 200 || (s.background && !(images.has(s.background) && images.get(s.background).kind === 'background'))) return false;
    return Array.isArray(s.history) && s.history.length <= 1000 && JSON.stringify(s.history.map(h=>h && ({type:h.type,id:h.id,text:h.text,speaker:h.speaker}))).length <= 250000 && s.history.every(h=>obj(h) && ['line','choice'].includes(h.type) && validLine(h.id) && h.id.length <= 200 && (h.type !== 'choice' || (lines.get(h.id).type === 'choice' && choices.has(h.id))) && typeof h.text === 'string' && h.text.length <= 10000 && typeof h.speaker === 'string' && h.speaker.length <= 200);
  };
  if (enabled.quick && window.PgQuick && typeof window.PgQuick.create === 'function') quick = window.PgQuick.create({storage:guardedStorage,signature:saveKit.signature,getLap:()=>meta.lap(),snapshot:()=>{const s=snapshotNow(); return s && {...s,label:String(state.line.scene || state.line.id)};},apply:s=>{if (!validSnapshot(s) || !canWrite() || backupRestored) throw new Error('invalid'); applySnapshot(s); persistAuto(true); manualSaved=JSON.stringify(snapshotNow());}});
  const canQuick = () => !!quick && !backupRestored && canWrite() && state.active && state.line && !state.overlay && readerCursor === null && !fullOn() && !skipping;
  const syncQuick = () => { $('quickSaveButton').disabled = $('quickLoadButton').disabled = !canQuick(); };
  const quickErrors = {'quick.error_empty':'クイックセーブがありません。','quick.error_corrupt':'クイックセーブが壊れているか読み込めません。','quick.error_signature':'別の物語のクイックセーブです。','quick.error_snapshot':'現在の場面を保存できません。','quick.error_storage':'保存領域を利用できません。空き容量や設定を確認してください。'};
  $('quickSaveButton').hidden = $('quickLoadButton').hidden = !quick;
  $('quickSaveButton').addEventListener('click',()=>{ if (!canQuick()) return; const r=quick.save(); if (r.ok && audio) audio.playSe('save'); window.PgKeys.announce(r.ok ? text('quick.saved','クイックセーブしました') : text(r.error,quickErrors[r.error] || quickErrors['quick.error_storage'])); });
  $('quickLoadButton').addEventListener('click',()=>{ if (!canQuick()) return; const info=quick.info(), lap=meta.lap(); let message=text('quick.confirm','今の進行を捨ててクイックセーブの場面に戻りますか？'); if (info && info.lap) { message += text('quick.saved_lap','（{{n}} 周目に保存）',{n:info.lap}); if (info.lap !== lap) message += '\n' + text('quick.cross_lap','周回の記録（今 {{n}} 周目）はそのままで、場面と好感度だけが戻ります。',{n:lap}); } if (!window.confirm(message)) return; const r=quick.load(); window.PgKeys.announce(r.ok ? text('quick.loaded','クイックロードしました') : text(r.error,quickErrors[r.error] || quickErrors['quick.error_storage'])); });
  const openSlideshow = () => { if (!enabled.slideshow || !window.PgSlideshow || !canWrite()) return; if (state.overlay === 'guide' && guide && typeof guide.close === 'function') guide.close(); if (state.overlay) return;
    const list = memories.seenEvents().map(event=>{
      const img=images.get(String(event.id)); if (!img) return null;
      const scene=String(event.scene || '').trim(), match=scene.match(/^([^・:：]+)[・:：](.+)$/);
      const person=match && characters.get(match[1]);
      const displayScene=person ? String(person.name || match[1])+'：'+match[2].trim() : scene;
      let description=String(img.description || '').trim();
      // 画像説明に場面名が繰り返されている古いデータを重ねて表示しない。
      while (scene && description.startsWith(scene) && /^[：:]/.test(description.slice(scene.length))) description=description.slice(scene.length+1).trim();
      const title=displayScene && description ? displayScene+(person?' ':'：')+description : displayScene || description;
      return {src:imagePath(event.id),title,scene};
    }).filter(x=>x && x.src);
    slideshow = window.PgSlideshow.create({game:$('game'),images:list,text,canContinue:()=>state.overlay === 'slideshow',onOpen:()=>pauseForPanel('slideshow'),onClose:resumeFromPanel}); slideshow.open(0);
  };
  $('slideshowButton').hidden = $('titleSlideshowButton').hidden = !enabled.slideshow || !window.PgSlideshow;
  $('slideshowButton').addEventListener('click',openSlideshow); $('titleSlideshowButton').addEventListener('click',openSlideshow);
  // 設定集：画像シートの kind が settei の画像だけを使う。1 枚も無ければ入口を出さない（これまでの画像には触れない）。
  const setteiImages = data.images.filter(item => item && item.kind === 'settei' && item.path);
  const openSettei = () => { if (!enabled.settei || !window.PgSettei || !setteiImages.length) return; if (state.overlay === 'guide' && guide && typeof guide.close === 'function') guide.close(); if (state.overlay) return;
    if (!settei) settei = window.PgSettei.create({game:$('game'),images:setteiImages,characters:data.characters,text,onOpen:()=>pauseForPanel('settei'),onClose:resumeFromPanel});
    settei.open(); if (achieve) achieve.note('settei');
  };
  $('setteiButton').hidden = $('titleSetteiButton').hidden = !enabled.settei || !window.PgSettei || !setteiImages.length;
  $('setteiButton').addEventListener('click',openSettei); $('titleSetteiButton').addEventListener('click',openSettei);
  // おまけの物語：side-data.js があるときだけ入口を出す。本編の進み具合・好感度・結末には関わらない。
  const sideStory = window.PgSide && window.SIDE_STORY && window.PgSide.build(window.SIDE_STORY) ? window.SIDE_STORY : null;
  const openSide = () => { if (!enabled.side || !sideStory) return; if (state.overlay === 'guide' && guide && typeof guide.close === 'function') guide.close(); if (state.overlay) return;
    if (!side) side = window.PgSide.create({game:$('game'),story:sideStory,characters:data.characters,text,onOpen:()=>pauseForPanel('side'),onClose:resumeFromPanel});
    side.open();
  };
  $('sideButton').hidden = $('titleSideButton').hidden = !enabled.side || !sideStory;
  $('sideButton').addEventListener('click',openSide); $('titleSideButton').addEventListener('click',openSide);
  // 実績：今ある記録から判定する（pg-achieve.js）。起動時の判定は知らせを出さない。
  if (window.PgAchieve && typeof window.PgAchieve.mount === 'function') { try { achieve = window.PgAchieve.mount({game:$('game'), enabled:sys('enable_achieve', true), noticeMs:sys('achieve_notice_ms', 3200), text, signature:saveKit.signature, storage:guardedStorage, buttons:[$('achieveButton'), $('titleAchieveButton')],
    source:() => ({model, data, meta, readIds:readLines, eventsSeen:memories.seenEvents().length, playSeconds:stats ? stats.summary().playSeconds : null, sideStory:enabled.side ? sideStory : null, setteiTotal:enabled.settei && window.PgSettei ? setteiImages.length : 0, spoiler:featureSettings.advice_spoiler_level}),
    isBusy:() => fullOn() || skipping, canOpen:() => { if (state.overlay === 'guide' && guide && typeof guide.close === 'function') guide.close(); return !state.overlay && canWrite(); }, onOpen:() => pauseForPanel('achieve'), onClose:() => resumeFromPanel()}); achieve.check({quiet:true}); } catch (error) { achieve = null; console.warn(error); } }
  // 住人ノート：既読の行と見た結末から、分かったことを出す（pg-notes.js）。中身は notes-data.js。
  if (window.PgNotes && typeof window.PgNotes.mount === 'function') { try { window.PgNotes.mount({game:$('game'), enabled:sys('enable_notes', true), notes:window.NOTES_DATA, data, text, signature:saveKit.signature, storage:guardedStorage, buttons:[$('notesButton'), $('titleNotesButton')],
    getRead:() => readLines, getEndings:() => meta.endingsSeen(), getSpoiler:() => featureSettings.advice_spoiler_level,
    onProgress: refresh => { refreshNotes = refresh; },
    canOpen:() => { if (state.overlay === 'guide' && guide && typeof guide.close === 'function') guide.close(); return !state.overlay && canWrite(); }, onOpen:() => pauseForPanel('notes'), onClose:() => resumeFromPanel()}); } catch (error) { console.warn(error); } }
  const saveUI = window.HouseSaveUI.create({saveKit,
    getSnapshot:snapshotNow,
    onLoad:snapshot=>{
      if (!state.active) {
        const info=saveKit.autoInfo();
        if (info.status === 'corrupt') throw new Error(text("error.auto_corrupt_load", "自動保存が壊れています。先にこの画面で原本を退避して復旧してください。"));
        if (info.status === 'ok' && !window.confirm(text("notice.confirm_load", "手動セーブの読込後に物語を進めると、前回の自動保存が上書きされます。読み込みますか？"))) throw new Error(text("notice.load_cancelled", "読込を取り消しました。"));
        autoRevision=info.revision;
autoConflict=false;
$('autoWarning').hidden=true;
      }
      applySnapshot(snapshot); manualSaved = JSON.stringify(snapshotNow());
    },
    onOpen:()=>pauseForPanel('save'),onClose:resumeFromPanel});
  // 前回まで：題名画面の要約と、再開した直後のカード（pg-resume.js）。記録は読むだけ。enable_resume が FALSE なら何も作らない。
  const resume = window.PgResume && typeof window.PgResume.mount === 'function' ? window.PgResume.mount({game: $('game'), dialogue: $('dialogue'), titleScreen: $('titleScreen'), anchor: $('continueButton').parentElement, data, settings: sys, text, saveKit, quick, storage: guardedStorage, isBusy: () => fullOn() || skipping, getState: () => ({active: state.active, overlay: state.overlay, lineId: state.line ? String(state.line.id) : '', history: state.history, mode: fullOn() ? 'fullauto' : skipping ? 'skip' : state.auto ? 'auto' : 'manual'})}) : null;
  const greet = window.PgGreet?.mount({anchor: $('titleBackup'), data, greetings: window.GREET_DATA, endings: model.endings,
    signature: saveKit.signature, storage: guardedStorage, settings: sys, text, displayText, saveKit, quick,
    getRead: () => readLines, getEndings: () => meta.endingsSeen(),
    getStatsDate: () => stats?.summary().lastPlayed});
  $('saveButton').addEventListener('click',()=>saveUI.open());
  $('titleLoadButton').addEventListener('click',()=>saveUI.open());
  $('endLoadButton').addEventListener('click',()=>saveUI.open());
  $('historyButton').addEventListener('click',()=>{ if (enabled.history) extras.openHistory(); });
  $('memoriesButton').addEventListener('click',()=>{ if (enabled.memories) memories.open(); });
  $('titleMemoriesButton').addEventListener('click',()=>{ if (enabled.memories) memories.open(); });
  $('endMemoriesButton').addEventListener('click',()=>{ if (enabled.memories) memories.open(); });
  $('galleryButton').addEventListener('click',()=>{ if (enabled.endings) extras.openGallery(); });
  $('titleGalleryButton').addEventListener('click',()=>{ if (enabled.endings) extras.openGallery(); });
  $('endGalleryButton').addEventListener('click',()=>{ if (enabled.endings) extras.openGallery(); });
  const startFresh = (confirmed = false) => { if (!confirmed && state.active && hasUnsaved() && !window.confirm(text('navigation.confirm_unsaved', '保存していない進行があります。移動しますか？'))) return; try { const info=saveKit.autoInfo();
if (info.status === 'corrupt') { notifyAuto(new Error(text("error.auto_corrupt_start", "自動保存が壊れています。セーブ・ロード画面から原本を退避して復旧してください。")));
return;
} 
autoRevision=info.revision;
autoConflict=false;
$('autoWarning').hidden=true;
} catch(error) { storageUnavailable = true; autoConflict = true; notifyAuto(error);
} reset(); return true;
};
  $('startButton').addEventListener('click', () => { startFresh(); /* 初めての人にだけ短い案内を出す（2回目以降は出ない） */ if (state.active && guide && typeof guide.showWelcomeIfFirst === 'function') guide.showWelcomeIfFirst(); });
  const startNextLap = mode => {
    if ($('endingScreen').hidden) return false;
    try {
      if (!storageUnavailable) {
      const info = saveKit.autoInfo();
      if (info.status === 'corrupt') { notifyAuto(new Error(text('error.auto_corrupt_start', '自動保存が壊れています。セーブ・ロード画面から原本を退避して復旧してください。'))); return false; }
      if (autoConflict || info.revision !== autoRevision) {
        autoConflict = true; $('autoWarning').hidden = false;
        notifyAuto(new Error(text('notice.lap_conflict', '別の画面で自動保存が更新されたため、周回を開始できません。セーブ・ロード画面で保存内容を確認してください。')));
        return false;
      }
      }
    } catch (error) { storageUnavailable = true; autoConflict = true; notifyAuto(error); }
    meta.prepareNextLap(state.affection, {mode: mode === 'none' || !featureSettings.enable_carry ? 'none' : featureSettings.carry_mode, bonus: Number(featureSettings.carry_bonus), min, max});
    reset();
    return true;
  };
  $('retryButton').addEventListener('click', () => startNextLap('none'));
  $('carryButton').addEventListener('click', () => startNextLap('carry'));
  $('saveNoticeClose').addEventListener('click', () => { $('saveNotice').hidden = true;
});
  $('continueButton').addEventListener('click', () => { try { const info=saveKit.autoInfo();
if (info.status !== 'ok') throw new Error(info.message || text("error.auto_load", "自動保存を読み込めません。"));
if (info.warnings?.length && !window.confirm(info.warnings.join('\n') + text("notice.confirm_warnings", "\nこの内容で続けますか？"))) return;
const snapshot=saveKit.loadAuto();
autoRevision=info.revision;
autoConflict=false;
$('autoWarning').hidden=true;
applySnapshot(snapshot); manualSaved = JSON.stringify(snapshotNow());
setUnderlayInert(false);
$('dialogue').focus({preventScroll:true});
} catch(error) { notifyAuto(error, text("notice.auto_load_failed", "自動保存を読み込めませんでした。"));
} });
  try { const info=saveKit.autoInfo();
autoRevision=info.revision;
$('continueButton').hidden=info.status !== 'ok';
if(info.status === 'corrupt') notifyAuto(new Error(info.message));
} catch(error) { notifyAuto(error);
}
  const stopReasons = {
    user: ['fullauto.stop_user', '操作により全オートを停止しました。'], panel: ['fullauto.stop_panel', 'パネルを開いたため全オートを停止しました。'],
    complete: ['fullauto.complete', 'すべての結末を回収しました。'], choices_complete: ['fullauto.choices_complete', 'すべての結末と選択肢を見終えました。'], replay_complete: ['fullauto.replay_complete', '全オートでの見返しを終えました。'], error: ['fullauto.stop_error', 'エラーのため全オートを停止しました。'],
    max_laps: ['fullauto.stop_max_laps', '周回数の上限に達したため全オートを停止しました。'], stuck: ['fullauto.stop_stuck', '同じ行から進まないため全オートを停止しました。'],
    unreachable: ['fullauto.stop_unreachable', '引き継いだ好感度では残りの結末に到達できないため停止しました。']
  };
  const syncFullAuto = () => {
    updateMode();
    $('fullAutoButton').setAttribute('aria-pressed', String(fullOn()));
    $('fullAutoButton').querySelector('span:last-child').textContent = fullOn() ? text('auto.on', 'ON') : text('auto.off', 'OFF');
    $('autoButton').disabled = fullOn() || readerCursor !== null;
    if (guide) guide.refresh();
  };
  controller = window.PgFullAuto.createController({model, meta, settings: featureSettings,
    getState: () => ({...guideState(), overlay: state.overlay, choiceReady: state.line?.type !== 'choice' || [...$('choices').children].some(button => !button.disabled),
      type: state.line?.type === 'end' && $('endingScreen').hidden ? 'line' : state.line?.type}),
    actions: {
      advance: () => { if (readerCursor !== null) leaveReader(); advance(); },
      choose: index => { const button = $('choices').children[index]; if (!button || button.disabled) throw new Error('choice'); automaticAction = true; try { button.click(); } finally { automaticAction = false; } },
      startNextLap: mode => { if (!startNextLap(mode === 'fresh' || mode === 'none' ? 'none' : 'carry')) throw new Error('lap'); },
      stop: (reason, message) => { clearTimer(); persistAuto(true); flushRead(); syncFullAuto(); const entry = stopReasons[reason] || stopReasons.error; window.PgKeys.announce(reason === 'repeated_ending' && message ? message : text(entry[0], entry[1])); }
    }
  });
  const toggleFullAuto = () => {
    if (fullOn()) { controller.stop('user'); return; }
    if (!featureSettings.enable_fullauto || state.overlay) return; if (typewriter) typewriter.finish();
    const seen = meta.endingsSeen();
    const complete = model.routes.length && model.routes.every(route => route.lowEnd && route.highEnd && seen[route.lowEnd] && seen[route.highEnd]);
    if (!state.active && ($('endingScreen').hidden || !complete)) return;
    if (complete && controller.prefersUnchosen() && window.PgFullAuto.pendingChoices(model, meta).length) {
      // 結末はすべて見たが、まだ選んでいない選択肢がある：見返しではなく、残りの選択肢を回る。
      if (!window.confirm(text('fullauto.unchosen_confirm', 'すべての結末を見ました。全オートで、まだ選んでいない選択肢を回りますか？'))) return;
      stopSkip(); stopAuto(); discardCarry = true;
      if (!startFresh(true)) { discardCarry = false; return; }
      controller.start(); syncFullAuto(); window.PgKeys.announce(text('fullauto.start', '全オートを開始しました。')); scheduleAuto();
      return;
    }
    if (complete) {
      if (!window.confirm(text('fullauto.replay_confirm', 'すべての結末を見ました。全オートで最初から見返しますか？'))) return;
      stopSkip(); stopAuto(); discardCarry = true;
      if (!startFresh(true)) { discardCarry = false; return; }
      controller.start({replay:true}); syncFullAuto(); window.PgKeys.announce(text('fullauto.start', '全オートを開始しました。')); scheduleAuto();
      return;
    }
    if (!window.confirm(text('fullauto.confirm', '全オートで会話と選択肢を進め、結末後は好感度を引き継いで周回します。画面操作やパネルを開くと停止します。開始しますか？'))) return;
    if (readerCursor !== null) leaveReader();
    stopSkip(); stopAuto(); controller.start(); syncFullAuto(); window.PgKeys.announce(text('fullauto.start', '全オートを開始しました。')); scheduleAuto();
  };
  // PgView に設定 API がないため、既存の保存形式と storage 通知で同じ設定を更新する。
  const setAutoSpeed = value => {
    if (!canWrite()) return false;
    const config = window.PgReader.viewConfig();
    if (!config.choices.autoSpeed.includes(value) && !window.PgReader.fixedOptions().includes(value)) return false;
    try {
      const key = 'sharehouse-view-preferences-v1';
      const oldValue = window.localStorage.getItem(key);
      let stored; try { stored = JSON.parse(oldValue); } catch (_) { stored = null; }
      const next = window.PgReader.reconcileView(stored, config.choices, config.defaults);
      for (const key of ['strongOutline','typewriterSpeed','audioEnabled','audioVolume']) if (stored && Object.hasOwn(stored,key)) next[key] = stored[key];
      next.autoSpeed = value;
      const newValue = JSON.stringify(next);
      window.localStorage.setItem(key, newValue);
      if (window.PgCast && window.PgCast.notifyStorage) window.PgCast.notifyStorage(key, oldValue, newValue);
      else window.dispatchEvent(new StorageEvent('storage', {key, oldValue, newValue, storageArea: window.localStorage}));
      scheduleAuto();
      return true;
    } catch (_) { return false; }
  };
  // 題名画面の『記録をまるごと管理』（セーブ・周回・既読・設定を1つのファイルに書き出し／読み込み）
  // 起動直後の画面（題名）を整える。
  const onBackupRestored = () => { backupRestored = true; if (typewriter) typewriter.cancel(); if (audio) audio.stop(); if (controller && controller.isOn()) controller.stop('user'); skipping = false; state.auto = false; if (pendingAutoTimer !== null) { clearTimeout(pendingAutoTimer); pendingAutoTimer = null; } if (readTimer !== null) { clearTimeout(readTimer); readTimer = null; } clearTimer(); };
  if (window.PgBackup && typeof window.PgBackup.setOnInvalid === 'function') window.PgBackup.setOnInvalid(onBackupRestored);
  // 未変更の表示・実績パネルの操作も世代変更後は受け付けない。
  ['click','change','input','keydown'].forEach(type => document.addEventListener(type, event => { if (!canWrite()) { event.preventDefault(); event.stopImmediatePropagation(); } }, true));
  if (window.PgBackup && typeof window.PgBackup.mount === 'function' && $('titleBackup')) { try { window.PgBackup.mount({container: $('titleBackup'), text, onDone:onBackupRestored}); } catch (error) { console.warn(error); } }
  if (window.PgGuide && typeof window.PgGuide.create === 'function') {
    guide = window.PgGuide.create({game: $('game'), model, meta, getState: guideState, text, settings: (key, fallback) => Object.hasOwn(featureSettings, key) ? featureSettings[key] : sys(key, fallback),
      canOpen: () => !state.overlay,
      onOpen: () => pauseForPanel('guide'), onClose: resumeFromPanel, onBackupRestored,
      actions: {toggleFullAuto, startNextLap, setAutoSpeed}, extra: {statsSummary:stats ? ()=>stats.summary(model,meta,readLines) : null, mapState:enabled.map ? ()=>({readIds:readLines,meta,lines:data.lines,currentLineId:state.line ? String(state.line.id) : ''}) : null, openSlideshow:enabled.slideshow && window.PgSlideshow ? openSlideshow : null, quickInfo:quick ? ()=>quick.info() : null}});
  } else $('guideButton').hidden = true;
  // 周回の近道（pg-shortcut.js）：導入を読み終えた人は、題名の「住人えらびから始める」と、結末からの次の周回で、住人えらびの行から始められる。飛ばすときは導入の行を showLine に 1 行ずつ通す（読み進めたときと同じ記録になる）。全オート・スキップ中は何もしない。
  shortcut = window.PgShortcut && typeof window.PgShortcut.mount === 'function' ? window.PgShortcut.mount({game: $('game'), dialogue: $('dialogue'), titleScreen: $('titleScreen'), endingScreen: $('endingScreen'), startButton: $('startButton'), lapButtons: {retry: $('retryButton'), carry: $('carryButton')}, data, settings: sys, text,
    readIds: () => readLines, isBusy: () => fullOn() || skipping || backupRestored || !canWrite(),
    getState: () => ({active: state.active, overlay: state.overlay, lineId: state.line ? String(state.line.id) : '', historyLength: state.history.length, viewing: readerCursor !== null}),
    actions: {startFresh: () => startFresh(), showLine: id => showLine(id, {persist: false}), persist: () => persistAuto(true),
      viewFrom: index => { const entry = state.history[index]; if (!state.active || state.overlay || !entry || entry.type !== 'line' || !lines.has(String(entry.id))) return false; stopSkip(); stopAuto(); readerCursor = index; renderReader(lines.get(String(entry.id)), true, entry); return true; }}}) : null;
  $('guideButton').addEventListener('click', () => { if (guide) guide.open(); });
  $('fullAutoButton').addEventListener('click', toggleFullAuto);
  $('titleGuideButton').addEventListener('click', () => { if (guide) guide.open(); });
  if (window.PgComplete && sys('enable_complete', true)) {
    const notesOptions = {notes:window.NOTES_DATA, data, text, storage:null};
    const countNotes = !$('titleNotesButton').hidden && window.PgNotes && typeof window.PgNotes.create === 'function'
      ? window.PgNotes.create({...notesOptions, getRead:() => readLines, getEndings:() => meta.endingsSeen()}) : null;
    const initialNotes = countNotes ? window.PgNotes.create(notesOptions).view().unlocked : 0;
    complete = window.PgComplete.mount({
      game:$('game'), anchor:$('titleCollection'), fallbackFocus:$('startButton'), settings:sys, text,
      summary:() => achieve?.summary(),
      achieveCount:summary => { const c = achieve?.core.count(summary), time = achieve?.core.timeCount(summary); return c && time ? {...c, timeEarned:time.earned, timeTotal:time.total} : c; },
      setteiOpened:() => !!settei || !!achieve?.core.earnedAt('settei'),
      notesCount:() => countNotes && {...countNotes.view(), initial:initialNotes},
      available:() => ({
        endings:enabled.endings, choices:!!guide, read:!!(guide && stats && window.PgStats?.mount), events:enabled.memories,
        settei:!$('titleSetteiButton').hidden, side:!$('titleSideButton').hidden,
        achieve:!!achieve?.enabled, notes:!!countNotes
      }),
      targets:{endings:$('titleGalleryButton'), choices:$('titleGuideButton'), read:$('titleGuideButton'),
        events:$('titleMemoriesButton'), settei:$('titleSetteiButton'), side:$('titleSideButton'),
        achieve:$('titleAchieveButton'), notes:$('titleNotesButton')},
      canOpen:() => !$('titleScreen').hidden && !state.overlay && canWrite(),
      onOpen:() => pauseForPanel('complete'), onClose:resumeFromPanel
    });
  }
  $('titleCarryToggle').addEventListener('click', () => { discardCarry = !discardCarry; refreshTitle(); });
  $('skipButton').addEventListener('click', () => {
    if (skipping) { stopSkip(text('skip.stopped_user', '操作によりスキップを停止しました。')); return; }
    if (!state.active || state.overlay || fullOn() || readerCursor !== null) return;
    stopAuto();
    if (!state.line || state.line.type !== 'line' || !skipWasRead) {
      updateMode(); window.PgKeys.announce(text('skip.stopped_unread', '未読の文章・選択肢・結末でスキップを停止しました。')); return;
    }
    skipping = true; if (typewriter) typewriter.finish(); updateMode(); scheduleAuto();
  });
  $('undoChoiceButton').addEventListener('click', event => {
    event.stopPropagation(); if (!undoChoice || fullOn() || skipping) return;
    const snapshot = undoChoice; undoChoice = null; undoRemaining = 0; stopSkip(); stopAuto(); applySnapshot(snapshot); persistAuto(); $('dialogue').focus({preventScroll:true});
  });
  $('titleButton').addEventListener('click', () => {
    if (state.active && hasUnsaved() && !window.confirm(text('navigation.confirm_unsaved', '保存していない進行があります。移動しますか？'))) return;
    flushStats(); if (typewriter) typewriter.cancel(); if (audio) audio.stop();
    if (fullOn()) controller.stop('user'); stopSkip(); stopAuto(); window.PgKeys.clearNotice(); state.active = false; undoChoice = null; $('titleScreen').hidden = false; setUnderlayInert(true); refreshTitle(); $('startButton').focus({preventScroll:true});
    greet?.show();
  });
  $('endingFullAutoButton').addEventListener('click', () => {
    if (collectionOverview().seen >= model.endings.length && model.endings.length) { toggleFullAuto(); return; }
    if (!window.confirm(text('fullauto.confirm', '全オートで会話と選択肢を進め、結末後は好感度を引き継いで周回します。画面操作やパネルを開くと停止します。開始しますか？'))) return;
    if (startNextLap('carry')) { controller.start(); syncFullAuto(); window.PgKeys.announce(text('fullauto.start', '全オートを開始しました。')); scheduleAuto(); }
  });
  const refreshTitle = () => {
    if (complete) complete.refresh();
    const overview = collectionOverview();
    $('titleCollection').textContent = text('collection.count', '結末 {{seen}} / {{total}}', {seen:overview.seen,total:overview.total}) + '　' + text('lap.label', '{{n}} 周目', {n:meta.lap()});
    try { $('continueButton').hidden = saveKit.autoInfo().status !== 'ok'; } catch (_) {}
    let carry = null; try { carry = meta.sync().carry; } catch (_) {}
    $('titleCarry').hidden = !carry; $('titleCarryToggle').hidden = !carry;
    $('titleCarry').textContent = discardCarry ? text('title.carry_disabled', '好感度を引き継がずに始めます') : text('title.carry_pending', '前回の好感度を引き継いで始めます');
    $('titleCarryToggle').textContent = discardCarry ? text('title.carry_enable', '好感度を引き継いで始める') : text('title.carry_disable', '引き継がずに始める');
  };
  refreshTitle();
  greet?.show();
  $('menuButton').addEventListener('click', () => { const open = $('menuButton').getAttribute('aria-expanded') !== 'true'; $('menuButton').setAttribute('aria-expanded', String(open)); $('moreTools').classList.toggle('open', open); if (open) { syncQuick(); if (audio) audio.playSe('open'); } });
  const closeMenu = () => { const hadFocus = $('moreTools').contains(document.activeElement); $('menuButton').setAttribute('aria-expanded', 'false'); $('moreTools').classList.remove('open'); if (hadFocus && state.active && !state.overlay) $('menuButton').focus({preventScroll:true}); };
  document.addEventListener('click', event => { const button = event.target.closest?.('button');
    if (button?.matches('.pg-recap-link[data-link="settei"], .pg-recap-link[data-link="side"]')) panelOrigin = button;
     if (button && ['viewButton','historyButton','achieveButton','titleAchieveButton','notesButton','titleNotesButton','memoriesButton','galleryButton','saveButton','guideButton','titleLoadButton','endLoadButton','titleMemoriesButton','endMemoriesButton','titleGalleryButton','endGalleryButton','titleGuideButton','slideshowButton','titleSlideshowButton','setteiButton','titleSetteiButton','sideButton','titleSideButton'].includes(button.id)) panelOrigin = button; }, true);
  $('moreTools').addEventListener('click', event => { if (event.target.closest('button')) closeMenu(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && $('menuButton').getAttribute('aria-expanded') === 'true') { event.preventDefault(); event.stopImmediatePropagation(); closeMenu(); $('menuButton').focus({preventScroll:true}); } }, true);
  document.addEventListener('click', event => { if (skipping && !event.target?.closest?.('#skipButton')) stopSkip(text('skip.stopped_user', '操作によりスキップを停止しました。')); }, true);
  document.addEventListener('keydown', event => { if (skipping && !event.repeat && event.key.toLowerCase() !== String(sys('shortcut_skip', 'k')).toLowerCase() && !(document.activeElement === $('skipButton') && (event.key === 'Enter' || event.key === ' '))) stopSkip(text('skip.stopped_user', '操作によりスキップを停止しました。')); }, true);
  document.addEventListener('click', event => {
    if (!fullOn() || automaticAction || event.target?.closest?.('#fullAutoButton')) return;
    controller.stop('user');
    // 同じ操作で通常 AUTO が続けて起動しないようにする。
    if (event.target?.closest?.('#autoButton')) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('keydown', event => {
    if (!fullOn()) return;
    controller.stop('user'); event.preventDefault(); event.stopImmediatePropagation();
  }, true);
  $('eventImageOnly').addEventListener('click', event => {
    if (readerCursor === null) return;
    leaveReader();
    if ($('eventFrame').hidden || $('eventImage').hidden) { event.preventDefault();
event.stopImmediatePropagation();
}
  }, true);
  $('autoButton').addEventListener('click', () => { if (!enabled.auto || readerCursor !== null) return;
stopSkip();
state.auto = !state.auto;
updateAuto();
window.PgKeys.announce(state.auto ? (state.line?.type === 'choice' ? text("auto.paused_choice", "AUTO ON：選択肢で一時停止中") : text("auto.enabled", "AUTO ON")) : text("auto.manual_stop", "AUTO OFF：手動操作"));
scheduleAuto();
});
  window.PgKeys.setup({ canUse: id => { if (id === 'quickSaveButton' || id === 'quickLoadButton') { syncQuick(); return canQuick(); } return state.active && (!state.overlay || (state.overlay === 'event-image' && id === 'eventImageOnly')); } });
  $('residentsButton').addEventListener('click', showResidents);
  $('closeResidents').addEventListener('click', closeResidents);
  let residentsBackdropPointer = null;
  $('residentsOverlay').addEventListener('pointerdown', event => { residentsBackdropPointer = event.target === $('residentsOverlay') ? event.pointerId : null;
});
  $('residentsOverlay').addEventListener('pointerup', event => { const close = residentsBackdropPointer === event.pointerId && event.target === $('residentsOverlay');
residentsBackdropPointer = null;
if (close) closeResidents();
});
  $('residentsOverlay').addEventListener('pointercancel', () => { residentsBackdropPointer = null;
});
  $('previousButton').addEventListener('click', event => { event.stopPropagation();
readerBack();
});
  $('nextButton').addEventListener('click', event => { event.stopPropagation();
readerNext();
});
  $('dialogue').addEventListener('click', event => { if ((!typewriter || !typewriter.isTyping()) && event.target.closest('#dialogueText') && $('dialogueText').scrollHeight > $('dialogueText').clientHeight) return;
if (!event.target.closest('button')) { $('dialogue').focus({ preventScroll: true });
readerNext();
} });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.repeat && ['Enter',' '].includes(event.key) && event.target instanceof HTMLElement && event.target.closest('button')) { event.preventDefault();
return;
}
    if (event.key === 'Escape' && event.target === $('saveNoticeClose') && !$('saveNotice').hidden) { event.preventDefault();
$('saveNotice').hidden = true;
return;
}
    if (state.overlay === 'extras' || state.overlay === 'save' || state.overlay === 'memories' || state.overlay === 'view' || state.overlay === 'guide' || state.overlay === 'event-image' || state.overlay === 'slideshow' || state.overlay === 'settei' || state.overlay === 'side') return;
    if (state.overlay === 'achieve') return;
    if (state.overlay === 'notes') return;
    if (state.overlay === 'complete') return;
    const modal = state.overlay ? $('residentsOverlay') : !$('titleScreen').hidden ? $('titleScreen') : !$('endingScreen').hidden ? $('endingScreen') : null;
    if (modal && event.key === 'Tab') {
      const focusable = [...modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(el => el.getClientRects().length);
      if (!focusable.length) { event.preventDefault();
return;
}
      if (!state.overlay && !$('saveNotice').hidden && $('saveNotice').style.visibility !== 'hidden') focusable.push($('saveNoticeClose'));
      const index = focusable.indexOf(document.activeElement);
      if (index < 0 || (!event.shiftKey && index === focusable.length - 1) || (event.shiftKey && index === 0)) { event.preventDefault();
focusable[event.shiftKey ? focusable.length - 1 : 0].focus();
}
      return;
    }
    if (event.key === 'Escape' && state.overlay) { event.preventDefault();
closeResidents();
return;
}
    if (state.active && !state.overlay && event.key === 'Backspace' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.target instanceof HTMLElement && event.target.closest('button')) { event.preventDefault(); return; }
    if (!state.active || state.overlay || event.repeat || !['ArrowLeft', 'Backspace', 'ArrowRight', 'Enter', ' '].includes(event.key)) return;
    const arrowKey = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    // 矢印キーはボタンを作動させないので、ボタンにフォーカスがあっても前後の文章へ移動できる。
    if (event.target instanceof HTMLElement && event.target.closest((arrowKey ? '' : 'button, ') + 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .overlay')) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (!enabled.back && (event.key === 'ArrowLeft' || event.key === 'Backspace')) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft' || event.key === 'Backspace') readerBack();
else readerNext();
  });
  const title = String(setting('title', ''));
document.title = title;
$('titleText').textContent = title;
$('subtitleText').textContent = String(setting('subtitle', ''));
  const first = lines.get(startId), titleBackground = first && imagePath(first.background);
  if (titleBackground) $('titleScreen').style.setProperty('--title-background', `url(${JSON.stringify(titleBackground)})`);
  window.addEventListener('beforeunload', () => { persistAuto(true); flushRead(); flushStats(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { persistAuto(true); flushRead(); flushStats(); clearTimer(); }
else scheduleAuto();
});
  updateMode();
  setUnderlayInert(true);
$('startButton').focus({ preventScroll: true });
  if (!startId || !lines.has(startId)) fail(text("error.start", "開始行が見つかりません。settings の start_id を確認してください。"));
})();
