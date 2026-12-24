// PROTOTYPE: rules, shared library, metrics, learning, project setup, settings.
const RULES = [
  { text:'No secrets in commits', tier:'Locked', scope:'Agents and me', check:'Scan: no secret patterns in the diff', project:'storefront-web' },
  { text:'Tests pass before merge', tier:'Locked', scope:'Agents and me', check:'Command: pnpm test must exit 0', project:'storefront-web' },
  { text:'Coverage stays above 80%', tier:'Overridable', scope:'Agents and me', check:'Command: pnpm test --coverage', project:'storefront-web' },
  { text:'No new dependencies', tier:'Overridable', scope:'Agents only', check:'Diff: package.json gains no dependencies', project:'storefront-web' },
  { text:'Reuse components before making new ones', tier:'Recommended', scope:'Agents only', check:'Reviewer node comments', project:'storefront-web' },
];
CH.tier = (v, el) => RULES[+el.dataset.i].tier = v;
CH.scope = (v, el) => RULES[+el.dataset.i].scope = v;
A.override = x => { RULES[+x].asking = true; };
A.confirmOverride = x => {
  const reason = $('why' + x).value.trim(); if (!reason) return $('why' + x).focus();
  RULES[+x].asking = false; (S.overrides ||= []).unshift(`${RULES[+x].text}: "${reason}"`);
};

