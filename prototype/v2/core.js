// PROTOTYPE: shared state, router, helpers and the hub.
const C = { waiting:'var(--waiting)', running:'var(--running)', done:'var(--done)', you:'var(--you)', failed:'var(--failed)', queued:'var(--waiting)', paused:'var(--waiting)', spawned:'var(--running)', blocked:'var(--waiting)' };
const SAY = { running:'running', you:'needs you', failed:'failed', queued:'queued', paused:'paused', waiting:'idle', spawned:'waiting on its runs', blocked:'waiting on another task' };
const MODELS = { 'Claude Opus 5.6':'Claude', 'Claude Sonnet 5.6':'Claude', 'Claude Haiku 5.5':'Claude', 'Llama 3 (local)':'Ollama', 'Codex':'Codex', 'Cursor':'Cursor' };

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const dot = (s, t) => `<span class="dot" style="--c:${C[s] || C.waiting}">${t ?? SAY[s] ?? s}</span>`;
const btn = (label, a, x = '', cls = 'act') => `<button class="${cls}" data-a="${a}" data-x="${esc(x)}">${label}</button>`;
const tab = (label, a, x, on) => `<button class="tab" data-a="${a}" data-x="${esc(x)}" aria-pressed="${on}">${label}</button>`;
const sel = (c, value, options, label) => `<select data-c="${c}" aria-label="${esc(label)}">${options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select>`;
const go = hash => { if (location.hash === '#' + hash) render(); else location.hash = hash; };

/* ---------- Data ---------- */
const hist = (base, fails = []) => ({ time:[0,4,-3,6,2,-2,5,1,-1,3].map(d => Math.max(1, Math.round(base * (1 + d / 30)))), fails });
// A node accepts and produces one or more items. "Task+" means many of that type.
const ports = list => (Array.isArray(list) ? list : list.split(', ')).map(t => typeof t === 'string' ? { type:t.replace(/\+$/, ''), many:t.endsWith('+') } : { ...t });
const N = (kind, name, extra = {}) => { const n = { kind, name, model: kind === 'agent' ? 'Claude Sonnet 5.6' : '', persona:'', prompt:'', skills:[], tools:[], rules:[], in:'Text', out:'Text', tokens:'', ...hist(20), ...extra }; n.in = ports(n.in); n.out = ports(n.out); return n; };
const feature = () => ({
  stages:[['spec'], ['ok'], ['build'], ['test', 'security'], ['gate'], ['pr']],
  nodes:{
    spec: N('agent', 'Spec', { model:'Claude Opus 5.6', persona:'Planner', prompt:'Write a spec', skills:['grilling'], tools:['Repo read'], rules:['Open questions list is empty'], in:'Issue', out:'Spec, Task+', tokens:'3.1k', ...hist(48) }),
    ok: N('human', 'Approve', { rules:['Required before any code'], in:'Spec', out:'Approved spec', ...hist(320, [3]) }),
    build: N('agent', 'Build', { persona:'Careful developer', prompt:'Test first', skills:['tdd', 'clean code'], tools:['Editor', 'Shell'], rules:['No new dependencies', 'No secrets in commits'], in:'Approved spec', out:'Diff', tokens:'14k', ...hist(215, [5]) }),
    test: N('command', 'Test', { prompt:'pnpm test', rules:['Exit code 0'], in:'Diff', out:'Test result', ...hist(40, [2,5,8]) }),
    security: N('agent', 'Security', { model:'Claude Haiku 5.5', persona:'Reviewer', prompt:'Security review', tools:['Scanner'], rules:['Findings recorded as a list'], in:'Diff', out:'Findings+', tokens:'5.4k', ...hist(60) }),
    gate: N('decision', 'All pass?', { rules:['Wait for both branches'], in:'Test result, Findings+', out:'Pass or rework', ...hist(1, [2,5,8]) }),
    pr: N('command', 'Open PR', { prompt:'gh pr create', tools:['GitHub'], rules:['Overrides listed in the description'], in:'Diff, Findings+', out:'PR', ...hist(6) }),
  },
});
const linear = (list) => ({ stages:list.map(([id]) => [id]), nodes:Object.fromEntries(list) });
const pipe = (id, project, name, graph, extra = {}) => ({ id, project, name, entry:'You', loops:3, handoff:'', handoffStop:false, open:false, ...graph, ...extra });
const run = (id, pipeId, task, at, state = 'running', files = []) => ({ id, pipe:pipeId, task, at, state, files, manual:{} });

