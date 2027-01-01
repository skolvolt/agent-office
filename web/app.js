import { Office } from './office.js';
import { openSetup } from './setup.js';

export const $ = id => document.getElementById(id);
/** An element with its attributes; words are always put in as text, never as HTML. */
export function el(tag, more = {}, ...inside) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(more)) if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  e.append(...inside.flat().filter(x => x != null && x !== false));
  return e;
}
export async function api(path, body) {
  let r;
  try { r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); }
  catch { throw Object.assign(new Error('The office does not answer. Is its computer on, and the office open there?'), { away: true }); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `The office answered with error ${r.status}.`), { code: r.status });
  return data;
}
/** The confetti behind the panels. */
export function confetti(canvas) {
  const draw = () => {
    const w = canvas.width = canvas.clientWidth, h = canvas.height = canvas.clientHeight, g = canvas.getContext('2d');
    let q = 7; const rnd = () => (q = q * 16807 % 2147483647) / 2147483647, ring = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1) * 6.283));
    const kinds = [[0, [[-36, 10], [-22, -10], [-8, 10], [8, -10], [22, 10], [36, -10]]], [0, ring(15, a => [a * 10.8 - 34, Math.sin(a * 2) * 10])], [1, [[-19, -15], [21, -11], [-3, 20]]], [2, ring(17, a => [Math.cos(a) * 15, Math.sin(a) * 15])], [1, [[-13, -13], [13, -13], [13, 13], [-13, 13]]], [1, ring(13, a => [Math.cos(a) * 10, Math.sin(a) * 10])]];
    g.lineWidth = 8; g.lineCap = g.lineJoin = 'round';
    for (let row = 0; row * 62 < h + 62; row++) for (let i = 0; i * 78 < w + 78; i++) {
      const [kind, points] = kinds[(i * 3 + row * 5) % 6], a = rnd() * 6.283, x = (i + row % 2 / 2) * 78 + rnd() * 16, y = row * 62 + rnd() * 16;
      g.strokeStyle = g.fillStyle = ['#ff3f9b', '#00c2b8', '#ffc21a', '#8557ff', '#ff7038'][(i * 2 + row * 3) % 5];
      g.beginPath(); points.forEach(([u, v], n) => g[n ? 'lineTo' : 'moveTo'](x + u * Math.cos(a) - v * Math.sin(a), y + u * Math.sin(a) + v * Math.cos(a)));
      if (kind) g.closePath(); kind === 1 ? g.fill() : g.stroke();
    }
  };
  new ResizeObserver(draw).observe(canvas);
}

let shield = null; // the ad blocker's last numbers
let now = null, open = null, office, seen = '', reading = false; // open: {kind: 'desk' | 'pictures' | 'record', id}

function panel(what) {
  open = what; seen = '';
  $('panel').classList.toggle('open', !!what);
  $('body').replaceChildren(); $('text').value = '';
  if (what) { refresh(); head(); if (matchMedia('(min-width:761px)').matches && what.kind !== 'record') $('text').focus(); }
  bar();
}

function head() {
  if (!open) return;
  const pc = now.pcs.find(p => p.id === open.id), about = $('about');
  $('clear').hidden = open.kind !== 'desk'; $('ask').hidden = open.kind === 'record' || open.kind === 'shield';
  const status = (on, words) => about.replaceChildren(el('span', { className: 'dot' + (on ? ' on' : on === false ? ' warn' : '') }), el('span', { title: words }, words));
  if (open.kind === 'desk' && pc) {
    $('title').textContent = pc.name; $('text').placeholder = pc.image ? 'Write, or /image to draw' : 'Write a message';
    if (!pc.text) status(null, 'No chat model connected'); else status(pc.text.on, pc.text.on ? `${pc.text.by} answers: ${pc.text.model}` : `${pc.text.by}'s model is off`);
  } else if (open.kind === 'pictures') {
    const me = now.pcs.find(p => p.id === now.me) || now.pcs.find(p => p.image) || now.pcs[0];
    $('title').textContent = 'Pictures'; $('text').placeholder = 'Describe a picture';
    if (!me.image) status(null, 'No image model connected'); else status(me.image.on, me.image.on ? `${me.image.by} draws: ${me.image.model}` : `${me.image.by}'s image model is off`);
  } else if (open.kind === 'shield') {
    $('title').textContent = 'Shield'; status(shield ? !shield.error && shield.on : null, !shield ? 'Asking the ad blocker...' : shield.error ? 'Does not answer' : shield.on ? 'Ads and trackers are blocked' : 'Blocking is switched off');
  } else if (open.kind === 'record') {
    const a = now.agents.find(a => a.key === open.id);
    $('title').textContent = a?.task || 'Gone home'; status(a?.state === 'working', a ? a.role : 'This desk is free again');
  }
}

