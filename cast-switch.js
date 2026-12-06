/* 同じ game.html で住人の組を選択し、新組の保存領域を隔離する。 */
(function () {
  'use strict';
  const enabled = !(window.GAME_SYSTEM && window.GAME_SYSTEM.system && window.GAME_SYSTEM.system.enable_cast_switch === false);
  const id = enabled && new URL(window.location.href).searchParams.get('cast') === '1' ? 1 : 2;
  const api = window.PgCast = {id, enabled};
  if (id === 2) {
    const prefix = 'sharehouse-cast2:';
    let native;
    try { native = window.localStorage; } catch (_) { native = null; }
    let guard = null;
    const requireStorage = () => { if (!native) throw new Error('保存領域を利用できません。'); return native; };
    const keys = () => {
      const s = requireStorage(), result = [];
      for (let i = 0; i < s.length; i++) { const key = s.key(i); if (key && key.startsWith(prefix)) result.push(key.slice(prefix.length)); }
      return result;
    };
    const store = {
      get length() { return keys().length; },
      key(index) { return keys()[Number(index)] ?? null; },
      getItem(key) { return requireStorage().getItem(prefix + String(key)); },
      setItem(key, value) { key = String(key); if (guard && !guard(key)) throw new Error('復元後の再読み込み待ちです。'); requireStorage().setItem(prefix + key, String(value)); },
      removeItem(key) { key = String(key); if (guard && !guard(key)) throw new Error('復元後の再読み込み待ちです。'); requireStorage().removeItem(prefix + key); },
      clear() { for (const key of keys()) this.removeItem(key); }
    };
    // ウィンドウのアクセサーを覆い、既存部品の保存操作とキー列挙をすべて同じ領域に向ける。
    Object.defineProperty(window, 'localStorage', {configurable:true, get() { return store; }});
    api.setWriteGuard = fn => { guard = fn; };
    api.notifyStorage = (key, oldValue, newValue) => {
      const event = new Event('storage');
      Object.defineProperties(event, {key:{value:key}, oldValue:{value:oldValue}, newValue:{value:newValue}, storageArea:{value:store}, url:{value:location.href}});
      window.dispatchEvent(event);
    };
    // 他タブから来た実際の StorageEvent を論理キーに翻訳し、別組の変更は見せない。
    window.addEventListener('storage', event => {
      if (event.storageArea !== native) return;
      event.stopImmediatePropagation();
      if (event.key === null) { api.notifyStorage(null, null, null); return; }
      if (event.key.startsWith(prefix)) api.notifyStorage(event.key.slice(prefix.length), event.oldValue, event.newValue);
    }, true);
  }
  document.addEventListener('DOMContentLoaded', () => {
    const box = document.getElementById('castChoice'), label = document.getElementById('castCurrent'), button = document.getElementById('castSwitchButton');
    if (!enabled || !box || !label || !button) return;
    box.hidden = false;
    label.textContent = id === 2 ? '現在：新しい住人8人' : '現在：これまでの住人8人';
    button.textContent = id === 2 ? 'これまでの住人8人に切り替える' : '新しい住人8人に切り替える';
    button.addEventListener('click', () => {
      const url = new URL(window.location.href);
      if (id === 2) url.searchParams.set('cast', '1'); else url.searchParams.delete('cast');
      window.location.href = url.href;
    });
  }, {once:true});
})();
