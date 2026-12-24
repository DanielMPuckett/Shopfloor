// PROTOTYPE: shared library, the editor for skills, prompts and personas, and its writing assistant.
const doc = (n, text) => ({ n, v:1, text, local:{} });
const LIB = {
  Skills:[
    doc('grilling', '## When to use\nBefore writing a spec.\n\n## Steps\n1. Ask every question that can be answered now.\n2. Wait for the answers, then ask what they unlock.\n\n## Done when\nThe open questions list is empty.'),
    doc('task planning', '## When to use\nWhen a plan is broken into tasks.\n\n## Steps\n1. Make each task small enough for one review.\n2. Record what each task depends on.\n\n## Done when\nEvery task can be built and checked on its own.'),
    doc('tdd', '## When to use\nAny change in behaviour.\n\n## Steps\n1. Write a failing test.\n2. Write the least code that passes it.\n\n## Done when\nThe new test passes and no other test broke.'),
    doc('clean code', 'Write good code. Name things properly.'),
    doc('ui critique', 'Check the screen looks nice.'),
    doc('accessibility', '## When to use\nAny screen change.\n\n## Done when\nEvery control works from the keyboard and has a name.'),
    doc('api design', '## When to use\nNew or changed endpoints.\n\n## Done when\nErrors, inputs and outputs are written down.'),
  ],
  Prompts:[
    doc('Write a spec', 'Question the request until nothing is open, then write a short spec.'),
    doc('Test first', 'Write a failing test, then the code.'),
    doc('Security review', 'List security problems in the diff.'),
    doc('Release notes', 'Summarise the merged pull requests for people who use the product.'),
  ],
  Personas:[
    doc('Planner', 'You ask before assuming. Nothing is decided until the person confirms it.'),
    doc('Careful developer', 'You make small diffs and never add a dependency without asking.'),
    doc('Reviewer', 'You report problems and never edit the code.'),
  ],
  Tools:[{ n:'GitHub', v:3, latest:3, used:'3 projects' }, { n:'Browser', v:2, latest:3, used:'storefront-web' }, { n:'Database', v:1, latest:1, used:'billing-api', note:'Not used in 20 runs' }, { n:'Scanner', v:4, latest:4, used:'2 projects' }],
};
const REFS = { Skills:n => n.skills, Prompts:n => n.kind === 'agent' ? [n.prompt] : [], Personas:n => [n.persona] };
const find = (kind, name) => LIB[kind].find(x => x.n === name);
// A project works from its own copy, so editing the library never changes a project by surprise.
const copyOf = (item, project) => item.local[project] ||= { text:item.text, base:item.text, from:item.v };
const textIn = (kind, name, project) => { const item = find(kind, name); return item ? copyOf(item, project).text : ''; };
const usedBy = (kind, name) => [...new Set(S.pipes.filter(p => Object.values(p.nodes).some(n => REFS[kind](n).includes(name))).map(p => p.project))];
S.pipes.forEach(p => Object.values(p.nodes).forEach(n => Object.keys(REFS).forEach(kind => REFS[kind](n).forEach(name => textIn(kind, name, p.project)))));

// Everything one agent node is told, in one string.
const briefing = (n, project) => [textIn('Personas', n.persona, project), textIn('Prompts', n.prompt, project), ...n.skills.map(s => textIn('Skills', s, project)), ...n.rules].join('\n');

/* ---------- Editor ---------- */
S.libTab = 'Skills';
S.doc = { name:'task planning', scope:'', buffer:null, tips:null, draft:null };
const open = (name, scope = '') => { S.doc = { name, scope, buffer:null, tips:null, draft:null }; };
const item = () => find(S.libTab, S.doc.name);
const stored = () => S.doc.scope ? copyOf(item(), S.doc.scope).text : item().text;
const current = () => S.doc.buffer ?? stored();