const S = {
  project:'storefront-web',
  projects:['storefront-web', 'billing-api', 'mobile-app'],
  facts:{ 'storefront-web':'48k tokens today', 'billing-api':'22k tokens today', 'mobile-app':'12k tokens this week' },
  pipes:[
    pipe('delivery', 'storefront-web', 'Feature delivery', feature(), { entry:'GitHub issue', handoff:'release', handoffStop:true, open:true }),
    pipe('triage', 'storefront-web', 'Issue triage', linear([['read', N('agent','Read issue',{ model:'Claude Haiku 5.5', in:'Issue', out:'Summary' })], ['label', N('decision','Ready?',{ in:'Summary', out:'Task' })], ['file', N('command','Add to board',{ in:'Task', out:'Task, Issue' })]]), { entry:'Event: issue opened', handoff:'delivery' }),
    pipe('bugfix', 'billing-api', 'Bug fix', linear([['repro', N('agent','Reproduce',{ in:'Issue', out:'Failing test' })], ['fix', N('agent','Fix',{ model:'Codex', in:'Failing test', out:'Diff' })], ['test', N('command','Test',{ prompt:'pnpm test', rules:['Exit code 0'], in:'Diff', out:'Test result', ...hist(55,[1,6,9]) })], ['pr', N('command','Open PR',{ in:'Diff', out:'PR' })]])),
    pipe('release', 'billing-api', 'Release', linear([['notes', N('agent','Write notes',{ model:'Llama 3 (local)', prompt:'Release notes', in:'PR+', out:'Notes' })], ['ok', N('human','Sign off',{ in:'Notes', out:'Notes' })], ['ship', N('command','Publish',{ in:'Notes', out:'Release' })]]), { entry:'Schedule: Fridays' }),
    pipe('mobile', 'mobile-app', 'Feature delivery', feature()),
    pipe('planning', 'storefront-web', 'Planning', linear([['grill', N('agent','Question',{ model:'Claude Opus 5.6', persona:'Planner', skills:['grilling', 'task planning'], in:'Text', out:'Spec, Task+', rules:['Open questions list is empty'] })], ['ok', N('human','Approve plan',{ in:'Spec, Task+', out:'Task+' })], ['each', N('spawn','Build each task',{ target:'buildtask', wait:true, in:'Task+', out:'PR+' })]])),
    pipe('buildtask', 'storefront-web', 'Build a task', linear([['build', N('agent','Build',{ persona:'Careful developer', prompt:'Test first', skills:['tdd'], in:'Task', out:'Diff', tools:['Editor','Shell'] })], ['test', N('command','Test',{ prompt:'pnpm test', rules:['Exit code 0'], in:'Diff', out:'Test result' })], ['pr', N('command','Open PR',{ in:'Diff', out:'PR' })]]), { entry:'Another pipeline' }),
  ],
  runs:[
    run(1, 'delivery', 'Guest checkout', 1, 'you', ['src/checkout/order.ts']),
    run(2, 'delivery', 'Saved addresses', 2, 'running', ['src/checkout/order.ts', 'src/account/address.ts']),
    run(3, 'delivery', 'Gift cards', 2, 'running', ['src/cart/totals.ts']),
    run(4, 'delivery', 'Order history', 0, 'running', ['src/account/history.ts']),
    run(5, 'bugfix', 'Slow search', 2, 'failed', ['src/search/index.ts']),
    run(6, 'release', 'v2.4 notes', 0, 'running', ['CHANGELOG.md']),
    run(7, 'delivery', 'Wishlist', 0, 'queued', ['src/account/wishlist.ts']),
    run(8, 'planning', 'Loyalty points', 1, 'you'),
  ],
  nextRun:9,
  asks:[
    { id:1, run:1, c:'you', title:'Approve the spec', text:'Guests pay without an account. Email is required for the receipt.' },
    { id:2, run:5, c:'failed', title:'Tests failed after 3 loops', text:'Expected under 500 ms. Last attempt took 920 ms.' },
    { id:3, pr:212, c:'you', title:'PR review requested', text:'Retry webhooks, billing-api. All checks passed.' },
    { id:4, run:8, c:'you', title:'Approve the plan', text:'Three tasks: earn points, redeem at checkout, points history.' },
  ],
  nextAsk:5,
  log:['Guest checkout: waiting for spec approval'],
  settings:{ parallel:3, explain:'Full', motion:'On', notify:'Needs you', connected:{ Claude:true, Ollama:true, Codex:false, Cursor:false, GitHub:true } },
};