/** Replaces what the panel shows, only when it changed, and stays at the end if it was there. */
function fill(data, make) {
  const key = JSON.stringify(data), body = $('body');
  if (key === seen) return;
  const end = !seen || body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  seen = key; body.replaceChildren(...make());
  if (end && open.kind === 'desk') body.scrollTop = body.scrollHeight;
}
const none = (title, words) => [el('div', { className: 'none' }, el('b', {}, title), words)];
const shot = name => el('a', { href: '/image/' + name, target: '_blank' }, el('img', { src: '/image/' + name, alt: 'Picture: ' + name.slice(23, -4).replaceAll('-', ' '), loading: 'lazy' }));

function shieldPage() {
  const full = shield.url && el('p', {}, el('a', { href: shield.url, target: '_blank', rel: 'noopener' }, 'Open AdGuard Home'));
  if (shield.error) return [el('div', { className: 'none' }, el('b', {}, 'No numbers'), shield.error, full)];
  const n = x => x.toLocaleString(), share = shield.total ? shield.blocked / shield.total * 100 : 0;
  return [el('div', { className: 'card big' }, el('b', {}, n(shield.blocked)), el('p', { className: 'mu' }, `blocked in the last ${shield.span}`), el('div', { className: 'bar' }, el('i', { style: `width:${share}%` })), el('p', { className: 'mu small' }, `${share.toFixed(1)}% of ${n(shield.total)} requests`)),
    shield.top?.length && el('div', { className: 'card' }, el('h3', {}, 'Blocked most'), shield.top.map(([name, count]) => el('div', { className: 'row top' }, el('span', { className: 'grow' }, name), el('span', { className: 'mu' }, n(count))))), full].filter(Boolean);
}

async function refresh() {
  if (!open || reading) return;
  const mine = open; reading = true;
  try {
    if (open.kind === 'desk') {
      const { lines } = await api('/chat?desk=' + open.id);
      if (mine === open) {
        mine.busy = !!lines.at(-1)?.busy;
        fill(lines, () => lines.length ? lines.map((l, i) => el('div', { className: `say ${l.role}${l.note ? ' note' : ''}${l.busy ? ' busy' : ''}` }, l.text || (l.busy ? lines[i - 1]?.text.startsWith('/image') ? 'Drawing. This can take a few minutes on a computer without a fast graphics card.' : 'Thinking...' : ''), l.image && shot(l.image), l.by && !l.note && el('small', {}, l.by))) : none('Fresh chat', 'Nothing is remembered from before. Ask away.'));
      }
    } else if (open.kind === 'pictures') {
      const { images } = await api('/images');
      if (mine === open) fill(images, () => images.length ? [el('div', { className: 'shots' }, images.map(n => el('figure', {}, shot(n), now.admin && el('button', { className: 'bad', onclick: async () => { if (confirm('Delete this picture? This cannot be undone.')) { await api('/image/delete', { name: n }); refresh(); } } }, 'Delete'))))] : none('No pictures yet', 'Describe one below.'));
    } else if (open.kind === 'shield') {
      shield = await api('/shield');
      if (mine === open) { head(); fill(shield, shieldPage); }
    } else {
      const r = now.admin ? await api('/record?key=' + encodeURIComponent(open.id)) : { log: [] };
      if (mine === open) fill(r, () => r.log.length ? r.log.map(l => el('div', { className: 'log' + (l.startsWith('ASKED') ? ' q' : '') }, l)) : none('Nothing to read', now.admin ? 'This desk has done nothing yet.' : 'What Claude does is shown on the office\'s own computer only.'));
    }
  } catch (e) { lost(e); } finally { reading = false; }
}

