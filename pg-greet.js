(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PgGreet = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';
  const KEY = 'sharehouse-greet-v1';
  const AWAY_MS = 3 * 24 * 60 * 60 * 1000;
  const WEIGHT = {none: 1, met: 3, lover: 4, friend: 4, away: 5};

  function timeBand(date) {
    const hour = date.getHours();
    if (hour >= 5 && hour < 10) return 'morning';
    if (hour >= 10 && hour < 17) return 'day';
    if (hour >= 17 && hour < 22) return 'evening';
    return 'night';
  }

  function create(options = {}) {
    const {
      data = {}, greetings, endings = [], signature = '', storage,
      settings = (_, fallback) => fallback, now = Date.now, random = Math.random,
      getRead = () => new Set(), getEndings = () => ({}), getLastPlayed = () => [],
      displayText = value => value
    } = options;
    const enabled = settings('enable_greet', true) !== false;
    if (!enabled) return {enabled, select: () => null};
    const images = new Map((data.images || []).map(image => [image.id, image.path]));
    const people = new Map((data.characters || []).filter(person => person.id !== 'hero').map(person => [
      person.id, {name: person.name, face: images.get(person.portrait)}
    ]));
    const chapters = new Map();
    for (const line of data.lines || []) {
      const scene = String(line.scene || '');
      const route = /^([^・:：]+)[・:：]第[0-9０-９]+章$/u.exec(scene);
      if (!route || !people.has(route[1]) || line.type !== 'line') continue;
      if (!chapters.has(scene)) chapters.set(scene, {character: route[1], ids: []});
      chapters.get(scene).ids.push(String(line.id));
    }
    const lines = (greetings?.version === 1 && Array.isArray(greetings.lines) ? greetings.lines : [])
      .filter(line => line && people.has(line.character) && Object.hasOwn(WEIGHT, line.need)
        && ['any', 'morning', 'day', 'evening', 'night'].includes(line.when) && typeof line.text === 'string' && line.text);
    let last = null;
    let writeFailed = false;

    function previous() {
      if (writeFailed) return last;
      try {
        const saved = JSON.parse(storage?.getItem(KEY));
        if (saved?.version === 1 && saved.signature === signature
            && lines.some(line => line.character === saved.character && line.text === saved.text)) return saved;
      } catch (_) { /* 記録が読めなくても表示できる。 */ }
      return last;
    }

    function select() {
      const date = new Date(now());
      const band = timeBand(date);
      const read = getRead();
      const seen = getEndings() || {};
      const played = Math.max(-Infinity, ...getLastPlayed().map(stamp => Date.parse(stamp)).filter(Number.isFinite));
      const away = Number.isFinite(played) && date.getTime() - played >= AWAY_MS;
      const met = new Set();
      for (const chapter of chapters.values()) {
        if (chapter.ids.every(id => read.has(id))) met.add(chapter.character);
      }
      const eligible = lines.filter(line => {
        if (line.when !== 'any' && line.when !== band) return false;
        if (line.need === 'none') return true;
        if (line.need === 'met') return met.has(line.character);
        if (line.need === 'away') return away;
        const kind = line.need === 'lover' ? 'high' : 'low';
        return endings.some(end => end.kind === kind && end.character === line.character
          && Object.hasOwn(seen, end.id) && seen[end.id]?.count > 0);
      });
      if (!eligible.length) return null;
      const prev = previous();
      const otherPeople = eligible.filter(line => line.character !== prev?.character);
      const otherLines = eligible.filter(line => line.text !== prev?.text);
      const candidates = otherPeople.length ? otherPeople : otherLines.length ? otherLines : eligible;
      const weight = line => line.need === 'none' && line.when !== 'any' ? 2 : WEIGHT[line.need];
      // 住人を均等に選び、行の重みは選んだ住人の中で使う。
      const residents = [...new Set(candidates.map(line => line.character))];
      const resident = residents[Math.floor(random() * residents.length)] ?? residents.at(-1);
      const residentLines = candidates.filter(line => line.character === resident);
      let draw = random() * residentLines.reduce((total, line) => total + weight(line), 0);
      const line = residentLines.find(item => (draw -= weight(item)) < 0) || residentLines.at(-1);
      last = {version: 1, signature, character: line.character, text: line.text};
      try {
        storage?.setItem(KEY, JSON.stringify(last));
        writeFailed = false;
      } catch (_) { writeFailed = true; }
      return {...people.get(line.character), character: line.character, text: displayText(line.text)};
    }
    return {enabled, select};
  }

  function playDates({getStatsDate, saveKit, quick}) {
    const stamps = [];
    try { stamps.push(getStatsDate?.()); } catch (_) { /* 統計を取得できないときは保存日時を使う。 */ }
    try {
      for (const entry of [saveKit.autoInfo(), ...saveKit.list()]) {
        if (entry.status === 'ok') stamps.push(entry.savedAt);
      }
    } catch (_) { /* 保存日時を取得できない場合もある。 */ }
    try { stamps.push(quick?.info()?.when); } catch (_) { /* クイックセーブは任意。 */ }
    return stamps;
  }

  function mount(options) {
    const core = create({...options, getLastPlayed: () => playDates(options)});
    const {anchor, text = (_, fallback) => fallback} = options;
    let card;
    return {
      show() {
        if (!anchor?.parentElement || !core.enabled) return;
        const greeting = core.select();
        if (!greeting) {
          if (card) card.hidden = true;
          return;
        }
        const doc = anchor.ownerDocument;
        if (!card) {
          card = doc.createElement('div');
          card.id = 'pgGreet';
          card.className = 'pg-greet';
          card.setAttribute('role', 'group');
          card.setAttribute('aria-label', text('greet.label', '住人のひとこと'));
          anchor.before(card);
        }
        const portrait = doc.createElement('img');
        portrait.className = 'pg-greet-face';
        portrait.alt = '';
        if (greeting.face) portrait.src = greeting.face;
        const copy = doc.createElement('div');
        const name = doc.createElement('p');
        name.className = 'pg-greet-name';
        name.textContent = greeting.name;
        const line = doc.createElement('p');
        line.className = 'pg-greet-line';
        line.textContent = greeting.text;
        copy.append(name, line);
        card.replaceChildren(...(greeting.face ? [portrait, copy] : [copy]));
        card.hidden = false;
      }
    };
  }

  return {KEY, timeBand, create, mount};
});
