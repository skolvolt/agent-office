// What the people do when their desk has no work: walk to the things in the room, use them, and take in parcels.
// The room is measured in desks: x runs down-right, y down-left, z up.
export const DEPTH = 1.25, AISLE = 1.05, FRONT = 1.35, BENCH = -0.65, TILE = 0.75;
const LANE = 1.02, STAND = 0.77, NEAR = TILE / 3, FIRST = [-0.775, 0.02], ROOM = [0.75, 0.38, 0.9];
const KITCHEN = 0, COOLER = 2, BOX = 0xc79a63;

const stand = ([x, y]) => [x + ROOM[0] / 2, y + 0.65];
const footprint = ([x, y]) => [x, x + ROOM[0], y, y + ROOM[1]];
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The parts of the room that matter for walking. solid: [x, x2, y, y2] nobody can walk through; need: where people must be able to go. */
export class Map {
  constructor(front, right, sections, solid, need) { Object.assign(this, { front, right, sections, solid, need }); }
  get door() { return [-1, this.front + LANE]; }
  get bench() { return [BENCH + 0.35, this.front + STAND]; }
  get size() { return [Math.floor((this.right - 0.05 - FIRST[0]) / NEAR) + 1, Math.floor((this.front + 1.6 - FIRST[1]) / NEAR) + 1]; }
  point(n) { const w = this.size[0]; return [FIRST[0] + (n % w) * NEAR, FIRST[1] + Math.floor(n / w) * NEAR]; }
  open() {
    const gap = 0.07, [w, h] = this.size;
    return Array.from({ length: w * h }, (_, n) => {
      const [x, y] = this.point(n);
      return !this.solid.some(s => x > s[0] - gap && x < s[1] + gap && y > s[2] - gap && y < s[3] + gap);
    });
  }
  nearest(open, to) {
    let best = 0, least = Infinity;
    open.forEach((o, n) => { const d = o ? far(this.point(n), to) : Infinity; if (d < least) { least = d; best = n; } });
    return best;
  }
  /** For every point that can be reached, the one before it on the way from the start. */
  search(open, start) {
    const [w, h] = this.size, before = new Array(open.length).fill(-1), next = [start];
    before[start] = start;
    for (let i = 0; i < next.length; i++) {
      const n = next[i], x = n % w, y = Math.floor(n / w);
      for (const m of [x > 0 ? n - 1 : -1, x + 1 < w ? n + 1 : -1, y > 0 ? n - w : -1, y + 1 < h ? n + w : -1])
        if (m >= 0 && open[m] && before[m] < 0) { before[m] = n; next.push(m); }
    }
    return before;
  }
  path(from, to) {
    const open = this.open(), start = this.nearest(open, from), before = this.search(open, start), way = [to];
    for (let n = this.nearest(open, to); before[n] >= 0; n = before[n]) { way.push(this.point(n)); if (n === start) break; }
    return way.reverse();
  }
  spot([x, y]) { return [FIRST[0] - NEAR / 2 + x * NEAR, this.front + 0.12 + y * NEAR]; }
  with(at) { return new Map(this.front, this.right, this.sections, [...this.solid, footprint(at)], [...this.need, stand(at)]); }
  /** Whether a thing can stand on a tile without being in something or shutting anyone in. */
  fits(tile) {
    const at = this.spot(tile), [x, x2, y, y2] = footprint(at);
    if (this.solid.some(s => x < s[1] - 0.01 && x2 > s[0] + 0.01 && y < s[3] - 0.01 && y2 > s[2] + 0.01)) return false;
    if (x < FIRST[0] - NEAR || x2 > this.right || y < -ROOM[1] - 0.01 || stand(at)[1] > this.front + 1.6) return false;
    const map = this.with(at), open = map.open(), reached = map.search(open, map.nearest(open, map.door));
    return map.need.every(to => { const n = map.nearest(open, to); return reached[n] >= 0 && far(map.point(n), to) < 0.3; });
  }
  /** Where a thing stands: two beside every aisle, or else the first tile with room; null if there is none. */
  place(n) {
    const s = n < 2 ? 0 : Math.floor(n / 2), tries = [];
    if (this.sections[s]) tries.push([Math.ceil((this.sections[s][0] - 0.25 - this.spot([0, 0])[0]) / NEAR - 0.01) + 3 * (n % 2), 0]);
    else tries.push([6, 0]);
    for (const y of [0, 3, -3, -6, -9]) for (let x = 0; x < this.right / NEAR + 4; x++) tries.push([x, y]);
    return tries.find(t => this.fits(t)) || null;
  }
}

