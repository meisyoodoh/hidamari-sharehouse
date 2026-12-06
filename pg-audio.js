(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgAudio = api;
})(typeof window === 'object' ? window : null, function (root) {
  'use strict';
  function resolveBgm(assign, line) {
    if (!Array.isArray(assign) || !line) return null;
    const find = target => { const x = assign.find(a => a && String(a.target) === target); return x ? String(x.bgm || '') : null; };
    for (const key of [line.id, line.scene, '*']) {
      if (key == null || key === '') continue;
      const result = find(String(key)); if (result !== null) return result || null;
    }
    return null;
  }
  const clamp = n => Number.isFinite(Number(n)) ? Math.max(0, Math.min(1, Number(n))) : 0.6;
  // Only relative local paths: reject absolute, protocol, network and traversal URLs.
  const localPath = p => typeof p === 'string' && !!p.trim() && p === p.trim() && !/^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(p) && !/[?#\\\x00-\x1f\x7f%]/.test(p) && !p.split('/').some(part => part === '..');
  function create({getSettings, sounds = {}, assign = [], createAudio} = {}) {
    let settings = {}; try { settings = typeof getSettings === 'function' ? getSettings() || {} : {}; } catch (_) {}
    let enabled = settings.enabled !== false, volume = clamp(settings.volume === undefined ? 0.6 : settings.volume);
    const doc = root && root.document, factory = createAudio || (path => new root.Audio(path));
    let unlocked = false, desired = null, current = null, active = null, fading = null, pendingSe = null, timer = null, generation = 0, retry = false;
    const disabled = new Set(), effects = new Set();
    function clearFade() { if (timer !== null) clearTimeout(timer); timer = null; generation++; if (fading) { silence(fading); fading = null; } }
    function silence(audio) { if (!audio) return; try { audio.pause(); } catch (_) {} }
    function valid(id, kind) { const s = sounds[id]; return s && s.kind === kind && localPath(s.path) && !disabled.has(id); }
    function broken(id) {
      if (disabled.has(id)) return;
      disabled.add(id);
      if (pendingSe && pendingSe.id === id) pendingSe = null;
      const message = root && root.PgSystem && typeof root.PgSystem.text === 'function' ? root.PgSystem.text('audio.error','音声を読み込めません。') : '音声を読み込めません。';
      if (root && root.console) root.console.warn(message + ' ' + id);
      if (current === id) { clearFade(); silence(active); active = null; current = null; }
    }
    function make(id) {
      try {
        const a = factory(sounds[id].path); if (!a) throw new Error();
        if (a.addEventListener) a.addEventListener('error', () => broken(id), {once:true});
        return a;
      } catch (_) { broken(id); return null; }
    }
    function target(id) { return volume * clamp(sounds[id].volume === undefined ? 1 : sounds[id].volume); }
    function play(a, onFailure = () => { if (a === active) retry = true; }) {
      try { const p = a.play(); if (p && typeof p.catch === 'function') p.catch(onFailure); }
      catch (_) { onFailure(); }
    }
    function fade(a, from, to, done) {
      const token = generation, start = Date.now();
      function tick() {
        if (token !== generation) return;
        const t = Math.min(1, (Date.now() - start) / 600);
        a.volume = Math.max(0, Math.min(1, from + (to - from) * t));
        if (t < 1) timer = setTimeout(tick, 30); else { timer = null; done(); }
      }
      tick();
    }
    function start() {
      if (!enabled || !unlocked || (doc && doc.hidden) || !desired || !valid(desired,'bgm')) return;
      current = desired; active = make(current); if (!active) { current = null; return; }
      const a = active; a.loop = true; a.volume = 0; retry = false; play(a);
      fade(a, 0, target(current), () => {});
    }
    function sync() {
      if (!enabled || !unlocked || (doc && doc.hidden)) return;
      if (current === desired && active) { if (retry || active.paused) { retry = false; play(active); } return; }
      clearFade();
      if (!active) { current = null; start(); return; }
      const old = active; active = null; current = null; fading = old;
      fade(old, old.volume, 0, () => { silence(old); fading = null; start(); });
    }
    function gesture() {
      unlocked = true;
      if (enabled && (!doc || !doc.hidden)) {
        sync();
        if (pendingSe) { const pending = pendingSe; pendingSe = null; if (valid(pending.id,'se')) play(pending.audio, () => { if (enabled && effects.has(pending.audio)) pendingSe = pending; }); }
      }
    }
    if (doc && doc.addEventListener) {
      doc.addEventListener('click', gesture, true); doc.addEventListener('keydown', gesture, true);
      doc.addEventListener('visibilitychange', () => {
        if (doc.hidden) { clearFade(); silence(active); for (const a of effects) silence(a); }
        else if (enabled && unlocked) { if (active && current === desired) { active.volume = target(current); play(active); } else sync(); }
      });
    }
    function onLine(line) { desired = resolveBgm(assign, line); sync(); }
    function playSe(name) {
      const id = 'se_' + name;
      if (!enabled || !unlocked || (doc && doc.hidden) || !valid(id,'se')) return;
      const a = make(id); if (!a) return;
      a.volume = target(id); effects.add(a);
      if (a.addEventListener) { a.addEventListener('ended', () => effects.delete(a), {once:true}); a.addEventListener('error', () => effects.delete(a), {once:true}); }
      play(a, () => { if (enabled && effects.has(a)) pendingSe = {id,audio:a}; });
    }
    function setEnabled(value) {
      enabled = !!value;
      if (!enabled) { clearFade(); silence(active); active = null; current = null; pendingSe = null; for (const a of effects) silence(a); effects.clear(); }
      else sync();
    }
    function setVolume(value) { volume = clamp(value); if (active && current) { clearFade(); active.volume = target(current); } else if (fading) { clearFade(); sync(); } }
    function stop() { clearFade(); silence(active); active = null; current = null; desired = null; pendingSe = null; for (const a of effects) silence(a); effects.clear(); }
    return {onLine,playSe,setEnabled,setVolume,stop};
  }
  return {create,resolveBgm};
});
