(() => {
  'use strict';
  const pgText = (key, fallback, vars = {}) => {
    if (window.PgSystem && typeof window.PgSystem.text === 'function') return window.PgSystem.text(key, fallback, vars);
    return fallback.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (match, name) => Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
  };
  // The save kit limits decoded JSON to 1,000,000 UTF-16 code units. Allow
  // enough UTF-8 bytes for Japanese text before applying that limit there.
  const MAX_JSON_BYTES = 4000000;
  const MAX_RECOVERY_BYTES = 8000000;
  function create({ saveKit, getSnapshot, onLoad, onOpen = () => {}, onClose = () => {} }) {
    if (!saveKit || !['list', 'save', 'load', 'remove', 'exportData', 'importData', 'autoInfo', 'loadAuto', 'listStoredVersions', 'exportStoredVersion', 'removeStoredVersion', 'recoverCorruptSlot', 'recoverCorruptManual', 'recoverCorruptAuto', 'inspectStoredVersion', 'migrateStoredVersion', 'restoreStoredVersion'].every(key => typeof saveKit[key] === 'function') ||
        typeof getSnapshot !== 'function' || typeof onLoad !== 'function') throw new TypeError('セーブ画面の設定が不正です。');
    const canWrite = () => !window.PgBackup || typeof window.PgBackup.guard !== 'function' || window.PgBackup.guard();
    let overlay = null, previousFocus = null, rows = [], revision = null, status, slotList, autoArea, recoveryArea, importInput, importButton, exportButton;
    const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
    const message = error => error instanceof Error ? error.message : String(error);
    const report = text => { if (status) status.textContent = text; };
    function button(text, action, slot) {
      const node = el('button', 'house-save-button', text); node.type = 'button';
      node.dataset.action = action; if (slot !== undefined) node.dataset.slot = String(slot);
      return node;
    }
    function refresh(focusAction, focusSlot) {
      try {
        const next = saveKit.list();
        if (!Array.isArray(next) || next.length !== 3 || next.some(row => !row || ![1, 2, 3].includes(row.slot) || typeof row.revision !== 'string') ||
            new Set(next.map(row => row.slot)).size !== 3 || new Set(next.map(row => row.revision)).size !== 1) throw new Error('保存枠の一覧が正しくありません。');
        rows = next; revision = rows[0].revision;
      } catch (error) {
        rows = []; revision = null;
        slotList.replaceChildren(el('p', 'house-save-error', pgText("save.panel_001", "保存枠を確認できません。{{value1}}", {value1: message(error)})));
        importButton.disabled = exportButton.disabled = true;
        refreshAuto(); refreshRecovery();
        return;
      }
      const clean = rows.every(row => ['empty', 'ok'].includes(row.status));
      importButton.disabled = !clean; exportButton.disabled = false;
      slotList.replaceChildren();
      for (const row of rows) {
        const card = el('article', 'house-save-slot');
        const title = el('h3', 'house-save-slot-title', pgText("save.panel_002", "保存枠 {{value1}}", {value1: row.slot}));
        const details = el('p', 'house-save-details');
        if (row.status === 'ok') {
          const date = new Date(row.savedAt);
          const when = Number.isNaN(date.getTime()) ? String(row.savedAt || '') : date.toLocaleString('ja-JP');
          details.textContent = pgText("save.panel_003", "保存日時: {{value1}}　／　保存行: {{value2}}", {value1: when, value2: String(row.snapshot?.lineId ?? '')});
        } else if (row.status === 'empty') details.textContent = pgText("save.panel_004", "空き枠");
        else details.textContent = pgText("save.panel_005", "{{value1}}：{{value2}}", {value1: row.status === 'incompatible' ? '別の版' : '読込不可', value2: row.message || '保存内容を確認できません。'});
        const actions = el('div', 'house-save-actions');
        const save = button(pgText("save.panel_006", "保存"), 'save', row.slot), load = button(pgText("save.panel_007", "読込"), 'load', row.slot), remove = button(pgText("save.panel_008", "削除"), 'remove', row.slot);
        save.disabled = !['empty', 'ok'].includes(row.status); load.disabled = row.status !== 'ok'; remove.disabled = row.status !== 'ok';
        actions.append(save, load, remove);
        if (row.status === 'corrupt') actions.append(button(pgText("save.panel_009", "破損枠を復旧"), 'recover-slot', row.slot));
        card.append(title, details);
        if (Array.isArray(row.warnings) && row.warnings.length) card.append(el('p', 'house-save-warning', row.warnings.join(' ')));
        card.append(actions); slotList.append(card);
      }
      if (!clean) slotList.prepend(el('p', 'house-save-warning', pgText("save.panel_010", "読込不可の保存があります。元のデータは保持しています。")));
      refreshAuto();
      refreshRecovery();
      if (focusAction) {
        const match = [...slotList.querySelectorAll('button')].find(node => node.dataset.action === focusAction && node.dataset.slot === String(focusSlot) && !node.disabled);
        (match || overlay.querySelector('.house-save-close'))?.focus({ preventScroll: true });
      }
    }
    function close() {
      if (!overlay) return;
      const old = overlay; overlay = null; document.removeEventListener('keydown', keydown, true); old.remove();
      onClose();
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus({ preventScroll: true });
      previousFocus = null;
    }
    function keydown(event) {
      if (!overlay) return;
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab') return;
      const nodes = [...overlay.querySelectorAll('button:not([disabled]), input:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(node => node.getClientRects().length);
      if (!nodes.length) { event.preventDefault(); return; }
      const index = nodes.indexOf(document.activeElement);
      if (index < 0 || (!event.shiftKey && index === nodes.length - 1) || (event.shiftKey && index === 0)) { event.preventDefault(); nodes[event.shiftKey ? nodes.length - 1 : 0].focus(); }
    }
    function act(action, slot) {
      const row = rows.find(item => item.slot === slot);
      if (!row || revision === null) return;
      try {
        if (action === 'save') {
          const snapshot = getSnapshot();
          if (!snapshot) { report(pgText("save.panel_011", "プレイ中に保存できます。")); return; }
          if (row.status !== 'empty' && !window.confirm(pgText("save.panel_012", "保存枠 {{value1}} を上書きしますか？", {value1: slot}))) { report(pgText("save.panel_013", "上書きを取り消しました。")); return; }
          (canWrite() ? saveKit.save : () => { throw new Error('再読み込み待ちです。'); })(slot, snapshot, { overwrite: true, expectedRevision: row.revision });
          report(pgText("save.panel_014", "保存枠 {{value1}} に保存しました。", {value1: slot})); refresh(action, slot);
        } else if (action === 'remove') {
          if (!window.confirm(pgText("save.panel_015", "保存枠 {{value1}} を削除しますか？", {value1: slot}))) { report(pgText("save.panel_016", "削除を取り消しました。")); return; }
          (canWrite() ? saveKit.remove : () => { throw new Error('再読み込み待ちです。'); })(slot, { confirm: true, expectedRevision: row.revision });
          report(pgText("save.panel_017", "保存枠 {{value1}} を削除しました。", {value1: slot})); refresh('save', slot);
        } else if (action === 'recover-slot') {
          if (row.status !== 'corrupt') return;
          if (!window.confirm(pgText("save.panel_018", "保存枠 {{value1}} の破損を復旧しますか？ 原本をブラウザー内の別の保存先に残し、この枠を空にします。退避に失敗した場合は元データを維持します。", {value1: slot}))) { report(pgText("save.panel_019", "復旧を取り消しました。")); return; }
          try {
            (canWrite() ? saveKit.recoverCorruptSlot : () => { throw new Error('再読み込み待ちです。'); })(slot, { confirm: true, expectedRevision: row.revision });
            refresh('save', slot); report(pgText("save.panel_020", "保存枠 {{value1}} を空にしました。原本は復旧用控えに保存されています。", {value1: slot}));
          } catch (error) {
            report(pgText("save.panel_021", "個別の復旧ができませんでした。{{value1}} 手動保存全体の解析に失敗している場合は、別途確認して全体を復旧できます。", {value1: message(error)}));
            const card = [...slotList.querySelectorAll('.house-save-slot')].find(node => node.querySelector(`[data-action="recover-slot"][data-slot="${slot}"]`));
            const actions = card?.querySelector('.house-save-actions');
            if (actions && !actions.querySelector('[data-action="recover-manual"]')) actions.append(button(pgText("save.panel_022", "手動保存全体の復旧を確認"), 'recover-manual', slot));
          }
        } else if (action === 'recover-manual') {
          if (row.status !== 'corrupt') return;
          if (!window.confirm(pgText("save.panel_023", "手動保存全体を復旧しますか？ 原本をブラウザー内の別の保存先に残し、確認できる正常な枠は保持します。復旧できない枠は空になります。退避に失敗した場合は元データを維持します。正常な全体データは復旧できません。"))) { report(pgText("save.panel_024", "手動保存全体の復旧を取り消しました。")); return; }
          try {
            const result = (canWrite() ? saveKit.recoverCorruptManual : () => { throw new Error('再読み込み待ちです。'); })({ confirm: true, expectedRevision: row.revision });
            const kept = Array.isArray(result.preserved) && result.preserved.length ? `正常な保存枠 ${result.preserved.join('、')} を保持しました。` : '保持できる正常な保存枠はありませんでした。';
            const warnings = Array.isArray(result.warnings) && result.warnings.length ? ` 注意：${result.warnings.join(' ')}` : '';
            refresh('save', slot); report(pgText("save.panel_025", "手動保存を復旧しました。{{value1}} 原本は復旧用控えに保存されています。{{value2}}", {value1: kept, value2: warnings}));
          } catch (error) { report(pgText("save.panel_026", "手動保存全体を復旧できませんでした。{{value1}}", {value1: message(error)})); }
        } else if (action === 'load') {
          const snapshot = saveKit.load(slot);
          const current = saveKit.list();
          if (!Array.isArray(current) || current.find(item => item.slot === slot)?.revision !== row.revision) throw new Error('保存枠が更新されました。もう一度確認してください。');
          const warning = Array.isArray(row.warnings) && row.warnings.length ? `注意：${row.warnings.join(' ')}\n` : '';
          const playing = !!getSnapshot();
          if ((warning || playing) && !window.confirm(pgText("save.panel_027", "{{value1}}{{value2}}保存枠 {{value3}} を読み込みますか？", {value1: warning, value2: playing ? '現在のプレイを終了し、' : '', value3: slot}))) { report(pgText("save.panel_028", "読込を取り消しました。")); return; }
          if (saveKit.list().find(item => item.slot === slot)?.revision !== row.revision) throw new Error('保存枠が更新されました。もう一度確認してください。');
          onLoad(snapshot); close();
        }
      } catch (error) { report(pgText("save.panel_029", "操作できませんでした。{{value1}}", {value1: message(error)})); refresh(action, slot); }
    }
    function refreshAuto() {
      autoArea.replaceChildren();
      try {
        const info = saveKit.autoInfo();
        const card = el('article', 'house-save-slot');
        card.append(el('h3', 'house-save-slot-title', pgText("save.panel_030", "自動保存")));
        if (info.status === 'ok') {
          const date = new Date(info.savedAt), when = Number.isNaN(date.getTime()) ? String(info.savedAt || '') : date.toLocaleString('ja-JP');
          card.append(el('p', 'house-save-details', pgText("save.panel_031", "保存日時: {{value1}}　／　保存行: {{value2}}", {value1: when, value2: String(info.snapshot?.lineId ?? '')})));
          if (Array.isArray(info.warnings) && info.warnings.length) card.append(el('p', 'house-save-warning', info.warnings.join(' ')));
          const load = button(pgText("save.panel_032", "自動保存を読み込む"), 'auto-load');
          load.addEventListener('click', () => {
            try {
              const before = saveKit.autoInfo();
              if (JSON.stringify(before) !== JSON.stringify(info)) throw new Error('自動保存が更新されました。もう一度確認してください。');
              const warning = Array.isArray(info.warnings) && info.warnings.length ? `注意：${info.warnings.join(' ')}\n` : '';
              const playing = !!getSnapshot();
              if ((warning || playing) && !window.confirm(pgText("save.panel_033", "{{value1}}{{value2}}自動保存を読み込みますか？", {value1: warning, value2: playing ? '現在のプレイを終了し、' : ''}))) { report(pgText("save.panel_034", "読込を取り消しました。")); return; }
              if (JSON.stringify(saveKit.autoInfo()) !== JSON.stringify(info)) throw new Error('自動保存が更新されました。もう一度確認してください。');
              const snapshot = saveKit.loadAuto(); onLoad(snapshot); close();
            } catch (error) { report(pgText("save.panel_035", "自動保存を読み込めませんでした。{{value1}}", {value1: message(error)})); refreshAuto(); }
          });
          card.append(load);
        } else if (info.status === 'empty') card.append(el('p', 'house-save-details', pgText("save.panel_036", "まだ自動保存はありません。")));
        else {
          card.append(el('p', 'house-save-error', pgText("save.panel_037", "読込不可：{{value1}} 元データは保持しています。", {value1: info.message || '保存内容を確認できません。'})));
          if (info.status === 'corrupt' && typeof info.revision === 'string') {
            const recover = button(pgText("save.panel_038", "自動保存を復旧"), 'recover-auto');
            recover.addEventListener('click', () => {
              if (!window.confirm(pgText("save.panel_039", "破損した自動保存を復旧しますか？ 原本をブラウザー内の別の保存先に残し、自動保存を空にします。退避に失敗した場合は元データを維持します。"))) { report(pgText("save.panel_040", "自動保存の復旧を取り消しました。")); return; }
              try {
                (canWrite() ? saveKit.recoverCorruptAuto : () => { throw new Error('再読み込み待ちです。'); })({ confirm: true, expectedRevision: info.revision });
                refresh(); report(pgText("save.panel_041", "自動保存を空にしました。原本は復旧用控えに保存されています。プレイ中なら手動保存してから、ページを再読み込みしてください。"));
                overlay?.querySelector('.house-save-close')?.focus({ preventScroll: true });
              } catch (error) { report(pgText("save.panel_042", "自動保存を復旧できませんでした。{{value1}}", {value1: message(error)})); }
            });
            card.append(recover);
          }
        }
        autoArea.append(card);
      } catch (error) { autoArea.append(el('p', 'house-save-error', pgText("save.panel_043", "自動保存を確認できません。{{value1}}", {value1: message(error)}))); }
    }
    function downloadText(text, filename) {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' })), link = document.createElement('a');
      link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function refreshRecovery() {
      recoveryArea.replaceChildren();
      recoveryArea.append(el('h3', 'house-save-slot-title', pgText("save.panel_044", "保存データの復旧用退避")));
      recoveryArea.append(el('p', 'house-save-note', pgText("save.panel_045", "過去版や破損した保存も生データのまま退避できます。過去版と復旧控えの削除は取り消せません。先に別のJSONへ退避することをお勧めします。復旧用JSONは通常の読込では受け付けません。手動枠の通常JSONに破損枠を含む場合も、そのままでは通常読込で復元できません。")));
      const restoreButton = button(pgText("save.panel_046", "復旧用JSONを読み込む"), 'recovery-import');
      const restoreInput = el('input'); restoreInput.type = 'file'; restoreInput.accept = '.json,application/json'; restoreInput.hidden = true;
      restoreButton.addEventListener('click', () => restoreInput.click());
      restoreInput.addEventListener('change', restoreJson);
      recoveryArea.append(el('p', 'house-save-note', pgText("save.panel_047", "復旧用JSONは通常セーブJSONとは別です。復旧用JSONをブラウザー内に戻し、内容を確認して空き枠へ複製できます。既存の保存先は上書きせず、現在の本体は別の復旧控えに戻します。最大8,000,000バイト。")));
      recoveryArea.append(restoreButton, restoreInput);
      try {
        const versions = saveKit.listStoredVersions();
        if (!Array.isArray(versions)) throw new Error('保存データの一覧が不正です。');
        const oldCount = versions.filter(item => !item.current).length;
        recoveryArea.append(el('p', 'house-save-details', pgText("save.panel_048", "過去版 {{value1}} 件（現在の版を含む保存データ {{value2}} 件）", {value1: oldCount, value2: versions.length})));
        versions.forEach((item, index) => {
          const row = el('div', 'house-save-recovery-row');
          const kind = item.kind === 'manual' ? pgText("save.panel_049", "手動保存") : item.kind === 'auto' ? pgText("save.panel_050", "自動保存") : item.kind === 'legacy' ? pgText("save.panel_051", "旧形式") : item.kind === 'backup' ? pgText("save.panel_052", "復旧控え") : pgText("save.panel_053", "不明");
          const sig = typeof item.signature === 'string' ? `${item.signature.slice(0, 12)}…` : '不明';
          row.append(el('span', '', pgText("save.panel_054", "{{value1}}・{{value2}}・署名 {{value3}}", {value1: item.kind === 'backup' ? (item.current ? '現在の版の控え' : '過去版の控え') : item.current ? '現在の版' : '過去版', value2: kind, value3: sig})));
          const save = button(pgText("save.panel_055", "復旧用に退避"), 'recovery');
          save.addEventListener('click', () => {
            try { downloadText(saveKit.exportStoredVersion(item.key), `sharehouse-recovery-${index + 1}.json`); report(pgText("save.recovery_exported", "復旧用JSONを退避しました。通常の読込には使えません。")); }
            catch (error) { report(pgText("save.panel_056", "復旧用JSONを退避できませんでした。{{value1}}", {value1: message(error)})); }
          });
          row.append(save);
          if ((!item.current || item.kind === 'backup' || item.kind === 'legacy') && ['manual', 'auto', 'legacy', 'backup'].includes(item.kind) && typeof item.revision === 'string' && item.revision) {
            const inspect = button(pgText("save.panel_057", "複製できる枠を確認"), 'inspect-old');
            const detail = el('div', 'house-save-migration');
            inspect.addEventListener('click', () => {
              detail.replaceChildren();
              try {
                const source = saveKit.inspectStoredVersion(item.key, { expectedRevision: item.revision });
                const destinations = saveKit.list();
                if (!Array.isArray(destinations) || destinations.length !== 3 || destinations.some(entry => typeof entry.revision !== 'string') || new Set(destinations.map(entry => entry.revision)).size !== 1) throw new Error('移行先の保存枠を確認できません。');
                const destinationRevision = destinations[0].revision;
                const available = destinations.filter(entry => entry.status === 'empty');
                const ruleNote = source.differentVersion ? pgText("save.panel_058", "進行ルールが異なるため結果や履歴の意味が変わる可能性があり、到達可能性は未検証です。") : pgText("save.panel_059", "現在のルールで内容を確認しますが、到達可能性は未検証です。");
                detail.append(el('p', 'house-save-note', source.differentVersion ? pgText("save.migration_note_other", "進行ルールが異なるため結果や履歴の意味が変わる可能性があり、到達可能性は未検証です。 復旧元の原本は残ります。") : pgText("save.migration_note_same", "現在のルールで内容を確認しますが、到達可能性は未検証です。 復旧元の原本は残ります。")));
                for (const sourceRow of source.slots) {
                  const sourceCard = el('div', 'house-save-migration-slot');
                  const sourceName = source.kind === 'auto' ? pgText("save.panel_061", "復旧元の自動保存") : pgText("save.panel_062", "復旧元の保存枠 {{value1}}", {value1: sourceRow.slot});
                  const state = sourceRow.status === 'ok' ? pgText("save.panel_063", "複製可能") : sourceRow.status === 'empty' ? pgText("save.panel_064", "空き") : pgText("save.panel_065", "複製不可");
                  sourceCard.append(el('strong', '', `${sourceName}：${state}`));
                  if (sourceRow.message) sourceCard.append(el('p', 'house-save-error', sourceRow.message));
                  const warnings = Array.isArray(sourceRow.warnings) ? sourceRow.warnings : [];
                  if (warnings.length) sourceCard.append(el('p', 'house-save-warning', warnings.join(' ')));
                  if (sourceRow.status === 'ok' && available.length) {
                    const label = el('label', 'house-save-migration-label', pgText("save.panel_066", "複製先の空き枠 "));
                    const select = el('select', 'house-save-select');
                    for (const target of available) { const option = el('option', '', pgText("save.panel_067", "保存枠 {{value1}}", {value1: target.slot})); option.value = String(target.slot); select.append(option); }
                    label.append(select);
                    const migrate = button(pgText("save.panel_068", "この枠を複製"), 'migrate-old');
                    migrate.addEventListener('click', () => {
                      const destination = Number(select.value);
                      const warningText = warnings.length ? `\n注意：${warnings.join(' ')}` : '';
                      if (!window.confirm(pgText("save.panel_069", "{{value1}} を現在の空き保存枠 {{value2}} へ複製しますか？ 復旧元の原本は保持されます。{{value3}}{{value4}}", {value1: sourceName, value2: destination, value3: ruleNote, value4: warningText}))) { report(pgText("save.panel_070", "複製を取り消しました。")); return; }
                      try {
                        const options = { confirm: true, expectedRevision: item.revision, expectedDestinationRevision: destinationRevision };
                        if (source.kind === 'manual') options.sourceSlot = sourceRow.slot;
                        (canWrite() ? saveKit.migrateStoredVersion : () => { throw new Error('再読み込み待ちです。'); })(item.key, destination, options);
                        refresh('load', destination); report(pgText("save.panel_071", "{{value1}} を保存枠 {{value2}} に複製しました。復旧元の原本は保持しています。", {value1: sourceName, value2: destination}));
                      } catch (error) { report(pgText("save.panel_072", "複製できませんでした。{{value1}}", {value1: message(error)})); }
                    });
                    sourceCard.append(label, migrate);
                  } else if (sourceRow.status === 'ok') sourceCard.append(el('p', 'house-save-note', pgText("save.panel_073", "現在の空き枠がありません。")));
                  detail.append(sourceCard);
                }
              } catch (error) { detail.append(el('p', 'house-save-error', pgText("save.panel_074", "旧版を確認できませんでした。{{value1}}", {value1: message(error)}))); }
            });
            row.append(inspect, detail);
          }
          if (item.removable === true && (item.kind === 'backup' || item.current === false) && typeof item.revision === 'string' && item.revision) {
            const remove = button(item.kind === 'backup' ? pgText("save.panel_075", "復旧控えを削除") : pgText("save.panel_076", "過去版を削除"), 'recovery-delete');
            remove.addEventListener('click', () => {
              if (!window.confirm(pgText("save.panel_077", "{{value1}}の{{value2}}（署名 {{value3}}）を削除しますか？ この操作は取り消せません。先に別の復旧用JSONへ退避することをお勧めします。", {value1: item.current ? '現在の版' : '過去版', value2: kind, value3: sig}))) { report(pgText("save.panel_078", "削除を取り消しました。")); return; }
              try {
                (canWrite() ? saveKit.removeStoredVersion : () => { throw new Error('再読み込み待ちです。'); })(item.key, { confirm: true, expectedRevision: item.revision });
                report(pgText("save.panel_079", "{{value1}}の{{value2}}を削除しました。", {value1: item.current ? '現在の版' : '過去版', value2: kind})); refreshRecovery();
                (recoveryArea.querySelector('button') || overlay?.querySelector('.house-save-close'))?.focus({ preventScroll: true });
              } catch (error) { report(pgText("save.panel_080", "過去版を削除できませんでした。{{value1}}", {value1: message(error)})); }
            });
            row.append(remove);
          } else if (item.kind === 'backup') row.append(el('span', 'house-save-note', pgText("save.panel_081", "この復旧控えは削除不可")));
          else if (!item.current) row.append(el('span', 'house-save-note', pgText("save.panel_082", "版を識別できないため削除不可")));
          recoveryArea.append(row);
        });
      } catch (error) { recoveryArea.append(el('p', 'house-save-error', pgText("save.panel_083", "保存データを一覧できません。{{value1}}", {value1: message(error)}))); }
    }
    async function restoreJson(event) {
      const file = event.target.files?.[0]; event.target.value = '';
      if (!file) return;
      const openedOverlay = overlay;
      if (!/\.json$/i.test(file.name)) { report(pgText("save.panel_084", "復旧用JSON（拡張子 .json）を選んでください。")); return; }
      if (file.size > MAX_RECOVERY_BYTES) { report(pgText("save.panel_085", "復旧用JSONは8,000,000バイト以下にしてください。")); return; }
      try {
        const text = await file.text();
        if (!overlay || overlay !== openedOverlay) return;
        let payload;
        try { payload = JSON.parse(text); } catch { throw new Error('復旧用JSONの形式が不正です。'); }
        if (!payload || payload.format !== 'sharehouse-love-raw-backup' || payload.schema !== 1 || typeof payload.key !== 'string' || typeof payload.raw !== 'string') throw new Error('復旧用JSONを選んでください。通常セーブJSONは使えません。');
        const key = payload.key.length <= 200 ? payload.key : payload.key.slice(0, 200) + '…';
        if (!window.confirm(pgText("save.panel_086", "復旧用JSON「{{value1}}」をブラウザー内に戻しますか？\n保存先: {{value2}}\n既存の保存先は上書きしません。現在の本体や旧形式の共有本体は別の復旧控えに戻します。保存枠に反映するには、復元後に内容を確認して空き枠へ複製してください。", {value1: file.name, value2: key}))) { report(pgText("save.panel_087", "復旧用JSONの読込を取り消しました。")); return; }
        const result = (canWrite() ? saveKit.restoreStoredVersion : () => { throw new Error('再読み込み待ちです。'); })(text, { confirm: true, expectedRevision: 'empty' });
        refreshRecovery(); report(pgText("save.panel_088", "復旧用JSONを戻しました（保存先: {{value1}}）。内容を確認して空き枠へ複製できます。", {value1: result.key}));
        recoveryArea.querySelector('[data-action="recovery-import"]')?.focus({ preventScroll: true });
      } catch (error) { if (overlay && overlay === openedOverlay) report(pgText("save.panel_089", "復旧用JSONを戻せませんでした。{{value1}}", {value1: message(error)})); }
    }
    function exportJson() {
      try {
        const text = saveKit.exportData();
        downloadText(text, 'sharehouse-save.json');
        report(pgText("save.panel_090", "JSONを書き出しました。"));
      } catch (error) { report(pgText("save.panel_091", "書き出せませんでした。{{value1}}", {value1: message(error)})); }
    }
    async function importJson(event) {
      const file = event.target.files?.[0]; event.target.value = '';
      if (!file) return;
      const shownRevision = revision, openedOverlay = overlay;
      if (!/\.json$/i.test(file.name)) { report(pgText("save.panel_092", "拡張子が .json のファイルを選んでください。")); return; }
      if (file.size > MAX_JSON_BYTES) { report(pgText("save.panel_093", "JSONは4,000,000バイト以下にしてください。")); return; }
      try {
        const text = await file.text();
        if (!overlay || overlay !== openedOverlay || shownRevision === null) return;
        if (!window.confirm(pgText("save.panel_094", "現在のすべての保存枠を、選んだJSONの内容に置き換えますか？"))) { report(pgText("save.panel_095", "JSON読込を取り消しました。")); return; }
        (canWrite() ? saveKit.importData : () => { throw new Error('再読み込み待ちです。'); })(text, { overwrite: true, expectedRevision: shownRevision });
        report(pgText("save.panel_096", "JSONを読み込みました。")); refresh();
      } catch (error) { if (overlay && overlay === openedOverlay) { report(pgText("save.panel_097", "JSONを読み込めませんでした。{{value1}}", {value1: message(error)})); refresh(); } }
    }
    function open() {
      if (overlay) return;
      previousFocus = document.activeElement; onOpen();
      overlay = el('div', 'house-save-overlay');
      const panel = el('section', 'house-save-panel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'house-save-heading');
      const header = el('div', 'house-save-header');
      const heading = el('h2', 'house-save-heading', pgText("save.panel_098", "セーブ・ロード")); heading.id = 'house-save-heading';
      const closeButton = button(pgText("save.panel_099", "閉じる"), 'close'); closeButton.classList.add('house-save-close'); closeButton.addEventListener('click', close); header.append(heading, closeButton);
      const content = el('div', 'house-save-content');
      content.append(el('p', 'house-save-note', pgText("save.panel_100", "保存データはこのブラウザーに保存されます。通常JSONは手動3枠のみで、自動保存・画像・Excel・結末実績は含まれません。破損枠も退避できますが、そのJSONを通常読込で復元することはできません。")));
      status = el('p', 'house-save-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
      slotList = el('div', 'house-save-slots');
      slotList.addEventListener('click', event => { const target = event.target.closest('button[data-action]'); if (target && !target.disabled) act(target.dataset.action, Number(target.dataset.slot)); });
      const transfer = el('div', 'house-save-transfer');
      exportButton = button(pgText("save.panel_101", "JSONを書き出す"), 'export'); exportButton.addEventListener('click', exportJson);
      importButton = button(pgText("save.panel_102", "JSONを読み込む"), 'import'); importButton.addEventListener('click', () => importInput.click());
      importInput = el('input'); importInput.type = 'file'; importInput.accept = '.json,application/json'; importInput.hidden = true; importInput.addEventListener('change', importJson);
      autoArea = el('div', 'house-save-auto'); recoveryArea = el('div', 'house-save-recovery');
      transfer.append(exportButton, importButton, importInput); content.append(status, slotList, autoArea, transfer, recoveryArea); panel.append(header, content); overlay.append(panel);
      let backdropPointer = null;
      overlay.addEventListener('pointerdown', event => { backdropPointer = event.target === overlay ? event.pointerId : null; });
      overlay.addEventListener('pointerup', event => { const shouldClose = backdropPointer === event.pointerId && event.target === overlay; backdropPointer = null; if (shouldClose) close(); });
      overlay.addEventListener('pointercancel', () => { backdropPointer = null; });
      document.body.append(overlay); document.addEventListener('keydown', keydown, true);
      refresh(); closeButton.focus({ preventScroll: true });
    }
    return { open };
  }
  window.HouseSaveUI = Object.freeze({ create });
})();
