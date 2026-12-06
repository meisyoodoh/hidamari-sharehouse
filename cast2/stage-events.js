(() => {
  if (window.PgCast.id !== 2) return;
  const lines = window.GAME_DATA.lines;
  const before = lines.find(line => line.id === 'intro_extra_20');
  const beats = [
    ['', '歓迎会のあと、栞が空いた皿を持ち上げた。皿の下から、青い糸がひとすじのぞいた。', {}],
    ['c1', '……私のしおり、見ませんでした？　青い糸がついているんです。', {}],
    ['hero', 'これですか？　さっき貸してもらった本と、お皿の間に。', {c1: 'smile'}],
    ['c2', 'じゃ、お皿は私が持ってくね。栞、その続き、あとで私にも貸して。', {c1: 'smile', c2: 'smile'}],
    ['c1', '……そのページ、もう少し開いててください。そこ、声に出して読むと好きなんです。', {}],
    ['hero', 'じゃあ、一行ずつ読みましょう。最初は栞さんから。', {c1: 'smile', hero: 'smile'}]
  ];
  const key = i => 'komorebi_cleanup_' + (i + 1);
  // 元の行がない場合や ID が既に存在する場合、既存の進行を壊さない。
  if (before && !beats.some((_, i) => lines.some(line => line.id === key(i)))) {
    const after = before.next;
    const added = beats.map(([speaker, text, expressions], i) => ({...before,
      id: key(i), scene: '歓迎会の片付け', speaker, text,
      event: '', cast: i < 4 ? 'c1,hero,c2' : 'c1,hero',
      slots: {c1: 19, hero: 50, c2: 81}, expressions,
      next: i + 1 < beats.length ? key(i + 1) : after}));
    lines.push(...added);
    before.next = key(0);
  }
  // 恋人エンドの会話だけ立ち絵に切り替え、前後の一枚絵へ戻す。
  const byId = new Map(lines.map(line => [line.id, line]));
  for (const person of window.GAME_DATA.characters.filter(person => person.id !== 'hero')) {
    const id = person.id;
    const reactions = [{}, {[id]: 'smile'}, {[id]: 'smile', hero: 'smile'}];
    reactions.forEach((expressions, i) => {
      const line = byId.get(id + '_high_extra_0' + (i + 2));
      if (line) Object.assign(line, {cast: id + ',hero', slots: {[id]: 30, hero: 70}, expressions, event: ''});
    });
  }
})();
