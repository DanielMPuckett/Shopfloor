// PROTOTYPE: courses, the drag-and-drop course builder, and the course player.
const BLOCKS = {
  read:    { name:'Read',        body:'Text to read', pass:null },
  watch:   { name:'Watch a run', body:'What to look for', pass:null },
  build:   { name:'Build',       body:'What to build', pass:'A pipeline that has', options:['a human step', 'a decision step', 'a command step', 'parallel steps'] },
  code:    { name:'Code',        body:'Task', pass:'Code must contain' },
  quiz:    { name:'Question',    body:'Question', pass:'Answers, one per line, * marks the right one' },
  explain: { name:'Explain',     body:'What to explain', pass:'Minimum words' },
};
const B = (type, title, body = '', pass = '') => ({ type, title, body, pass });
const COURSES = [
  { name:'What an agent is', who:'High school and new coders', blocks:[
    B('read', 'Agents and prompts', 'An agent is a model that can use tools to finish a task. A pipeline decides what it does next, so it cannot skip a step.'),
    B('quiz', 'Check yourself', 'Who decides the next step in a pipeline?', 'The agent\n*The pipeline'),
    B('build', 'Stop for a human', 'Make a pipeline that waits for you before any code is written.', 'a human step'),
  ] },
  { name:'Catching a wrong answer', who:'You write code', blocks:[
    B('watch', 'A run that fails', 'Watch the test step. Note what happens after it fails.'),
    B('code', 'Fix the collision', 'Make guestId() safe when two orders arrive together.', 'randomUUID'),
    B('explain', 'In your own words', 'Why was the old version wrong?', '8'),
  ] },
  { name:'From your last change', who:'Made from Guest checkout', blocks:[
    B('explain', 'Guest orders', 'What happens to a buyer without an account?', '8'),
  ] },
];
const STARTER = 'function guestId() {\n  return "guest-" + Date.now()\n}';

S.learnView = 'courses';
S.course = null;   // being edited
S.play = null;     // being run
S.blockAt = 0;
S.dropNote = '';

const missing = c => [
  !c.name.trim() && 'the course needs a name',
  !c.blocks.length && 'add at least one block',
  ...c.blocks.map((b, i) => {
    const at = `step ${i + 1}`;
    if (!b.title.trim() || !b.body.trim()) return `${at} needs a title and ${BLOCKS[b.type].body.toLowerCase()}`;
    if (b.type === 'quiz' && !/^\*/m.test(b.pass)) return `${at} needs an answer marked with *`;
    if (b.type === 'explain' && !(+b.pass > 0)) return `${at} needs a minimum word count`;
    if (BLOCKS[b.type].pass && !b.pass.trim()) return `${at} needs a pass rule`;
  }),
].filter(Boolean);

const HAS = {
  'a human step': p => Object.values(p.nodes).some(n => n.kind === 'human'),
  'a decision step': p => Object.values(p.nodes).some(n => n.kind === 'decision'),
  'a command step': p => Object.values(p.nodes).some(n => n.kind === 'command'),
  'parallel steps': p => p.stages.some(ids => ids.length > 1),
};

A.learnView = x => { S.learnView = x; S.play = null; if (x === 'build' && !S.course) A.newCourse(); };
A.newCourse = () => { S.course = { name:'', who:'', blocks:[] }; S.blockAt = 0; S.learnView = 'build'; S.play = null; };
A.editCourse = x => { S.course = COURSES[+x]; S.blockAt = 0; S.learnView = 'build'; };
A.saveCourse = () => { if (!COURSES.includes(S.course)) COURSES.push(S.course); S.learnView = 'courses'; };

/* ---------- Building ---------- */
function addBlock(type, at = S.course.blocks.length) { S.course.blocks.splice(at, 0, B(type, BLOCKS[type].name)); S.blockAt = at; }
function moveBlock(from, to) {
  const list = S.course.blocks, [b] = list.splice(from, 1);
  to = Math.max(0, Math.min(list.length, from < to ? to - 1 : to));
  list.splice(to, 0, b); S.blockAt = to;
}
A.addBlock = x => addBlock(x);
A.pickBlock = x => S.blockAt = +x;
A.up = x => moveBlock(+x, +x - 1);
A.down = x => moveBlock(+x, +x + 2);
A.dropBlock = x => { S.course.blocks.splice(+x, 1); S.blockAt = Math.max(0, S.blockAt - 1); };
CH.courseName = v => S.course.name = v;
CH.courseWho = v => S.course.who = v;
CH.blockTitle = v => S.course.blocks[S.blockAt].title = v;
CH.blockBody = v => S.course.blocks[S.blockAt].body = v;
CH.blockPass = v => S.course.blocks[S.blockAt].pass = v;

