// PROTOTYPE variant A: the factory floor. Every screen is a place; no panels.
(() => {
const C = { steel: 'var(--steel)', deep: 'var(--deep)', hi: 'var(--accent)', hot: 'var(--hot)', cool: 'var(--cool)', ink: 'var(--ink)' };

function hazard(s, x, y, w, h = 14) {
  for (let i = 0; i < w; i += 28) path(s, `M${x + i} ${y + h}l${h} ${-h}h14l${-h} ${h}z`, { fill: C.hi });
}
function gear(p, x, y, r, fill = C.steel, rev) {
  const g = group(p, { class: 'spin' + (rev ? ' rev' : '') });
  for (let i = 0; i < 8; i++) rect(g, x - r * .18, y - r * 1.3, r * .36, r * 2.6, fill, { transform: `rotate(${i * 22.5} ${x} ${y})` });
  circ(g, x, y, r, fill); circ(g, x, y, r * .38, C.deep);
}
function belt(s, d, back) {
  path(s, d, { stroke: C.deep, 'stroke-width': 38, 'stroke-linejoin': 'round' });
  path(s, d, { stroke: back ? C.hot : C.steel, 'stroke-width': 24, class: 'belt' + (back ? ' back' : ''), 'stroke-linejoin': 'round' });
}
function crate(p, x, y, fill = C.hi, size = 34) {
  const g = group(p);
  rect(g, x, y, size, size, fill);
  path(g, `M${x} ${y}l${size} ${size}M${x + size} ${y}l${-size} ${size}`, { stroke: C.deep, 'stroke-width': 3 });
  return g;
}
function lamp(p, x, y, color, blink) {
  rect(p, x - 3, y, 6, 30, C.steel);
  circ(p, x, y, 11, color, blink ? { class: 'blink' } : {});
}
// Each role has its own silhouette, so you can read a line without reading names.
function machine(s, x, y, kind, name, sub, status = 'idle') {
  const g = group(s);
  rect(g, x - 80, y - 50, 160, 100, C.deep, { rx: 6 });
  [[-70,-40],[70,-40],[-70,40],[70,40]].forEach(([a, b]) => circ(g, x + a, y + b, 4, C.steel));
  const on = status === 'run';
  if (kind === 'plan') { rect(g, x - 52, y - 28, 104, 56, C.cool); path(g, `M${x - 40} ${y + 14}l28 -32l20 20l30 -14`, { stroke: C.deep, 'stroke-width': 5 }); }
  if (kind === 'build') { rect(g, x - 46, y + 12, 92, 22, C.steel); const p = group(g, on ? { class: 'piston' } : {}); rect(p, x - 9, y - 66, 18, 50, C.steel); rect(p, x - 38, y - 22, 76, 20, C.hi); }
  if (kind === 'test') { rect(g, x - 54, y - 30, 108, 60, '#000', { opacity: .35 }); const p = group(g, on ? { class: 'sweep' } : {}); rect(p, x - 46, y - 34, 6, 68, C.cool); }
  if (kind === 'review') { gear(g, x - 26, y + 6, 22); circ(g, x + 20, y - 6, 28, 'none', { stroke: C.ink, 'stroke-width': 8 }); path(g, `M${x + 40} ${y + 16}l24 24`, { stroke: C.ink, 'stroke-width': 10 }); }
  if (kind === 'human') { circ(g, x, y - 14, 17, C.hi); path(g, `M${x - 34} ${y + 34}q34 -54 68 0z`, { fill: C.hi }); }
  const lc = { run: C.hi, done: C.cool, stop: C.hot, idle: C.steel }[status];
  lamp(g, x + 66, y - 78, lc, status === 'stop' || on);
  text(g, x, y + 82, name, 'name', { 'text-anchor': 'middle' });
  if (sub) text(g, x, y + 108, sub, 'dim', { 'text-anchor': 'middle' });
  return g;
}
const title = (s, str) => text(s, 70, 92, str, 'sign');
const note = (s, x, y, lines, cls = 'dim', gap = 28) => lines.map((l, i) => text(s, x, y + i * gap, l, cls));

/* ---------- Yard: every project is a building ---------- */
function yard(s) {
  title(s, 'The yard');
  path(s, 'M0 660H1600', { stroke: C.deep, 'stroke-width': 90 });
  path(s, 'M0 660H1600', { stroke: C.hi, 'stroke-width': 4, 'stroke-dasharray': '40 30' });
  const sites = [
    { x: 120, w: 380, h: 280, name: 'storefront-web', line: 'Wave 41 running', st: 'run' },
    { x: 610, w: 300, h: 200, name: 'billing-api', line: 'Stopped at tests. Needs you.', st: 'stop' },
    { x: 1030, w: 420, h: 340, name: 'mobile-app', line: 'Idle. 3 quests waiting.', st: 'idle' },
  ];
  sites.forEach(f => {
    const g = group(s), top = 570 - f.h;
    path(g, `M${f.x} 570V${top + 60}l${f.w / 3} -60v60l${f.w / 3} -60v60l${f.w / 3} -60V570z`, { fill: C.deep });
    rect(g, f.x + f.w - 60, top - 90, 34, 130, C.steel);
    if (f.st === 'run') [0, 1, 2].forEach(i => circ(g, f.x + f.w - 43, top - 100, 16, C.ink, { class: 'puff', style: `animation-delay:${i * 1.3}s` }));
    for (let i = 0; i < Math.floor(f.w / 70); i++) rect(g, f.x + 26 + i * 70, 570 - 100, 40, 50, f.st === 'run' ? C.hi : f.st === 'stop' && i === 1 ? C.hot : '#ffffff1c');
    lamp(g, f.x + 26, top - 4, { run: C.hi, stop: C.hot, idle: C.steel }[f.st], f.st === 'stop');
    text(g, f.x, 616, f.name, 'name');
    text(g, f.x, 744, f.line, 't');
    hit(g, f.name, () => go(f.st === 'idle' ? 'orders' : 'run'));
  });
  word(s, 70, 830, 'Break ground on a new factory', () => go('dock'));
  text(s, 1530, 92, 'This week: 212k power, 14 waves shipped, 1 waiting', 't', { 'text-anchor': 'end' });
}

/* ---------- Dock: create a project, unload its config ---------- */
function dock(s) {
  title(s, 'Loading dock');
  const src = state.source || 'GitHub';
  [['GitHub', 'cloned into your projects folder'], ['Folder', 'used where it sits'], ['Empty plot', 'start from nothing']].forEach(([n, d], i) => {
    const x = 90 + i * 330, g = group(s);
    if (i === 0) { rect(g, x, 190, 170, 80, C.steel); rect(g, x + 176, 215, 56, 55, C.hi); circ(g, x + 40, 280, 18, C.deep); circ(g, x + 195, 280, 18, C.deep); }
    if (i === 1) path(g, `M${x + 20} 290v-80l90 -55l90 55v80z`, { fill: C.steel });
    if (i === 2) rect(g, x + 10, 170, 200, 120, 'none', { stroke: C.steel, 'stroke-width': 4, 'stroke-dasharray': '14 10' });
    text(g, x, 350, n, 'name', src === n ? { style: 'fill:var(--accent)' } : {});
    text(g, x, 378, d, 'dim');
    hit(g, n, () => { state.source = n; redraw(); });
  });
  if (src === 'Empty plot') return word(s, 90, 520, 'Set the house rules', () => go('rules'));
  belt(s, 'M90 640H1150');
  [['.claude', '9 skills, 4 agents'], ['.cursor', '6 rules, 2 servers'], ['.agents', '3 workflows'], ['CLAUDE.md', '41 instructions']].forEach(([n, d], i) => {
    const x = 120 + i * 260, off = (state.left || []).includes(n);
    const g = group(s, off ? { opacity: .28 } : {});
    crate(g, x, off ? 690 : 528, C.hi, 96);
    text(g, x + 110, 564, n, 'name'); text(g, x + 110, 592, off ? 'left behind' : d, 'dim');
    hit(g, n, () => { state.left = off ? state.left.filter(v => v !== n) : [...(state.left || []), n]; redraw(); });
  });
  note(s, 1180, 610, ['2 instructions contradict each other', '"Always write tests" (.cursor)', '"No tests for UI" (CLAUDE.md)'], 't', 32);
  word(s, 1180, 730, 'Settle it while setting rules', () => go('rules'));
}

/* ---------- Rules: three physical strengths ---------- */
function rules(s) {
  title(s, 'House rules');
  const who = state.who || (state.who = {});
  const row = (y, label, i, id) => {
    text(s, 560, y + 8, label, 't');
    const v = who[id] || 'agents + me';
    word(s, 1180, y + 8, v, () => { who[id] = { 'agents + me': 'agents only', 'agents only': 'me only', 'me only': 'agents + me' }[v]; redraw(); });
  };
  // Locked: bolted steel bar
  text(s, 70, 215, 'Bolted', 'name'); text(s, 70, 243, 'nobody gets past', 'dim');
  ['No secrets in commits', 'Tests pass before merge'].forEach((r, i) => {
    const y = 195 + i * 64; rect(s, 300, y - 10, 220, 22, C.steel); circ(s, 316, y + 1, 7, C.deep); circ(s, 504, y + 1, 7, C.deep); row(y, r, i, 'l' + i);
  });
  // Overridable: a lever that asks why
  text(s, 70, 405, 'Levered', 'name'); text(s, 70, 433, 'pull it, say why', 'dim');
  ['Coverage stays above 80%', 'No new dependencies'].forEach((r, i) => {
    const y = 385 + i * 70, down = state['lv' + i];
    const g = group(s); rect(g, 390, y + 8, 80, 14, C.deep);
    path(g, `M430 ${y + 14}L${down ? 490 : 370} ${y - 24}`, { stroke: C.hi, 'stroke-width': 11, 'stroke-linecap': 'round' });
    circ(g, down ? 490 : 370, y - 24, 13, down ? C.hot : C.hi);
    hit(g, 'Override ' + r, () => { state['lv' + i] = !down; redraw(); });
    row(y, r, i, 'o' + i);
    if (down) text(s, 560, y + 36, 'Reason: "spike branch, deleting Friday". Shows on the PR, costs score.', 'dim');
  });
  // Good practice: paint
  text(s, 70, 590, 'Painted', 'name'); text(s, 70, 618, 'advice, never stops', 'dim');
  ['Prefer small, named functions', 'Reuse components before making new ones'].forEach((r, i) => {
    const y = 575 + i * 56; path(s, `M300 ${y}H520`, { stroke: C.hi, 'stroke-width': 9, 'stroke-dasharray': '44 16' }); row(y, r, i, 'g' + i);
  });
  // The AI interview, asked one question at a time
  circ(s, 100, 750, 30, C.cool); gear(s, 100, 750, 15, C.deep);
  text(s, 150, 742, 'Your repo has no lint step. Should lint failures stop a wave?', 'name');
  ['Bolt it', 'Lever it', 'Paint it'].forEach((a, i) => word(s, 150 + i * 160, 795, a, () => { state.asked = a; redraw(); }));
  if (state.asked) text(s, 660, 795, 'Done. 3 questions left.', 'dim');
  word(s, 1180, 830, 'Choose a floor plan', () => go('plans'));
}

/* ---------- Templates as blueprints painted on the floor ---------- */
function plans(s) {
  title(s, 'Floor plans');
  const list = [
    ['Straight line', 'plan, build, test, ship', [[0,0],[1,0],[2,0],[3,0]], false],
    ['Red, green, loop', 'test first, rework until green', [[0,0],[1,0],[2,0]], true],
    ['Two inspectors', 'build, then review and security side by side', [[0,0],[1,0],[2,-1],[2,1],[3,0]], false],
  ];
  list.forEach(([n, d, pts, loop], i) => {
    const y = 220 + i * 215, g = group(s);
    rect(g, 40, y - 90, 1520, 190, '#000', { opacity: state.plan === i ? .25 : 0 });
    text(g, 80, y, n, 'name'); text(g, 80, y + 30, d, 'dim');
    pts.forEach(([a, b], j) => {
      const x = 640 + a * 230, yy = y + b * 55;
      if (j) path(g, `M${640 + (a - 1) * 230 + 60} ${y}L${x - 10} ${yy}`, { stroke: C.steel, 'stroke-width': 7, class: 'belt' });
      rect(g, x - 10, yy - 28, 70, 56, state.plan === i ? C.hi : C.steel, { rx: 4 });
    });
    if (loop) path(g, `M1125 ${y + 30}v45H900v-40`, { stroke: C.hot, 'stroke-width': 7, class: 'belt back' });
    hit(g, n, () => { state.plan = i; redraw(); });
  });
  if (state.plan !== undefined) word(s, 1300, 92, 'Lay it on my floor', () => go('build'));
}

/* ---------- Build: the editor. Drag machines; belts follow ---------- */
const NODES = () => state.nodes || (state.nodes = [
  { id: 'plan', k: 'plan', n: 'Architect', x: 200, y: 330, model: 'Opus', skills: ['grill', 'spec'], tools: ['repo read'] },
  { id: 'human', k: 'human', n: 'You', x: 480, y: 330, model: 'approve the spec', skills: [], tools: [] },
  { id: 'build', k: 'build', n: 'Fitter', x: 760, y: 330, model: 'Sonnet', skills: ['tdd', 'clean code'], tools: ['editor', 'shell'] },
  { id: 'test', k: 'test', n: 'Test rig', x: 1040, y: 330, model: 'pnpm test', skills: [], tools: ['shell'] },
  { id: 'review', k: 'review', n: 'Inspector', x: 1360, y: 330, model: 'local llama', skills: ['ui critique'], tools: ['browser'] },
]);
function build(s) {
  title(s, 'storefront-web line');
  const nodes = NODES(), at = id => nodes.find(n => n.id === id);
  const belts = group(s), bodies = group(s);
  const layBelts = () => {
    belts.innerHTML = '';
    ['plan','human','build','test','review'].reduce((a, b) => { const p = at(a), q = at(b); belt(belts, `M${p.x} ${p.y}C${(p.x + q.x) / 2} ${p.y} ${(p.x + q.x) / 2} ${q.y} ${q.x} ${q.y}`); return b; });
    const t = at('test'), f = at('build'), low = Math.max(t.y, f.y) + 190;
    belt(belts, `M${t.x + 74} ${t.y + 30}V${low}H${f.x - 74}V${f.y + 30}`, true);
    text(belts, (t.x + f.x) / 2, low + 46, 'red? rework. 3 laps, then stop for me', 't', { 'text-anchor': 'middle' });
  };
  layBelts();
  const sel = state.sel || 'build';
  nodes.forEach(n => {
    const g = machine(bodies, n.x, n.y, n.k, n.n, n.model, n.id === sel ? 'run' : 'idle');
    hit(g, n.n, () => {});
    g.style.cursor = 'grab';
    g.addEventListener('pointerdown', e => {
      const m = s.getScreenCTM().inverse(), pt = ev => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m);
      const a = pt(e), ox = n.x, oy = n.y; let dx = 0, dy = 0;
      const move = ev => { const b = pt(ev); dx = b.x - a.x; dy = b.y - a.y; n.x = ox + dx; n.y = oy + dy; g.setAttribute('transform', `translate(${dx} ${dy})`); layBelts(); };
      const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); state.sel = n.id; redraw(); };
      addEventListener('pointermove', move); addEventListener('pointerup', up);
    });
  });
  // The selected machine's hatch: what it carries
  const n = at(sel);
  path(s, 'M0 640H1600', { stroke: C.deep, 'stroke-width': 6 });
  text(s, 70, 700, n.n, 'name'); text(s, 70, 732, sel === 'build' ? '"Careful joiner. Small diffs, no surprises."' : 'no persona yet', 'dim');
  const slots = (x, label, items, color) => {
    text(s, x, 690, label, 'dim');
    [0, 1, 2].forEach(i => {
      const v = items[i];
      if (v) { crate(s, x, 710 + i * 48, color); text(s, x + 48, 734 + i * 48, v); }
      else rect(s, x, 710 + i * 48, 34, 34, 'none', { stroke: C.steel, 'stroke-width': 3, 'stroke-dasharray': '6 5' });
    });
  };
  slots(440, 'Skills', n.skills, C.hi);
  slots(660, 'Tools', n.tools, C.cool);
  text(s, 920, 690, 'Parts rack', 'dim');
  ['accessibility', 'security scan', 'database', 'figma', 'web search', 'diagrams'].filter(v => !n.tools.includes(v)).forEach((v, i) => {
    const x = 920 + (i % 2) * 200, y = 710 + Math.floor(i / 2) * 48;
    crate(s, x, y, C.steel); hit(text(s, x + 48, y + 24, v), 'Add ' + v, () => { if (n.tools.length < 3) { n.tools.push(v); redraw(); } });
  });
  if (n.tools.includes('database')) text(s, 660, 870, 'database has not been used in 20 waves here', 'dim');
  word(s, 1330, 700, 'Run a wave', () => { state.beat = 0; go('run'); });
  word(s, 1330, 750, 'Try it 10 times', () => go('ledger'));
}

