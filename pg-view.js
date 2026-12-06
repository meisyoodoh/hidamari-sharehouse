(() => {
  'use strict';
  const text = (key, fallback, vars = {}) => {
    if (window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };
  const escapeText = value => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const KEY = 'sharehouse-view-preferences-v1';

  function create({ game, button, canOpen, onOpen, onClose, onAudioChange, hasAudio = false }) {
    const config = window.PgReader.viewConfig(), choices = config.choices;
    let configuredOutline = false;
    try { configuredOutline = !!(window.PgSystem && typeof window.PgSystem.get === 'function' && window.PgSystem.get('default_strong_outline', false) === true); } catch (_) {}
    const sys = (key, fallback) => window.PgSystem && typeof window.PgSystem.get === 'function' ? window.PgSystem.get(key, fallback) : fallback;
    const supported = [0,20,40,80];
    let speeds = String(sys('typewriter_options', '0,20,40,80')).split(',').map(x => Number(x.trim())).filter(x => supported.includes(x));
    let defaultSpeed = Number(sys('typewriter_default', 0)); if (!supported.includes(defaultSpeed)) defaultSpeed = 0;
    speeds = [...new Set([...speeds, defaultSpeed])];
    const rawVolume = Number(sys('audio_default_volume', 0.6));
    const defaults = {...config.defaults, strongOutline:configuredOutline, typewriterSpeed:defaultSpeed, audioEnabled:sys('audio_default_enabled', true) === true, audioVolume:Number.isFinite(rawVolume) && rawVolume >= 0 && rawVolume <= 1 ? rawVolume : 0.6};
    const audioChanged = () => { if (typeof onAudioChange === 'function') onAudioChange({enabled:view.audioEnabled, volume:view.audioVolume}); };
    let view = { ...defaults }, overlay = null;
    const parse = raw => {
      try {
        const stored = JSON.parse(raw);
        if (!stored || typeof stored !== 'object') return {...defaults};
        return {...window.PgReader.reconcileView(stored, choices, defaults), strongOutline:typeof stored.strongOutline === 'boolean' ? stored.strongOutline : Object.hasOwn(stored, 'strongOutline') ? configuredOutline : false, typewriterSpeed:speeds.includes(stored.typewriterSpeed) ? stored.typewriterSpeed : defaults.typewriterSpeed, audioEnabled:typeof stored.audioEnabled === 'boolean' ? stored.audioEnabled : defaults.audioEnabled, audioVolume:typeof stored.audioVolume === 'number' && Number.isFinite(stored.audioVolume) && stored.audioVolume >= 0 && stored.audioVolume <= 1 ? stored.audioVolume : defaults.audioVolume};
      } catch (_) { /* 壊れた値は標準に戻す。 */ }
      return { ...defaults };
    };
    try { view = parse(window.localStorage.getItem(KEY));
} catch (_) { /* 標準設定で続行。 */ }
    const apply = () => { game.style.setProperty('--pg-dialog-font', `${view.font}px`);
game.style.setProperty('--pg-dialog-alpha', String(view.alpha));
game.classList.toggle('pg-strong-outline', view.strongOutline);
};
    const syncControls = () => {
      if (!overlay) return;
      overlay.querySelector('.pg-view-font').value = String(view.font);
      overlay.querySelector('.pg-view-alpha').value = String(view.alpha);
      overlay.querySelector('.pg-view-auto').value = String(view.autoSpeed);
      overlay.querySelector('.pg-view-outline').checked = view.strongOutline;
      overlay.querySelector('.pg-view-typewriter').value = String(view.typewriterSpeed);
      overlay.querySelector('.pg-view-audio-enabled').checked = view.audioEnabled;
      overlay.querySelector('.pg-view-audio-volume').value = String(view.audioVolume);
    };
    apply();
    window.addEventListener('storage', event => {
      if (event.key !== KEY && event.key !== null) return;
      try { if (event.storageArea !== window.localStorage) return;
} catch (_) { return;
}
      view = parse(event.key === null ? null : event.newValue);
      apply();
syncControls();
      audioChanged();
    });
    function close({ restoreFocus = true } = {}) {
      if (!overlay) return;
      const old = overlay;
overlay = null;
document.removeEventListener('keydown', keydown, true);
old.remove();
      button.setAttribute('aria-expanded', 'false');
onClose();
      if (restoreFocus && button.isConnected && !button.inert) button.focus({ preventScroll: true });
    }
    function keydown(event) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault();
event.stopPropagation();
close();
return;
}
      if (event.key !== 'Tab') return;
      const nodes = [...overlay.querySelectorAll('button:not([disabled]), select:not([disabled]), input:not([disabled])')];
      const index = nodes.indexOf(document.activeElement);
      if (index < 0 || (!event.shiftKey && index === nodes.length - 1) || (event.shiftKey && index === 0)) {
        event.preventDefault();
nodes[event.shiftKey ? nodes.length - 1 : 0].focus();
      }
    }
    function open() {
      if (overlay || !canOpen()) return;
      overlay = document.createElement('div');
overlay.className = 'pg-view-overlay';
      overlay.innerHTML = `<section class="pg-view-panel" role="dialog" aria-modal="true" aria-labelledby="pgViewTitle"><div class="pg-view-header"><h2 id="pgViewTitle">${escapeText(text("view.heading", "見やすさを調整"))}</h2><button class="pg-view-close" type="button" aria-label="${escapeText(text("view.close_aria", "閉じる"))}">×</button></div><label>${escapeText(text("view.font", "本文の文字サイズ"))}<select class="pg-view-font"><option value="20">${escapeText(text("view.font_small", "小 20px"))}</option><option value="24">${escapeText(text("view.font_normal", "標準 24px"))}</option><option value="28">${escapeText(text("view.font_large", "大 28px"))}</option></select></label><label>${escapeText(text("view.alpha", "会話背景の濃さ"))}<select class="pg-view-alpha"><option value="0.22">${escapeText(text("view.alpha_light", "うすい 22%"))}</option><option value="0.5">${escapeText(text("view.alpha_normal", "標準 50%"))}</option><option value="0.85">${escapeText(text("view.alpha_dark", "濃い 85%"))}</option></select></label><small>${escapeText(text("view.alpha_hint", "うすい：背景が見える / 濃い：文字を読みやすく"))}</small><label class="pg-view-outline-label"><input class="pg-view-outline" type="checkbox" aria-label="${escapeText(text("view.strong_outline", "文字のふちどりを強くする"))}">${escapeText(text("view.strong_outline", "文字のふちどりを強くする"))}</label><label>${escapeText(text("view.auto", "オートの速さ"))}<select class="pg-view-auto"><option value="1.6">${escapeText(text("view.auto_slow", "ゆっくり（×1.6）"))}</option><option value="1">${escapeText(text("view.auto_normal", "標準（×1）"))}</option><option value="0.6">${escapeText(text("view.auto_fast", "はやい（×0.6）"))}</option></select></label><button class="pg-view-reset" type="button">${escapeText(text("view.reset", "初期値に戻す"))}</button><p role="status" aria-live="polite"></p></section>`;
      const panel = overlay.querySelector('.pg-view-panel'), reset = overlay.querySelector('.pg-view-reset');
      const makeLabel = (caption, cls, input) => { const label = document.createElement('label'); label.className = cls; label.append(document.createTextNode(caption), input); panel.insertBefore(label, reset); return label; };
      const speed = document.createElement('select'); speed.className = 'pg-view-typewriter';
      const labels = {0:['typewriter.instant','すぐ全部'],40:['typewriter.normal','ふつう（40 文字/秒）'],20:['typewriter.slow','ゆっくり（20 文字/秒）'],80:['typewriter.fast','はやい（80 文字/秒）']};
      for (const value of [0,40,20,80].filter(x => speeds.includes(x))) { const option = document.createElement('option'); option.value = String(value); option.textContent = text(...labels[value]); speed.append(option); }
      makeLabel(text('typewriter.heading','文字の出し方'), 'pg-view-typewriter-label', speed);
      const audioEnabled = document.createElement('input'); audioEnabled.type = 'checkbox'; audioEnabled.className = 'pg-view-audio-enabled';
      const audioVolume = document.createElement('input'); audioVolume.type = 'range'; audioVolume.min = '0'; audioVolume.max = '1'; audioVolume.step = '0.05'; audioVolume.className = 'pg-view-audio-volume';
      makeLabel(text('audio.enabled','音を鳴らす'), 'pg-view-audio-label', audioEnabled).hidden = !hasAudio;
      makeLabel(text('audio.volume','音量'), 'pg-view-audio-label', audioVolume).hidden = !hasAudio;
      const font = overlay.querySelector('.pg-view-font'), alpha = overlay.querySelector('.pg-view-alpha'), auto = overlay.querySelector('.pg-view-auto'), status = overlay.querySelector('[role=status]');
      // Add the configured default when it is absent from the options.
      for (const [select, values, original, suffix] of [[font,choices.font,[20,24,28],'px'],[alpha,choices.alpha,[0.22,0.5,0.85],'%'],[auto,choices.autoSpeed,[1.6,1,0.6],'\u00d7']]) {
        [...select.options].forEach((option, i) => {
          option.value = String(values[i]);
          if (values[i] !== original[i]) option.textContent = suffix === '%' ? `${Math.round(values[i] * 100)}%` : suffix === '\u00d7' ? `\u00d7${values[i]}` : `${values[i]}px`;
        });
        for (const value of values.slice(select.options.length)) {
          const option = document.createElement('option');
          option.value = String(value);
          option.textContent = suffix === '%' ? `${Math.round(value * 100)}%` : `${suffix === '\u00d7' ? '\u00d7' : ''}${value}${suffix === 'px' ? 'px' : ''}`;
          select.append(option);
        }
      }
      const adaptive = document.createElement('optgroup');
      adaptive.label = text('view.auto_adaptive_group', '文章の長さに合わせる');
      for (const option of [...auto.options]) adaptive.append(option);
      const fixed = document.createElement('optgroup');
      fixed.label = text('view.auto_fixed_group', '1 行ごとに一定');
      for (const value of window.PgReader.fixedOptions()) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text('view.auto_fixed', '1 行ごとに {{seconds}} 秒', {seconds: value.slice(1)});
        fixed.append(option);
      }
      auto.append(fixed);
      auto.append(adaptive);
      const sync = () => { font.value = String(view.font);
alpha.value = String(view.alpha);
auto.value = String(view.autoSpeed);
overlay.querySelector('.pg-view-outline').checked = view.strongOutline;
speed.value = String(view.typewriterSpeed); audioEnabled.checked = view.audioEnabled; audioVolume.value = String(view.audioVolume);
apply();
};
      const save = () => { sync(); audioChanged();
try { window.localStorage.setItem(KEY, JSON.stringify(view));
status.textContent = text("view.saved", "表示設定を保存しました。");
} catch (_) { status.textContent = text("view.save_failed", "表示設定を保存できませんでした。今回の画面には反映されます。");
} };
      speed.addEventListener('change', () => { view.typewriterSpeed = Number(speed.value); save(); });
      audioEnabled.addEventListener('change', () => { view.audioEnabled = audioEnabled.checked; save(); });
      audioVolume.addEventListener('input', () => { view.audioVolume = Number(audioVolume.value); save(); });
      font.addEventListener('change', () => { view.font = Number(font.value);
save();
});
      alpha.addEventListener('change', () => { view.alpha = Number(alpha.value);
save();
});
      overlay.querySelector('.pg-view-outline').addEventListener('change', event => { view.strongOutline = event.target.checked; save(); });
      auto.addEventListener('change', () => { view.autoSpeed = auto.value.startsWith('f') ? auto.value : Number(auto.value);
save();
});
      overlay.querySelector('.pg-view-reset').addEventListener('click', () => { view = { ...defaults };
save();
});
      overlay.querySelector('.pg-view-close').addEventListener('click', () => close());
      let pointer = null;
      overlay.addEventListener('pointerdown', event => { pointer = event.target === overlay ? event.pointerId : null;
});
      overlay.addEventListener('pointerup', event => { const shouldClose = pointer === event.pointerId && event.target === overlay;
pointer = null;
if (shouldClose) close();
});
      overlay.addEventListener('pointercancel', () => { pointer = null;
});
      sync();
onOpen();
document.body.append(overlay);
button.setAttribute('aria-expanded', 'true');
      document.addEventListener('keydown', keydown, true);
overlay.querySelector('.pg-view-close').focus({ preventScroll: true });
    }
    button.addEventListener('click', open);
    return { open, close, getAutoSpeed: () => view.autoSpeed, getTypewriterSpeed: () => view.typewriterSpeed, getAudioSettings: () => ({enabled:view.audioEnabled, volume:view.audioVolume}) };
  }
  window.PgView = { create };
})();
