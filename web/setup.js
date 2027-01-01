// The guided setup, and the same pages again as Settings.
import { $, api, confetti, el } from './app.js';
import { Office } from './office.js';
import { drawQr } from './qr.js';

let s, step, first, leave, trouble, wall, timer; // s: the settings as the office keeps them
const STEPS = [['Company', company], ['Computers', computers], ['Models', models], ['Connections', connections], ['Screens', screens], ['Ad blocker', blocker], ['Finish', finish]];
const SYSTEMS = { windows: 'Windows', macOS: 'Mac', linux: 'Linux', iOS: 'iPhone or iPad', android: 'Android' };

export async function openSetup(isFirst, done) {
  s = await api('/settings'); first = isFirst; leave = done; step = 0; $('setup').hidden = false; show();
}
async function save(change = {}) { s = await api('/settings', { ...s, ...change }); return s; }
/** Runs something with its button held down, and shows in plain words what went wrong. */
async function run(button, words, what) {
  const before = button?.textContent; trouble = '';
  const still = $('setup').querySelectorAll('.foot button, .steps button'), off = [...still].map(b => b.disabled);
  still.forEach(b => b.disabled = true); // nobody moves on halfway
  if (button) { button.disabled = true; button.textContent = words; }
  try { await what(); return true; } catch (e) { trouble = e.message; show(); return false; } finally { still.forEach((b, i) => b.disabled = off[i]); if (button?.isConnected) { button.disabled = false; button.textContent = before; } }
}
const tell = (kind, ...words) => el('div', { className: 'tell ' + kind, role: kind === 'bad' ? 'alert' : 'status' }, ...words);
const choice = (on, title, words, pick) => el('button', { className: 'choice', role: 'radio', 'aria-checked': String(on), onclick: pick }, el('div', {}, el('b', {}, title), el('span', {}, words)));
const link = (href, words) => el('a', { href, target: '_blank', rel: 'noopener' }, words);

async function go(n, button) {
  const now = STEPS[step][1];
  if (now.leave && n > step && !await run(button, 'Saving...', now.leave)) return;
  trouble = ''; step = n; show(); $('setup').scrollTop = 0; $('setup').querySelector('h1').focus();
}

function show() {
  clearTimeout(timer); wall = null;
  const last = STEPS.length - 1, body = el('div', { className: 'sheet' });
  // A step further on opens once the ones before it have been done
  body.append(el('ol', { className: 'steps' }, STEPS.map(([name], i) => el('li', {}, el('button', { disabled: first && i > step, className: first && i < step ? 'done' : '', ...(i === step ? { 'aria-current': 'step' } : {}), onclick: e => go(i, e.target) }, first ? `${i + 1}. ${name}` : i === last ? 'Check' : name)))));
  STEPS[step][1](body);
  if (trouble) body.append(tell('bad', trouble));
  const next = el('button', { onclick: e => step === last ? finish.leave(e.target) : go(step + 1, e.target) }, step < last ? 'Continue' : 'Open the office');
  const close = el('button', { onclick: async e => { const now = STEPS[step][1]; if (!now.leave || step === last || await run(e.target, 'Saving...', now.leave)) { await save({ done: true }); leave(); } } }, 'Save and close');
  const foot = el('div', { className: 'foot' }, el('div', {}, first && step > 0 && el('button', { className: 'quiet', onclick: () => go(step - 1) }, 'Back'), el('span', { className: 'grow mu small' }, first ? `Step ${step + 1} of ${STEPS.length}` : ''), first ? next : close));
  const zany = el('canvas', { className: 'zany' }); zany.setAttribute('aria-hidden', 'true');
  $('setup').replaceChildren(zany, body, foot); confetti(zany);
  body.querySelector('h1').tabIndex = -1;
}
const title = (body, words, more) => body.append(el('h1', {}, words), el('p', { className: 'mu' }, more));