/* ---------- Orders: where work enters the factory ---------- */
function orders(s) {
  title(s, 'Work orders');
  const picked = state.order ?? 0;
  const list = [
    ['Let guests check out without an account', 'GitHub issue 214', C.hi],
    ['Search takes four seconds', 'GitHub issue 209', C.hi],
    ['Cart totals need currency support', 'from your spec', C.hi],
    ['Boss: 31 unsafe casts in order.ts', 'tech debt, 31 hits left', C.hot],
  ];
  belt(s, 'M110 180V640');
  list.forEach(([n, from, c], i) => {
    const y = 190 + i * 120, g = group(s);
    crate(g, 80, y, c, i === picked ? 72 : 60);
    text(g, 180, y + 30, n, 'name', i === picked ? { style: 'fill:var(--accent)' } : {}); text(g, 180, y + 60, from, 'dim');
    hit(g, n, () => { state.order = i; redraw(); });
  });
  text(s, 80, 730, 'Or say what you want built', 't'); path(s, 'M80 800H760', { stroke: C.steel, 'stroke-width': 3 });
  text(s, 1040, 230, 'Done means', 'name');
  note(s, 1040, 275, ['A guest can pay', 'A receipt arrives', 'Signed-in buyers see no change'], 't', 34);
  text(s, 1040, 440, 'Likely cost: 12k to 18k power', 't');
  word(s, 1040, 520, 'Send it down the line', () => { state.fix = null; state.refused = false; go('run'); });
  word(s, 1040, 570, 'Question me about it first', () => go('rules'));
}

