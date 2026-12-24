// PROTOTYPE: board, PR review, code cockpit.
S.questName = 'Quest'; S.quest = 'all'; S.boardScope = 'project'; S.sync = { 'storefront-web':true };
const QUESTS = [
  { name:'Checkout', project:'storefront-web', brief:'Let anyone buy in under a minute.' },
  { name:'International', project:'storefront-web', brief:'Sell outside one currency.' },
  { name:'Performance', project:'billing-api', brief:'Every request under 500 ms.' },
];
const TASKS = [
  { title:'Guest checkout', project:'storefront-web', quest:'Checkout' },
  { title:'Saved addresses', project:'storefront-web', quest:'Checkout' },
  { title:'Gift cards', project:'storefront-web', quest:'Checkout' },
  { title:'Order history', project:'storefront-web', quest:'Checkout' },
  { title:'Wishlist', project:'storefront-web', quest:'Checkout' },
  { title:'Currency support', project:'storefront-web', quest:'International' },
  { title:'Tax by region', project:'storefront-web', quest:'International' },
  { title:'Cart rounding', project:'storefront-web', quest:'Checkout', done:true },
  { title:'Slow search', project:'billing-api', quest:'Performance' },
];
const column = t => {
  if (t.done) return 'Done';
  const r = S.runs.find(r => r.task === t.title);
  if (!r) return PRS.some(p => p.title === t.title && p.state !== 'Merged') ? 'In review' : 'Backlog';
  return r.state === 'you' || r.state === 'failed' ? 'Needs you' : r.state === 'queued' ? 'Backlog' : 'Running';
};
CH.quest = v => S.quest = v;
CH.questName = v => S.questName = v.trim() || 'Quest';
A.scope = x => S.boardScope = x;
A.sync = () => S.sync[S.project] = !S.sync[S.project];
A.addTask = () => {
  const title = $('newTask').value.trim(); if (!title) return $('newTask').focus();
  TASKS.push({ title, project:S.project, quest:S.quest === 'all' ? 'Unsorted' : S.quest });
};
A.addQuest = () => {
  const name = $('newTask').value.trim(); if (!name) return $('newTask').focus();
  QUESTS.push({ name, project:S.project, brief:'' }); S.quest = name;
};
CH.brief = v => QUESTS.find(q => q.name === S.quest).brief = v;
A.runTask = x => { const t = TASKS[+x], p = S.pipes.find(p => p.project === t.project); if (p) startRun(p.id, t.title); else A.newPipeIn(t.project); };

SCREENS.board = () => {
  const all = S.boardScope === 'all', mine = t => (all || t.project === S.project) && (S.quest === 'all' || t.quest === S.quest);
  const quests = QUESTS.filter(q => all || q.project === S.project), q = quests.find(q => q.name === S.quest);
  if (S.quest !== 'all' && !q && S.quest !== 'Unsorted') S.quest = 'all';
  const cols = ['Backlog', 'Running', 'Needs you', 'In review', 'Done'].map(col => `<div><div class="pad" style="padding-bottom:6px"><h3>${col}</h3></div>${TASKS.map((t, i) => [t, i]).filter(([t]) => mine(t) && column(t) === col).map(([t, i]) => {
    const r = S.runs.find(r => r.task === t.title);
    return `<div class="row">${dot(r?.state || (t.done ? 'done' : 'waiting'), esc(t.title))}<div class="mute">${esc(S.questName)}: ${esc(t.quest)}${all ? ', ' + t.project : ''}</div>${col === 'Backlog' && !r ? btn('Start', 'runTask', i) : r ? btn(`${SAY[r.state]} at ${stageName(pipeOf(r.pipe), r)}`, 'openRun', r.id, 'mute') : ''}</div>`;
  }).join('')}</div>`).join('');
  return ['board', `${sel('quest', S.quest, [['all', `All ${S.questName}s`], ...quests.map(q => [q.name, q.name])], S.questName)}
    ${q ? `<input data-c="brief" value="${esc(q.brief)}" aria-label="Brief" placeholder="Brief" style="min-width:260px">` : ''}
    ${tab('This project', 'scope', 'project', !all)}${tab('All projects', 'scope', 'all', all)}
    <span class="spacer"></span>${btn(S.sync[S.project] ? 'Synced with GitHub Issues' : 'Sync with GitHub Issues', 'sync', '', S.sync[S.project] ? 'mute' : 'act')}
    <span class="mute">Call them</span><input data-c="questName" value="${esc(S.questName)}" aria-label="Name for quests" style="width:90px">
    <input id="newTask" aria-label="New task or quest" placeholder="New item">${btn('Add task', 'addTask')}${btn('Add ' + esc(S.questName.toLowerCase()), 'addQuest')}`, cols];
};