A.libTab = x => { S.libTab = x; if (x !== 'Tools') open(LIB[x][0].n); };
A.pickDoc = x => open(x);
A.editDoc = x => { const [kind, name] = x.split(':'); S.libTab = kind; open(name, cur().project); go('library'); };
CH.docScope = v => open(S.doc.name, v);
CH.docText = v => { S.doc.buffer = v; };
A.newDoc = () => {
  const name = $('newDoc').value.trim(); if (!name) return $('newDoc').focus();
  if (!find(S.libTab, name)) LIB[S.libTab].push(doc(name, ''));
  open(name);
};
A.saveDoc = () => {
  const text = $('doc').value, it = item();
  if (S.doc.scope) copyOf(it, S.doc.scope).text = text;
  else if (text !== it.text) { it.text = text; it.v++; }
  S.doc.buffer = null; note(`Saved ${it.n}`);
};
A.publishDoc = () => {
  const it = item(), c = copyOf(it, S.doc.scope);
  it.text = c.text; it.v++; Object.assign(c, { base:c.text, from:it.v }); note(`${it.n} published as version ${it.v}`);
};
A.updateDoc = () => { const it = item(); Object.assign(copyOf(it, S.doc.scope), { text:it.text, base:it.text, from:it.v }); S.doc.buffer = null; };
A.updateTool = x => { const t = LIB.Tools[+x]; t.v = t.latest; };

/* ---------- Writing assistant (scripted stand-in for a model) ---------- */
const hasModel = () => ['Claude', 'Ollama', 'Codex', 'Cursor'].some(k => S.settings.connected[k]);
function review(kind, name, text) {
  const tips = [];
  const add = (why, extra) => tips.push({ why, add:extra });
  if (kind === 'Skills' && !/when to use/i.test(text)) add('Say when this skill applies, or agents use it at the wrong time.', '## When to use\nDescribe the situation that calls for it.');
  if (kind !== 'Personas' && !/done when|until|stop when/i.test(text)) add('Nothing says when the work is finished.', '## Done when\nName something that can be checked.');
  const vague = text.match(/\b(good|properly|nice|appropriate|clean)\b/gi);
  if (vague) tips.push({ why:`"${[...new Set(vague)].join('", "')}" can't be checked. Say what you would look for.` });
  if (/plan|task/i.test(name) && !/depend/i.test(text)) add('Tasks will all start at once unless the planner records what each depends on.', 'Record what each task depends on.');
  const must = text.split('\n').find(l => /\b(never|always|must)\b/i.test(l));
  if (must) tips.push({ why:`Agents can skip an instruction. "${must.trim()}" can be enforced as a rule.`, rule:must.trim() });
  return tips;
}
const DRAFTS = {
  Skills:want => `## When to use\nWhen you need to ${want}.\n\n## Steps\n1. Read the task and the project rules.\n2. ${want[0].toUpperCase() + want.slice(1)}.\n3. Show what changed and why.\n\n## Done when\nThe result has been checked against the task.`,
  Prompts:want => `${want[0].toUpperCase() + want.slice(1)}.\nAsk if anything is unclear.\nDone when the result has been checked against the task.`,
  Personas:want => `You are ${want}.\nYou ask before assuming and say when you are unsure.`,
};
A.reviewDoc = () => { S.doc.buffer = $('doc').value; S.doc.tips = review(S.libTab, S.doc.name, S.doc.buffer); };
A.askWriter = () => { const want = $('want').value.trim().replace(/\.$/, ''); if (!want) return $('want').focus(); S.doc.buffer = $('doc').value; S.doc.draft = DRAFTS[S.libTab](want); };
A.useDraft = () => { S.doc.buffer = S.doc.draft; S.doc.draft = null; S.doc.tips = null; };
A.dropDraft = () => { S.doc.draft = null; };
A.applyTip = x => { const t = S.doc.tips.splice(+x, 1)[0]; S.doc.buffer = `${current().trimEnd()}\n\n${t.add}`.trim(); };
A.skipTip = x => S.doc.tips.splice(+x, 1);
A.tipRule = x => { A.draftRuleFrom(S.doc.tips.splice(+x, 1)[0].rule); go('rules'); };