/* ---------- Run and takeover ---------- */
function run(s) {
  const resolved = state.fix;
  title(s, resolved ? 'Wave 41: moving again' : 'Wave 41: line stopped');
  text(s, 70, 132, '"Let guests check out without an account"', 't');
  belt(s, 'M150 330H1450'); belt(s, 'M1096 360V475H664V360', true);
  machine(s, 200, 330, 'plan', 'Architect', '6.1k power', 'done');
  machine(s, 470, 330, 'human', 'You', 'spec approved', 'done');
  machine(s, 740, 330, 'build', 'Fitter', 'lap 3 of 3', resolved ? 'run' : 'done');
  machine(s, 1020, 330, 'test', 'Test rig', resolved ? 'queued' : '2 red', resolved ? 'idle' : 'stop');
  machine(s, 1360, 330, 'review', 'Inspector', 'waiting', 'idle');
  if (!resolved) {
    hazard(s, 860, 225, 56); rect(s, 868, 250, 16, 130, C.steel);
    const arm = group(s); rect(arm, 872, 320, 26, 20, C.hot);
    crate(s, 1003, 250, C.hot);
    note(s, 70, 590, ['FAIL checkout.test.ts', '  guest order has no email', '  expected 1 receipt, got 0', '', 'Fitter tried: make email optional,', 'then skip the receipt. Both red.'], 'code', 26);
    text(s, 640, 590, 'Your move', 'name');
    [['Open the file and fix it myself', () => go('shop')],
     ['Tell the Fitter something', () => { state.fix = 'guide'; redraw(); }],
     ['Send it back to the Architect', () => { state.fix = 'back'; redraw(); }],
     ['Skip the tests', e => { state.refused = true; redraw(); }]].forEach(([l, f], i) => word(s, 640, 640 + i * 46, l, f));
    if (state.refused) { text(s, 830, 778, 'Bolted. "Tests pass before merge" cannot be skipped.', 't', { class: 't shake', style: 'fill:var(--hot)' }); }
    note(s, 1180, 590, ['Fitter is unsure:', '"Should a guest get a receipt', ' if we never asked for email?"'], 't', 32);
    word(s, 1180, 700, 'Yes, require email', () => { state.fix = 'guide'; redraw(); });
  } else {
    note(s, 640, 620, [resolved === 'back' ? 'Returned to the Architect with your note.' : 'Fitter has your answer. Lap counter reset.'], 'name');
    word(s, 640, 690, 'See what changed', () => go('tour'));
    word(s, 640, 740, 'Stop the line again', () => { state.fix = null; state.refused = false; redraw(); });
  }
}