/* ---------- Model ---------- */
const pipeOf = id => S.pipes.find(p => p.id === id);
const runsOf = p => S.runs.filter(r => r.pipe === p.id);
const projectRuns = name => S.runs.filter(r => pipeOf(r.pipe).project === name);
const note = t => S.log.unshift(t);
const worst = runs => ['failed', 'you', 'running', 'spawned', 'paused', 'queued', 'blocked'].find(s => runs.some(r => r.state === s));

// Each project runs at most N at once; the rest wait their turn.
function schedule() {
  for (const name of S.projects) {
    const list = projectRuns(name);
    let free = S.settings.parallel - list.filter(r => r.state === 'running').length;
    for (const r of list) if (r.state === 'queued' && free > 0) { r.state = 'running'; free--; }
  }
}
function startRun(pipeId, task) {
  const r = run(S.nextRun++, pipeId, task, 0, 'queued');
  S.runs.push(r); schedule(); note(`${task}: ${SAY[r.state]}`);
  return r;
}
function ask(r, title, text, c = 'you') { S.asks.push({ id:S.nextAsk++, run:r.id, c, title, text }); }
const clearAsks = r => { S.asks = S.asks.filter(a => a.run !== r.id); };
const isHuman = (p, r) => p.stages[r.at].some(id => (r.manual[id] ?? (p.nodes[id].kind === 'human')));

