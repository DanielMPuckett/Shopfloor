// PROTOTYPE: flowchart, node editor, drafting from a description, plain-English rules.
S.pipeView = 'delivery'; S.runView = 'all'; S.node = 'build';
const BIG = {
  spawn:    { d:'M-38 -26H22V38H-38z', w:38, back:'M-28 -36H32V28H22V-26H-28zM-18 -46H42V18H32V-36H-18z', mark:'M-14 6h12v-12l16 18l-16 18v-12h-12z' },
  agent:    { d:'M-38 0a38 38 0 1 0 76 0a38 38 0 1 0 -76 0', w:38, mark:'M-10 0a10 10 0 1 0 20 0a10 10 0 1 0 -20 0' },
  command:  { d:'M-36 -36h72v72h-72z', w:36, mark:'M-10 -13L15 0L-10 13z' },
  decision: { d:'M0 -48L48 0L0 48L-48 0z', w:48, mark:'M0 -9L9 0L0 9L-9 0z' },
  human:    { d:'M-22 -37H22L44 0L22 37H-22L-44 0z', w:44, mark:'M-8 -9a8 8 0 1 0 16 0a8 8 0 1 0 -16 0M-16 17q16 -26 32 0z' },
};
const TOOLS = ['Repo read', 'Editor', 'Shell', 'Scanner', 'GitHub', 'Browser', 'Database', 'Web search'];
const fmt = s => s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + String(s % 60).padStart(2, '0') + 's';

const TYPES = ['Text', 'Issue', 'Spec', 'Approved spec', 'Task', 'Diff', 'Test result', 'Findings', 'PR', 'Image', 'Notes'];
const label = x => x.many ? `${x.type} (many)` : x.type;
// What a step needs that nothing before it provides. The first step is fed by the entry point.
function unmet(wanted, produced) {
  return wanted.flatMap(w => {
    const found = produced.filter(o => o.type.toLowerCase() === w.type.toLowerCase());
    if (!found.length) return [`${w.type} is not produced by an earlier step`];
    return !w.many && found.every(o => o.many) ? [`takes one ${w.type}, but receives many`] : [];
  });
}
const outputsBefore = (p, i) => p.stages.slice(0, i).flat().flatMap(id => p.nodes[id].out);
const problems = (p, id) => {
  const i = p.stages.findIndex(ids => ids.includes(id)), n = p.nodes[id];
  if (n.kind === 'spawn' && !pipeOf(n.target)) return ['choose a pipeline to run'];
  return i ? unmet(n.in, outputsBefore(p, i)) : [];
};
// A spawn step takes many of whatever its target takes one of.
function setTarget(n, id) {
  const t = pipeOf(n.target = id); if (!t) return;
  const first = t.stages[0].flatMap(x => t.nodes[x].in), last = t.stages.at(-1).flatMap(x => t.nodes[x].out);
  n.in = first.map((x, k) => ({ type:x.type, many:k === 0 || x.many }));
  n.out = n.wait ? last.map(x => ({ type:x.type, many:true })) : n.in.map(x => ({ ...x }));
}
const reaches = (from, to) => from === to || Object.values(pipeOf(from)?.nodes || {}).some(n => n.kind === 'spawn' && n.target && reaches(n.target, to));