/* ---------- Course files ---------- */
A.exportCourse = x => {
  const c = x === 'current' ? S.course : COURSES[+x];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(c, null, 2)], { type:'application/json' }));
  link.download = (c.name || 'course').replace(/\W+/g, '-').toLowerCase() + '.course.json';
  link.click();
};
function openCourse(text) {
  try {
    const c = JSON.parse(text);
    const valid = typeof c.name === 'string' && Array.isArray(c.blocks) && c.blocks.every(b => Object.hasOwn(BLOCKS, b.type) && ['title', 'body', 'pass'].every(k => typeof b[k] === 'string'));
    if (!valid || missing(c).length) throw new Error();
    COURSES.push({ name:c.name, who:String(c.who || ''), blocks:c.blocks });
    S.learnView = 'courses'; S.dropNote = `Added "${c.name}".`;
    A.playCourse(COURSES.length - 1);
  } catch { S.dropNote = 'That file is not a finished course.'; }
}
CH.courseFile = (v, el) => el.files[0]?.text().then(t => { openCourse(t); render(); });

document.addEventListener('dragstart', e => { const t = e.target.closest?.('[data-drag]'); if (t) e.dataTransfer.setData('text/plain', t.dataset.drag); });
document.addEventListener('dragover', e => { if (place() === 'learn') e.preventDefault(); });
document.addEventListener('drop', e => {
  if (place() !== 'learn') return;
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (file) return file.text().then(t => { openCourse(t); render(); });
  const target = e.target.closest?.('[data-drop]'), [how, what] = e.dataTransfer.getData('text/plain').split(':');
  if (!target || !S.course) return;
  if (how === 'new' && Object.hasOwn(BLOCKS, what)) addBlock(what, +target.dataset.drop);
  else if (how === 'move') moveBlock(+what, +target.dataset.drop);
  render();
});

/* ---------- Running ---------- */
A.playCourse = x => { S.play = { course:COURSES[+x], at:0, passed:[], note:'', answer:'' }; };
A.leaveCourse = () => { S.play = null; };
A.goStep = x => { S.play.at = +x; S.play.note = ''; S.play.answer = ''; };
CH.playAnswer = v => S.play.answer = v;
CH.playPipe = v => S.play.pipe = v;
function passStep() {
  const p = S.play; p.passed[p.at] = true; p.note = '';
  if (p.at < p.course.blocks.length - 1) { p.at++; p.answer = ''; }
  else if (p.passed.filter(Boolean).length === p.course.blocks.length) p.course.done = true;
}
A.check = x => {
  const p = S.play, b = p.course.blocks[p.at], fail = t => { p.note = t; };
  if (b.type === 'code') { const code = $('answerBox').value; p.answer = code; return code.includes(b.pass) ? passStep() : fail(`Not yet. The check looks for ${b.pass}.`); }
  if (b.type === 'explain') { const text = $('answerBox').value; p.answer = text; const n = text.split(/\s+/).filter(Boolean).length; return n >= +b.pass ? passStep() : fail(`${n} words so far, ${b.pass} needed.`); }
  if (b.type === 'quiz') return b.pass.split('\n').filter(Boolean)[+x].startsWith('*') ? passStep() : fail('Not that one.');
  if (b.type === 'build') { const pl = pipeOf(p.pipe || S.pipes[0].id); return HAS[b.pass](pl) ? passStep() : fail(`${pl.name} does not have ${b.pass} yet.`); }
  passStep();
};

/* ---------- Screens ---------- */
function player() {
  const p = S.play, c = p.course, b = c.blocks[p.at], finished = c.blocks.every((_, i) => p.passed[i]);
  const line = `<nav class="steps" aria-label="Course progress">${c.blocks.map((x, i) => `<button data-a="goStep" data-x="${i}" ${p.passed[i] ? 'data-done' : ''} ${i === p.at ? 'aria-current="step"' : ''}>${esc(x.title)}</button>`).join('')}</nav>`;
  const work = {
    read: () => btn('Continue', 'check', '', 'go'),
    watch: () => `<div class="floor pad">${strip(S.pipes[0], runsOf(S.pipes[0]))}</div><div class="acts">${btn('Continue', 'check', '', 'go')}</div>`,
    build: () => `<div class="acts">${sel('playPipe', p.pipe || S.pipes[0].id, S.pipes.map(x => [x.id, `${x.name} (${x.project})`]), 'Pipeline to check')}<a href="#pipelines" class="act plain">Open pipelines</a>${btn('Check my pipeline', 'check', '', 'go')}</div>`,
    code: () => `<textarea id="answerBox" data-c="playAnswer" rows="6" class="mono" aria-label="Your code">${esc(p.answer || STARTER)}</textarea><div class="acts">${btn('Check my code', 'check', '', 'go')}</div>`,
    quiz: () => `<div class="choices">${b.pass.split('\n').filter(Boolean).map((o, i) => btn(esc(o.replace(/^\*/, '')), 'check', i)).join('')}</div>`,
    explain: () => `<textarea id="answerBox" data-c="playAnswer" rows="4" aria-label="Your explanation">${esc(p.answer)}</textarea><div class="acts">${btn('Submit', 'check', '', 'go')}</div>`,
  }[b.type]();
  return ['one', `<h1>${esc(c.name)}</h1><span class="spacer"></span>${btn('Leave course', 'leaveCourse')}`,
    `<div><div class="setup">${line}${finished ? '<h2>Course complete</h2>' : ''}<h3>${BLOCKS[b.type].name}</h3><h1>${esc(b.title)}</h1><p style="margin:10px 0 18px">${esc(b.body)}</p>${work}<p class="warn" style="margin-top:10px">${esc(p.note)}</p></div></div>`];
}

