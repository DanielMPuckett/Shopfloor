// PROTOTYPE: drawing helpers, router and variant switcher.
const NS = 'http://www.w3.org/2000/svg';
const VARIANTS = {};
const state = {};

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}
const rect = (p, x, y, w, h, fill, extra = {}) => el('rect', { x, y, width: w, height: h, fill, ...extra }, p);
const circ = (p, cx, cy, r, fill, extra = {}) => el('circle', { cx, cy, r, fill, ...extra }, p);
const path = (p, d, extra = {}) => el('path', { d, fill: 'none', ...extra }, p);
const group = (p, extra = {}) => el('g', extra, p);
function text(p, x, y, str, cls = 't', extra = {}) {
  const t = el('text', { x, y, class: cls, ...extra }, p);
  t.textContent = str;
  return t;
}
// Anything clickable is keyboard reachable.
function hit(node, label, fn) {
  node.classList.add('hit');
  node.setAttribute('tabindex', '0');
  node.setAttribute('role', 'button');
  node.setAttribute('aria-label', label);
  node.addEventListener('click', fn);
  node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e); } });
  return node;
}
// A word you can press: no button box, just type that reacts.
function word(p, x, y, str, fn, cls = 'word', extra = {}) {
  return hit(text(p, x, y, str, cls, extra), str, fn);
}

const params = () => new URLSearchParams(location.search);
const current = () => VARIANTS[params().get('variant')] ? params().get('variant') : 'A';

function go(screen) { location.hash = screen; }

function render() {
  const v = VARIANTS[current()];
  const screen = v.screens[location.hash.slice(1)] ? location.hash.slice(1) : Object.keys(v.screens)[0];
  document.body.className = 'v' + current() + ' s-' + screen + (state.calm ? ' calm' : '');
  const stage = document.getElementById('stage');
  stage.innerHTML = '';
  const svg = el('svg', { viewBox: '0 0 1600 900', preserveAspectRatio: 'xMidYMid meet' }, stage);
  svg.classList.add('arrive');
  v.screens[screen].draw(svg);

  const nav = document.getElementById('nav');
  nav.innerHTML = '';
  for (const [key, s] of Object.entries(v.screens)) {
    const b = document.createElement('button');
    b.textContent = s.name;
    if (key === screen) b.setAttribute('aria-current', 'page');
    b.onclick = () => go(key);
    nav.appendChild(b);
  }
  document.getElementById('switch-label').textContent = current() + '  ' + v.name;
}

function cycle(step) {
  const keys = Object.keys(VARIANTS);
  const next = keys[(keys.indexOf(current()) + step + keys.length) % keys.length];
  history.replaceState(null, '', '?variant=' + next + location.hash);
  render();
}

// Redraw without the arrival animation (for in-screen changes).
function redraw() { render(); document.querySelector('#stage svg').classList.remove('arrive'); }

function start() {
  window.addEventListener('hashchange', render);
  document.querySelectorAll('#switch button').forEach(b => b.onclick = () => cycle(+b.dataset.step));
  window.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') cycle(-1);
    if (e.key === 'ArrowRight') cycle(1);
  });
  render();
}