function walk(p, left) {
  while (p.route.length) {
    const next = p.route[0], dx = next[0] - p.at[0], dy = next[1] - p.at[1], d = Math.hypot(dx, dy);
    if (d > 0.001) p.facing = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)];
    if (d > left) { p.at = [p.at[0] + dx / d * left, p.at[1] + dy / d * left]; return false; }
    left -= d; p.at = next; p.route.shift();
  }
  return true;
}

const cup = n => n === KITCHEN ? 0xffffff : n === COOLER ? 0x9fd0dc : null;
const chance = n => Math.floor(Math.random() * Math.max(n, 1));

export class Life {
  constructor(decor = []) {
    this.all = [...firstItems(), ...readItems(decor)].slice(0, 9);
    this.items = []; this.people = []; this.courier = this.parcel = null; this.suppliesIn = 40; this.key = '';
  }
  /** agents: [{key, state}], seats: [[agent, [x, y]]] */
  step(dt, room, agents, seats) {
    this.layOut(room);
    this.sit(agents, seats);
    this.deliveries(dt);
    this.people.forEach(p => this.person(p, dt, agents));
  }
  layOut(room) {
    const key = JSON.stringify([room.right, room.front, room.sections, room.solid]);
    if (key === this.key) return;
    let map = room;
    this.items = this.all.filter((item, n) => {
      const tile = map.place(n);
      if (tile) { item.at = map.spot(tile); map = map.with(item.at); }
      return tile;
    });
    this.key = key; this.map = map;
    // The desks moved: everyone starts again from their own chair
    this.people = []; this.courier = this.parcel = null;
  }
  sit(agents, seats) {
    const here = new Set(agents.filter(a => a.state === 'working' || a.state === 'idle').map(a => a.key));
    for (const p of this.people) if (!here.has(p.key)) this.putBack(p);
    this.people = this.people.filter(p => here.has(p.key));
    for (const [i, seat] of seats) {
      const a = agents[i];
      if (here.has(a.key) && !this.people.some(p => p.key === a.key))
        this.people.push({ key: a.key, at: seat, seat, facing: [0, -1], holds: null, says: '', walking: false, route: [], plan: 'seated', n: 0, wait: 3 + chance(8) });
    }
  }
  putBack(p) { if (this.parcel && (p.plan === 'carrying' || p.plan === 'unpacking')) this.parcel.waiting = true; }
  go(p, to, plan, says = '') { p.route = this.map.path(p.at, to); p.plan = plan; p.says = says; }
  using(p) {
    if (p.plan !== 'using') return null;
    const { use, at: [x, y] } = this.items[p.n];
    return [use, [x + ROOM[0] / 2, y + (use === 'sit' || use === 'hide' ? ROOM[1] / 2 : use === 'roll' ? 0.65 : 0.5)]];
  }
  deliveries(dt) {
    const c = this.courier;
    if (c) {
      if (!walk(c, dt)) return;
      if (c.leaving) this.courier = null;
      else { c.leaving = true; c.route = this.map.path(c.at, this.map.door); if (this.parcel) this.parcel.waiting = true; }
      return;
    }
    this.suppliesIn -= dt;
    if (this.parcel || this.suppliesIn > 0 || !this.items.length) return;
    this.suppliesIn = 150 + chance(150);
    this.parcel = { to: Math.min([KITCHEN, COOLER][chance(2)], this.items.length - 1), waiting: false };
    this.courier = { at: this.map.door, facing: [1, 0], leaving: false, route: this.map.path(this.map.door, this.map.bench) };
  }
  person(p, dt, agents) {
    const works = q => agents.some(a => a.key === q.key && a.state === 'working'), working = works(p);
    const free = q => (q.plan === 'seated' || q.plan === 'using') && !works(q);
    if (this.parcel?.waiting && !this.people.some(q => q.plan === 'toParcel') && this.people.find(free) === p) {
      p.holds = null; this.go(p, this.map.bench, 'toParcel', 'Fetching a parcel');
    }
    if (working && p.plan !== 'seated' && p.plan !== 'home') { this.putBack(p); p.holds = null; this.go(p, p.seat, 'home', 'Back to work!'); }
    p.walking = !walk(p, dt * (working ? 1.9 : 1));
    if (p.walking) return;
    p.wait -= dt;
    if (p.plan === 'seated') {
      if (working) p.wait = 4;
      else if (p.wait <= 0) {
        const busy = this.people.filter(q => q.plan === 'toItem' || q.plan === 'using').map(q => q.n);
        const left = this.items.map((_, n) => n).filter(n => !busy.includes(n));
        if (left.length) { p.n = left[chance(left.length)]; this.go(p, stand(this.items[p.n].at), 'toItem'); }
      }
    } else if (p.plan === 'toItem') {
      Object.assign(p, { plan: 'using', facing: [0, -1], says: this.items[p.n].line, wait: 6 + (p.n % 3) * 1.5, holds: cup(p.n) });
    } else if (p.plan === 'using' && p.wait <= 0) this.go(p, p.seat, 'home');
    else if (p.plan === 'toParcel') {
      if (!this.parcel?.waiting) return this.go(p, p.seat, 'home');
      this.parcel.waiting = false; p.holds = BOX;
      this.go(p, stand(this.items[this.parcel.to].at), 'carrying', 'Bringing supplies');
    } else if (p.plan === 'carrying') Object.assign(p, { plan: 'unpacking', wait: 4, facing: [0, -1], says: 'Restocking' });
    else if (p.plan === 'unpacking' && p.wait <= 0) { p.holds = null; this.parcel = null; this.go(p, p.seat, 'home'); }
    else if (p.plan === 'home') Object.assign(p, { plan: 'seated', facing: [0, -1], holds: null, says: '', wait: 8 + chance(20) });
  }
}