/* ---------- Screen ---------- */
SCREENS.library = () => {
  const kinds = ['Skills', 'Prompts', 'Personas', 'Tools'].map(t => tab(t, 'libTab', t, S.libTab === t)).join('');
  if (S.libTab === 'Tools') return ['one', `<h1>Library</h1>${kinds}<span class="spacer"></span><span class="mute">Shared at a fixed version</span>`,
    `<div>${LIB.Tools.map((t, i) => `<div class="line"><div><b>${t.n}</b><div class="warn">${t.note || ''}</div></div><span>version ${t.v}</span><span class="mute">${t.used}</span><div>${t.v < t.latest ? btn(`Update to ${t.latest}`, 'updateTool', i) : '<span class="mute">Up to date</span>'}</div></div>`).join('')}</div>`];
  if (!item()) open(LIB[S.libTab][0].n);
  const it = item(), d = S.doc, projects = [...new Set([...usedBy(S.libTab, it.n), ...(d.scope ? [d.scope] : [])])];
  const copy = d.scope && copyOf(it, d.scope), changed = copy && copy.text !== copy.base, behind = copy && copy.from < it.v;
  const list = `<div class="side">${LIB[S.libTab].map(x => `<button class="row" data-a="pickDoc" data-x="${esc(x.n)}" ${x.n === it.n ? 'aria-current="true"' : ''}>${esc(x.n)}<div class="mute">version ${x.v}</div></button>`).join('')}
    <div class="pad"><input id="newDoc" aria-label="Name for a new one" placeholder="Name" style="width:100%"><div class="acts">${btn('New', 'newDoc')}</div></div></div>`;
  const editor = `<div class="editor"><div class="pad acts" style="margin:0">${sel('docScope', d.scope, [['', `Library, version ${it.v}`], ...projects.map(p => [p, `Copy in ${p}`])], 'Which copy')}
      ${changed ? '<span class="warn">Changed in this project</span>' : ''}${behind ? `<span class="warn">Library has version ${it.v}</span>` : ''}<span class="spacer"></span>
      ${changed ? btn('Publish to library', 'publishDoc') : ''}${behind ? btn(`Take version ${it.v}`, 'updateDoc') : ''}${btn('Save', 'saveDoc', '', 'go')}</div>
    <textarea id="doc" data-c="docText" class="mono" spellcheck="false" aria-label="${esc(it.n)}">${esc(current())}</textarea></div>`;
  const tips = d.tips && (d.tips.map((t, i) => `<div class="row"><div>${esc(t.why)}</div>${t.add ? `<div class="mono good">${esc(t.add)}</div>` : ''}<div class="acts">${t.add ? btn('Add it', 'applyTip', i) : ''}${t.rule ? btn('Make it a rule', 'tipRule', i) : ''}${btn('Dismiss', 'skipTip', i, 'act mute')}</div></div>`).join('') || '<div class="row good">Nothing else to suggest.</div>');
  const help = !hasModel() ? `<div class="pad"><p class="mute">The assistant needs a connected model. You can still write and save here.</p><a href="#settings" class="act plain">Connect a model</a></div>`
    : `<div><form class="pad" data-submit="askWriter"><h3>Writing assistant</h3><input id="want" aria-label="What should it do" placeholder="What should it do?" style="width:100%"><div class="acts"><button class="act">Draft it</button>${btn('Review mine', 'reviewDoc')}</div></form>
      ${d.draft ? `<div class="row"><div class="mono">${esc(d.draft)}</div><div class="acts">${btn('Replace with this', 'useDraft')}${btn('Discard', 'dropDraft', '', 'act mute')}</div></div>` : ''}${tips || ''}</div>`;
  return ['wide', `<h1>Library</h1>${kinds}<span class="spacer"></span><span class="mute">${usedBy(S.libTab, it.n).length ? 'Used in ' + usedBy(S.libTab, it.n).join(', ') : 'Not used yet'}</span>`, list + editor + help];
};