/* ---------- Tour: explain the change, preview the UI ---------- */
function tour(s) {
  title(s, 'Walk the product');
  const stops = [
    ['Email is now required', 'A receipt needs somewhere to go.', ['- email?: string', '+ email: string']],
    ['Guests get a throwaway id', 'Orders still need an owner.', ['+ const buyer = user?.id ?? guestId()']],
    ['Checkout page lost a step', 'No account screen in the way.', ['- <AccountGate />', '+ <GuestEmail />']],
  ];
  const i = state.stop || 0, [h, why, lines] = stops[i];
  belt(s, 'M80 190H700');
  stops.forEach((_, j) => { const g = crate(s, 140 + j * 220, 173, j === i ? C.hi : C.steel); hit(g, 'Change ' + (j + 1), () => { state.stop = j; redraw(); }); });
  text(s, 80, 290, h, 'name'); text(s, 80, 325, why, 't');
  lines.forEach((l, j) => text(s, 80, 390 + j * 36, l, 'code', { style: `fill:var(--${l[0] === '-' ? 'hot' : 'cool'})` }));
  // The built screen, on an inspection stand
  path(s, 'M1150 760l-90 90M1150 760l90 90', { stroke: C.steel, 'stroke-width': 16 });
  rect(s, 880, 170, 540, 590, '#f7f5ef', { rx: 10 });
  const ink = { style: 'fill:#1c2224' };
  text(s, 920, 240, 'Checkout', 'name', ink); text(s, 920, 320, 'Where should the receipt go?', 't', ink);
  path(s, 'M920 380H1370', { stroke: '#1c2224', 'stroke-width': 3 }); text(s, 920, 370, 'sam@example.com', 't', ink);
  rect(s, 920, 440, 450, 70, '#1c2224'); text(s, 1145, 484, 'Pay $48.00', 'name', { 'text-anchor': 'middle', style: 'fill:#f7f5ef' });
  hit(circ(s, 1370, 370, 20, C.hot, { class: 'blink' }), 'Pinned concern', () => { state.pin = !state.pin; redraw(); });
  if (state.pin) note(s, 1100, 560, ['Inspector: no error state', 'for a bad address.'], 't', 30).forEach(n => n.style.fill = '#b3341a');
  text(s, 80, 560, 'Before this ships, in your own words:', 't');
  text(s, 80, 600, 'why does a guest need an id?', 'name');
  path(s, 'M80 690H700', { stroke: C.steel, 'stroke-width': 3 });
  text(s, 80, 678, state.answered ? 'So the order has an owner for refunds.' : '', 't');
  word(s, 80, 750, state.answered ? 'Open the pull request' : 'Answer', () => { if (state.answered) return go('ledger'); state.answered = true; redraw(); });
}