// 1. The name on the wall
function company(body) {
  title(body, first ? 'Welcome! What is your office called?' : 'Your company name', 'It goes up on the back wall. You can change it here at any time.');
  const canvas = el('canvas', { id: 'wall' });
  const name = el('input', { type: 'text', id: 'name', maxLength: 30, value: s.company, oninput: () => { s.company = name.value; paint(); } });
  name.setAttribute('aria-label', 'Company name');
  const paint = () => { if (wall) wall.data = { ...wall.data, company: name.value || ' ' }; };
  body.append(el('div', { className: 'card' }, name, canvas));
  wall = new Office(canvas, []); wall.data = { company: s.company || ' ', sections: [s.claude ? 'CLAUDE ONLINE' : 'VISITORS', ...s.pcs.map(p => p.name)], agents: [] };
  const claude = el('input', { type: 'checkbox', checked: s.claude, onchange: () => { s.claude = claude.checked; } });
  body.append(el('div', { className: 'card' }, el('label', { className: 'row' }, claude, el('b', {}, 'Show my Claude Code sessions in the office')), el('p', { className: 'mu small' }, 'For people who use Claude Code on this computer. The office only reads its files. Screens you link can see the names of sessions and what they are doing now.')));
}
company.leave = () => save();

// 2. Which computers take part
let net = null;
function computers(body) {
  title(body, 'Which computers have AI models?', 'This one is always in. Add others if they run models too. Phones and screens that only watch come later.');
  const list = el('div', { className: 'card' }, el('h3', {}, 'In your office'));
  s.pcs.forEach((p, i) => {
    const name = el('input', { type: 'text', maxLength: 12, value: p.name, oninput: () => { p.name = name.value; } }); name.setAttribute('aria-label', 'Name of computer ' + (i + 1));
    list.append(el('div', { className: 'row', style: 'margin-top:10px' }, el('div', { className: 'grow' }, name), el('span', { className: 'mu small' }, i ? p.address : 'this computer'), i > 0 && el('button', { className: 'bad', onclick: () => { s.pcs.splice(i, 1); show(); } }, 'Remove')));
  });
  body.append(list);
  const add = (name, address) => { s.pcs.push({ id: 'new' + Date.now() + s.pcs.length, name: free(name), address, text: null, image: null }); trouble = ''; show(); };
  const full = s.pcs.length >= 6, tail = el('div', { className: 'card' }, el('h3', {}, 'Add from Tailscale'), el('p', { className: 'mu small' }, 'Tailscale is a free private network between your own devices. It is the easiest and safest way to link them.'));
  body.append(tail);
  if (!net) { tail.append(el('p', { className: 'busy' }, 'Looking for Tailscale...')); look(); }
  else if (net.state === 'missing') tail.append(el('ol', {}, el('li', {}, link('https://tailscale.com/download', 'Download Tailscale'), ' and install it on this computer.'), el('li', {}, 'Install it on your other computers too, and sign in with the same account everywhere.')), again());
  else if (net.state === 'signin') {
    tail.append(tell('', 'Tailscale is installed, but not signed in.'));
    if (net.url) tail.append(el('p', {}, link(net.url, 'Open the Tailscale sign-in page'), '. This page goes on by itself when you are done.'));
    else tail.append(el('button', { onclick: e => run(e.target, 'One moment...', async () => { await api('/tailscale/signin', { go: true }); }) }, 'Sign in to Tailscale'));
    if (net.said) tail.append(tell('bad', /root|sudo|denied|operator/i.test(net.said) ? el('span', {}, 'Linux wants you to do this yourself. Run this in a terminal: ', el('code', {}, 'sudo tailscale up')) : net.said));
    timer = setTimeout(look, 2500);
  } else if (net.state === 'running') {
    tail.append(tell('good', `Connected as ${net.me.name}.`));
    const others = net.others.filter(o => o.system !== 'iOS' && o.system !== 'android');
    for (const o of others) {
      const inside = s.pcs.some(p => p.address === o.address);
      tail.append(el('div', { className: 'row', style: 'margin-top:8px' }, el('span', { className: 'dot' + (o.online ? ' on' : '') }), el('span', { className: 'grow' }, o.name, el('span', { className: 'mu small' }, `  ${SYSTEMS[o.system] || o.system}${o.online ? '' : ', off now'}`)), el('button', { className: 'quiet', disabled: inside || full, onclick: () => add(o.name, o.address) }, inside ? 'Added' : 'Add')));
    }
    if (!others.length) tail.append(el('p', { className: 'mu' }, 'No other computers yet. Install Tailscale on them and sign in with the same account.'));
    tail.append(again());
  } else tail.append(tell('', net.state === 'approval' ? 'This computer waits for approval in your Tailscale account.' : 'Tailscale is not running. Open the Tailscale app and switch it on.'), again());
  const address = el('input', { type: 'text', placeholder: '192.168.1.20' }); address.setAttribute('aria-label', 'Address of a computer');
  body.append(el('details', {}, el('summary', {}, 'Add one by its address instead (same home network)'), el('div', { className: 'row' }, el('div', { className: 'grow' }, address), el('button', { className: 'quiet', disabled: full, onclick: () => address.value.trim() && add('PC ' + (s.pcs.length + 1), address.value.trim()) }, 'Add'))));
  if (full) body.append(el('p', { className: 'mu small' }, 'The office has room for six computers.'));
}
const again = () => el('button', { className: 'quiet', style: 'margin-top:12px', onclick: () => { net = null; show(); } }, 'Check again');
async function look() {
  const was = JSON.stringify(net), mine = step;
  try { net = await api('/tailscale'); } catch (e) { net = { state: 'stopped' }; }
  if (step !== mine || $('setup').hidden) return;
  if (JSON.stringify(net) !== was) show(); else if (net.state === 'signin') timer = setTimeout(look, 2500);
}
function free(name) { // every computer needs a name of its own
  const base = name.toUpperCase().slice(0, 12); let n = base;
  for (let i = 2; s.pcs.some(p => p.name.toUpperCase() === n); i++) n = base.slice(0, 10) + ' ' + i;
  return n;
}
computers.leave = () => save();