/* ---------- Builder assistant: find many-into-one and offer ways through ---------- */
function advice(p) {
  for (let i = 1; i < p.stages.length; i++) for (const id of p.stages[i]) {
    const n = p.nodes[id], before = outputsBefore(p, i);
    if (n.kind === 'spawn') continue;
    const port = n.in.find(w => !w.many && before.some(o => o.type === w.type) && before.filter(o => o.type === w.type).every(o => o.many));
    if (port) return { id, i, n, type:port.type };
  }
}
function assistant(p) {
  const a = advice(p); if (!a) return '';
  const takers = S.pipes.filter(x => x.id !== p.id && !reaches(x.id, p.id) && x.stages[0].some(id => x.nodes[id].in.some(t => t.type === a.type && !t.many)));
  const t = esc(a.type.toLowerCase()), name = esc(a.n.name);
  return `<div class="advice" role="status"><b>${name} takes one ${t}, but an earlier step produces many.</b>
    <div class="options">
      <div>${btn(`Run a pipeline for each ${t}`, 'split', a.id)} <span class="good">Recommended</span><div class="mute">${name} and the steps after it become their own pipeline. One small change and review per ${t}.</div></div>
      ${takers.length ? `<div>${sel('useTarget', '', [['', `Use an existing pipeline for each ${t}`], ...takers.map(x => [x.id, `${x.name} (${x.project})`])], 'Existing pipeline')}<div class="mute">Replaces ${name} and the steps after it.</div></div>` : ''}
      <div>${btn(`Give ${name} the whole list`, 'takeAll', a.id)}<div class="mute">One run and one larger change. Suits a few closely linked ${t}s.</div></div>
      <div>${btn(`Let me pick one ${t}`, 'pickOne', a.id)}<div class="mute">Adds a step where you choose. The rest are not built.</div></div>
    </div></div>`;
}
// Replace a step and everything after it with one spawn step.
function spawnInstead(p, a, targetId) {
  const id = 'n' + Object.keys(p.nodes).length + 'e', target = pipeOf(targetId);
  p.stages.slice(a.i).flat().forEach(x => delete p.nodes[x]);
  const n = N('spawn', `Each ${a.type.toLowerCase()}`, { wait:true, target:'' });
  p.nodes[id] = n; p.stages.splice(a.i, p.stages.length, [id]); setTarget(n, target.id);
  runsOf(p).forEach(r => r.at = Math.min(r.at, a.i));
  S.node = id;
}
A.split = () => {
  const p = cur(), a = advice(p), moved = p.stages.slice(a.i), id = 'p' + S.pipes.length;
  const nodes = Object.fromEntries(moved.flat().map(x => [x, p.nodes[x]]));
  S.pipes.push(pipe(id, p.project, `${a.n.name} one ${a.type.toLowerCase()}`, { stages:moved, nodes }, { entry:'Another pipeline' }));
  spawnInstead(p, a, id);
};
CH.useTarget = v => { if (v) spawnInstead(cur(), advice(cur()), v); };
A.takeAll = x => { const n = cur().nodes[x], a = advice(cur()); n.in.find(t => t.type === a.type).many = true; S.node = x; };
A.pickOne = () => {
  const p = cur(), a = advice(p), id = 'n' + Object.keys(p.nodes).length + 'p';
  p.nodes[id] = N('human', `Pick a ${a.type.toLowerCase()}`, { in:[{ type:a.type, many:true }], out:[{ type:a.type, many:false }] });
  p.stages.splice(a.i, 0, [id]); runsOf(p).forEach(r => { if (r.at >= a.i) r.at++; }); S.node = id;
};
CH.target = v => setTarget(curNode(), v);
CH.wait = v => { curNode().wait = v === 'wait'; setTarget(curNode(), curNode().target); };
const broken = p => p.stages.flat().filter(id => problems(p, id).length);
const handoffGaps = (p, next) => unmet(next.stages[0].flatMap(id => next.nodes[id].in), outputsBefore(p, p.stages.length));