/* ---------- Workshop: the dev cockpit ---------- */
function shop(s) {
  title(s, 'Workshop');
  ['src', '  checkout', '    GuestEmail.tsx', '    order.ts', '    checkout.test.ts', '  cart', 'package.json'].forEach((f, i) => text(s, 70 + f.search(/\S/) * 12, 180 + i * 34, f.trim(), 'code', f.includes('order') ? { style: 'fill:var(--accent)' } : {}));
  ['export function placeOrder(cart, user, email) {', '  const buyer = user?.id ?? guestId()', '  if (!email) throw new MissingEmail()', '  const order = save({ buyer, cart })', '  sendReceipt(email, order)', '  return order', '}'].forEach((l, i) => {
    text(s, 345, 180 + i * 34, String(12 + i), 'code', { style: 'fill:var(--steel)' });
    text(s, 390, 180 + i * 34, l.replace(/^ +/, m => '\u00a0'.repeat(m.length)), 'code');
  });
  path(s, 'M320 150V820M1080 150V820M320 490H1080', { stroke: C.deep, 'stroke-width': 6 });
  note(s, 345, 540, ['$ pnpm dev', 'ready on http://localhost:5183', '$ pnpm test', '248 passed'], 'code', 30);
  text(s, 1120, 180, 'Running', 'name');
  [['web', ':5183', C.cool], ['api', ':5184', C.cool], ['db', 'stopped', C.steel]].forEach(([n, p, c], i) => { lamp(s, 1136, 215 + i * 56, c); text(s, 1165, 222 + i * 56, `${n}  ${p}`); });
  text(s, 1120, 420, 'Shipping lane', 'name');
  [['#214 Guest checkout', 'checks running'], ['#213 Cart rounding', 'deployed'], ['#209 Slow search', 'open issue']].forEach(([n, st], i) => {
    crate(s, 1120, 450 + i * 70, i === 0 ? C.hi : C.steel); text(s, 1168, 466 + i * 70, n); text(s, 1168, 492 + i * 70, st, 'dim');
  });
  text(s, 390, 460, 'Your edits pass the same gates: "no secrets" checked on save.', 'dim');
  word(s, 1120, 720, 'Hand it back to the line', () => { state.fix = 'guide'; go('run'); });
}