function advance(r) {
  const p = pipeOf(r.pipe);
  r.at++;
  if (r.at >= p.stages.length) {
    S.runs = S.runs.filter(x => x !== r); note(`${r.task}: finished ${p.name}`);
    childDone(r);
    const next = pipeOf(p.handoff);
    if (next && p.handoffStop) S.asks.push({ id:S.nextAsk++, c:'you', handoff:next.id, task:r.task, title:'Approve the handoff', text:`${r.task}: send to ${next.name} in ${next.project}.` });
    else if (next) startRun(next.id, r.task);
  } else if (spawnAt(p, r.at)) {
    spawn(r, spawnAt(p, r.at));
  } else if (isHuman(p, r)) {
    r.state = 'you'; ask(r, 'Your step: ' + p.stages[r.at].map(id => p.nodes[id].name).join(', '), 'Waiting on you.');
  }
}
const spawnAt = (p, at) => p.stages[at].map(id => p.nodes[id]).find(n => n.kind === 'spawn' && pipeOf(n.target));
// Order comes from the planner: tasks only depend on each other if something it was told asks it to record that.
const recordsOrder = p => p.stages.flat().some(id => p.nodes[id].kind === 'agent' && p.nodes[id].out.some(o => o.many) && /depend/i.test(briefing(p.nodes[id], p.project)));
// One run of the target pipeline per item. The items here are sample data.
function spawn(r, n) {
  const target = pipeOf(n.target), ordered = recordsOrder(pipeOf(r.pipe)), made = [];
  const items = [['earn points', 'src/points/earn.ts'], ['redeem at checkout', 'src/checkout/redeem.ts', 0], ['points history', 'src/account/points.ts', 0]];
  items.forEach(([item, file, after]) => {
    const title = `${r.task}: ${item}`, child = run(S.nextRun++, target.id, title, 0, 'queued', [file]);
    if (ordered && after !== undefined) { child.state = 'blocked'; child.after = [made[after].id]; }
    if (n.wait) child.parent = r.id;
    made.push(child); S.runs.push(child); TASKS.push({ title, project:target.project, quest:r.task });
  });
  note(`${r.task}: started ${items.length} runs of ${target.name}${ordered ? ', in dependency order' : ''}`);
  if (n.wait) { r.state = 'spawned'; schedule(); } else { schedule(); advance(r); }
}
function childDone(r) {
  const task = TASKS.find(t => t.title === r.task && t.quest !== 'Unsorted'); if (task) task.done = true;
  S.runs.filter(x => x.after?.includes(r.id)).forEach(x => { x.after = x.after.filter(id => id !== r.id); if (!x.after.length) x.state = 'queued'; });
  const parent = r.parent && S.runs.find(x => x.id === r.parent);
  if (parent && !S.runs.some(x => x.parent === parent.id)) { parent.state = 'running'; advance(parent); }
  schedule();
}
function resume(r, at) { clearAsks(r); r.at = at; r.state = 'queued'; schedule(); note(`${r.task}: resumed`); }
// Files touched by more than one unfinished run of a project.
function overlaps(name) {
  const byFile = {};
  projectRuns(name).filter(r => !['queued', 'blocked'].includes(r.state)).forEach(r => r.files.forEach(f => (byFile[f] ||= []).push(r)));
  return Object.entries(byFile).filter(([, list]) => list.length > 1 && list.filter(r => r.state !== 'paused').length > 1);
}

/* ---------- Actions, router ---------- */
const A = {};        // click actions:  data-a
const CH = {};       // change actions: data-c
const SCREENS = {};  // hash -> () => [layout, title, body]
const APP = { hub:'Hub', learn:'Learn', library:'Library', setup:'Add project', settings:'Settings' };
const PROJECT = { board:'Board', pipelines:'Pipelines', review:'Review', code:'Code' };
const UNDER_PIPELINES = { pipelines:'Flow', rules:'Rules', metrics:'Metrics' };
const place = () => SCREENS[location.hash.slice(1)] ? location.hash.slice(1) : 'hub';
const link = (k, label, on) => `<a href="#${k}" ${on ? 'aria-current="page"' : ''}>${label}</a>`;

// App-wide places are always there; project views appear only inside a project.
function header(at) {
  const inProject = at in PROJECT || at in UNDER_PIPELINES;
  const views = inProject ? `<span class="crumb">/</span>${sel('project', S.project, S.projects, 'Project')}<nav>${Object.entries(PROJECT).map(([k, n]) => link(k, n, k === at || (k === 'pipelines' && at in UNDER_PIPELINES))).join('')}</nav>` : '';
  const menu = ['library', 'setup', 'settings'];
  return `<a class="brand" href="#hub">Shopfloor</a><nav>${link('hub', 'Hub' + (S.asks.length ? ` <span class="warn">&nbsp;${S.asks.length}</span>` : ''), at === 'hub')}</nav>${views}<span class="spacer"></span>
    <nav>${link('learn', 'Learn', at === 'learn')}</nav><div class="menu"><button data-a="menu" data-x="" aria-expanded="${!!S.menu}" ${menu.includes(at) ? 'aria-current="page"' : ''}>${menu.includes(at) ? APP[at] : 'More'} &#9662;</button>${S.menu ? `<div>${menu.map(k => link(k, APP[k], k === at)).join('')}</div>` : ''}</div>`;
}
A.menu = () => S.menu = !S.menu;

