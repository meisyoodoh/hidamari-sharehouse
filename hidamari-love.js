(() => {
  'use strict';
  if (window.PgCast.id !== 1) return;
  const data = window.GAME_DATA;
  const stories = window.HIDAMARI_LOVE_STORIES;
  const routes = data.characters.filter(person => /^c[1-8]$/.test(person.id));
  const additions = [];
  for (const person of routes) {
    const id = person.id;
    const entries = stories?.[id];
    const previous = data.lines.find(line => line.id === id + '_high_ep17');
    const resume = id + '_high_ep18';
    if (!Array.isArray(entries) || entries.length !== (Number(id.slice(1)) <= 4 ? 13 : 12)
        || !previous || previous.next !== resume || !data.lines.some(line => line.id === resume)) return;
    const lines = [], images = [];
    for (const [i, story] of entries.entries()) {
      if (!story?.title?.trim() || !story.text?.trim()) return;
      const suffix = String(i + 1).padStart(2, '0');
      const key = id + '_high_love_' + suffix;
      const event = 'event_' + key;
      const filename = i % 4 === 2 ? 'shower_shadow.webp' : id + '_' + suffix + '.webp';
      if (i) lines[i - 1].next = key;
      lines.push({...previous, id: key, speaker: '', scene: story.title, text: story.text, event, next: resume});
      images.push({id: event, kind: 'event', path: 'assets/events/hidamari_love/' + filename, description: story.title});
    }
    additions.push({previous, lines, images});
  }
  if (additions.length !== 8) return;
  for (const {previous, lines, images} of additions) {
    previous.next = lines[0].id;
    data.lines.push(...lines);
    data.images.push(...images);
  }
})();