/* ---------- Academy ---------- */
function academy(s) {
  title(s, 'Training line');
  const tracks = [
    ['First sparks', 'high school', ['What an agent is', 'Ask well', 'First loop', 'Catch a lie'], 3],
    ['Apprentice', 'you write code', ['Steps and gates', 'Tools per agent', 'When to stop', 'Cost'], 1],
    ['Journeyman', 'professional', ['Evaluate 10 runs', 'Threat model', 'Parallel lines', 'Team rules'], 0],
  ];
  tracks.forEach(([n, who, steps, done], i) => {
    const y = 210 + i * 150;
    text(s, 70, y, n, 'name'); text(s, 70, y + 28, who, 'dim');
    path(s, `M360 ${y}H1420`, { stroke: C.deep, 'stroke-width': 18 }); path(s, `M360 ${y}H${360 + done * 320}`, { stroke: C.hi, 'stroke-width': 8 });
    steps.forEach((l, j) => {
      const x = 400 + j * 320; circ(s, x, y, 24, j < done ? C.hi : C.deep, { stroke: C.steel, 'stroke-width': 4 });
      hit(text(s, x - 40, y + 60, l), l, () => { state.lesson = l; redraw(); });
    });
  });
  if (state.lesson) text(s, 1530, 92, 'Opens "' + state.lesson + '" as a playable floor', 't', { 'text-anchor': 'end' });
  hazard(s, 70, 660, 1460);
  text(s, 70, 725, 'From your last wave: make guestId() collision-safe.', 'name');
  note(s, 70, 770, ['function guestId() {', '\u00a0\u00a0return "guest-" + Date.now()', '}'], 'code', 28);
  word(s, 800, 775, state.tried ? 'Passed. +40 XP' : 'Run my fix', () => { state.tried = true; redraw(); });
  word(s, 800, 825, 'Not now', () => go('yard'));
}