function render() {
  const at = place(), focus = document.activeElement;
  const key = focus?.dataset?.a ? `[data-a="${focus.dataset.a}"][data-x="${focus.dataset.x}"]` : focus?.dataset?.c ? `[data-c="${focus.dataset.c}"]` + ['i', 'side'].filter(k => focus.dataset[k]).map(k => `[data-${k}="${focus.dataset[k]}"]`).join('') : focus?.id ? '#' + focus.id : null;
  const scrolls = [...$('work').children].map(c => c.scrollTop), same = $('work').dataset.at === at;
  document.body.classList.toggle('still', S.settings.motion === 'Off');
  $('bar').innerHTML = header(at);
  const [layout, title, body] = SCREENS[at]();
  const sub = at in UNDER_PIPELINES ? `<nav class="subnav">${Object.entries(UNDER_PIPELINES).map(([k, n]) => link(k, n, k === at)).join('')}</nav>` : '';
  $('title').innerHTML = sub + title;
  $('work').className = layout; $('work').dataset.at = at;
  $('work').innerHTML = body;
  if (same) [...$('work').children].forEach((c, i) => c.scrollTop = scrolls[i] || 0);
  if (key) document.querySelector(key)?.focus();
}
CH.project = v => { S.project = v; };

function start() {
  const act = e => { const t = e.target.closest('[data-a]'); if (!t || t.disabled) return; e.preventDefault(); A[t.dataset.a](t.dataset.x); render(); };
  document.addEventListener('click', act);
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); if (place() !== 'hub') { location.hash = 'hub'; render(); } $('task').focus(); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('g[data-a]')) act(e);
  });
  // Leaving a text field fires "change" mid-click. Redraw after the click, or its target disappears.
  let down = false, stale = false;
  document.addEventListener('pointerdown', () => down = true, true);
  document.addEventListener('pointerup', () => setTimeout(() => { down = false; if (stale) { stale = false; render(); } }), true);
  document.addEventListener('change', e => { const t = e.target.closest('[data-c]'); if (!t) return; CH[t.dataset.c](t.value, t); if (down) stale = true; else render(); });
  document.addEventListener('submit', e => { e.preventDefault(); A[e.target.dataset.submit](); render(); });
  document.addEventListener('click', e => { if (S.menu && !e.target.closest('.menu')) { S.menu = false; render(); } });
  addEventListener('hashchange', () => { S.menu = false; render(); });
  let turn = 0;
  setInterval(() => {
    const busy = S.runs.filter(r => r.state === 'running');
    if (!busy.length) return;
    advance(busy[turn++ % busy.length]); schedule();
    // Never redraw under someone's cursor in a text field.
    if (['hub', 'pipelines', 'board'].includes(place()) && !document.activeElement?.matches('input, textarea, select')) render();
  }, 3000);
  render();
}

