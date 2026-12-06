/* オフライン用の設定参照。読み込み元が壊れていても既定値を使う。 */
(function (host, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (host && host.document) {
    const facade = api.createPgSystem(() => host.GAME_SYSTEM);
    host.PgSystem = facade;
    const apply = () => facade.applyTextAttributes(host.document);
    if (host.document.readyState === 'loading') host.document.addEventListener('DOMContentLoaded', apply, { once: true });
    else apply();
  }
})(typeof window === 'object' ? window : null, function () {
  'use strict';
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const primitive = x => typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x));
  function substitute(value, vars) {
    if (!object(vars)) return value;
    return value.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (whole, name) => own(vars, name) && (primitive(vars[name])) ? String(vars[name]) : whole);
  }
  // Validate system.json rules for offline use.
  const systemRules = {"default_font_px":{"type":"int","min":10,"max":80},"default_dialog_alpha":{"type":"number","min":0,"max":1},"default_auto_speed":{"type":"number","min":0.1,"max":10},"font_option_1":{"type":"int","min":10,"max":80},"font_option_2":{"type":"int","min":10,"max":80},"font_option_3":{"type":"int","min":10,"max":80},"alpha_option_1":{"type":"number","min":0,"max":1},"alpha_option_2":{"type":"number","min":0,"max":1},"alpha_option_3":{"type":"number","min":0,"max":1},"auto_speed_option_1":{"type":"number","min":0.1,"max":10},"auto_speed_option_2":{"type":"number","min":0.1,"max":10},"auto_speed_option_3":{"type":"number","min":0.1,"max":10},"shortcut_auto":{"type":"key"},"shortcut_history":{"type":"key"},"shortcut_memories":{"type":"key"},"shortcut_save":{"type":"key"},"shortcut_view":{"type":"key"},"shortcut_image_only":{"type":"key"},"enable_back":{"type":"bool"},"enable_progress":{"type":"bool"},"enable_image_only":{"type":"bool"},"enable_shortcuts":{"type":"bool"},"enable_view":{"type":"bool"},"enable_auto":{"type":"bool"},"enable_memories":{"type":"bool"},"enable_endings":{"type":"bool"},"enable_history":{"type":"bool"},"choice_guard_ms":{"type":"int","min":0,"max":10000},"history_limit":{"type":"int","min":1,"max":1000},"notice_duration_ms":{"type":"int","min":0,"max":60000},"event_image_fit":{"type":"enum","choices":["cover","contain"]}};
  function validSystem(key, value) {
    const rule = systemRules[key];
    if (!rule) return true;
    if (rule.type === 'bool') return typeof value === 'boolean';
    if (rule.type === 'key') return typeof value === 'string' && [...value].length === 1 && !/[\s\u0000-\u001f\u007f]/u.test(value);
    if (rule.type === 'enum') return rule.choices.includes(value);
    if (rule.type === 'int' || rule.type === 'number') return typeof value === 'number' && Number.isFinite(value) && (rule.type !== 'int' || Number.isInteger(value)) && (rule.min === undefined || value >= rule.min) && (rule.max === undefined || value <= rule.max);
    return true;
  }
  function createPgSystem(source) {
    function read(group, key, fallback) {
      try {
        const data = typeof source === 'function' ? source() : source;
        if (!object(data) || data.version !== 1 || !object(data[group]) || typeof key !== 'string' || !own(data[group], key)) return fallback;
        const value = data[group][key];
        if (!primitive(value) || (fallback !== undefined && typeof value !== typeof fallback) || (group === 'system' && !validSystem(key, value))) return fallback;
        return value;
      } catch (_) { return fallback; }
    }
    const api = {
      get(key, fallback) { return read('system', key, fallback); },
      design(key, fallback) { return read('design', key, fallback); },
      text(key, fallback, vars) {
        const base = typeof fallback === 'string' ? fallback : '';
        let value = read('text', key, base);
        // Excel では前後の空白や改行を保てない。コード側の既定文言が持つ前後の空白（「AUTO 」の区切りなど）は、Excel の文言にも引き継ぐ。
        if (value !== base) value = base.match(/^\s*/)[0] + value.trim() + base.match(/\s*$/)[0];
        return substitute(value, vars);
      },
      hints(lineId) {
        try {
          const data = typeof source === 'function' ? source() : source;
          if (!object(data) || data.version !== 1 || !object(data.hints) || typeof lineId !== 'string' || !own(data.hints, lineId) || !Array.isArray(data.hints[lineId])) return [];
          return data.hints[lineId].filter(item => object(item) && typeof item.text === 'string' && [...item.text].length >= 1 && [...item.text].length <= 200 && Number.isInteger(item.level) && item.level >= 0 && item.level <= 2).map(item => ({text:item.text, level:item.level}));
        } catch (_) { return []; }
      },
      character(id) {
        try {
          const data = typeof source === 'function' ? source() : source;
          if (!object(data) || data.version !== 1 || !object(data.characters) || typeof id !== 'string' || !own(data.characters,id) || !object(data.characters[id])) return {};
          const color=data.characters[id].color;
          if (typeof color !== 'string') return {};
          const hex=/^#(?:[a-f\d]{3}|[a-f\d]{6}|[a-f\d]{8})$/i.test(color);
          const rgba=/^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0?\.\d+|0(?:\.\d+)?|1(?:\.0+)?)\s*\)$/.exec(color);
          return hex || (rgba && rgba.slice(1,4).every(v=>Number(v)<=255)) ? {color} : {};
        } catch (_) { return {}; }
      },
      audio() {
        const empty=()=>({sounds:{},assign:[]});
        try {
          const data=typeof source==='function'?source():source, a=data && data.audio;
          if (!object(data) || data.version!==1 || !object(a) || !object(a.sounds) || !Array.isArray(a.assign)) return empty();
          const sounds={};
          for (const [id,v] of Object.entries(a.sounds)) {
            if (!/^[A-Za-z0-9_]+$/.test(id) || !object(v) || !['bgm','se'].includes(v.kind) || typeof v.path!=='string' || !v.path || typeof v.volume!=='number' || !Number.isFinite(v.volume) || v.volume<0 || v.volume>1) return empty();
            let path = v.path;
            try {
              const decoded = decodeURIComponent(path);
              if (!/^(?:[a-z][a-z\d+.-]*:|[\\/])/i.test(decoded) && !/[?#\\\x00-\x1f\x7f%]/.test(decoded) && !decoded.split('/').some(part => part === '..')) path = decoded;
            } catch (_) {}
            Object.defineProperty(sounds,id,{value:{kind:v.kind,path,volume:v.volume},enumerable:true,writable:true,configurable:true});
          }
          const assign=[];
          for (const v of a.assign) {
            if (!object(v) || typeof v.target!=='string' || !v.target || typeof v.bgm!=='string' || (v.bgm && (!own(sounds,v.bgm) || sounds[v.bgm].kind!=='bgm'))) return empty();
            assign.push({target:v.target,bgm:v.bgm});
          }
          return {sounds,assign};
        } catch (_) { return empty(); }
      },
      image(id) {
        try {
          const data = typeof source === 'function' ? source() : source;
          if (!object(data) || data.version !== 1 || !object(data.images) || typeof id !== 'string' || !own(data.images,id) || !object(data.images[id])) return {};
          const obj=data.images[id], result={};
          for (const k of ['fit','position','scale','offset_x','offset_y']) {
            if (!own(obj,k)) continue;
            const v=obj[k];
            if (k === 'fit' && (v === 'cover' || v === 'contain')) result[k]=v;
            if (k === 'position' && typeof v === 'string' && /^(?:(?:left|right|top|bottom|center)|(?:-?\d+(?:\.\d+)?%))(?:\s+(?:(?:left|right|top|bottom|center)|(?:-?\d+(?:\.\d+)?%))){0,3}$/i.test(v) && typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('object-position', v)) result[k]=v;
            if (['scale','offset_x','offset_y'].includes(k) && typeof v === 'number' && Number.isFinite(v) && v <= 1000 && v >= (k === 'scale' ? 1 : -1000)) result[k]=v;
          }
          return result;
        } catch (_) { return {}; }
      },
      applyTextAttributes(root) {
        if (!root || typeof root.querySelectorAll !== 'function') return;
        const selector = '[data-pg-text], [data-pg-aria-label], [data-pg-title], [data-pg-placeholder]';
        const nodes = Array.from(root.querySelectorAll(selector));
        if (typeof root.matches === 'function' && root.matches(selector)) nodes.unshift(root);
        for (const node of nodes) {
          const key = node.getAttribute('data-pg-text');
          if (key !== null) {
            if (node.children && node.children.length) {
              let textNode = Array.from(node.childNodes).find(child => child.nodeType === 3);
              if (textNode) textNode.nodeValue = api.text(key, textNode.nodeValue || '');
              else {
                const value = api.text(key, '');
                if (value) node.insertBefore(node.ownerDocument.createTextNode(value), node.firstChild);
              }
            } else node.textContent = api.text(key, node.textContent || '');
          }
          for (const attribute of ['aria-label', 'title', 'placeholder']) {
            const attrKey = node.getAttribute('data-pg-' + attribute);
            if (attrKey !== null) node.setAttribute(attribute, api.text(attrKey, node.getAttribute(attribute) || ''));
          }
        }
      }
    };
    return api;
  }
  return { createPgSystem, substitute };
});