/* ---------- Review ---------- */
const PRS = [
  { id:214, project:'storefront-web', title:'Guest checkout', by:'Feature delivery', state:'Open', override:'Coverage below 80%: "spike branch, deleting Friday"',
    files:[
      { name:'src/checkout/order.ts', why:'A guest order still needs an owner, and a receipt needs an address.', lines:[[' ','export function placeOrder(cart, user, email) {'],['-','  const buyer = user.id'],['+','  const buyer = user?.id ?? guestId()'],['+','  if (!email) throw new MissingEmail()'],[' ','  const order = save({ buyer, cart })'],[' ','  sendReceipt(email, order)'],[' ','}']], comments:{ 2:['Reviewer: two orders in the same millisecond would get the same guest id.'] } },
      { name:'src/checkout/GuestEmail.tsx', why:'Replaces the account screen with one field.', lines:[['+','export const GuestEmail = () =>'],['+','  <label>Where should the receipt go?<input type="email" /></label>']], comments:{} },
    ] },
  { id:212, project:'billing-api', title:'Retry webhooks', by:'a teammate', state:'Open', override:'',
    files:[{ name:'src/webhooks/send.ts', why:'Retries a failed delivery three times with a delay.', lines:[[' ','async function send(event) {'],['-','  await post(event)'],['+','  await retry(() => post(event), { times: 3 })'],[' ','}']], comments:{} }] },
];
S.pr = 214; S.file = 0; S.reviewTab = 'Changes'; S.line = null;
const pr = () => PRS.find(p => p.id === S.pr);
A.openPr = x => { S.pr = +x; S.file = 0; S.line = null; S.project = pr().project; go('review'); };
A.pickPr = x => { S.pr = +x; S.file = 0; S.line = null; };
A.pickFile = x => { S.file = +x; S.line = null; };
A.reviewTab = x => S.reviewTab = x;
A.pickLine = x => S.line = +x;
A.comment = () => { const t = $('commentText').value.trim(); if (t) (pr().files[S.file].comments[S.line] ||= []).push('You: ' + t); S.line = null; };
A.verdict = x => {
  const p = pr();
  if (x !== 'Changes requested' && S.settings.explain === 'Full' && !p.answer) { p.blocked = 'Answer the question first.'; return; }
  p.state = x; p.blocked = ''; S.asks = S.asks.filter(a => a.pr !== p.id);
  if (x === 'Merged') { const t = TASKS.find(t => t.title === p.title); if (t) t.done = true; }
  if (x === 'Changes requested') { const pl = S.pipes.find(q => q.project === p.project); if (pl && p.by !== 'a teammate') startRun(pl.id, p.title); }
  note(`#${p.id}: ${x.toLowerCase()}`);
};
CH.answer = v => { pr().answer = v; pr().blocked = ''; };
const preview = `<div class="screen"><h2>Checkout</h2><p>Where should the receipt go?</p><p style="border-bottom:1px solid #1c2224">sam@example.com</p><p style="background:#1c2224;color:#f6f5f0;text-align:center;padding:8px">Pay $48.00</p></div>`;

SCREENS.review = () => {
  const list = PRS.filter(p => p.project === S.project);
  const tabs = ['Changes', 'Guided tour', 'Preview'];
  if (!list.length) return ['one', '<h1>Review</h1>', `<div class="pad mute">No pull requests in ${S.project}.</div>`];
  if (!list.some(p => p.id === S.pr)) { S.pr = list[0].id; S.file = 0; }
  const p = pr(), f = p.files[S.file] || p.files[0];
  const title = `${sel('prPick', String(p.id), list.map(x => [String(x.id), `#${x.id} ${x.title} (${x.state})`]), 'Pull request')}<span class="mute">by ${p.by}, into main</span><span class="spacer"></span>${tabs.map(t => tab(t, 'reviewTab', t, S.reviewTab === t)).join('')}`;
  const files = `<div>${p.files.map((x, i) => `<button class="row" data-a="pickFile" data-x="${i}" ${i === S.file ? 'aria-current="true"' : ''}>${x.name.split('/').pop()}</button>`).join('')}</div>`;
  let middle;
  if (S.reviewTab === 'Preview') middle = `<div class="pad">${preview}<div class="acts">${btn('Pin a concern', 'pin')}</div>${p.pin ? '<div class="warn">Pinned: no error state for a bad address.</div>' : ''}</div>`;
  else if (S.reviewTab === 'Guided tour') middle = `<div class="pad"><h3>Change ${S.file + 1} of ${p.files.length}</h3><h2>${f.why}</h2><div class="mono">${f.lines.filter(l => l[0] !== ' ').map(([k, l]) => `<div class="${k === '+' ? 'good' : 'bad'}">${k} ${esc(l)}</div>`).join('')}</div><div class="acts">${btn('Next change', 'pickFile', (S.file + 1) % p.files.length)}</div></div>`;
  else middle = `<div class="diff mono">${f.lines.map(([k, l], i) => `<button data-a="pickLine" data-x="${i}" class="${k === '+' ? 'add' : k === '-' ? 'del' : ''}">${String(i + 12).padEnd(4)}${k} ${esc(l)}</button>` + (f.comments[i] || []).map(c => `<div class="comment">${esc(c)}</div>`).join('') + (S.line === i ? `<div class="comment"><input id="commentText" aria-label="Comment on this line" placeholder="Comment on this line" style="width:70%"> ${btn('Add', 'comment')}</div>` : '')).join('')}</div>`;
  const side = `<div class="pad"><h3>Checks</h3><div>${dot('done', 'Tests passed')}</div><div>${dot('done', 'No secrets')}</div><div>${dot('done', 'CI passed')}</div>
    ${p.override ? `<h3>Overrides</h3><div class="warn">${esc(p.override)}</div>` : ''}
    ${S.settings.explain === 'Full' ? `<h3>Before you approve</h3><div>What happens to a buyer without an account?</div><textarea data-c="answer" rows="3" aria-label="Your answer">${esc(p.answer || '')}</textarea>` : ''}
    <div class="acts" style="flex-direction:column;align-items:flex-start">${btn('Approve', 'verdict', 'Approved')}${btn('Request changes', 'verdict', 'Changes requested')}${btn('Merge', 'verdict', 'Merged')}</div>
    <p class="${p.blocked ? 'warn' : 'good'}" style="margin-top:10px">${p.blocked || (p.state === 'Open' ? '' : p.state)}</p></div>`;
  return ['three', title, files + middle + side];
};
CH.prPick = v => A.pickPr(v);
A.pin = () => pr().pin = !pr().pin;