function chart(p, runs) {
  const gap = 180, width = Math.max(1070, p.stages.length * gap + 40);
  const pos = {};
  p.stages.forEach((ids, i) => ids.forEach((id, j) => pos[id] = { x:80 + i * gap, y: ids.length === 1 ? 200 : 200 + (j - (ids.length - 1) / 2) * 210, i }));
  let edges = '', items = '';
  p.stages.slice(1).forEach((ids, k) => p.stages[k].forEach(a => ids.forEach(b => {
    const u = pos[a], v = pos[b], x1 = u.x + BIG[p.nodes[a].kind].w, x2 = v.x - BIG[p.nodes[b].kind].w, m = (x1 + x2) / 2;
    const d = `M${x1} ${u.y}C${m} ${u.y} ${m} ${v.y} ${x2} ${v.y}`;
    const here = runs.filter(r => r.at === k + 1 && ['running', 'you'].includes(r.state));
    edges += `<path class="rail" d="${d}"/><path class="edge ${here.length ? 'live' : ''}" d="${d}"/>`;
    if (here.length) items += `<g transform="translate(${m} ${(u.y + v.y) / 2})"><rect x="-44" y="-12" width="88" height="24" rx="3" fill="var(--ink)"/><text y="5" style="fill:#1e2427;font-size:13px">${here.length > 1 ? here.length + ' items' : esc(here[0].task.length > 12 ? here[0].task.slice(0, 11) + '\u2026' : here[0].task)}</text></g>`;
  })));
  const gate = p.stages.flat().find(id => p.nodes[id].kind === 'decision');
  const back = p.stages.flat().find(id => ['Build', 'Fix'].includes(p.nodes[id].name));
  const rework = gate && back ? `<path class="rework" d="M${pos[gate].x} 322V448H${pos[back].x}V322"/><text class="sub" x="${(pos[gate].x + pos[back].x) / 2}" y="470">fail: rework, ${p.loops} loops at most</text>` : '';
  const nodes = Object.entries(pos).map(([id, at]) => {
    const n = p.nodes[id], sh = BIG[n.kind], here = runs.filter(r => r.at === at.i), s = worst(here);
    const hot = s && !['queued', 'paused', 'blocked'].includes(s), done = runs.length === 1 && at.i < runs[0].at;
    const off = n.model && !S.settings.connected[MODELS[n.model]];
    const bad = problems(p, id).length;
    const sub = bad ? 'input not met' : hot ? (s === 'spawned' ? 'waiting on runs' : SAY[s]) : n.kind === 'spawn' ? (pipeOf(n.target) ? 'runs ' + pipeOf(n.target).name : '') : n.kind === 'agent' ? n.model : n.kind === 'command' ? fmt(n.time[9]) : '';
    return `<g class="node ${S.node === id ? 'sel' : ''} ${hot ? 'hot' : ''}" data-a="pickNode" data-x="${id}" tabindex="0" role="button" aria-label="${esc(n.name)}" style="--c:${C[s] || C.done}" transform="translate(${at.x} ${at.y})">
      ${hot ? `<path class="glow" d="${sh.d}" transform="scale(1.28)" fill="var(--c)"/>` : ''}<path class="side3" d="${sh.d}" transform="translate(0 9)"/><path class="shape" d="${sh.d}"/>${sh.back ? `<path class="shape" d="${sh.back}"/>` : ''}<path class="mark" d="${sh.mark}"/>
      ${at.i ? `<circle class="port" cx="${-sh.w}" r="6"/>` : ''}${at.i < p.stages.length - 1 ? `<circle class="port" cx="${sh.w}" r="6"/>` : ''}
      <circle cx="${sh.w * .72}" cy="${-sh.w * .82}" r="9" fill="${hot ? C[s] : done ? C.done : C.waiting}" stroke="#1e2427" stroke-width="3"/>
      ${here.length > 1 ? `<g class="count" transform="translate(${-sh.w * .8} ${-sh.w * .8})"><rect x="-11" y="-11" width="22" height="21" rx="3"/><text y="4">${here.length}</text></g>` : ''}
      <text y="72">${esc(n.name)}</text><text class="sub" y="90" ${off || bad ? 'style="fill:var(--you)"' : ''}>${esc(sub)}${off && !bad ? ' (not connected)' : ''}</text></g>`;
  }).join('');
  return `<svg viewBox="0 30 ${width} 450" style="width:100%;min-width:${width * .75}px;height:100%;display:block">${edges}${rework}${nodes}${items}</svg>`;
}