function builder() {
  const c = S.course, b = c.blocks[S.blockAt], gaps = missing(c);
  const palette = `<div class="side pad"><h3>Drag into the course</h3>${Object.entries(BLOCKS).map(([k, x]) => `<button class="chip" draggable="true" data-drag="new:${k}" data-a="addBlock" data-x="${k}">${x.name}</button>`).join('')}</div>`;
  const list = c.blocks.map((x, i) => `<div class="block" draggable="true" data-drag="move:${i}" data-drop="${i}" ${i === S.blockAt ? 'aria-current="true"' : ''}>
    <button data-a="pickBlock" data-x="${i}"><span class="mute">${BLOCKS[x.type].name}</span><br><b>${esc(x.title)}</b></button><span class="spacer"></span>
    <button data-a="up" data-x="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>&#9650;</button><button data-a="down" data-x="${i}" aria-label="Move down" ${i < c.blocks.length - 1 ? '' : 'disabled'}>&#9660;</button><button data-a="dropBlock" data-x="${i}" aria-label="Remove">&times;</button></div>`).join('');
  const middle = `<div class="floor pad">${list}<div class="dropzone" data-drop="${c.blocks.length}">Drop a block here</div>
    <p class="${gaps.length ? 'warn' : 'good'}">${gaps.length ? 'Not ready: ' + esc(gaps[0]) : 'Ready to run'}</p></div>`;
  const def = b && BLOCKS[b.type];
  const edit = `<div class="pad">${b ? `<h3>Title</h3><input data-c="blockTitle" value="${esc(b.title)}" aria-label="Block title" style="width:100%">
    <h3>${def.body}</h3><textarea data-c="blockBody" rows="5" aria-label="${def.body}">${esc(b.body)}</textarea>
    ${def.pass ? `<h3>${def.pass}</h3>${def.options ? sel('blockPass', b.pass, [['', 'Choose'], ...def.options], 'Pass rule') : `<textarea data-c="blockPass" rows="${b.type === 'quiz' ? 4 : 1}" aria-label="Pass rule">${esc(b.pass)}</textarea>`}` : ''}` : '<p class="mute">No block selected</p>'}</div>`;
  const title = `${btn('All courses', 'learnView', 'courses')}<input data-c="courseName" value="${esc(c.name)}" placeholder="Course name" aria-label="Course name" style="font-size:20px"><input data-c="courseWho" value="${esc(c.who)}" placeholder="Who it is for" aria-label="Who it is for"><span class="spacer"></span>
    <button class="act" data-a="exportCourse" data-x="current" ${gaps.length ? 'disabled' : ''}>Export file</button><button class="go" data-a="saveCourse" data-x="" ${gaps.length ? 'disabled' : ''}>Save course</button>`;
  return ['three', title, palette + middle + edit];
}

SCREENS.learn = () => {
  if (S.play) return player();
  if (S.learnView === 'build') return builder();
  const rows = COURSES.map((c, i) => `<div class="line"><div><b>${esc(c.name)}</b><div class="mute">${esc(c.who)}</div></div>
    <span class="kinds">${c.blocks.map(b => BLOCKS[b.type].name).join(', ')}</span><span class="${c.done ? 'good' : 'mute'}">${c.done ? 'Completed' : c.blocks.length + (c.blocks.length === 1 ? ' step' : ' steps')}</span>
    <div class="acts" style="margin:0">${btn('Start', 'playCourse', i)}${btn('Edit', 'editCourse', i, 'act mute')}${btn('Export', 'exportCourse', i, 'act mute')}</div></div>`).join('');
  return ['one', `<h1>Courses</h1><span class="spacer"></span><label class="act">Open a course file<input type="file" data-c="courseFile" accept=".json" class="hide"></label>${btn('Build a course', 'newCourse', '', 'go')}`,
    `<div>${rows}<div class="dropzone wide-drop">Drop a course file anywhere on this page to run it</div><p class="pad">${esc(S.dropNote)}</p></div>`];
};