async function send(e) {
  e.preventDefault();
  const text = $('text').value.trim(), what = open;
  if (!text) return;
  const pictures = what.kind === 'pictures', desk = pictures ? now.me || now.pcs.find(p => p.image)?.id || now.pcs[0].id : what.id;
  try {
    await api('/chat', { desk, message: pictures ? '/image ' + text : text });
    $('text').value = ''; $('text').style.height = '';
    if (pictures) panel({ kind: 'desk', id: desk }); // where it says how the picture is coming along
    refresh();
  } catch (e) { $('body').append(el('div', { className: 'say note', role: 'alert' }, e.message)); $('body').scrollTop = 1e6; }
}

function bar() {
  const button = (name, what, more = '') => el('button', { className: more, 'aria-pressed': String(!!open && open.kind === what.kind && open.id === what.id), onclick: () => panel(open && open.kind === what.kind && open.id === what.id ? null : what) }, name);
  const key = JSON.stringify([now.pcs.map(p => p.name), open, now.admin, now.shield, now.agents.map(a => a.pc + a.state)]);
  if (key === bar.key) return;
  bar.key = key;
  const at = document.activeElement?.parentElement === $('bar') ? [...$('bar').children].indexOf(document.activeElement) : -1;
  $('bar').replaceChildren(...now.pcs.map(p => button(p.name + (now.agents.some(a => a.pc === p.id && a.state === 'working') ? ' *' : ''), { kind: 'desk', id: p.id })),
    button('Pictures', { kind: 'pictures', id: '' }, 'gold'), now.shield ? button('Shield', { kind: 'shield', id: '' }) : '', now.admin ? el('button', { className: 'end', onclick: () => setup(false) }, 'Settings') : '');
  if (at >= 0) $('bar').children[at]?.focus();
}

function lost(e) {
  if (e.code === 401 || e.away) { $('why').textContent = e.message; $('lost').hidden = false; $('app').hidden = true; }
}
function setup(first) { $('app').hidden = true; panel(null); openSetup(first, () => { $('setup').hidden = true; $('app').hidden = false; tick(); }); }

async function tick() {
  try { now = await api('/state'); } catch (e) { return lost(e); }
  $('lost').hidden = true; document.title = `${now.company} - ${now.agents.filter(a => a.state === 'working').length} working`;
  if (office) office.data = now;
  if (!$('setup').hidden) return;
  if (!now.done && now.admin) return setup(true);
  $('app').hidden = false; bar(); head(); if (open) refresh();
}

const decor = await fetch('/web/decor.json').then(r => r.json()).catch(() => []);
office = new Office($('office'), decor, a => { if (a) panel(a.pc ? a.key.endsWith('/image') ? { kind: 'pictures', id: '' } : { kind: 'desk', id: a.pc } : { kind: 'record', id: a.key }); });
document.querySelectorAll('.zany').forEach(confetti);
$('ask').addEventListener('submit', send);
$('text').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) send(e); });
$('text').addEventListener('input', e => { e.target.style.height = ''; e.target.style.height = Math.min(150, e.target.scrollHeight + 2) + 'px'; });
$('close').addEventListener('click', () => panel(null));
$('clear').addEventListener('click', async () => { if (confirm('Clear this chat and start fresh? This cannot be undone.')) { await api('/chat/clear', { desk: open.id }); refresh(); } });
addEventListener('keydown', e => { if (e.key === 'Escape' && open) panel(null); });
await tick();
setInterval(() => { if (!document.hidden) tick(); }, 1000);
setInterval(() => { if (open?.busy) refresh(); }, 350);
