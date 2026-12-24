// PROTOTYPE variant B: a signal box. Projects are lines, steps are track sections, rules are interlocked levers.
(() => {
const line = (s, d, color = 'var(--ink)', w = 10, extra = {}) => path(s, d, { stroke: color, 'stroke-width': w, 'stroke-linejoin': 'round', ...extra });
function signal(s, x, y, clear) {
  line(s, `M${x} ${y}v-46`, 'var(--ink)', 4);
  circ(s, x, y - 60, 15, clear ? 'var(--cool)' : 'var(--hot)', { stroke: 'var(--ink)', 'stroke-width': 3, class: clear ? '' : 'blink' });
}
function train(s, x, y, label, color = 'var(--accent)') {
  const g = group(s);
  path(g, `M${x - 62} ${y - 16}h104l22 16l-22 16h-104z`, { fill: color });
  text(g, x - 10, y + 7, label, 't', { 'text-anchor': 'middle', style: 'fill:var(--deep)' });
  return g;
}

function network(s) {
  text(s, 70, 100, 'All lines', 'sign');
  [['storefront-web', 'W41', 830, true], ['billing-api', 'W17', 1010, false], ['mobile-app', '', 0, true]].forEach(([n, w, x, ok], i) => {
    const y = 290 + i * 200, g = group(s);
    text(g, 70, y + 10, n, 'name');
    line(g, `M360 ${y}H1500`);
    ['Spec', 'Build', 'Test', 'Review', 'Ship'].forEach((st, j) => { line(g, `M${430 + j * 250} ${y - 20}v40`, 'var(--ink)', 5); text(g, 430 + j * 250, y + 55, st, 'dim', { 'text-anchor': 'middle' }); });
    if (w) { signal(g, x + 90, y - 8, ok); train(g, x, y, w, ok ? 'var(--accent)' : 'var(--hot)'); }
    text(g, 70, y + 42, !w ? 'no trains' : ok ? 'running' : 'held at test', 'dim');
    hit(g, n, () => go('line'));
  });
}

function lineScreen(s) {
  const clear = state.bClear;
  text(s, 70, 100, clear ? 'Road is clear' : 'Held: two tests red', 'sign');
  text(s, 70, 140, 'W41, guest checkout', 't');
  line(s, 'M80 360H1520'); line(s, 'M930 360C870 360 870 490 800 490H620C550 490 550 360 490 360', 'var(--accent)', 6, { 'stroke-dasharray': '16 10' });
  text(s, 710, 535, 'rework siding, lap 3 of 3', 'dim', { 'text-anchor': 'middle' });
  ['Spec', 'Approve', 'Build', 'Test', 'Review', 'Ship'].forEach((n, i) => {
    const x = 180 + i * 250; line(s, `M${x} 335v50`, 'var(--ink)', 6); text(s, x, 425, n, 'name', { 'text-anchor': 'middle' });
    signal(s, x + 70, 350, i < 3 || (clear && i < 5));
  });
  const t = train(s, clear ? 1180 : 930, 360, 'W41', clear ? 'var(--accent)' : 'var(--hot)');
  if (!clear) {
    ['guest order has no email', 'expected 1 receipt, got 0'].forEach((l, i) => text(s, 1080, 190 + i * 28, l, 'code'));
    word(s, 1080, 270, 'Answer the driver: require email', () => { state.bClear = true; redraw(); });
  }
  // The lever frame: a locked lever physically will not move.
  line(s, 'M60 800H1540', 'var(--deep)', 40);
  [['No secrets', 'locked'], ['Tests pass', 'locked'], ['Coverage 80%', 'over'], ['No new deps', 'over'], ['Skip review', 'over'], ['Small functions', 'advice']].forEach(([n, k], i) => {
    const x = 150 + i * 215, down = state['b' + i], g = group(s);
    const color = k === 'locked' ? 'var(--hot)' : k === 'over' ? 'var(--accent)' : 'var(--ink)';
    line(g, `M${x} 790L${x + (down ? 70 : -20)} ${down ? 660 : 620}`, color, 18, { 'stroke-linecap': 'round' });
    if (k === 'locked') rect(g, x - 26, 740, 52, 26, 'var(--ink)', { rx: 4 });
    text(g, x, 850, n, 't', { 'text-anchor': 'middle' });
    hit(g, n, () => {
      if (k === 'locked') { g.classList.remove('shake'); void g.getBoundingClientRect(); g.classList.add('shake'); state.bMsg = n + ' is interlocked. It will not move.'; msg.textContent = state.bMsg; return; }
      state['b' + i] = !down; state.bMsg = down ? '' : n + ' pulled. Write the reason in the train register.'; redraw();
    });
  });
  const msg = text(s, 70, 590, state.bMsg || '', 'name', { style: 'fill:var(--accent)' });
  word(s, 1330, 590, 'Open the register', () => go('register'));
}

function register(s) {
  text(s, 70, 100, 'Train register', 'sign');
  [['17:02', 'Spec left on time', ''], ['17:09', 'You approved the spec', ''], ['17:14', 'Email made optional', '- email: string   + email?: string'], ['17:19', 'Receipt call removed', '- sendReceipt(email, order)'], ['17:22', 'Held at Test. Driver asks about receipts.', ''], ['17:31', 'You: require email', '+ if (!email) throw new MissingEmail()']].forEach(([t, what, diff], i) => {
    const y = 210 + i * 100; line(s, `M210 ${y - 60}v100`, 'var(--ink)', 5); circ(s, 210, y - 8, 12, i === 4 ? 'var(--hot)' : 'var(--accent)');
    text(s, 70, y, t, 'code'); text(s, 260, y, what, 'name');
    if (diff) text(s, 260, y + 34, diff, 'code', { style: 'fill:var(--cool)' });
  });
  word(s, 1250, 830, 'Sign off and ship', () => go('network'));
}

VARIANTS.B = { name: 'Signal box', screens: { network: { name: 'Network', draw: network }, line: { name: 'Line', draw: lineScreen }, register: { name: 'Register', draw: register } } };
})();