// 3. What runs on each of them
const found = {};
function models(body) {
  title(body, 'Link each computer\'s models', 'The office looks for model programs by itself. A chat model answers questions; an image model draws pictures. A computer may have both, one or none.');
  for (const p of s.pcs) {
    const card = el('div', { className: 'card' }, el('div', { className: 'row' }, el('h3', { className: 'grow' }, p.name), el('button', { onclick: e => search(p, e.target) }, found[p.id] ? 'Look again' : 'Find models')));
    for (const [kind, words] of [['text', 'Chat model'], ['image', 'Image model']]) {
      const all = (found[p.id] || []).filter(f => f.kind === kind), mine = p[kind];
      if (mine && !all.some(f => f.url === mine.url && f.model === mine.model)) all.unshift({ kind, ...mine });
      const pick = el('select', { onchange: () => { p[kind] = all[pick.value] || null; } }, el('option', { value: -1 }, all.length ? 'None' : found[p.id] ? 'None found' : 'None yet'), all.map((f, i) => el('option', { value: i, selected: !!mine && f.url === mine.url && f.model === mine.model }, `${f.model || 'model'}  (${f.url.replace(/^https?:\/\//, '')})`)));
      card.append(el('label', { style: 'display:block;margin-top:10px' }, el('span', { className: 'mu small' }, words), pick));
    }
    if (found[p.id] && !found[p.id].length) card.append(tell('', p === s.pcs[0] ? 'No model program is running here.' : 'No model program answers on that computer.'), help(p !== s.pcs[0]));
    const url = el('input', { type: 'text', placeholder: `http://${p.address}:8080` }); url.setAttribute('aria-label', 'Web address of a model');
    card.append(el('details', {}, el('summary', {}, 'I know its web address'), el('div', { className: 'row' }, el('div', { className: 'grow' }, url), el('button', { className: 'quiet', onclick: e => run(e.target, 'Trying...', async () => { take(p, (await api('/try', { url: url.value })).found); show(); }) }, 'Try it'))));
    body.append(card);
  }
}
function take(p, list) {
  found[p.id] = [...(found[p.id] || []).filter(f => !list.some(l => l.url === f.url && l.model === f.model)), ...list];
  for (const kind of ['text', 'image']) p[kind] = p[kind] || list.find(f => f.kind === kind) || null;
}
const search = (p, button) => run(button, 'Looking...', async () => { const r = await api('/find', { address: p.address }); found[p.id] = []; take(p, r.found); show(); });
const help = far => el('ul', { className: 'small mu' }, el('li', {}, 'No model program yet? ', link('https://ollama.com/download', 'Ollama'), ' and ', link('https://lmstudio.ai/download', 'LM Studio'), ' are easy ones for chat. llama.cpp works too.'),
  el('li', {}, 'For pictures: a Stable Diffusion web UI started with ', el('code', {}, '--api'), ', or stable-diffusion.cpp\'s server.'),
  far && el('li', {}, 'Let it answer other computers. Ollama: Settings, "Expose Ollama to the network". LM Studio: Developer, "Serve on Local Network". llama.cpp: start it with ', el('code', {}, '--host 0.0.0.0'), '.'), far && el('li', {}, 'That computer\'s firewall may ask for permission the first time.'));
models.leave = async () => { await save(); if (!s.pcs.some(p => p.text || p.image)) throw new Error('Link at least one model first, so that somebody can work here.'); };

