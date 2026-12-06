/* 読了履歴と結末実績。進行データの更新は呼び出し元の責務です。 */
(() => {
  'use strict';
  const pgText = (key, fallback, vars = {}) => {
    if (window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };
  const STORAGE_PREFIX = 'sharehouse-love-endings-v1:';
  const MAX_BACKUP_BYTES = 1000000;

  function create({ data, signature, getHistory, onOpen = () => {}, onClose = () => {} }) {
    if (!data || !Array.isArray(data.lines) || !Array.isArray(data.characters) ||
        typeof signature !== 'string' || !signature || typeof getHistory !== 'function') {
      throw new TypeError('履歴・実績の設定が正しくありません。');
    }
    const endings = data.lines.filter(line => line.type === 'end');
    const endingIds = new Set(endings.map(line => String(line.id)));
    const names = new Map(data.characters.map(character => [String(character.id), String(character.name || '')]));
    const storageKey = STORAGE_PREFIX + signature;
    let overlay = null, returnFocus = null;
    let notification = null, notificationPending = false, lastFocus = null;

    function displayText(value) {
      return String(value ?? '').replace(/\{\{([^{}]+)\}\}/g, (token, id) => names.has(id) ? names.get(id) : token);
    }
    function element(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function placeNotice() {
      if (!notification) return;
      const modalOpen = !!document.querySelector('.house-extras-overlay, .house-save-overlay') ||
        !!document.querySelector('#residentsOverlay:not([hidden])');
      const hidden = !notificationPending || modalOpen;
      if (notification.hidden !== hidden) notification.hidden = hidden;
      if (hidden) return;
      const title = document.querySelector('#titleScreen:not([hidden]) .title-inner');
      const ending = document.querySelector('#endingScreen:not([hidden]) .ending-inner');
      const target = title || ending || document.querySelector('.topbar') || document.body;
      if (notification.parentElement !== target) target.append(notification);
    }
    function dismissNotice() {
      notificationPending = false;
      if (notification) notification.hidden = true;
      if (lastFocus?.isConnected && lastFocus.getClientRects().length && !lastFocus.closest('[inert]')) lastFocus.focus({ preventScroll: true });
    }
    function notify(message) {
      if (!notification) {
        notification = element('div', 'house-extras-notice');
        notification.setAttribute('role', 'status');
        notification.setAttribute('aria-live', 'polite');
        notification.tabIndex = 0;
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) lastFocus = document.activeElement;
        document.addEventListener('focusin', event => { if (event.target instanceof HTMLElement && !notification.contains(event.target)) lastFocus = event.target; });
        notification.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); event.stopPropagation(); dismissNotice(); } });
        new MutationObserver(placeNotice).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'inert'] });
      }
      notification.replaceChildren();
      const text = element('span', '', message);
      const dismiss = element('button', 'house-extras-notice-close', pgText("history.panel_001", "閉じる"));
      dismiss.type = 'button';
      dismiss.addEventListener('click', dismissNotice);
      notification.append(text, dismiss);
      notificationPending = true;
      placeNotice();
    }
    function readEndings() {
      const raw = localStorage.getItem(storageKey);
      if (raw === null) return new Set();
      let parsed;
      try { parsed = JSON.parse(raw); } catch { throw new Error('結末実績の保存データを読み取れません。'); }
      if (!parsed || parsed.schema !== 1 || !Array.isArray(parsed.ids) ||
          !parsed.ids.every(id => typeof id === 'string' && endingIds.has(id))) {
        throw new Error('結末実績の保存データが壊れているか、現在の物語と一致しません。');
      }
      return new Set(parsed.ids);
    }
    function mergeEndings(ids) {
      const unlocked = readEndings();
      for (const id of ids) unlocked.add(id);
      // 再読で別画面の直近の追加を取り込む。localStorageに原子的な和集合操作はない。
      for (const id of readEndings()) unlocked.add(id);
      localStorage.setItem(storageKey, JSON.stringify({ schema: 1, ids: [...unlocked] }));
      return unlocked;
    }
    function parseStoredIds(raw) {
      if (typeof raw !== 'string' || raw.length > MAX_BACKUP_BYTES) throw new Error('実績データが大きすぎるか不正です。');
      let parsed; try { parsed = JSON.parse(raw); } catch { throw new Error('実績データが破損しています。'); }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.schema !== 1 || !Array.isArray(parsed.ids) || !parsed.ids.every(id => typeof id === 'string' && id.length > 0)) throw new Error('実績データの形式が不正です。');
      return [...new Set(parsed.ids)];
    }
    function matchIds(ids) {
      const unique = [...new Set(ids)];
      return { known: unique.filter(id => endingIds.has(id)), excluded: unique.filter(id => !endingIds.has(id)) };
    }
    function mergeWarning(match, source) {
      return pgText("endings.merge_confirm", "{{source}}から現在の実績に追加しますか？ 一致 {{known}} 件、除外 {{excluded}} 件です。同じIDでも結末の内容が変わっている可能性があります。現在の実績と元データは保持します。", {source, known: match.known.length, excluded: match.excluded.length});
    }
    function recordEnding(lineId) {
      const id = String(lineId);
      if (!endingIds.has(id)) {
        const error = '結末ではない行を実績に記録できません。';
        notify(error);
        return { ok: false, error };
      }
      try {
        mergeEndings([id]);
        return { ok: true };
      } catch (error) {
        const message = `結末実績を保存できませんでした。ブラウザーの保存設定や空き容量を確認してください。${error instanceof Error && error.message.startsWith('結末実績の保存データ') ? ' ' + error.message : ''}`;
        notify(message);
        return { ok: false, error: message };
      }
    }
    function close() {
      if (!overlay) return;
      window.HouseMemoryArt?.close();
      const old = overlay;
      overlay = null;
      document.removeEventListener('keydown', onKeydown, true);
      old.remove();
      try { onClose(); }
      finally {
        if (returnFocus && returnFocus.isConnected && typeof returnFocus.focus === 'function') returnFocus.focus({ preventScroll: true });
        returnFocus = null;
      }
    }
    function onKeydown(event) {
      if (!overlay) return;
      if (event.isComposing || event.keyCode === 229) return;
      if (window.HouseMemoryArt?.key(event)) return;
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); close(); return;
      }
      if (event.key !== 'Tab') return;
      const focusable = [...overlay.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(node => node.getClientRects().length);
      if (!focusable.length) { event.preventDefault(); return; }
      const index = focusable.indexOf(document.activeElement);
      if (index < 0 || (!event.shiftKey && index === focusable.length - 1) || (event.shiftKey && index === 0)) {
        event.preventDefault();
        focusable[event.shiftKey ? focusable.length - 1 : 0].focus();
      }
    }
    function open(title, render) {
      if (overlay) return;
      returnFocus = document.activeElement;
      onOpen();
      try {
      overlay = element('div', 'house-extras-overlay');
      const panel = element('section', 'house-extras-panel');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      const heading = element('h2', 'house-extras-heading', title);
      heading.id = 'house-extras-heading';
      panel.setAttribute('aria-labelledby', heading.id);
      const header = element('div', 'house-extras-header');
      const closeButton = element('button', 'house-extras-close', pgText("history.panel_002", "閉じる"));
      closeButton.type = 'button';
      closeButton.addEventListener('click', close);
      header.append(heading, closeButton);
      const content = element('div', 'house-extras-content');
      render(content);
      panel.append(header, content);
      overlay.append(panel);
      let backdropPointer = null;
      overlay.addEventListener('pointerdown', event => { backdropPointer = event.target === overlay ? event.pointerId : null; });
      overlay.addEventListener('pointerup', event => { const shouldClose = backdropPointer === event.pointerId && event.target === overlay; backdropPointer = null; if (shouldClose) close(); });
      overlay.addEventListener('pointercancel', () => { backdropPointer = null; });
      document.body.append(overlay);
      new MutationObserver(mutations => {
        for (const mutation of mutations) {
          const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
          const feedback = target?.closest('.house-extras-feedback');
          if (feedback && feedback.isConnected && feedback.textContent.trim()) feedback.scrollIntoView({ block: 'nearest' });
        }
      }).observe(content, { subtree: true, childList: true, characterData: true });
      document.addEventListener('keydown', onKeydown, true);
      closeButton.focus({ preventScroll: true });
      } catch (error) {
        if (overlay) close();
        else { try { onClose(); } finally { returnFocus = null; } }
        notify('画面を開けませんでした。もう一度お試しください。');
      }
    }
    function openHistory() {
      open(pgText("history.panel_003", "読了履歴"), content => {
        const note = element('p', 'house-extras-note', pgText("history.panel_004", "表示済みの会話と決定済みの選択を表示します。画像やExcelは履歴に含まれません。"));
        content.append(note);
        let history;
        try {
          history = getHistory();
          if (!Array.isArray(history)) throw new Error('履歴データの形式が正しくありません。');
        } catch (error) {
          content.append(element('p', 'house-extras-error', pgText("history.panel_005", "履歴を読み取れませんでした。{{value1}}", {value1: error instanceof Error ? ' ' + error.message : ''})));
          return;
        }
        const entries = history.filter(item => item && (item.type === 'line' || item.type === 'choice'))
          .map(item => ({ type: item.type, speaker: displayText(item.speaker), text: displayText(item.text) }));
        const controls = element('div', 'house-extras-search-controls');
        const label = element('label', 'house-extras-search-label', pgText("history.panel_006", "名前・本文を検索"));
        label.htmlFor = 'house-extras-search';
        const search = element('input', 'house-extras-search'); search.id = 'house-extras-search'; search.type = 'search'; search.setAttribute('aria-label', pgText('history.search_label', '履歴を検索')); search.placeholder = pgText("history.panel_007", "名前や本文の一部");
        const exportButton = element('button', 'house-extras-transfer-button', pgText("history.panel_008", "表示中の履歴をCSV出力")); exportButton.type = 'button';
        const latestButton = element('button', 'house-extras-transfer-button', pgText("history.panel_009", "最新へ")); latestButton.type = 'button';
        controls.append(label, search, exportButton, latestButton);
        const count = element('p', 'house-extras-count'); count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite');
        const list = element('ol', 'house-extras-list');
        const empty = element('p', 'house-extras-empty');
        const feedback = element('p', 'house-extras-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
        content.append(controls, count, empty, list, feedback);
        let visible = entries;
        const searchKey = value => value.normalize('NFKC').toLocaleLowerCase('ja-JP');
        function updateList() {
          const query = searchKey(search.value.trim());
          visible = query ? entries.filter(item => searchKey(item.speaker).includes(query) || searchKey(item.text).includes(query)) : entries;
          count.textContent = pgText("history.panel_010", "表示 {{value1}} 件 / 履歴 {{value2}} 件", {value1: visible.length, value2: entries.length});
          empty.textContent = visible.length ? '' : entries.length ? pgText("history.panel_011", "該当する履歴はありません。") : pgText("history.panel_012", "まだ表示された会話はありません。");
          list.replaceChildren();
          for (const [index, item] of visible.entries()) {
            const row = element('li', 'house-extras-entry');
            const name = item.type === 'choice' ? '選択' : item.speaker || '会話';
            row.append(element('strong', 'house-extras-label', name), element('p', 'house-extras-text', item.text));
            if (index === visible.length - 1) row.append(element('span', 'house-extras-latest', query ? pgText("history.panel_013", "表示中の最後") : pgText("history.panel_014", "最新")));
            list.append(row);
          }
          if (query && list.firstElementChild && content.isConnected) {
            const delta = list.firstElementChild.getBoundingClientRect().top - controls.getBoundingClientRect().bottom - 8;
            content.scrollTop += delta;
          }
        }
        function csvCell(value) {
          let text = String(value ?? '');
          // Prefix an apostrophe when spreadsheet apps could interpret a cell as a formula.
          if (/^[\s\uFEFF]*[=+\-@]/u.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
          return '"' + text.replace(/"/g, '""') + '"';
        }
        search.addEventListener('input', updateList);
        latestButton.addEventListener('click', () => list.lastElementChild?.scrollIntoView({ block: 'end' }));
        exportButton.addEventListener('click', () => {
          try {
            const rows = [['種類', '話者', '内容'], ...visible.map(item => [item.type === 'choice' ? '選択' : '会話', item.speaker, item.text])];
            const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
            const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
            const link = element('a'); link.href = url; link.download = 'sharehouse-history.csv'; document.body.append(link); link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000); feedback.textContent = pgText("history.panel_015", "{{value1}} 件の履歴をCSVに書き出しました。", {value1: visible.length});
          } catch (error) { feedback.textContent = pgText("history.panel_016", "CSVを書き出せませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
        });
        updateList();
        requestAnimationFrame(() => { if (overlay?.contains(content)) content.scrollTop = content.scrollHeight; });
      });
    }
    function renderBrokenRecovery(content) {
      let captured;
      try { captured = localStorage.getItem(storageKey); }
      catch { return; }
      if (captured === null) return;
      content.append(element('p', 'house-extras-note', pgText("endings.panel_017", "現在の実績は読み取れないため保護しています。生データのJSON退避ができます。再開する場合は、ブラウザー内の別の保存先に原本を残してから現在の実績を空にします。")));
      const transfer = element('div', 'house-extras-transfer');
      const download = element('button', 'house-extras-transfer-button', pgText("endings.panel_018", "破損した実績をJSONで退避")); download.type = 'button';
      const reset = element('button', 'house-extras-transfer-button', pgText("endings.panel_019", "原本を保存して実績を再開")); reset.type = 'button';
      const feedback = element('p', 'house-extras-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
      download.addEventListener('click', () => {
        try {
          if (localStorage.getItem(storageKey) !== captured) throw new Error('保存内容が変わりました。画面を開き直してください。');
          const payload = JSON.stringify({ format: 'sharehouse-love-endings-recovery', schema: 1, signature, key: storageKey, raw: captured }, null, 2);
          const url = URL.createObjectURL(new Blob([payload], { type: 'application/json;charset=utf-8' }));
          const link = element('a'); link.href = url; link.download = 'sharehouse-endings-recovery.json'; document.body.append(link); link.click(); link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000); feedback.textContent = pgText("endings.panel_020", "生データのJSONを退避しました。通常の実績JSONとしては読み込めません。");
        } catch (error) { feedback.textContent = pgText("endings.panel_021", "退避できませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
      });
      reset.addEventListener('click', () => {
        if (!window.confirm(pgText("endings.panel_022", "読み取れない現在の実績を空にして再開します。変更前の原本はブラウザー内の別の保存先に残します。続けますか？"))) { feedback.textContent = pgText("endings.panel_023", "再開を取り消しました。原本は変更していません。"); return; }
        try {
          if (localStorage.getItem(storageKey) !== captured) throw new Error('保存内容が変わりました。画面を開き直してください。');
          let backupKey, attempts = 0;
          do {
            backupKey = `${storageKey}:recovery:${Date.now()}-${Math.random().toString(36).slice(2)}`;
            if (++attempts > 10) throw new Error('原本の退避先を確保できません。');
          } while (localStorage.getItem(backupKey) !== null);
          localStorage.setItem(backupKey, captured);
          if (localStorage.getItem(backupKey) !== captured) throw new Error('原本の退避を確認できません。');
          if (localStorage.getItem(storageKey) !== captured) throw new Error('保存内容が変わりました。現在の実績は変更していません。');
          localStorage.removeItem(storageKey);
          renderGallery(content);
          const result = content.querySelector('.house-extras-feedback');
          if (result) result.textContent = pgText("endings.panel_024", "原本をブラウザー内に保存し、実績を空にして再開しました。");
          content.querySelector('.house-extras-transfer-button')?.focus({ preventScroll: true });
        } catch (error) { feedback.textContent = pgText("endings.panel_025", "再開できませんでした。原本を確認してください。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
      });
      transfer.append(download, reset); content.append(transfer, feedback);
    }
    function renderOlderVersions(content) {
      const area = element('section', 'house-extras-older');
      area.append(element('h3', 'house-extras-older-heading', pgText("endings.panel_026", "過去版の結末実績")));
      area.append(element('p', 'house-extras-note', pgText("endings.panel_027", "過去版は確認した場合のみ一致する結末IDを追加できます。同じIDでも内容が変わる可能性があります。生データは復旧用JSONで退避でき、削除は取り消せません。先に退避してください。")));
      const feedback = element('p', 'house-extras-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
      content.append(area);
      try {
        const versions = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (typeof key !== 'string' || !key.startsWith(STORAGE_PREFIX)) continue;
          const oldSignature = key.slice(STORAGE_PREFIX.length);
          if (!oldSignature || oldSignature === signature || oldSignature.includes(':recovery:')) continue;
          const raw = localStorage.getItem(key);
          if (raw !== null) versions.push({ key, oldSignature, raw });
        }
        versions.sort((a, b) => a.key.localeCompare(b.key));
        const count = element('p', 'house-extras-note', pgText("endings.panel_028", "過去版 {{value1}} 件", {value1: versions.length})); area.append(count);
        let remaining = versions.length;
        versions.forEach((version, index) => {
          const row = element('div', 'house-extras-older-row');
          const short = version.oldSignature.length > 12 ? `${version.oldSignature.slice(0, 12)}…` : version.oldSignature;
          row.append(element('span', '', pgText("endings.panel_029", "過去版 {{value1}} · 署名 {{value2}}", {value1: index + 1, value2: short})));
          const download = element('button', 'house-extras-transfer-button', pgText("endings.panel_030", "復旧用JSONを退避")); download.type = 'button';
          download.addEventListener('click', () => {
            try {
              const raw = localStorage.getItem(version.key);
              if (raw === null) throw new Error('保存データが見つかりません。画面を開き直してください。');
              const payload = JSON.stringify({ format: 'sharehouse-love-endings-recovery', schema: 1, signature: version.oldSignature, key: version.key, raw }, null, 2);
              const url = URL.createObjectURL(new Blob([payload], { type: 'application/json;charset=utf-8' }));
              const link = element('a'); link.href = url; link.download = `sharehouse-endings-older-${index + 1}.json`; document.body.append(link); link.click(); link.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000); feedback.textContent = pgText("endings.panel_031", "過去版の生データを退避しました。通常の実績JSONとしては読み込めません。");
            } catch (error) { feedback.textContent = pgText("endings.panel_032", "退避できませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
          });
          row.append(download);
          if (/^[0-9a-f]{64}$/.test(version.oldSignature)) {
            const merge = element('button', 'house-extras-transfer-button', pgText("endings.panel_033", "一致する実績を追加")); merge.type = 'button';
            merge.addEventListener('click', () => {
              try {
                if (localStorage.getItem(version.key) !== version.raw) throw new Error('過去版が更新されました。画面を開き直してください。');
                const match = matchIds(parseStoredIds(version.raw));
                readEndings();
                if (!window.confirm(mergeWarning(match, pgText("endings.panel_034", "過去版")))) { feedback.textContent = pgText("endings.panel_035", "追加を取り消しました。"); return; }
                if (localStorage.getItem(version.key) !== version.raw) throw new Error('過去版が更新されました。画面を開き直してください。');
                if (match.known.length) mergeEndings(match.known);
                renderGallery(content);
                const nextFeedback = content.querySelector('.house-extras-older .house-extras-feedback');
                if (nextFeedback) nextFeedback.textContent = pgText("endings.panel_036", "一致 {{value1}} 件を追加し、{{value2}} 件を除外しました。過去版の原本は保持しています。", {value1: match.known.length, value2: match.excluded.length});
                overlay?.querySelector('.house-extras-close')?.focus({ preventScroll: true });
              } catch (error) { feedback.textContent = pgText("endings.panel_037", "過去版を追加できませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
            });
            row.append(merge);
            const remove = element('button', 'house-extras-transfer-button', pgText("endings.panel_038", "過去版を削除")); remove.type = 'button';
            remove.addEventListener('click', () => {
              if (!window.confirm(pgText("endings.panel_039", "過去版の結末実績（署名 {{value1}}）を削除しますか？ この操作は取り消せません。必要な場合は先に復旧用JSONへ退避してください。", {value1: short}))) { feedback.textContent = pgText("endings.panel_040", "削除を取り消しました。"); return; }
              try {
                const suffix = version.key.slice(STORAGE_PREFIX.length);
                if (!version.key.startsWith(STORAGE_PREFIX) || !/^[0-9a-f]{64}$/.test(suffix) || suffix === signature || version.key === storageKey) throw new Error('この保存先は削除できません。');
                if (localStorage.getItem(version.key) !== version.raw) throw new Error('保存内容が変わりました。画面を開き直してください。');
                localStorage.removeItem(version.key);
                row.remove(); remaining -= 1; count.textContent = pgText("endings.panel_041", "過去版 {{value1}} 件", {value1: remaining});
                feedback.textContent = pgText("endings.panel_042", "過去版の結末実績を削除しました。");
                (area.querySelector('button') || overlay?.querySelector('.house-extras-close'))?.focus({ preventScroll: true });
              } catch (error) { feedback.textContent = pgText("endings.panel_043", "過去版を削除できませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
            });
            row.append(remove);
          } else row.append(element('span', 'house-extras-note', pgText("endings.panel_044", "署名形式が不明なため削除不可")));
          area.append(row);
        });
      } catch (error) {
        area.append(element('p', 'house-extras-error', pgText("endings.panel_045", "過去版の実績を一覧できません。ブラウザーの保存設定を確認してください。")));
      }
      const backupSection = element('div', 'house-extras-recovery');
      backupSection.append(element('h4', 'house-extras-older-heading', pgText("endings.panel_046", "破損実績の復旧控え")));
      backupSection.append(element('p', 'house-extras-note', pgText("endings.panel_047", "控えを削除すると取り消せません。先に復旧用JSONへ退避してください。")));
      area.append(backupSection);
      try {
        const backups = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (typeof key !== 'string') continue;
          const match = /^sharehouse-love-endings-v1:([0-9a-f]{64}):recovery:([0-9]+)-([a-z0-9]+)$/.exec(key);
          if (!match) continue;
          const raw = localStorage.getItem(key);
          if (raw !== null) backups.push({ key, sig: match[1], raw });
        }
        backups.sort((a, b) => a.key.localeCompare(b.key));
        const count = element('p', 'house-extras-note', pgText("endings.panel_048", "復旧控え {{value1}} 件", {value1: backups.length})); backupSection.append(count);
        let remaining = backups.length;
        backups.forEach((item, index) => {
          const row = element('div', 'house-extras-older-row');
          row.append(element('span', '', pgText("endings.panel_049", "控え {{value1}} · 署名 {{value2}}…", {value1: index + 1, value2: item.sig.slice(0, 12)})));
          const download = element('button', 'house-extras-transfer-button', pgText("endings.panel_050", "控えをJSON退避")); download.type = 'button';
          download.addEventListener('click', () => {
            try {
              const raw = localStorage.getItem(item.key);
              if (raw === null) throw new Error('復旧控えが見つかりません。');
              const payload = JSON.stringify({ format: 'sharehouse-love-endings-recovery', schema: 1, signature: item.sig, key: item.key, raw }, null, 2);
              const url = URL.createObjectURL(new Blob([payload], { type: 'application/json;charset=utf-8' }));
              const link = element('a'); link.href = url; link.download = `sharehouse-endings-backup-${index + 1}.json`; document.body.append(link); link.click(); link.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000); feedback.textContent = pgText("endings.panel_051", "復旧控えをJSONに退避しました。");
            } catch (error) { feedback.textContent = pgText("endings.panel_052", "退避できませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
          });
          const remove = element('button', 'house-extras-transfer-button', pgText("endings.panel_053", "復旧控えを削除")); remove.type = 'button';
          remove.addEventListener('click', () => {
            if (!window.confirm(pgText("endings.panel_054", "復旧控えを削除しますか？ この操作は取り消せません。先に復旧用JSONへ退避することをお勧めします。"))) { feedback.textContent = pgText("endings.panel_055", "削除を取り消しました。"); return; }
            try {
              if (!/^sharehouse-love-endings-v1:[0-9a-f]{64}:recovery:[0-9]+-[a-z0-9]+$/.test(item.key) || item.key === storageKey) throw new Error('この保存先は削除できません。');
              if (localStorage.getItem(item.key) !== item.raw) throw new Error('復旧控えが更新されました。画面を開き直してください。');
              localStorage.removeItem(item.key); row.remove(); remaining -= 1; count.textContent = pgText("endings.panel_056", "復旧控え {{value1}} 件", {value1: remaining}); feedback.textContent = pgText("endings.panel_057", "復旧控えを削除しました。");
              (backupSection.querySelector('button') || overlay?.querySelector('.house-extras-close'))?.focus({ preventScroll: true });
            } catch (error) { feedback.textContent = pgText("endings.panel_058", "復旧控えを削除できませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
          });
          row.append(download, remove); backupSection.append(row);
        });
      } catch { backupSection.append(element('p', 'house-extras-error', pgText("endings.panel_059", "復旧控えを一覧できません。ブラウザーの保存設定を確認してください。"))); }
      const restore = element('button', 'house-extras-transfer-button', pgText("endings.panel_060", "復旧用JSONを空きの元保存先へ戻す")); restore.type = 'button';
      const restoreFile = element('input'); restoreFile.type = 'file'; restoreFile.accept = '.json,application/json'; restoreFile.hidden = true;
      restore.addEventListener('click', () => restoreFile.click());
      restoreFile.addEventListener('change', async () => {
        const file = restoreFile.files?.[0]; restoreFile.value = '';
        if (!file) return;
        const activeOverlay = overlay;
        try {
          if (!/\.json$/i.test(file.name) || file.size > MAX_BACKUP_BYTES) throw new Error('1,000,000バイト以下の .json ファイルを選んでください。');
          const text = await file.text(); if (!overlay || overlay !== activeOverlay) return;
          let backup; try { backup = JSON.parse(text); } catch { throw new Error('JSONの形式が不正です。'); }
          if (!backup || typeof backup !== 'object' || Array.isArray(backup) || backup.format !== 'sharehouse-love-endings-recovery' || backup.schema !== 1 || typeof backup.signature !== 'string' || !/^[0-9a-f]{64}$/.test(backup.signature) || typeof backup.raw !== 'string') throw new Error('復旧用JSONの形式が不正です。');
          const key = backup.key === undefined ? STORAGE_PREFIX + backup.signature : backup.key;
          if (typeof key !== 'string' || !/^sharehouse-love-endings-v1:[0-9a-f]{64}(?::recovery:[0-9]+-[a-z0-9]+)?$/.test(key) || !key.startsWith(STORAGE_PREFIX + backup.signature) || (key !== STORAGE_PREFIX + backup.signature && !key.startsWith(STORAGE_PREFIX + backup.signature + ':recovery:'))) throw new Error('復旧先が不正です。');
          if (localStorage.getItem(key) !== null) throw new Error('元の保存先にデータがあるため上書きできません。');
          if (!window.confirm(pgText("endings.panel_061", "復旧用JSONの生データを空いている元の保存先に戻しますか？ 内容が破損したままの場合もあります。現在の版の保存先なら現在の実績そのものが戻り、和集合にはしません。"))) { feedback.textContent = pgText("endings.panel_062", "復旧を取り消しました。"); return; }
          if (localStorage.getItem(key) !== null) throw new Error('元の保存先が更新されたため上書きしません。');
          localStorage.setItem(key, backup.raw);
          renderGallery(content);
          const nextFeedback = content.querySelector('.house-extras-older .house-extras-feedback');
          if (nextFeedback) nextFeedback.textContent = pgText("endings.panel_063", "生データを空いていた元の保存先に戻しました。");
          overlay?.querySelector('.house-extras-close')?.focus({ preventScroll: true });
        } catch (error) { if (overlay === activeOverlay) feedback.textContent = pgText("endings.panel_064", "復旧できませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
      });
      backupSection.append(restore, restoreFile);
      area.append(feedback);
    }
    function renderGallery(content) {
        content.replaceChildren();
        content.append(element('p', 'house-extras-note', pgText("endings.panel_065", "到達した結末だけを表示します。実績のJSONには画像・Excel・セーブ枠は含まれません。")));
        let unlocked;
        try { unlocked = readEndings(); }
        catch (error) {
          content.append(element('p', 'house-extras-error', `実績を読み取れませんでした。ブラウザーの保存設定を確認してください。${error instanceof Error && error.message.startsWith('結末実績の保存データ') ? ' ' + error.message : ''}`));
          renderBrokenRecovery(content);
          renderOlderVersions(content);
          return;
        }
        content.append(element('p', 'house-extras-count', pgText("endings.panel_066", "解放 {{value1}} / {{value2}}", {value1: unlocked.size, value2: endings.length})));
        const list = element('ol', 'house-extras-list');
        endings.forEach((line, index) => {
          const row = element('li', 'house-extras-entry');
          const isUnlocked = unlocked.has(String(line.id));
          row.append(element('strong', 'house-extras-label', pgText("endings.panel_067", "結末 {{value1}} · {{value2}}", {value1: index + 1, value2: isUnlocked ? '解放済み' : '未解放'})));
          if (isUnlocked) {
            const image = Array.isArray(data.images) && data.images.find(item => item && item.id === line.event && item.kind === 'event');
            if (image && window.HouseMemoryArt) {
              const title = typeof image.description === 'string' && image.description ? image.description : pgText("endings.panel_068", "結末の一枚");
              row.append(window.HouseMemoryArt.thumb(image.path, title, line.scene || '', () => overlay.querySelector('.house-extras-panel')));
            }
            row.append(element('p', 'house-extras-text', displayText(line.text)));
          }
          list.append(row);
        });
        content.append(list);
        if (!endings.length) content.append(element('p', 'house-extras-empty', pgText("endings.panel_069", "結末は登録されていません。")));
        const transfer = element('div', 'house-extras-transfer');
        const exportButton = element('button', 'house-extras-transfer-button', pgText("endings.panel_070", "実績JSONを書き出す")); exportButton.type = 'button';
        const importButton = element('button', 'house-extras-transfer-button', pgText("endings.panel_071", "実績JSONを読み込む")); importButton.type = 'button';
        const fileInput = element('input'); fileInput.type = 'file'; fileInput.accept = '.json,application/json'; fileInput.hidden = true;
        const feedback = element('p', 'house-extras-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
        exportButton.addEventListener('click', () => {
          try {
            const current = [...readEndings()];
            const payload = JSON.stringify({ format: 'sharehouse-love-endings', schema: 1, signature, ids: current }, null, 2);
            const url = URL.createObjectURL(new Blob([payload], { type: 'application/json;charset=utf-8' }));
            const link = element('a'); link.href = url; link.download = 'sharehouse-endings.json'; document.body.append(link); link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000); feedback.textContent = pgText("endings.panel_072", "実績JSONを書き出しました。");
          } catch (error) { feedback.textContent = pgText("endings.panel_073", "実績を書き出せませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
        });
        importButton.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async () => {
          const file = fileInput.files?.[0]; fileInput.value = '';
          if (!file) return;
          const activeOverlay = overlay;
          try {
            if (!/\.json$/i.test(file.name)) throw new Error('拡張子が .json のファイルを選んでください。');
            if (file.size > MAX_BACKUP_BYTES) throw new Error('JSONは1,000,000バイト以下にしてください。');
            const text = await file.text();
            if (!overlay || activeOverlay !== overlay) return;
            let backup;
            try { backup = JSON.parse(text); } catch { throw new Error('JSONの形式が不正です。'); }
            if (!backup || typeof backup !== 'object' || Array.isArray(backup) || backup.format !== 'sharehouse-love-endings' || backup.schema !== 1 || typeof backup.signature !== 'string' || !backup.signature || !Array.isArray(backup.ids) || !backup.ids.every(id => typeof id === 'string' && id.length > 0)) throw new Error('実績JSONの形式が不正です。');
            const match = matchIds(backup.ids);
            if (backup.signature === signature && match.excluded.length) throw new Error('現在の版の実績JSONに存在しない結末IDがあります。');
            readEndings();
            if (!window.confirm(mergeWarning(match, backup.signature === signature ? pgText("endings.panel_074", "実績JSON") : pgText("endings.panel_075", "別の版の実績JSON")) + ' 画像・Excel・セーブ枠は含まれません。')) { feedback.textContent = pgText("endings.panel_076", "読込を取り消しました。"); return; }
            if (match.known.length) mergeEndings(match.known);
            renderGallery(content);
            content.querySelector('.house-extras-feedback').textContent = pgText("endings.panel_077", "一致 {{value1}} 件を追加し、{{value2}} 件を除外しました。", {value1: match.known.length, value2: match.excluded.length});
            content.querySelectorAll('.house-extras-transfer-button')[1].focus({ preventScroll: true });
          } catch (error) { if (overlay === activeOverlay) feedback.textContent = pgText("endings.panel_078", "実績を読み込めませんでした。{{value1}}", {value1: error instanceof Error ? error.message : String(error)}); }
        });
        transfer.append(exportButton, importButton, fileInput); content.append(transfer, feedback);
        renderOlderVersions(content);
    }
    function openGallery() {
      open(pgText("endings.panel_079", "結末実績"), renderGallery);
    }
    return { openHistory, openGallery, recordEnding };
  }
  window.HouseExtras = Object.freeze({ create });
})();