/* ---------- Ledger: quality per cost, evaluation, improvement ---------- */
function ledger(s) {
  title(s, 'Ledger');
  text(s, 70, 290, '87', 'num'); text(s, 250, 240, 'quality per unit of power', 't'); text(s, 250, 272, 'up 9 since last week', 'dim');
  [62, 58, 66, 71, 64, 78, 76, 83, 81, 87].forEach((v, i) => {
    rect(s, 640 + i * 90, 330 - v * 2.2, 46, v * 2.2, i === 9 ? C.hi : C.steel);
    text(s, 663 + i * 90, 358, String(32 + i), 'dim', { 'text-anchor': 'middle' });
  });
  text(s, 70, 450, 'Same task, ten times', 'name');
  [1,1,1,0,1,1,1,1,0,1].forEach((ok, i) => crate(s, 70 + i * 62, 475, ok ? C.cool : C.hot, 46));
  text(s, 710, 508, '8 of 10 shipped. Both failures: flaky date test.', 't');
  path(s, 'M0 580H1600', { stroke: C.deep, 'stroke-width': 6 });
  text(s, 70, 645, 'The floor suggests', 'name');
  text(s, 70, 690, 'Fitter keeps forgetting null checks (waves 36, 38, 41). Add one line to its skill:', 't');
  text(s, 70, 735, '+ Handle the signed-out user before writing the happy path.', 'code', { style: 'fill:var(--cool)' });
  if (state.verdict) text(s, 70, 800, state.verdict, 'name', { style: 'fill:var(--accent)' });
  else { word(s, 70, 800, 'Fit it', () => { state.verdict = 'Fitted. Undo from the history.'; redraw(); }); word(s, 190, 800, 'Scrap it', () => { state.verdict = 'Scrapped.'; redraw(); }); }
}