/** The kitchenette (coffee machine and sink) and the water cooler. A block: from, to, colour, shape. */
function firstItems() {
  const white = 0xe9ece6, grey = 0x9aa8a4, dark = 0x26332f, wood = 0xb98a5a, r = 'round';
  const item = (name, line, blocks) => ({ name, line, use: 'reach', at: [0, 0], blocks });
  return [
    item('coffee machine', 'Making coffee', [[[0, 0, 0], [.75, .36, .38], white], [[0, 0, .38], [.75, .38, .42], wood], [[.1, .05, .42], [.42, .18, .8], dark, r],
      [[.1, .18, .42], [.42, .3, .45], grey, r], [[.22, .2, .45], [.3, .28, .54], 0xffffff, r], [[.1, .14, .68], [.42, .3, .8], 0xb23a3a, r],
      [[.53, .08, .42], [.62, .17, .53], 0x4f8a86, r], [[.63, .19, .42], [.72, .28, .53], 0xf2c14b, r]]),
    item('kitchen sink', 'Washing a cup', [[[0, 0, 0], [.72, .36, .38], white], [[0, 0, .38], [.72, .38, .42], wood], [[.1, .07, .42], [.46, .31, .43], grey, r],
      [[.26, .06, .43], [.32, .12, .58], 0xd6e2e2, r], [[.26, .08, .55], [.32, .22, .59], 0xd6e2e2, r], [[.55, .1, .42], [.67, .22, .5], 0xb5651d, r],
      [[.52, .07, .47], [.7, .25, .65], 0x4f9a4f, 'ball']]),
    item('water cooler', 'Getting some water', [[[.22, .06, 0], [.5, .32, .5], white], [[.32, .31, .34], [.4, .36, .41], 0x4f8a86, r],
      [[.24, .07, .5], [.48, .31, .74], 0x9fd0dc, r], [[.24, .07, .64], [.48, .31, .84], 0x9fd0dc, 'ball']]),
  ];
}

/** The things in decor.json; anything that does not fit or make sense is left out. */
export function readItems(all) {
  if (!Array.isArray(all)) return [];
  return all.flatMap(v => {
    const blocks = (v.blocks || []).slice(0, 40).map(b => [b.slice(0, 3), b.slice(3, 6), parseInt(String(b[6]).replace('#', ''), 16), b[7]]);
    const good = blocks.length && v.name && v.line && blocks.every(([a, c, color]) => color >= 0 && [0, 1, 2].every(i => a[i] >= 0 && a[i] < c[i] && c[i] <= ROOM[i] + 0.001));
    return good ? [{ name: String(v.name).slice(0, 28), line: String(v.line).slice(0, 32), use: v.use || 'reach', at: [0, 0], blocks: backToFront(blocks, b => b) }] : [];
  });
}

/** The order to draw things in, so that nearer ones cover the ones behind. Those inside each other keep their order. */
export function backToFront(things, place) {
  const left = things.map(t => [t, place(t)]), done = [];
  const before = (a, b) => [0, 1, 2].some(i => a[1][1][i] <= b[1][0][i] + 0.001);
  const behind = (j, i) => { const first = before(left[j], left[i]), after = before(left[i], left[j]); return first || after ? first && !after : j < i; };
  while (left.length) {
    const next = left.findIndex((_, i) => left.every((_, j) => i === j || !behind(j, i)));
    done.push(left.splice(Math.max(next, 0), 1)[0][0]);
  }
  return done;
}
