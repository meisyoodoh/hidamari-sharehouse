/* 新組のデータが欠けたときに旧組の内容で起動しない。 */
if (window.PgCast && window.PgCast.id === 2) {
  const target = document.currentScript.dataset.target;
  if (['GAME_DATA', 'SIDE_STORY', 'GREET_DATA', 'NOTES_DATA'].includes(target)) delete window[target];
}