// 4. Who talks to whose model
let picked = null;
function connections(body) {
  title(body, 'Connect who talks to whose model', 'Drag from a plug on the left to a model on the right, or tap one and then the other. Tap a connected pair again to unplug it.');
  const grid = el('div', { id: 'wires' }), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const left = el('div', { className: 'left' }, el('h3', {}, 'Who asks')), right = el('div', { className: 'right' }, el('h3', {}, 'Who answers')), ends = {};
  const words = { text: 'Chats', image: 'Pictures' };
  for (const p of s.pcs) {
    const a = el('div', { className: 'node' }, el('b', {}, p.name)), b = el('div', { className: 'node' }, el('b', {}, p.name));
    for (const kind of ['text', 'image']) {
      const to = s.pcs.find(q => q.id === s.wires[p.id][kind]), some = s.pcs.some(q => q[kind]);
      const from = el('button', { className: `port ${kind}${to ? ' on' : ''}`, disabled: !some }, el('span', {}, words[kind], el('small', {}, to ? 'go to ' + to.name : some ? 'not connected' : 'no model yet')), el('i'));
      from.dataset.from = p.id; from.dataset.kind = kind; ends[`from ${p.id} ${kind}`] = from; a.append(from);
      if (p[kind]) {
        const used = s.pcs.some(q => s.wires[q.id][kind] === p.id), at = el('button', { className: `port ${kind}${used ? ' on' : ''}` }, el('i'), el('span', {}, kind === 'text' ? 'Chat model' : 'Image model', el('small', {}, p[kind].model.split('/').pop())));
        at.dataset.to = p.id; at.dataset.kind = kind; ends[`to ${p.id} ${kind}`] = at; b.append(at);
      }
    }
    left.append(a); if (p.text || p.image) right.append(b);
  }
  grid.append(svg, left, right); body.append(grid);
  const plug = e => { const r = e.querySelector('i').getBoundingClientRect(), g = grid.getBoundingClientRect(); return [r.x + r.width / 2 - g.x, r.y + r.height / 2 - g.y]; };
  const wire = ([x, y], [u, v], kind, faint) => { const path = document.createElementNS(svg.namespaceURI, 'path'), c = Math.max(40, (u - x) / 2); path.setAttribute('d', `M${x} ${y}C${x + c} ${y} ${u - c} ${v} ${u} ${v}`); path.setAttribute('stroke', kind === 'text' ? '#43d6a0' : '#b79bff'); if (faint) path.setAttribute('stroke-dasharray', '2 9'); svg.append(path); };
  const draw = (loose) => {
    svg.replaceChildren();
    for (const p of s.pcs) for (const kind of ['text', 'image']) { const a = ends[`from ${p.id} ${kind}`], b = ends[`to ${s.wires[p.id][kind]} ${kind}`]; if (a && b && !(loose && loose.from === a)) wire(plug(a), plug(b), kind); }
    if (loose) wire(plug(loose.from), loose.to, loose.from.dataset.kind, true);
  };
  const pick = from => { picked = from; for (const e of Object.values(ends)) { e.classList.toggle('picked', e === from); e.classList.toggle('can', !!from && !!e.dataset.to && e.dataset.kind === from.dataset.kind); } };
  const connect = (from, to) => { const w = s.wires[from.dataset.from], kind = from.dataset.kind; if (to.dataset.kind !== kind) return pick(null); w[kind] = w[kind] === to.dataset.to && !drag?.moved ? '' : to.dataset.to; picked = null; const y = $('setup').scrollTop; show(); $('setup').scrollTop = y; };
  let drag = null;
  grid.addEventListener('pointerdown', e => { const from = e.target.closest('[data-from]'); if (from && !from.disabled) { drag = { from, x: e.clientX, y: e.clientY, moved: false }; from.setPointerCapture(e.pointerId); } });
  grid.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 8) { drag.moved = true; pick(drag.from); }
    if (drag.moved) { const g = grid.getBoundingClientRect(); draw({ from: drag.from, to: [e.clientX - g.x, e.clientY - g.y] }); }
  });
  const drop = e => {
    if (!drag?.moved) { drag = null; return; }
    const to = e.type === 'pointerup' && document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-to]');
    if (to) connect(drag.from, to); else { pick(null); draw(); }
    setTimeout(() => { drag = null; }); // the click that follows a drag is not a tap
  };
  grid.addEventListener('pointerup', drop); grid.addEventListener('pointercancel', drop);
  grid.addEventListener('click', e => {
    const from = e.target.closest('[data-from]'), to = e.target.closest('[data-to]');
    if (drag?.moved) return;
    if (from && !from.disabled) pick(picked === from ? null : from); else if (to && picked) connect(picked, to);
  });
  picked = null; new ResizeObserver(() => draw()).observe(grid);
  body.append(el('p', { className: 'mu small' }, 'Every picture request is first checked by a chat model, so pictures need a chat model too.'));
}
connections.leave = () => save();