SCREENS.rules = () => {
  const rows = RULES.map((r, i) => [r, i]).filter(([r]) => r.project === S.project).map(([r, i]) => `<div class="line"><div><b>${esc(r.text)}</b><div class="mute">${esc(r.check)}</div></div>
    <select data-c="tier" data-i="${i}" aria-label="Strength">${['Locked', 'Overridable', 'Recommended'].map(t => `<option ${t === r.tier ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <select data-c="scope" data-i="${i}" aria-label="Covers">${['Agents and me', 'Agents only', 'Me only'].map(t => `<option ${t === r.scope ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <div>${r.tier === 'Locked' ? '<span class="mute">Cannot be overridden</span>' : r.tier === 'Overridable' ? (r.asking ? `<input id="why${i}" aria-label="Reason" placeholder="Reason"> ${btn('Confirm', 'confirmOverride', i)}` : btn('Override once', 'override', i)) : '<span class="mute">Advice</span>'}</div></div>`).join('') || '<div class="pad mute">No rules yet</div>';
  return ['split', `<span class="mute">${S.project}, committed with the repository</span>`,
    `<div class="pad side">${composer('rules')}<h3>Override history</h3>${(S.overrides || []).map(o => `<div class="warn">${esc(o)}</div>`).join('') || '<div class="mute">None</div>'}</div><div>${rows}</div>`];
};

/* ---------- Metrics and improvement ---------- */
S.metricPipe = 'delivery'; S.evalModel = 'Claude Sonnet 5.6';
const PROPOSALS = [
  { pipe:'delivery', node:'build', title:'Build keeps missing the signed-out user', evidence:'Failed in 3 of the last 10 runs for the same reason.', add:'Handle the signed-out user before the happy path.' },
  { pipe:'delivery', node:'security', title:'Security could use a smaller model', evidence:'Same findings in 9 of 10 trial runs at a third of the cost.', model:'Llama 3 (local)' },
];
CH.metricPipe = v => { S.metricPipe = v; S.eval = null; };
CH.evalModel = v => S.evalModel = v;
A.evaluate = () => {
  S.eval = [];
  const step = () => { if (!S.eval) return; S.eval.push(![3, 8].includes(S.eval.length)); if (place() === 'metrics') render(); if (S.eval.length < 10) setTimeout(step, 250); };
  setTimeout(step, 250);
};
A.accept = x => {
  const pr_ = PROPOSALS[+x], n = pipeOf(pr_.pipe).nodes[pr_.node];
  if (pr_.model) n.model = pr_.model; else copyOf(find('Prompts', n.prompt), pipeOf(pr_.pipe).project).text += '\n' + pr_.add;
  pr_.state = 'Applied to ' + n.name; note(pr_.title + ': applied');
};
A.reject = x => PROPOSALS[+x].state = 'Dismissed';

SCREENS.metrics = () => {
  const list = S.pipes.filter(p => p.project === S.project);
  if (!list.some(p => p.id === S.metricPipe)) S.metricPipe = list[0]?.id;
  const p = pipeOf(S.metricPipe);
  if (!p) return ['one', '', '<div class="pad mute">No pipelines yet.</div>'];
  const nodes = p.stages.flat().map(id => p.nodes[id]).filter(n => n.kind !== 'human'), max = Math.max(...nodes.map(n => n.time[9]));
  const big = (v, t) => `<div><div class="big">${v}</div><div class="mute">${t}</div></div>`;
  const proposals = PROPOSALS.map((x, i) => [x, i]).filter(([x]) => x.pipe === p.id).map(([x, i]) => `<div class="row"><b>${x.title}</b><div class="mute">${x.evidence}</div><div class="mono good">+ ${x.model ? 'model: ' + x.model : x.add}</div>${x.state ? `<div>${x.state}</div>` : `<div class="acts">${btn('Approve', 'accept', i)}${btn('Dismiss', 'reject', i)}</div>`}</div>`).join('') || '<div class="row mute">No proposals</div>';
  const passed = S.eval?.filter(Boolean).length;
  return ['split', `${sel('metricPipe', p.id, list.map(x => [x.id, x.name]), 'Pipeline')}<span class="mute">last 30 days</span>`,
    `<div class="side"><div class="pad"><h3>Proposed improvements</h3></div>${proposals}<div class="pad"><h3>Milestones</h3><div class="good">10 runs without an override</div><div class="good">Token use down 18% this month</div><div class="mute">Explain 5 changes in your own words: 3 of 5</div></div></div>
     <div class="pad"><h3>Effective</h3><div class="cols">${big('78%', 'passed without rework')}${big('96%', 'held up after merge')}${big('3', 'overrides')}</div>
     <h3>Efficient</h3><div class="cols">${big(fmt(nodes.reduce((a, n) => a + n.time[9], 0)), 'typical time per output')}${big('23k', 'tokens per output')}${big('$0.41', 'estimated cost per output')}</div>
     <h3>Where the time goes</h3>${nodes.map(n => `<div class="line" style="grid-template-columns:140px 1fr 90px;border:0;padding:4px 0"><span>${esc(n.name)}</span><div class="meter"><i class="${n.time[9] === max ? 'hi' : ''}" style="width:${n.time[9] / max * 100}%"></i></div><span class="mute">${fmt(n.time[9])}</span></div>`).join('')}
     <h3>Same task, ten times</h3><div class="acts">${sel('evalModel', S.evalModel, Object.keys(MODELS), 'Model to trial')}${btn('Run 10 times', 'evaluate')}</div>
     <div class="squares">${Array.from({ length:10 }, (_, i) => `<i class="${S.eval?.[i] === true ? 'ok' : S.eval?.[i] === false ? 'no' : ''}"></i>`).join('')}</div>
     <div class="mute">${S.eval?.length === 10 ? `${passed} of 10 passed with ${S.evalModel}` : ''}</div></div>`];
};

/* ---------- Add a project ---------- */
const STARTS = { learner:'I\'m learning to code', developer:'I code, but AI agents are new to me', builder:'I already build with agents' };
const STEP_NAMES = { start:'Starting point', model:'Connect a model', project:'Add a project', import:'Import your setup', rules:'Set rules', pipeline:'Describe your pipeline', practice:'Practice project' };
S.setup = { step:'start', done:[], start:null, source:null };
const path = () => S.setup.start === 'learner' ? ['start', 'model', 'practice'] : ['start', 'model', 'project', ...(S.setup.start === 'builder' ? ['import'] : []), 'rules', 'pipeline'];
function nextStep() {
  const w = S.setup; if (!w.done.includes(w.step)) w.done.push(w.step);
  if (Object.values(S.settings.connected).some(Boolean) && !w.done.includes('model')) w.done.push('model');
  w.step = path().find(s => !w.done.includes(s)) || 'ready';
}
A.startAs = x => { S.setup.start = x; if (x === 'learner') S.settings.explain = 'Full'; };
A.next = () => nextStep();
A.step = x => { S.setup.step = x; };
A.source = x => S.setup.source = x;
A.addProject = () => {
  const raw = $('where').value.trim(); if (!raw) return $('where').focus();
  const name = raw.replace(/[\\/]+$/, '').split(/[\\/]/).pop().replace(/\.git$/, '');
  if (!S.projects.includes(name)) S.projects.push(name);
  S.project = name; S.setup.source = null; nextStep();
};
A.practice = x => { const name = x.toLowerCase().replace(/ /g, '-'); if (!S.projects.includes(name)) S.projects.push(name); S.project = name; S.pipes.push(pipe('p' + S.pipes.length, name, 'Practice pipeline', feature())); nextStep(); };
A.draftRules = () => { ['No secrets in commits', 'Tests pass before merge'].forEach(t => RULES.push({ text:t, tier:'Locked', scope:'Agents and me', check:CHECKS.find(([re]) => re.test(t))[1], project:S.project })); nextStep(); };
A.setupPipe = () => { if (!$('describe').value.trim()) return $('describe').focus(); A.draftPipe(); S.setup = { step:'start', done:[], start:null, source:null }; go('pipelines'); };

SCREENS.setup = () => {
  const w = S.setup;
  const line = `<nav class="steps" aria-label="Setup progress">${path().map(s => `<button data-a="step" data-x="${s}" ${w.done.includes(s) ? 'data-done' : ''} ${w.step === s ? 'aria-current="step"' : ''} ${w.done.includes(s) || w.step === s ? '' : 'disabled'}>${STEP_NAMES[s]}</button>`).join('')}</nav>`;
  const bodies = {
    start: () => `<h2>Where are you starting?</h2><div class="choices">${Object.entries(STARTS).map(([k, t]) => btn(t, 'startAs', k, w.start === k ? 'act' : '')).join('')}</div>${w.start ? `<div class="acts">${btn('Continue', 'next', '', 'go')}</div>` : ''}`,
    model: () => `<h2>Connect a model</h2>${providers()}<div class="acts">${btn('Continue', 'next', '', 'go')}${btn('Continue without AI', 'next')}</div>`,
    project: () => `<h2>Add a project</h2><div class="choices">${[['clone', 'Clone repository'], ['open', 'Open folder'], ['blank', 'New project']].map(([k, t]) => btn(t, 'source', k, w.source === k ? 'act' : '')).join('')}</div>
      ${w.source ? `<h3>${{ clone:'Repository URL', open:'Folder', blank:'Project name' }[w.source]}</h3><form data-submit="addProject"><input id="where" aria-label="Project location" style="width:min(560px,100%)"><div class="acts"><button class="go">${{ clone:'Clone', open:'Open', blank:'Create' }[w.source]}</button></div></form>` : ''}`,
    import: () => `<h2>Import your setup</h2><div class="choices">${['.claude: 9 skills, 4 agents', '.cursor: 6 rules, 2 servers', '.agents: 3 workflows'].map(t => `<label><input type="checkbox" checked> ${t}</label>`).join('')}</div><div class="warn" style="margin-top:12px">"Always write tests" and "No tests for UI" contradict each other. Settle it in the next step.</div><div class="acts">${btn('Import', 'next', '', 'go')}${btn('Nothing to import', 'next')}</div>`,
    rules: () => `<h2>Set rules</h2><div class="choices">${btn('Draft rules from the codebase', 'draftRules')}${btn('Write them later', 'next')}</div>`,
    pipeline: () => `<h2>Describe your pipeline</h2><form data-submit="setupPipe"><input id="describe" aria-label="Describe what the pipeline should do" placeholder="Take a GitHub issue to a reviewed pull request" style="width:min(640px,100%)"><div class="acts"><button class="go">Draft pipeline</button></div></form>`,
    practice: () => `<h2>Pick a practice project</h2><div class="choices">${['To-do list', 'Weather page', 'Quiz game'].map(t => btn(t, 'practice', t)).join('')}</div>`,
    ready: () => `<h2>Ready</h2><div class="acts"><a href="#learn" class="go" style="text-decoration:none">Start learning</a><a href="#hub" class="act" style="color:inherit;text-decoration:none">Go to the hub</a></div>`,
  };
  return ['one', '<h1>Add a project</h1>', `<div><div class="setup">${line}${bodies[w.step]()}</div></div>`];
};

/* ---------- Settings ---------- */
function providers() {
  return Object.entries(S.settings.connected).map(([n, on]) => `<div class="line" style="grid-template-columns:1fr auto;max-width:420px">${dot(on ? 'running' : 'waiting', `${n}${on ? ', connected' : ''}`)}${btn(on ? 'Disconnect' : 'Connect', 'connect', n)}</div>`).join('');
}
A.connect = x => S.settings.connected[x] = !S.settings.connected[x];
CH.parallel = v => { S.settings.parallel = +v; schedule(); };
CH.explain = v => S.settings.explain = v; CH.motion = v => S.settings.motion = v; CH.notify = v => S.settings.notify = v;
SCREENS.settings = () => {
  const s = S.settings, row = (name, control) => `<div class="line" style="grid-template-columns:1fr 1fr;max-width:620px"><span>${name}</span>${control}</div>`;
  return ['split', '<h1>Settings</h1>', `<div class="pad side"><h3>Models and accounts</h3>${providers()}<div class="mute" style="margin-top:8px">The board, editor, review and checks work with none connected.</div></div>
    <div class="pad">${row('Runs at once, per project', sel('parallel', String(s.parallel), ['1', '2', '3', '5', '8'], 'Runs at once'))}
    ${row('How much to explain', sel('explain', s.explain, ['Full', 'Short', 'Off'], 'How much to explain'))}
    ${row('Motion', sel('motion', s.motion, ['On', 'Off'], 'Motion'))}
    ${row('Notify me about', sel('notify', s.notify, ['Needs you', 'Failures only', 'Nothing'], 'Notifications'))}
    ${row('Pipelines run', '<span class="mute">Only while Shopfloor is open</span>')}</div>`];
};