/* ---------- Rules from plain English ---------- */
const CHECKS = [
  [/test|coverage/i, 'Command: pnpm test --coverage must exit 0'],
  [/secret|key|password|token/i, 'Scan: no secret patterns in the diff'],
  [/depend|package|library/i, 'Diff: package.json gains no dependencies'],
  [/question|frontier|open item|ambig/i, 'Result: the open_questions list is empty'],
  [/file|line|size|small/i, 'Diff: size limit on changed lines'],
];
function composer(where) {
  const d = S.draftRule;
  if (!d || d.where !== where) return `<form data-submit="draftRule" data-where="${where}"><input id="ruleText" aria-label="Write a rule in plain English" placeholder="Write a rule in plain English" style="width:100%"><div class="acts"><button class="act">Create rule</button></div></form>`;
  return `<div><b>${esc(d.text)}</b>
    <h3>Agent instruction</h3><div>${esc(d.instruction)}</div>
    <h3>Enforced check</h3>${d.check ? `<div class="good">${d.check}</div>` : `<div class="warn">This can't be checked automatically.</div>${sel('ruleFallback', d.fallback, ['Reviewer node decides, you confirm', 'Human approval'], 'How to enforce')}`}
    <h3>Strength</h3>${sel('ruleTier', d.tier, ['Locked', 'Overridable', 'Recommended'], 'Rule strength')} ${sel('ruleScope', d.scope, ['Agents and me', 'Agents only', 'Me only'], 'Who it covers')}
    <div class="acts">${btn('Approve rule', 'approveRule')}${btn('Discard', 'discardRule')}</div></div>`;
}
A.draftRuleFrom = text => {
  S.draftRule = { where:'rules', text, instruction:`Required: ${text.replace(/\.$/, '')}. Do not report this step complete until that is true.`, check:CHECKS.find(([re]) => re.test(text))?.[1], fallback:'Reviewer node decides, you confirm', tier:'Overridable', scope:'Agents and me' };
};
A.draftRule = () => {
  const form = document.querySelector('[data-submit="draftRule"]'), text = $('ruleText').value.trim(); if (!text) return;
  const hit = CHECKS.find(([re]) => re.test(text));
  S.draftRule = { where:form.dataset.where, text, instruction:`Required: ${text.replace(/\.$/, '')}. Do not report this step complete until that is true.`, check:hit?.[1], fallback:'Reviewer node decides, you confirm', tier:'Overridable', scope:'Agents and me' };
};
CH.ruleFallback = v => S.draftRule.fallback = v; CH.ruleTier = v => S.draftRule.tier = v; CH.ruleScope = v => S.draftRule.scope = v;
A.discardRule = () => { S.draftRule = null; };
A.approveRule = () => {
  const d = S.draftRule;
  RULES.push({ text:d.text, tier:d.tier, scope:d.scope, check:d.check || d.fallback, project:S.project });
  if (d.where !== 'rules') pipeOf(S.pipeView).nodes[d.where].rules.push(d.text);
  S.draftRule = null; note(`Rule added: ${d.text}`);
};

/* ---------- Drafting a pipeline from a description ---------- */
A.draftPipe = () => {
  const text = $('describe').value.trim(); if (!text) return $('describe').focus();
  let g;
  if (/each|per task|every|plan.*build/i.test(text)) g = linear([['grill', N('agent','Question',{ model:'Claude Opus 5.6', persona:'Planner', skills:['grilling', 'task planning'], in:'Text', out:'Spec, Task+', rules:['Open questions list is empty'] })], ['ok', N('human','Approve plan',{ in:'Spec, Task+', out:'Task+' })], ['build', N('agent','Build',{ in:'Task', out:'Diff', tools:['Editor','Shell'] })], ['test', N('command','Test',{ rules:['Exit code 0'], in:'Diff', out:'Test result' })], ['pr', N('command','Open PR',{ in:'Diff', out:'PR' })]]);
  else if (/bug|fix|error/i.test(text)) g = linear([['repro', N('agent','Reproduce',{ in:'Issue', out:'Failing test' })], ['fix', N('agent','Fix',{ in:'Failing test', out:'Diff', tools:['Editor','Shell'] })], ['test', N('command','Test',{ rules:['Exit code 0'], in:'Diff', out:'Test result' })], ['pr', N('command','Open PR',{ in:'Diff', out:'PR' })]]);
  else if (/plan|idea|spec|prd/i.test(text)) g = linear([['grill', N('agent','Question',{ model:'Claude Opus 5.6', in:'Text', out:'Answers', rules:['Open questions list is empty'] })], ['spec', N('agent','Write spec',{ in:'Answers', out:'Spec' })], ['ok', N('human','Approve',{ in:'Spec', out:'Spec' })], ['tasks', N('command','Create tasks',{ in:'Spec', out:'Task' })]]);
  else g = feature();
  const id = 'p' + S.pipes.length;
  S.pipes.push(pipe(id, S.project, text.slice(0, 28), g, { draft:true }));
  S.pipeView = id; S.runView = 'all'; S.node = g.stages[0][0];
};
A.keepPipe = () => { pipeOf(S.pipeView).draft = false; };
A.dropPipe = () => { S.pipes = S.pipes.filter(p => p.id !== S.pipeView); S.pipeView = null; };
A.newPipe = () => { S.pipeView = 'new'; };
A.newPipeIn = x => { S.project = x; S.pipeView = 'new'; go('pipelines'); };

/* ---------- Editing ---------- */
const cur = () => pipeOf(S.pipeView);
const curNode = () => cur().nodes[S.node];
A.pickNode = x => { S.node = x; S.draftRule = null; };
CH.pipeView = v => { S.pipeView = v; S.runView = 'all'; S.node = cur().stages[0][0]; };
CH.runView = v => { S.runView = v === 'all' ? 'all' : +v; };
CH.model = v => { curNode().model = v; note(`${curNode().name}: model set to ${v}`); };
CH.persona = v => { curNode().persona = v; textIn('Personas', v, cur().project); };
CH.promptRef = v => { curNode().prompt = v; textIn('Prompts', v, cur().project); };
CH.prompt = v => curNode().prompt = v;
CH.nodeName = v => curNode().name = v || curNode().name;
CH.portType = (v, el) => { if (v.trim()) curNode()[el.dataset.side][+el.dataset.i].type = v.trim(); };
CH.portMany = (v, el) => curNode()[el.dataset.side][+el.dataset.i].many = v === 'many';
A.addPort = side => curNode()[side].push({ type:'Text', many:false });
A.dropPort = x => { const [side, i] = x.split(':'); if (curNode()[side].length > 1) curNode()[side].splice(+i, 1); };
CH.entry = v => cur().entry = v; CH.loops = v => cur().loops = +v;
CH.handoffTo = v => cur().handoff = v; CH.handoffStop = v => cur().handoffStop = v === 'stop';
CH.addSkill = v => { if (v && !curNode().skills.includes(v)) { curNode().skills.push(v); textIn('Skills', v, cur().project); } };
CH.addTool = v => { if (v && !curNode().tools.includes(v)) curNode().tools.push(v); };
A.dropSkill = x => curNode().skills = curNode().skills.filter(s => s !== x);
A.dropTool = x => curNode().tools = curNode().tools.filter(s => s !== x);
CH.addNode = v => {
  if (!v) return;
  const p = cur(), id = 'n' + Object.keys(p.nodes).length, after = p.stages.findIndex(ids => ids.includes(S.node));
  const [kind, where] = v.split(':'), before = after < 0 ? p.stages.length - 1 : after;
  p.nodes[id] = N(kind, 'New ' + kind, { in:p.nodes[S.node]?.out || 'Text' });  // starts by accepting what the step before produces
  if (where === 'beside') p.stages[before].push(id);
  else { p.stages.splice(before + 1, 0, [id]); runsOf(p).forEach(r => { if (r.at > before) r.at++; }); }
  S.node = id;
};
A.removeNode = () => {
  const p = cur(); if (p.stages.flat().length < 2) return;
  const i = p.stages.findIndex(ids => ids.includes(S.node));
  p.stages[i] = p.stages[i].filter(id => id !== S.node);
  if (!p.stages[i].length) { p.stages.splice(i, 1); runsOf(p).forEach(r => { r.at = Math.max(0, Math.min(p.stages.length - 1, r.at > i ? r.at - 1 : r.at)); }); }
  delete p.nodes[S.node]; S.node = p.stages[0][0];
};
A.takeover = x => {
  const r = runBy(S.runView), human = x === 'me';
  r.manual[S.node] = human; note(`${r.task}: ${curNode().name} ${human ? 'taken over by you' : 'handed to AI'} for this run`);
  const at = cur().stages.findIndex(ids => ids.includes(S.node));
  if (at === r.at) { clearAsks(r); if (human) { r.state = 'you'; ask(r, 'Your step: ' + curNode().name, 'You took this step over.'); } else { r.state = 'queued'; schedule(); } }
};
A.startRunHere = () => { if (broken(cur()).length) return; const r = startRun(cur().id, $('runTask').value.trim() || 'Untitled task'); S.runView = r.id; };

SCREENS.pipelines = () => {
  const mine = S.pipes.filter(p => p.project === S.project);
  if (S.pipeView !== 'new' && !mine.some(p => p.id === S.pipeView)) S.pipeView = mine[0]?.id || 'new';
  const describe = `<form data-submit="draftPipe"><input id="describe" aria-label="Describe what this pipeline should do" placeholder="Describe what this pipeline should do"><button class="go">Draft pipeline</button></form>`;
  if (S.pipeView === 'new') return ['one', describe, `<div class="floor pad"><p class="mute">Try "fix bugs from GitHub issues", "turn an idea into a spec" or "plan a feature, then build each task".</p></div>`];
  const p = cur();
  if (!p.nodes[S.node]) S.node = p.stages[0][0];
  const all = runsOf(p); if (S.runView !== 'all' && !all.some(r => r.id === S.runView)) S.runView = 'all';
  const one = S.runView !== 'all' && runBy(S.runView), runs = one ? [one] : all, n = curNode();
  const title = `${sel('pipeView', p.id, mine.map(x => [x.id, x.name]), 'Pipeline')}
    ${sel('runView', String(S.runView), [['all', `All runs (${all.length})`], ...all.map(r => [String(r.id), `${r.task} (${SAY[r.state]})`])], 'Run to show')}
    <span class="spacer"></span>${p.draft ? '<span class="warn">Draft</span>' + btn('Keep', 'keepPipe') + btn('Discard', 'dropPipe') : ''}
    ${sel('addNode', '', [['', 'Add node'], ['agent:after', 'Agent after'], ['command:after', 'Command after'], ['decision:after', 'Decision after'], ['human:after', 'Human after'], ['spawn:after', 'Run a pipeline per item'], ['agent:beside', 'Agent in parallel'], ['command:beside', 'Command in parallel']], 'Add node')}
    ${btn('New pipeline', 'newPipe')}<input id="runTask" aria-label="Task for a new run" placeholder="Task" style="width:140px"><button class="go" data-a="startRunHere" data-x="" ${broken(p).length ? 'disabled' : ''}>Run</button>${broken(p).length ? `<span class="warn">Can't run. ${esc(p.nodes[broken(p)[0]].name)}: ${esc(problems(p, broken(p)[0])[0])}</span>` : ''}`;
  const chips = (list, drop) => list.map(s => `<div>${esc(s)} <button data-a="${drop}" data-x="${esc(s)}" aria-label="Remove ${esc(s)}" class="mute">&times;</button></div>`).join('');
  const i = p.stages.findIndex(ids => ids.includes(S.node)), human = one && (one.manual[S.node] ?? n.kind === 'human');
  const last = i === p.stages.length - 1;
  const others = S.pipes.filter(x => x.id !== p.id);
  const handoffs = `<select data-c="handoffTo" aria-label="Next pipeline"><option value="">Nothing</option>${others.map(x => { const gap = handoffGaps(p, x)[0]; return `<option value="${x.id}" ${x.id === p.handoff ? 'selected' : ''} ${gap && x.id !== p.handoff ? 'disabled' : ''}>${esc(x.name)} (${x.project})${gap ? ': ' + esc(gap) : ''}</option>`; }).join('')}</select>`;
  const portList = (side, title) => `<h3>${title}</h3>${n[side].map((x, k) => `<div class="port-row"><input data-c="portType" data-side="${side}" data-i="${k}" list="types" value="${esc(x.type)}" aria-label="${title} type">
    <select data-c="portMany" data-side="${side}" data-i="${k}" aria-label="${title} quantity"><option value="one">one</option><option value="many" ${x.many ? 'selected' : ''}>many</option></select>
    <button data-a="dropPort" data-x="${side}:${k}" aria-label="Remove ${esc(x.type)}" class="mute" ${n[side].length > 1 ? '' : 'disabled'}>&times;</button></div>`).join('')}${btn(side === 'in' ? 'Add input' : 'Add output', 'addPort', side, 'act mute')}`;
  const off = n.model && !S.settings.connected[MODELS[n.model]];
  const inspect = `<div class="pad side"><div class="cols">
    <div><h3>${n.kind === 'spawn' ? 'per-item' : n.kind} node</h3><input data-c="nodeName" value="${esc(n.name)}" aria-label="Node name">
      ${n.kind === 'agent' ? `<h3>Model</h3>${sel('model', n.model, Object.keys(MODELS), 'Model for this node')}${off ? `<div class="warn">${MODELS[n.model]} is not connected. <a href="#settings" style="color:inherit">Connect</a></div>` : ''}
      ${[['Persona', 'persona', 'Personas', n.persona], ['Prompt', 'promptRef', 'Prompts', n.prompt]].map(([title, change, kind, value]) => `<h3>${title}</h3><div class="port-row">${sel(change, value, [['', 'None'], ...LIB[kind].map(x => x.n)], title)}${value ? btn('Edit', 'editDoc', `${kind}:${value}`, 'act mute') : ''}</div>`).join('')}` : ''}
      ${n.kind === 'command' ? `<h3>Command</h3><textarea data-c="prompt" rows="3" aria-label="Command">${esc(n.prompt)}</textarea>` : ''}
      ${n.kind === 'spawn' ? `<h3>Runs this pipeline once per item</h3>${sel('target', n.target, [['', 'Choose'], ...S.pipes.filter(x => !reaches(x.id, p.id)).map(x => [x.id, `${x.name} (${x.project})`])], 'Pipeline to run')}
      <h3>Then</h3>${sel('wait', n.wait ? 'wait' : 'go', [['wait', 'Wait for all of them'], ['go', 'Carry on without waiting']], 'Wait for runs')}
      <div class="mute">${recordsOrder(p) ? 'The planner records dependencies, so a task waits for those it needs.' : 'The planner records no dependencies, so every task is independent.'} Up to ${S.settings.parallel} run at once.</div>` : ''}
      ${i === 0 ? `<h3>Pipeline starts from</h3>${sel('entry', p.entry, ['You', 'GitHub issue', 'Another pipeline', 'Event: issue opened', 'Event: PR opened', 'Schedule: Fridays'], 'Entry point')}` : ''}
      ${one ? `<div class="acts">${btn(human ? 'Hand to AI for this run' : 'Take over for this run', 'takeover', human ? 'ai' : 'me')}</div>` : ''}
      <div class="acts">${btn('Remove node', 'removeNode', '', 'mute')}</div></div>
    <div><h3>Rules</h3>${n.rules.map(r => `<div>${esc(r)}</div>`).join('') || '<div class="mute">None</div>'}<div style="margin-top:10px">${composer(S.node)}</div></div>
    <div>${n.kind === 'agent' ? `<h3>Skills, copied to this project</h3>${n.skills.map(x => `<div>${btn(esc(x), 'editDoc', `Skills:${x}`, 'act')} <button data-a="dropSkill" data-x="${esc(x)}" aria-label="Remove ${esc(x)}" class="mute">&times;</button></div>`).join('')}${sel('addSkill', '', [['', 'Add skill'], ...LIB.Skills.map(x => x.n)], 'Add skill')}` : ''}
      ${n.kind === 'agent' || n.kind === 'command' ? `<h3>Tools</h3>${chips(n.tools, 'dropTool')}${sel('addTool', '', [['', 'Add tool'], ...TOOLS], 'Add tool')}` : ''}
      </div>
    <div>${n.kind === 'spawn' ? `<h3>Accepts</h3>${n.in.map(x => `<div>${esc(label(x))}</div>`).join('')}<h3>Produces</h3>${n.out.map(x => `<div>${esc(label(x))}</div>`).join('')}` : portList('in', 'Accepts')}${problems(p, S.node).map(t => `<div class="warn">${esc(t)}</div>`).join('')}${n.kind === 'spawn' ? '' : portList('out', 'Produces')}<datalist id="types">${TYPES.map(t => `<option value="${t}">`).join('')}</datalist></div>
    <div><h3>Typical time${n.tokens ? ', ' + n.tokens + ' tokens' : ''}</h3><div class="big">${fmt(n.time[9])}</div><div class="mute">${10 - n.fails.length} of 10 passed</div>
      ${n.kind === 'decision' ? `<h3>Loop limit</h3>${sel('loops', String(p.loops), ['1', '2', '3', '5', '8'], 'Loop limit')}` : ''}
      ${last ? `<h3>Then send output to</h3>${handoffs}${p.handoff ? sel('handoffStop', p.handoffStop ? 'stop' : 'auto', [['auto', 'Automatically'], ['stop', 'After my approval']], 'Handoff') : ''}` : ''}</div>
  </div></div>`;
  return ['flow', title, `<div class="floor stack">${assistant(p)}${chart(p, runs)}</div>${inspect}`];
};