// 5. Phones, tablets and other screens
function screens(body) {
  title(body, 'Watch from your phone or another screen?', 'Linked screens see the live office and can use the chats. Only this computer can change the settings.');
  const set = viewers => run(null, '', async () => { await save({ viewers }); show(); });
  const group = el('div', { role: 'radiogroup' }); group.setAttribute('aria-label', 'Who can watch');
  group.append(choice(s.viewers === 'none', 'Only this computer', 'Nobody else can open the office.', () => set('none')),
    choice(s.viewers === 'tailscale', 'My devices on Tailscale (recommended)', 'Private and encrypted, at home and away. The other device needs the Tailscale app too.', () => set('tailscale')),
    choice(s.viewers === 'wifi', 'Devices on my Wi-Fi', 'Nothing to install, but it is not encrypted. Use it only on a home network you trust.', () => set('wifi')));
  body.append(group);
  if (s.viewers === 'none') return;
  if (s.trouble || !s.base) {
    const url = (s.trouble || '').match(/https:\/\/\S+/)?.[0], linux = /denied|operator|sudo|root/i.test(s.trouble);
    body.append(tell('bad', linux ? el('span', {}, 'Linux wants your permission first. Run this in a terminal, then try again: ', el('code', {}, 'sudo tailscale set --operator=$USER')) : url ? el('span', {}, 'Tailscale asks you to allow this once: ', link(url, 'open its page'), ', then try again.') : s.trouble || 'Tailscale is not connected on this computer. See step 2.'),
      el('button', { className: 'quiet', onclick: async () => { const v = s.viewers; await set('none'); set(v); } }, 'Try again'));
    return;
  }
  const name = el('input', { type: 'text', maxLength: 24, placeholder: 'My phone' }); name.setAttribute('aria-label', 'Name of the screen');
  const add = e => run(e.target, 'Adding...', async () => { s = await api('/screens/add', { name: name.value.trim() || name.placeholder }); show(); });
  body.append(el('div', { className: 'card' }, el('h3', {}, 'Add a screen'), el('p', { className: 'mu small' }, 'Give it a name, then scan its code with the camera of that device, or open its link there. That is all.'), el('div', { className: 'row', style: 'margin-top:10px' }, el('div', { className: 'grow' }, name), el('button', { onclick: add }, 'Add'))));
  const card = (d, extra) => {
    const url = `${s.base}/?key=${d.key}`, canvas = el('canvas'), code = drawQr(canvas, url); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'QR code for ' + d.name);
    return el('div', { className: 'card screen' }, code && canvas, el('div', {}, el('h3', {}, d.name), el('p', { className: 'mu small', style: 'margin-bottom:10px' }, extra), el('div', { className: 'row' }, el('button', { className: 'quiet', onclick: async e => { try { await navigator.clipboard.writeText(url); e.target.textContent = 'Copied'; } catch { prompt('Copy this link:', url); } } }, 'Copy link'),
      !d.address && el('button', { className: 'bad', onclick: e => run(e.target, 'Removing...', async () => { s = await api('/screens/remove', { id: d.id }); show(); }) }, 'Remove'))));
  };
  [...s.devices].reverse().forEach(d => body.append(card(d, 'This code is the key. Show it only to people who may watch and chat. Remove it to shut that screen out.')));
  if (s.pcs.length > 1) body.append(el('h3', { style: 'margin:22px 0 10px' }, 'Your other computers'), ...s.pcs.slice(1).map(p => card(p, 'Open this on that computer. It then uses its own connections from step 4.')));
  body.append(el('details', {}, el('summary', {}, 'Use these connections in other programs'), el('div', { className: 'card' }, el('p', {}, 'Any program that works with an OpenAI-style address can use the office. Each computer gets the models you connected it to.'), el('p', {}, 'Address: ', el('code', {}, s.base + '/v1')), s.pcs.map(p => el('p', { style: 'margin-top:8px' }, `API key for ${p.name}: `, el('code', {}, p.key))))));
  body.append(el('details', {}, el('summary', {}, 'The page does not open on my device'), el('ul', { className: 'mu' }, el('li', {}, 'This computer must be on, with the office open.'), s.viewers === 'tailscale' ? el('li', {}, 'Open the Tailscale app on that device: it must be connected, with the same account.') : el('li', {}, 'Both must be on the same Wi-Fi, and not on its guest network. If this computer\'s firewall asks, allow Python on private networks.'))));
}

