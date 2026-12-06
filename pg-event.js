(() => {
  'use strict';
  const text = (key, fallback, vars = {}) => {
    if (window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };

  window.PgEvent = {
    create({ canEnter, onEnter, onExit }) {
      const game = document.getElementById('game');
      const frame = document.getElementById('eventFrame');
      const image = document.getElementById('eventImage');
      const placeholder = document.getElementById('eventPlaceholder');
      const toggle = document.getElementById('eventImageOnly');
      document.getElementById("sceneLabel").setAttribute("data-pg-event-prefix", text("event.title_prefix", "交流："));
      const enabled = !window.PgSystem || typeof window.PgSystem.get !== 'function' || window.PgSystem.get('enable_image_only', true);
      let imageOnly = false;

      const exit = (focus = false) => {
        if (!imageOnly) return;
        imageOnly = false;
        game.classList.remove('pg-event-image-only');
        toggle.setAttribute('aria-pressed', 'false');
        toggle.textContent = text("event.image_only", "画像のみ");
        onExit();
        if (focus && !toggle.hidden && !toggle.inert) toggle.focus({ preventScroll: true });
      };
      const sync = () => {
        const available = !frame.hidden && !image.hidden && placeholder.hidden;
        const restoreFocus = !available && imageOnly && document.activeElement === toggle;
        if (!available) exit();
        game.classList.toggle('pg-event-on', available);
        toggle.hidden = !available || !enabled;
        const dialogue = document.getElementById('dialogue');
        if (restoreFocus && !dialogue.inert) dialogue.focus({ preventScroll: true });
      };
      toggle.addEventListener('click', event => {
        event.stopPropagation();
        if (imageOnly) { exit(true); return; }
        if (!enabled || !canEnter()) return;
        imageOnly = true;
        onEnter();
        game.classList.add('pg-event-image-only');
        toggle.setAttribute('aria-pressed', 'true');
        toggle.textContent = text("event.restore_text", "本文を戻す");
        toggle.focus({ preventScroll: true });
      });
      game.addEventListener('click', event => {
        if (!imageOnly || event.target === toggle) return;
        event.preventDefault(); event.stopImmediatePropagation(); exit(true);
      }, true);
      document.addEventListener('keydown', event => {
        if (!imageOnly || event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') {
          event.preventDefault(); event.stopImmediatePropagation(); exit(true);
        } else if (event.key === 'Tab') {
          event.preventDefault(); toggle.focus({ preventScroll: true });
        } else if (event.target !== toggle && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault(); event.stopImmediatePropagation();
        }
      }, true);
      sync();
      return { sync };
    }
  };
})();
