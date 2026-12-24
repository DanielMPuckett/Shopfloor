// PROTOTYPE variant C: an assembly manual. Each run is a booklet; figures do the talking.
(() => {
const INK = 'var(--ink)';
const stroke = (w = 5) => ({ stroke: INK, 'stroke-width': w, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
// Isometric block: top, left, right faces.
function block(s, x, y, w, h, top = '#fff') {
  const a = w * .866, b = w * .5;
  path(s, `M${x} ${y}l${a} ${-b}l${a} ${b}l${-a} ${b}z`, { ...stroke(), fill: top });
  path(s, `M${x} ${y}v${h}l${a} ${b}v${-h}z`, { ...stroke(), fill: '#fff' });
  path(s, `M${x + a} ${y + b}v${h}l${a} ${-b}v${-h}z`, { ...stroke(), fill: '#cfd6dc' });
}
const arrow = (s, x1, y1, x2, y2, c = 'var(--accent)') => {
  const a = Math.atan2(y2 - y1, x2 - x1);
  path(s, `M${x1} ${y1}L${x2} ${y2}`, { stroke: c, 'stroke-width': 9, 'stroke-linecap': 'round' });
  path(s, `M${x2 + Math.cos(a) * 16} ${y2 + Math.sin(a) * 16}L${x2 + Math.cos(a + 2.4) * 22} ${y2 + Math.sin(a + 2.4) * 22}L${x2 + Math.cos(a - 2.4) * 22} ${y2 + Math.sin(a - 2.4) * 22}z`, { fill: c });
};
const paper = s => { rect(s, 40, 20, 1520, 860, '#fff'); path(s, 'M800 20V880', { stroke: '#c5ccd2', 'stroke-width': 3 }); };

function contents(s) {
  paper(s);
  text(s, 100, 130, 'Your builds', 'sign');
  [['storefront-web', 'step 4 of 6', 0], ['billing-api', 'a part does not fit', 1], ['mobile-app', 'not started', 2]].forEach(([n, st, i]) => {
    const g = group(s), x = i === 2 ? 900 : 100 + i * 340, y = 430;
    block(g, x + 20, y, 90 - i * 10, 70);
    if (i !== 2) block(g, x + 60, y - 70, 50, 50, i ? '#ff5c00' : '#fff');
    text(g, x, 660, n, 'name'); text(g, x, 696, st, 'dim');
    hit(g, n, () => go('steps'));
  });
  text(s, 900, 130, 'Start another', 'sign');
  ['Bring a GitHub repo', 'Point at a folder', 'Empty box'].forEach((l, i) => word(s, 1200, 400 + i * 56, l, () => go('steps')));
}

function steps(s) {
  paper(s);
  const n = state.cStep ?? 4;
  const names = ['Write the spec', 'You approve it', 'Build', 'Test', 'Inspect', 'Ship'];
  names.forEach((l, i) => {
    const g = text(s, 80 + i * 215, 865, `${i + 1}  ${l}`, 't', i + 1 === n ? { style: 'font-weight:700;fill:var(--accent)' } : {});
    hit(g, l, () => { state.cStep = i + 1; redraw(); });
  });
  text(s, 90, 150, String(n), 'num'); text(s, 200, 130, names[n - 1], 'sign');
  block(s, 190, 480, 190, 90);
  if (n === 4 && !state.cFit) {
    block(s, 290, 250, 75, 70, '#ff5c00'); arrow(s, 355, 370, 355, 440);
    path(s, 'M560 260l90 90M650 260l-90 90', { stroke: 'var(--accent)', 'stroke-width': 18 });
    text(s, 860, 130, 'This part does not fit', 'name');
    text(s, 860, 175, 'A guest order has no email, so no receipt.', 't');
    text(s, 860, 250, 'Pick one', 'name');
    [['Require an email', 'receipt sends'], ['Skip the receipt', 'breaks a locked rule'], ['Redraw the plan', 'back to step 1']].forEach(([a, b], i) => {
      const x = 860 + i * 230, g = group(s);
      block(g, x, 440, 55, 50, i === 1 ? '#cfd6dc' : '#fff');
      if (i === 1) path(g, `M${x} 380l100 160`, { stroke: 'var(--accent)', 'stroke-width': 10 });
      text(g, x, 580, a, 't'); text(g, x, 610, b, 'dim');
      hit(g, a, () => { if (i === 1) return; if (i === 2) state.cStep = 1; else state.cFit = true; redraw(); });
    });
    text(s, 860, 720, 'Two attempts were made. Both left tests red.', 'dim');
  } else {
    block(s, 265, 405, 100, 70, 'var(--accent)');
    const notes = [['The Architect asks before drawing.', 'You get a one-page spec.'], ['Nothing is cut until you say so.'], ['Small pieces, one at a time.'], ['Every piece fits, or the step stays open.'], ['A second agent checks your house rules.'], ['A pull request, with the overrides listed.']];
    notes[n - 1].forEach((l, i) => text(s, 860, 150 + i * 34, l, 't'));
    word(s, 860, 300, n < 6 ? 'Next step' : 'See what you built', () => { if (n === 6) return go('after'); state.cStep = n + 1; redraw(); });
  }
}

function after(s) {
  paper(s);
  text(s, 90, 130, 'Before', 'sign'); text(s, 860, 130, 'After', 'sign');
  [[120, false], [890, true]].forEach(([x, done]) => {
    ['Cart', done ? 'Email' : 'Account', 'Pay'].forEach((l, i) => {
      const bx = x + i * 210, hot = i === 1;
      block(s, bx, 380, 65, 60, hot && done ? 'var(--accent)' : '#fff'); text(s, bx + 20, 520, l, 'name');
      if (i < 2) arrow(s, bx + 130, 400, bx + 180, 400, INK);
    });
  });
  text(s, 90, 660, 'Why does a guest still need an id?', 'name');
  path(s, 'M90 750H720', stroke(3));
  if (state.cWhy) text(s, 90, 735, 'So refunds can find the order.', 't');
  word(s, 90, 810, state.cWhy ? 'Ship it' : 'Answer', () => { if (state.cWhy) return go('contents'); state.cWhy = true; redraw(); });
  text(s, 860, 660, 'What it took', 'name'); text(s, 860, 710, '14k power, 3 laps, 0 overrides', 't');
}

VARIANTS.C = { name: 'Assembly manual', screens: { contents: { name: 'Contents', draw: contents }, steps: { name: 'Build steps', draw: steps }, after: { name: 'Finished piece', draw: after } } };
})();