/* ---------- Shapes ---------- */
const SMALL = { spawn:'M-12 -7H7V12H-12zM-7 -12H12V7H10V-10H-7z', agent:'M-12 0a12 12 0 1 0 24 0a12 12 0 1 0 -24 0', command:'M-11 -11h22v22h-22z', decision:'M0 -15L15 0L0 15L-15 0z', human:'M-7 -12H7L14 0L7 12H-7L-14 0z' };
function strip(p, runs) {
  const n = p.stages.length, x = i => 22 + i * (396 / Math.max(1, n - 1));
  const nodes = p.stages.map((ids, i) => {
    const here = runs.filter(r => r.at === i), s = worst(here), node = p.nodes[ids[0]], d = SMALL[node.kind];
    const passed = runs.length === 1 && i < runs[0].at, lit = s && !['queued', 'paused', 'blocked'].includes(s);
    return `<g transform="translate(${x(i)} 23)">${lit ? `<path class="glow" d="${d}" transform="scale(1.6)" fill="${C[s]}"/>` : ''}
      <path d="${d}" transform="translate(0 4)" fill="#12171a"/><path d="${d}" fill="${lit ? C[s] : '#3d474c'}" stroke="${passed ? C.done : '#6b787e'}" stroke-width="1.5"><title>${esc(ids.map(id => p.nodes[id].name).join(' and '))}</title></path>
      ${here.length > 1 ? `<g class="count" transform="translate(16 -13)"><rect x="-9" y="-9" width="18" height="17" rx="3"/><text y="4">${here.length}</text></g>` : ''}</g>`;
  }).join('');
  return `<svg viewBox="0 0 440 46" aria-hidden="true"><path d="M22 23H418" stroke="#141819" stroke-width="7"/><path d="M22 23H418" stroke="#3a4549" stroke-width="2"/>${nodes}</svg>`;
}
const stageName = (p, r) => p.stages[r.at].map(id => p.nodes[id].name).join(' and ');
function summary(runs) {
  if (!runs.length) return dot('waiting', 'Idle');
  if (runs.length === 1) return dot(runs[0].state, `${esc(runs[0].task)}, ${SAY[runs[0].state]}`);
  const parts = ['failed', 'you', 'running', 'spawned', 'paused', 'queued', 'blocked'].map(s => [runs.filter(r => r.state === s).length, s]).filter(([n]) => n);
  return dot(worst(runs), `${runs.length} runs: ` + parts.map(([n, s]) => `${n} ${s === 'you' && n > 1 ? 'need you' : SAY[s]}`).join(', '));
}

/* ---------- Hub ---------- */
function askActions(a) {
  const x = a.id;
  if (a.pr) return btn('Review', 'openPr', a.pr);
  if (a.handoff) return btn('Approve', 'handoff', x) + btn('Stop here', 'dropAsk', x);
  if (a.c === 'failed') return btn(a.noting ? 'Send note and retry' : 'Retry with a note', 'retry', x) + btn('Open code', 'openCode', x);
  return btn('Approve', 'approve', x) + btn('Send back', 'sendBack', x) + btn('Open pipeline', 'openRun', a.run);
}
const askBy = x => S.asks.find(a => a.id === +x), runBy = x => S.runs.find(r => r.id === +x);
A.approve = x => { const r = runBy(askBy(x).run); clearAsks(r); r.state = 'running'; advance(r); if (S.runs.includes(r) && r.state === 'running') { r.state = 'queued'; } schedule(); note(`${r.task}: approved by you`); };
A.sendBack = x => { const r = runBy(askBy(x).run); resume(r, Math.max(0, r.at - 1)); };
A.retry = x => { const a = askBy(x); if (!a.noting) { a.noting = true; setTimeout(() => $('note' + x)?.focus()); return; } const r = runBy(a.run); note(`${r.task}: note "${$('note' + x)?.value || 'try again'}"`); resume(r, Math.max(0, r.at - 1)); };
A.openCode = () => go('code');
A.handoff = x => { const a = askBy(x); startRun(a.handoff, a.task); A.dropAsk(x); };
A.dropAsk = x => { S.asks = S.asks.filter(a => a.id !== +x); };
A.pause = x => { const r = runBy(x); r.state = 'paused'; note(`${r.task}: paused`); schedule(); };
A.unpause = x => { const r = runBy(x); resume(r, r.at); };
A.togglePipe = x => { const p = pipeOf(x); p.open = !p.open; };
A.showPipe = x => { S.pipeView = x; S.runView = 'all'; S.project = pipeOf(x).project; go('pipelines'); };
A.openRun = x => { const r = runBy(x); A.showPipe(r.pipe); S.runView = r.id; };
A.startTask = () => {
  const task = $('task').value.trim(); if (!task) return $('task').focus();
  const p = S.pipes.find(p => p.project === S.project);
  if (!p) return go('pipelines');
  startRun(p.id, task);
};