// 6. An AdGuard Home that is already there, for who wants it
function blocker(body) {
  title(body, 'Link your ad blocker? (optional)', 'If you run AdGuard Home, the office gets a Shield button: see what was blocked, let a site through for a while, or pause it. If not, skip this step: the office works the same without it.');
  if (s.shield) {
    body.append(el('div', { className: 'card' }, tell('good', 'Linked to ' + s.shield.url), el('button', { className: 'bad', onclick: e => run(e.target, 'Removing...', async () => { s = await api('/shield/unlink', { go: true }); show(); }) }, 'Remove the link')));
  } else {
    const field = (words, type, more) => { const input = el('input', { type, ...more }); return [input, el('label', { style: 'display:block;margin-top:10px' }, el('span', { className: 'mu small' }, words), input)]; };
    const [url, a] = field('Its web address, the one you open its page with', 'text', { placeholder: 'http://192.168.1.5' }), [user, b] = field('Your AdGuard Home name', 'text', { autocomplete: 'off' }), [password, c] = field('Its password', 'password', { autocomplete: 'off' });
    body.append(el('form', { className: 'card', onsubmit: e => { e.preventDefault(); link2(e.submitter); } }, a, b, c, el('p', { className: 'mu small', style: 'margin:12px 0' }, 'The sign-in is kept on this computer only, in the office\'s data folder. The office only changes the blocker when you press one of Shield\'s buttons.'), el('button', {}, 'Link it')));
    const link2 = async button => {
      button.disabled = true; body.querySelector('.tell.bad')?.remove();
      try { s = await api('/shield/link', { url: url.value, user: user.value, password: password.value }); show(); } catch (e) { button.before(tell('bad', e.message)); button.disabled = false; } // what was typed stays
    };
  }
  body.append(el('details', {}, el('summary', {}, 'I do not have one yet'), el('div', { className: 'card' }, el('p', {}, 'AdGuard Home is a free program that blocks ads and trackers for all your devices at once. It needs a computer that is always on.'),
    el('ol', {}, el('li', {}, link('https://github.com/AdguardTeam/AdGuardHome#getting-started', 'Install AdGuard Home'), ' on that computer and go through its own setup.'), el('li', {}, 'With Tailscale: open ', link('https://login.tailscale.com/admin/dns', 'its DNS page'), ', add that computer\'s Tailscale address as a global nameserver and switch on "Override DNS servers".'), el('li', {}, 'Come back here and link it.')),
    tell('', 'If that computer is off, your devices cannot open websites until it is back, or until you remove the nameserver on that same page.'))));
}

// 7. Does it all work?
function finish(body) {
  title(body, first ? 'One last check' : 'Check the connections', 'The office sends a real hello along every chat connection.');
  const card = el('div', { className: 'card' }); body.append(card);
  for (const p of s.pcs) {
    const to = s.pcs.find(q => q.id === s.wires[p.id].text), dot = el('span', { className: 'dot' }), said = el('span', { className: 'grow mu' }, to ? 'Waiting...' : 'No chat model connected. That is fine if you meant it.');
    card.append(el('div', { className: 'row', style: 'padding:9px 0' }, dot, el('b', { style: 'min-width:130px' }, p.name), said));
    if (to) { said.classList.add('busy'); said.textContent = `Asking ${to.name}...`; api('/check', { desk: p.id }).then(r => { dot.className = 'dot on'; said.textContent = `${r.by} answered in ${r.seconds} s`; }, e => { dot.className = 'dot warn'; said.textContent = e.message; }).finally(() => said.classList.remove('busy')); }
  }
  for (const p of s.pcs.filter(p => p.image)) card.append(el('p', { className: 'mu small' }, `${p.name}'s image model is linked. Try it with /image and a description in a chat.`));
  if (first) body.append(el('p', { className: 'mu' }, 'You can come back to all of this with the Settings button at the bottom of the office.'));
  else body.append(el('button', { className: 'quiet', onclick: show }, 'Check again'));
}
finish.leave = button => run(button, 'Opening...', async () => { await save({ done: true }); leave(); });