/* ---------- Settings: dials, not forms ---------- */
function dials(s) {
  title(s, 'Control room');
  const dial = (x, y, label, key, opts) => {
    const i = state[key] || 0, g = group(s);
    circ(g, x, y, 80, C.deep, { stroke: C.steel, 'stroke-width': 8 });
    const a = (-60 + i * (120 / (opts.length - 1))) * Math.PI / 180;
    path(g, `M${x} ${y}L${x + Math.sin(a) * 66} ${y - Math.cos(a) * 66}`, { stroke: C.hi, 'stroke-width': 12, 'stroke-linecap': 'round' });
    text(g, x, y + 130, label, 'dim', { 'text-anchor': 'middle' }); text(g, x, y + 165, opts[i], 'name', { 'text-anchor': 'middle' });
    hit(g, label, () => { state[key] = (i + 1) % opts.length; if (key === 'intensity') state.calm = state[key] > 0; redraw(); });
  };
  text(s, 70, 150, 'Power supply', 't');
  [['Claude', 'signed in'], ['Ollama', 'running here'], ['Codex', 'not connected'], ['GitHub', 'signed in']].forEach(([n, st], i) => {
    const x = 250 + i * 320; lamp(s, x, 135, st.startsWith('not') ? C.steel : C.cool); text(s, x + 28, 150, `${n}, ${st}`);
  });
  dial(240, 300, 'How much factory', 'intensity', ['All of it', 'Quiet', 'Plain']);
  dial(620, 300, 'Explain changes', 'd2', ['Before merge', 'When asked', 'Never']);
  dial(1000, 300, 'UI preview', 'd3', ['Every wave', 'UI changes', 'Never']);
  dial(1380, 300, 'Tutorial voice', 'd4', ['Guides me', 'Hints', 'Silent']);
  dial(240, 660, 'Stop after laps', 'd5', ['3', '5', '8']);
  dial(620, 660, 'Power budget', 'd6', ['50k', '200k', 'No limit']);
  dial(1000, 660, 'Risky actions', 'd7', ['Always ask', 'Ask once']);
  dial(1380, 660, 'Paint', 'd8', ['Concrete', 'Night shift', 'Daylight']);
}

VARIANTS.A = { name: 'Factory floor', screens: {
  yard: { name: 'Yard', draw: yard }, orders: { name: 'Orders', draw: orders }, dock: { name: 'Dock', draw: dock }, rules: { name: 'Rules', draw: rules },
  plans: { name: 'Plans', draw: plans }, build: { name: 'Build', draw: build }, run: { name: 'Run', draw: run },
  tour: { name: 'Review', draw: tour }, shop: { name: 'Workshop', draw: shop }, academy: { name: 'Training', draw: academy },
  ledger: { name: 'Ledger', draw: ledger }, dials: { name: 'Controls', draw: dials },
} };
})();