SCREENS.hub = () => {
  const needs = S.asks.map(a => {
    const r = a.run && runBy(a.run), where = r ? `${esc(r.task)}, ${pipeOf(r.pipe).project}` : '';
    return `<div class="row"><b>${dot(a.c, a.title)}</b><div class="mute">${where}</div><div>${esc(a.text)}</div>${a.noting ? `<input id="note${a.id}" aria-label="Note for the agent" placeholder="Note for the agent">` : ''}<div class="acts">${askActions(a)}</div></div>`;
  }).join('') || '<div class="row mute">Nothing needs you</div>';
  const floor = S.projects.map(name => {
    const clash = overlaps(name).map(([file, list]) => `<div class="pipe" style="grid-template-columns:1fr"><span class="warn">${list.map(r => esc(r.task)).join(' and ')} both change ${file} &nbsp; ${btn('Pause ' + esc(list.at(-1).task), 'pause', list.at(-1).id)}</span></div>`).join('');
    const pipes = S.pipes.filter(p => p.project === name).map(p => {
      const runs = runsOf(p), many = runs.length > 1;
      return `<div class="pipe">${many ? `<button data-a="togglePipe" data-x="${p.id}" aria-expanded="${p.open}">${p.open ? '&#9662;' : '&#9656;'} <b>${esc(p.name)}</b></button>` : `<span>${esc(p.name)}</span>`}
        <button data-a="showPipe" data-x="${p.id}" aria-label="Open ${esc(p.name)}">${strip(p, runs)}</button><span>${summary(runs)}</span></div>` +
        (p.open && many ? runs.map(r => `<div class="pipe runrow"><span>${esc(r.task)}</span><button data-a="openRun" data-x="${r.id}" aria-label="Open ${esc(r.task)}">${strip(p, [r])}</button><span>${dot(r.state, `${SAY[r.state]} at ${stageName(p, r)}`)} &nbsp; ${r.state === 'running' || r.state === 'queued' ? btn('Pause', 'pause', r.id) : r.state === 'paused' ? btn('Resume', 'unpause', r.id) : ''}</span></div>`).join('') : '');
    }).join('') || `<div class="pipe">${btn('Create a pipeline', 'newPipeIn', name)}</div>`;
    const openPrs = typeof PRS === 'undefined' ? 0 : PRS.filter(pr => pr.project === name && pr.state !== 'Merged').length;
    const tasks = typeof TASKS === 'undefined' ? 0 : TASKS.filter(t => t.project === name && !t.done).length;
    return `<div class="project"><div class="phead"><h2>${btn(name, 'seeProject', name + ':pipelines', '')}</h2>${btn(`${openPrs} open ${openPrs === 1 ? 'PR' : 'PRs'}`, 'seeProject', name + ':review', 'mute')}${btn(`${tasks} open ${tasks === 1 ? 'task' : 'tasks'}`, 'seeProject', name + ':board', 'mute')}<span class="mute">${S.facts[name] || 'new'}</span></div>${clash}${pipes}</div>`;
  }).join('');
  const running = S.runs.filter(r => r.state === 'running').length, queued = S.runs.filter(r => r.state === 'queued').length;
  return ['split',
    `<form data-submit="startTask"><input id="task" aria-label="Describe a task" placeholder="Describe a task" autocomplete="off"><span class="mute">Ctrl K</span>${sel('project', S.project, S.projects, 'Project for this task')}<button class="go">Start</button></form>`,
    `<section class="side" aria-label="Needs you">${needs}<div class="row mute">${running} running, ${queued} queued</div><div class="pad"><h3>Recent</h3>${S.log.slice(0, 6).map(l => `<div class="mute">${esc(l)}</div>`).join('')}</div></section><section class="floor" aria-label="Projects">${floor}<div class="pad"><a href="#setup" class="act plain">Add project</a></div></section>`];
};
A.seeProject = x => { const [name, to] = x.split(':'); S.project = name; go(to); };