/* ---------- Code cockpit ---------- */
const FILES = {
  'src/checkout/order.ts':'export function placeOrder(cart, user, email) {\n  const buyer = user?.id ?? guestId()\n  if (!email) throw new MissingEmail()\n  const order = save({ buyer, cart })\n  sendReceipt(email, order)\n  return order\n}',
  'src/checkout/GuestEmail.tsx':'export const GuestEmail = () =>\n  <label>Where should the receipt go?<input type="email" /></label>',
  'src/cart/totals.ts':'export const total = items =>\n  items.reduce((sum, i) => sum + i.price * i.qty, 0)',
  'package.json':'{\n  "name": "storefront-web",\n  "scripts": { "dev": "vite", "test": "vitest" }\n}',
};
S.open = 'src/checkout/order.ts'; S.term = ['$ pnpm test', '248 passed']; S.saved = ''; S.servers = { web:true, api:true, db:false };
A.openFile = x => { S.open = x; S.saved = ''; };
CH.source = v => { S.draftSource = v; };
A.save = () => {
  const text = $('editor').value;
  // Rules that cover "me" apply to hand edits too.
  if (/sk-[a-z0-9]{6,}|password\s*=\s*['"]/i.test(text)) { S.saved = 'Blocked: "No secrets in commits" is locked and covers your edits.'; S.draftSource = text; return; }
  FILES[S.open] = text; S.draftSource = null; S.saved = 'Saved, checks passed.';
};
A.command = () => {
  const c = $('cmd').value.trim(); if (!c) return;
  S.term.push('$ ' + c, /test/.test(c) ? '248 passed' : /dev/.test(c) ? 'ready on http://localhost:5183' : /git status/.test(c) ? '1 file modified' : 'done');
};
A.server = x => S.servers[x] = !S.servers[x];

SCREENS.code = () => {
  const text = S.draftSource ?? FILES[S.open];
  const tree = `<div>${Object.keys(FILES).map(f => `<button class="row" data-a="openFile" data-x="${f}" style="border:0;padding-block:4px" ${f === S.open ? 'aria-current="true"' : ''}>${f.split('/').pop()}<div class="mute" style="font-size:13px">${f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : ''}</div></button>`).join('')}</div>`;
  const editor = `<div style="display:grid;grid-template-rows:minmax(160px,1fr) auto"><div class="pad"><textarea id="editor" data-c="source" class="mono" spellcheck="false" aria-label="Editor" style="height:100%;border:0;resize:none">${esc(text)}</textarea></div>
    <div class="pad mono" style="border-top:1px solid var(--line);background:var(--floor);max-height:220px;overflow:auto">${S.term.slice(-5).map(esc).join('\n')}
<form data-submit="command">$ <input id="cmd" aria-label="Terminal command" autocomplete="off" style="border:0;width:80%"></form></div></div>`;
  const side = `<div class="pad"><h3>Servers</h3>${Object.entries(S.servers).map(([n, on], i) => `<div>${dot(on ? 'running' : 'waiting', `${n}, ${on ? 'port ' + (5183 + i) : 'stopped'}`)} &nbsp; ${btn(on ? 'Stop' : 'Start', 'server', n)}</div>`).join('')}
    <h3>Preview</h3>${S.servers.web ? preview : '<div class="mute">Start the web server</div>'}
    <h3>CI and deploys</h3><div>${dot('done', 'main: passed')}</div><div>${dot('you', '#214: waiting for review')}</div><div>${dot('done', 'production: v2.3, 2 days ago')}</div></div>`;
  return ['wide', `<h1>${S.open.split('/').pop()}</h1><span class="mute">branch guest-checkout</span><span class="${S.saved.startsWith('Blocked') ? 'bad' : 'good'}">${S.saved}</span><span class="spacer"></span>${btn('Save', 'save', '', 'go')}<a href="#pipelines" class="act" style="color:inherit;text-decoration:none">Hand back to pipeline</a>`, tree + editor + side];
};
