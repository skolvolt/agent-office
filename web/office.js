// Draws the office. The room is measured in desks: x runs down-right, y down-left, z up.
import { AISLE, BENCH, DEPTH, FRONT, Life, Map, TILE, backToFront } from './life.js';

const EDGE = 0.38, LOUNGE = 0.95, WALL = 1.85, TOP = 1.1, OFFICE = 1.95;
const CARPET = 0x5c9a5f, INK = 0x1f4a4d, CASE = 0xe4e6dc, DARK = 0x10181a, AMBER = 0xffa826;
const BUNS = [0x8a5a2c, 0x9a3f22];
const OFFICES = ['CEO', 'MANAGER'];
const FONT = 'Consolas, Menlo, "DejaVu Sans Mono", monospace';
const STEP = 100; // milliseconds between two pictures

const css = c => '#' + c.toString(16).padStart(6, '0');
const shade = (c, p) => [16, 8, 0].reduce((all, s) => all + (Math.min(255, Math.floor((c >> s & 255) * p / 100)) << s), 0);
const looks = i => [
  [0x3566a8, 0x8a4a9a, 0x2f8f8a, 0xb8433a, 0x5a6672, 0xd08a2e, 0x4a7f4a][i % 7],
  [0x3a2a20, 0x8a5a2c, 0x1f1f24, 0xb8b2a8, 0x9a3f22][i % 5],
  [0xe8b896, 0x8d5a3b, 0xf0cdb0][i % 3]];

// Which lamps of a character are on in each of its five rows; 3 lamps wide unless it says otherwise
const S5 = [7, 4, 7, 1, 7], GLYPHS = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1], 5: S5, 6: [7, 4, 7, 5, 7], 7: [7, 1, 1, 1, 1], 8: [7, 5, 7, 5, 7],
  9: [7, 5, 7, 1, 7], A: [2, 5, 7, 5, 5], B: [6, 5, 6, 5, 6], C: [7, 4, 4, 4, 7], D: [6, 5, 5, 5, 6], E: [7, 4, 7, 4, 7], F: [7, 4, 7, 4, 4], G: [15, 8, 11, 9, 15, 4],
  H: [5, 5, 7, 5, 5], I: [7, 2, 2, 2, 7], J: [1, 1, 1, 5, 7], K: [5, 5, 6, 5, 5], L: [4, 4, 4, 4, 7], M: [17, 27, 21, 17, 17, 5], N: [9, 13, 11, 9, 9, 4], O: [7, 5, 5, 5, 7],
  P: [7, 5, 7, 4, 4], Q: [15, 9, 9, 11, 15, 4], R: [6, 5, 6, 5, 5], S: S5, T: [7, 2, 2, 2, 2], U: [5, 5, 5, 5, 7], V: [5, 5, 5, 5, 2], W: [17, 17, 21, 21, 10, 5],
  X: [5, 5, 2, 5, 5], Y: [5, 5, 2, 2, 2], Z: [7, 1, 2, 4, 7], '/': [1, 1, 2, 4, 4], '.': [0, 0, 0, 0, 1, 1], '%': [25, 26, 4, 11, 19, 5], '-': [0, 0, 7, 0, 0],
  ':': [0, 1, 0, 1, 0, 1], '&': [12, 18, 13, 18, 13, 5], "'": [1, 1, 0, 0, 0, 1], '+': [0, 2, 7, 2, 0], '!': [1, 1, 1, 0, 1, 1], ' ': [0, 0, 0, 0, 0] };
const glyph = c => GLYPHS[c] || GLYPHS[' '];
const wideOf = c => glyph(c)[5] || 3;
const dots = s => [...s].reduce((n, c) => n + wideOf(c) + 1, 0) - 1;
/** Capitals without accents, as the displays show them. */
export const lamps = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

export const short = n => n < 1e3 ? `${n}` : n < 999500 ? `${Math.round(n / 1e3)}K` : n < 999.5e6 ? `${(n / 1e6).toFixed(1)}M` : `${(n / 1e9).toFixed(1)}B`;
export const worked = s => s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const pad = n => String(n).padStart(2, '0');

/** Where the room sits in the picture: the glass offices, then one block of desks per section. */
export class Room {
  constructor(seats, count, w, h) {
    const staff = range(count, s => seats.flatMap((a, i) => a.section === s && a.office == null ? [i] : []));
    const wide = rows => staff.map(s => Math.ceil(Math.max(s.length, 2) / rows));
    const size = rows => [OFFICE + wide(rows).reduce((a, b) => a + b, 0) + (count - 1) * AISLE, rows * DEPTH + FRONT];
    const spanOf = rows => size(rows)[0] + size(rows)[1] + LOUNGE + 3 * EDGE;
    let rows = 2;
    for (let r = 3; r <= Math.max(2, ...staff.map(s => s.length)); r++) if (spanOf(r) < spanOf(rows)) rows = r;
    const cols = wide(rows), [sx, sy] = size(rows), span = spanOf(rows);
    this.desks = OFFICES.map((_, o) => ({ at: [0, o * DEPTH], agent: seats.findIndex(a => a.office === o), office: o }));
    this.sections = [];
    let x = OFFICE;
    staff.forEach((who, s) => {
      for (let i = 0; i < cols[s] * rows; i++) this.desks.push({ at: [x + i % cols[s], Math.floor(i / cols[s]) * DEPTH], agent: who[i] ?? -1, office: null });
      this.sections.push([x, x + cols[s]]);
      x += cols[s] + AISLE;
    });
    this.desks.sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0]);
    this.unit = Math.min(w / span, h / (span / 2 + WALL)) * 0.97;
    this.left = w / 2 - (sx - sy + EDGE - LOUNGE) / 2 * this.unit;
    this.top = (h - (span / 2 + WALL) * this.unit) / 2 + (WALL + (LOUNGE + EDGE) / 2) * this.unit;
    this.front = sy - FRONT; this.size = [sx, sy];
  }
  at([x, y, z]) { return [this.left + (x - y) * this.unit, this.top + ((x + y) / 2 - z) * this.unit]; }
  get seats() { return this.desks.filter(d => d.agent >= 0).map(d => [d.agent, [d.at[0] + 0.5, d.at[1] + 0.8]]); }
  get map() {
    const solid = [[-0.92, -0.65, 0.1, 1.0], [-0.62, -0.34, 1.3, 1.58], [BENCH, BENCH + 0.6, this.front + 0.12, this.front + 0.42]];
    for (const { at: [x, y], office } of this.desks)
      if (office != null) solid.push([x - 0.15, x + 1.12, y - 0.08, y + 0.9], [x - 0.35, x - 0.1, y - 0.08, y + 1.3], [x - 0.15, x + 1.12, y + 1.15, y + 1.3]); // the desk and its glass
      else solid.push([x, x + 1, y, y + 0.9]);
    const map = new Map(this.front, this.size[0] + EDGE, this.sections, solid, []);
    map.need = [map.door, map.bench, ...this.desks.map(d => [d.at[0] + 0.5, d.at[1] + 0.8])];
    return map;
  }
  /** The desk nearest to a click, if it is near one. */
  hit(x, y) {
    let best = null, least = this.unit * 0.8;
    for (const d of this.desks) {
      const [cx, cy] = this.at([d.at[0] + 0.5, d.at[1] + 0.5, 0.5]), far = Math.hypot(cx - x, cy - y);
      if (far < least) { least = far; best = d; }
    }
    return best;
  }
}

class Art {
  constructor(g, room) { this.g = g; this.room = room; }
  rect(x, y, w, h, color) { this.g.fillStyle = css(color); this.g.fillRect(x, y, w, h); }
  trace(points) {
    const g = this.g;
    g.beginPath();
    points.forEach(([x, y], i) => i ? g.lineTo(Math.round(x) + 0.5, Math.round(y) + 0.5) : g.moveTo(Math.round(x) + 0.5, Math.round(y) + 0.5));
  }
  fill(points, color, line) {
    this.trace(points); this.g.closePath();
    this.g.fillStyle = css(color); this.g.fill();
    this.g.strokeStyle = css(line); this.g.stroke();
  }
  outlined(corners, color, line) { this.fill(corners.map(c => this.room.at(c)), color, line); }
  quad(corners, color) { this.outlined(corners, color, shade(color, 25)); }
  patch(corners, color) { this.outlined(corners, color, color); }
  veil(corners, color, strength) {
    this.trace(corners.map(c => this.room.at(c))); this.g.closePath();
    this.g.globalAlpha = strength / 255; this.g.fillStyle = css(color); this.g.fill(); this.g.globalAlpha = 1;
  }
  /** A block from one corner to the opposite one; only its three visible sides are drawn. */
  block([x, y, z], [x2, y2, z2], color) {
    this.quad([[x, y, z2], [x2, y, z2], [x2, y2, z2], [x, y2, z2]], color);
    this.quad([[x, y2, z2], [x2, y2, z2], [x2, y2, z], [x, y2, z]], shade(color, 88));
    this.quad([[x2, y, z2], [x2, y2, z2], [x2, y2, z], [x2, y, z]], shade(color, 74));
  }
  flat(points) { const r = this.room; return points.map(([u, v]) => [r.left + u * r.unit, r.top + v * r.unit]); }
  /** Fills the space from one corner to the opposite one with a block, something round or a ball. */
  shape(a, b, color, kind) {
    if (kind !== 'round' && kind !== 'ball') return this.block(a, b, color);
    const half = [0, 1, 2].map(i => (b[i] - a[i]) / 2), mid = [0, 1, 2].map(i => (b[i] + a[i]) / 2), line = shade(color, 25);
    if (kind === 'ball') {
      const [w, d, h] = half, l = Math.hypot(w, d), m = (w * w - d * d) / 2 / l, n = Math.sqrt(l * l / 4 + h * h - m * m), u = mid[0] - mid[1], v = (mid[0] + mid[1]) / 2 - mid[2];
      for (const [size, percent] of [[1, 74], [0.8, 88], [0.45, 100]]) { // lit from above on the left
        const away = 1 - size, c = shade(color, percent);
        this.fill(this.flat(range(16, i => {
          const s = Math.sin(i * Math.PI / 8), k = Math.cos(i * Math.PI / 8);
          return [u + size * l * k - away * l * 0.45, v + size * (m * k + n * s) - away * n * 0.6];
        })), c, size === 1 ? line : c);
      }
      return;
    }
    const r = Math.min(half[0], half[1]);
    const ring = (i, z) => { // from the right of the window along the front to the left, then back behind
      const t = (i * 30 - 45) * Math.PI / 180, s = Math.sin(t), c = Math.cos(t);
      const x = mid[0] + Math.sign(c) * (half[0] - r) + r * c, y = mid[1] + Math.sign(s) * (half[1] - r) + r * s;
      return [x - y, (x + y) / 2 - z];
    };
    const all = this.flat([...range(7, i => ring(i, a[2])), ...range(7, i => ring(i + 6, b[2]))]);
    this.fill(all, shade(color, 74), line);
    this.fill(this.flat([...range(4, i => ring(i + 3, a[2])), ...range(4, i => ring(6 - i, b[2]))]), shade(color, 88), shade(color, 88));
    this.fill(this.flat(range(12, i => ring(i, b[2]))), color, shade(color, 60));
    this.trace([...all, all[0]]); this.g.strokeStyle = css(line); this.g.stroke();
  }
  shadow([x, x2, y, y2]) { this.veil([[x, y, 0], [x2 + 0.07, y, 0], [x2 + 0.07, y2 + 0.05, 0], [x, y2 + 0.05, 0]], 0x0b2a1c, 75); }
  roundShadow([x, y], r) { this.veil(range(12, i => [x + 0.03 + r * Math.cos(i * Math.PI / 6), y + 0.02 + r * Math.sin(i * Math.PI / 6), 0]), 0x0b2a1c, 85); }

  /** The beacon on the monitor of a desk that waits for the user: once round in 1.5 s. Keep it slower than two a second: faster flashing can cause seizures. */
  beacon([dx, dy], up, tick) {
    const x = dx + 0.5, y = dy + 0.22, z = TOP + up;
    const turn = (off, r, h) => { const t = (tick * STEP % 1500) / 1500 * Math.PI * 2 + off; return [x + r * Math.cos(t), y + r * Math.sin(t), z + h]; };
    const part = ([x, y, z], r, high, color, kind) => this.shape([x - r, y - r, z], [x + r, y + r, z + high], color, kind);
    const beam = () => this.veil([[x, y, z + 0.11], turn(-0.45, 0.3, 0.11), turn(0, 0.33, 0.11), turn(0.45, 0.3, 0.11)], AMBER, 120);
    const [lx, ly] = turn(0, 1, 0), behind = lx + ly < x + y;
    if (up > 0) part([x, y, TOP], 0.025, up, 0x8f9a94, 'round');
    this.veil([[dx + 0.25, dy + 0.15, TOP], [dx + 0.75, dy + 0.15, TOP], [dx + 0.75, dy + 0.35, TOP], [dx + 0.25, dy + 0.35, TOP]], AMBER, 60);
    part([x, y, z], 0.09, 0.04, 0x3c4541, 'round');
    if (behind) beam();
    part([x, y, z + 0.03], 0.075, 0.16, 0xd97f10, 'ball');
    if (!behind) { part(turn(0, 0.035, 0.07), 0.035, 0.08, 0xfff0b8, 'ball'); beam(); }
  }
  /** A pane of glass standing between two points of the floor, with a metal frame and a glint. */
  glass([x, y], [x2, y2], height) {
    const at = (a, z) => [x + (x2 - x) * a, y + (y2 - y) * a, z * height];
    this.veil([at(0, 1), at(1, 1), at(1, 0), at(0, 0)], 0xbfeaf0, 70);
    for (const [a, b] of [[0.2, 0.32], [0.38, 0.42]]) this.veil([at(a + 0.2, 1), at(b + 0.2, 1), at(b, 0), at(a, 0)], 0xffffff, 90);
    this.trace([at(0, 0), at(0, 1), at(1, 1), at(1, 0), at(0, 0)].map(c => this.room.at(c)));
    this.g.strokeStyle = '#d6e2e2'; this.g.stroke();
  }
  /** A flat shape on the back wall, or on the left wall (where `a` runs along y). */
  onWall(left, [a, b, z, z2], color, line) {
    const at = (v, z) => left ? [-LOUNGE, v, z] : [v, -EDGE, z];
    this.outlined([at(a, z2), at(b, z2), at(b, z), at(a, z)], color, line);
  }

  wallsAndFloor(company) {
    const room = this.room, x = room.size[0] + EDGE, y = room.size[1] + EDGE, e = -EDGE, l = -LOUNGE, thick = 0.1;
    const steps = (from, to, by) => range(Math.ceil((to - from) / by), i => [i, from + i * by, Math.min(from + (i + 1) * by, to)]);
    const floor = ([x, x2, y, y2], color) => this.patch([[x, y, 0], [x2, y, 0], [x2, y2, 0], [x, y2, 0]], color);
    // The building has thickness: the slab under the floor and the tops and ends of the walls
    this.quad([[l - thick, y, 0], [x, y, 0], [x, y, -0.12], [l - thick, y, -0.12]], 0x9aa7a0);
    this.quad([[x, e - thick, 0], [x, y, 0], [x, y, -0.12], [x, e - thick, -0.12]], 0x7c8983);
    this.quad([[l - thick, y, WALL], [l, y, WALL], [l, y, 0], [l - thick, y, 0]], 0xb3bdb7);
    this.quad([[x, e - thick, WALL], [x, e, WALL], [x, e, 0], [x, e - thick, 0]], 0x96a39c);
    this.quad([[l - thick, e - thick, WALL], [x, e - thick, WALL], [x, e, WALL], [l, e, WALL]], 0x47605a);
    this.quad([[l - thick, e - thick, WALL], [l, e, WALL], [l, y, WALL], [l - thick, y, WALL]], 0x3b524c);
    // One green carpet, darker under each section
    floor([l, x, e, y], CARPET);
    for (const [a, b] of room.sections) floor([a - 0.12, b + 0.12, -0.14, room.front + 0.02], shade(CARPET, 86));
    OFFICES.forEach((_, o) => floor([-0.15, 1.15, o * DEPTH - 0.08, o * DEPTH + 1.1], 0xb9c4b4));
    // One light square in the middle of every tile that things can stand on
    const first = e + (((room.front + 0.295 - e) % TILE) + TILE) % TILE;
    for (const [, x0] of steps(l + 0.225, x - 0.4, TILE)) for (const [, y0] of steps(first, y - 0.3, TILE)) {
      const mx = x0 + 0.2, my = y0 + 0.2;
      if (mx > -0.4 && mx < 1.4 && my < room.front + 0.1) continue;
      const color = my < room.front && room.sections.some(s => mx > s[0] - 0.12 && mx < s[1] + 0.12) ? 0x5a9660 : 0x6dab6e;
      floor([x0, x0 + 0.4, y0, y0 + 0.4], color);
      floor([x0, x0 + 0.4, y0, y0 + 0.012], shade(color, 112));
      floor([x0, x0 + 0.012, y0, y0 + 0.4], shade(color, 112));
      floor([x0 + 0.12, x0 + 0.28, y0 + 0.12, y0 + 0.28], shade(color, 106));
    }
    // Woven specks, always in the same places
    for (const [i, x0] of steps(l + 0.05, x - 0.05, 0.17)) for (const [j, y0] of steps(e + 0.05, y - 0.05, 0.17)) {
      const n = (i * 7919 + j * 104729) % 11, ax = x0 + n % 3 * 0.04, ay = y0 + n % 5 * 0.025;
      if (n < 4 && !(ax > -0.2 && ax < 1.2 && ay < room.front - 0.05)) {
        const [px, py] = room.at([ax, ay, 0]);
        this.rect(Math.floor(px), Math.floor(py), 2, 1, n < 2 ? 0x4c8650 : 0x78b678);
      }
    }
    // A mat at the way out
    floor([l + 0.06, l + 0.42, y - 0.92, y - 0.28], 0x2f3b38);
    floor([l + 0.1, l + 0.38, y - 0.88, y - 0.32], 0x43534e);
    // Bare white panels, with a fluted grey one now and then
    for (const [left, from, to] of [[true, e, y], [false, l, x]]) {
      const white = left ? 0xd3dad4 : 0xe6ebe5, low = left ? 0x9db5ad : 0xabc2ba;
      this.onWall(left, [from, to, 0, WALL], white, 0x8f9a94);
      for (const [i, a, b] of steps(from, to, 0.62)) {
        this.onWall(left, [a, b, 0.09, WALL - 0.12], white, 0xc3cbc5);
        this.onWall(left, [a + 0.012, a + 0.014, 0.12, WALL - 0.14], shade(white, 103), shade(white, 103));
        this.onWall(left, [a, b, 0.09, 0.5], low, shade(low, 82));
        this.onWall(left, [a + 0.07, b - 0.07, 0.17, 0.42], shade(low, 107), shade(low, 88));
        if (i % 5 === 3) for (const [j, c, d] of steps(a, b, 0.062)) this.onWall(left, [c, d, 0.09, WALL - 0.12], [0xaeb8b3, 0xbec7c2][j % 2], 0xa3ada8);
      }
      // The edge of the low ceiling, light panels and all, and their light on the wall
      for (const [i, a, b] of steps(from, to, 0.31)) this.onWall(left, [a, b, WALL - 0.12, WALL], i % 2 ? 0xb7c1bb : 0xffffff, 0x98a39d);
      for (const [i, a, b] of steps(from, to, 0.31)) if (i % 2 === 0) for (const [down, strength] of [[0.16, 70], [0.34, 45]]) {
        const at = (v, z) => left ? [l, v, z] : [v, e, z];
        this.veil([at(a, WALL - 0.13), at(b, WALL - 0.13), at(b, WALL - 0.13 - down), at(a, WALL - 0.13 - down)], 0xffffff, strength);
      }
      this.onWall(left, [from, to, 0.5, 0.53], 0xf4f7f3, 0x8fa39b);
      this.onWall(left, [from, to, 0, 0.09], 0x56706a, 0x3a4f4a);
      this.onWall(left, [from, to, 0.075, 0.08], 0x8aa39c, 0x8aa39c);
    }
    for (const [d, strength] of [[0.3, 16], [0.12, 26]]) {
      this.veil([[l, e, WALL], [l + d, e, WALL], [l + d, e, 0], [l, e, 0]], 0x24403a, strength);
      this.veil([[l, e, WALL], [l, e + d, WALL], [l, e + d, 0], [l, e, 0]], 0x24403a, strength);
      this.veil([[l, e, 0], [x, e, 0], [x, e + d, 0], [l, e + d, 0]], 0x0b2a1c, strength + 14);
      this.veil([[l, e, 0], [l + d, e, 0], [l + d, y, 0], [l, y, 0]], 0x0b2a1c, strength + 14);
    }
    // The open way out: white corridor after white corridor
    const d = y - 0.95;
    [0x5f6b65, 0xc4cdc8, 0xd3dad6, 0xe2e7e4, 0xf4f6f4, 0xffffff].forEach((color, i) => {
      const m = [0, 0.05, 0.12, 0.18, 0.23, 0.27][i];
      this.onWall(true, [d + m, d + 0.7 - m, m * 0.7, 1.2 - m], color, 0x9aa59f);
    });
    // A door with nothing written on it, a landscape, and two certificates
    this.onWall(false, [-0.85, -0.33, 0, 1.12], 0x8f9a94, 0x5f6b65);
    this.onWall(false, [-0.81, -0.37, 0, 1.08], 0xf7f9f6, 0xb7c1bb);
    this.onWall(false, [-0.46, -0.41, 0.48, 0.52], 0x5f6b65, 0x3c4541);
    this.onWall(true, [0.3, 1.12, 0.92, 1.5], 0x5a3d28, 0x2e2018);
    this.onWall(true, [0.35, 1.07, 0.97, 1.45], 0x9fd3e6, 0x3a2a1e);
    this.onWall(true, [0.36, 1.06, 0.98, 1.17], 0xf0d9a8, 0xf0d9a8);
    this.onWall(true, [0.5, 0.58, 1.33, 1.4], 0xfff2b8, 0xfff2b8);
    const hill = (a, b, top, color) => this.patch([[l, a, 0.98], [l, a * 0.6 + b * 0.4, top], [l, a * 0.4 + b * 0.6, top - 0.03], [l, b, 0.98]], color);
    hill(0.55, 1.06, 1.33, 0x6f9a94); hill(0.36, 0.85, 1.22, 0x4f7f62);
    for (const a of [0.32, 0.78]) {
      this.onWall(false, [a, a + 0.34, 1.24, 1.52], 0x2f4a45, 0x16302e);
      this.onWall(false, [a + 0.035, a + 0.305, 1.275, 1.485], 0xfbf7e8, 0xd9d2b8);
      for (const z of [1.43, 1.39, 1.35]) this.onWall(false, [a + 0.08, a + 0.26, z, z + 0.005], 0xa9a48e, 0xa9a48e);
      this.onWall(false, [a + 0.21, a + 0.25, 1.29, 1.32], 0xd0503f, 0x8f2f24);
    }
    // An air vent above the last section, clear of the company's name
    const vent = x - 0.85;
    this.onWall(false, [vent, vent + 0.6, 1.36, 1.56], 0xc3cdc7, 0x7f8b85);
    for (let i = 0; i < 4; i++) this.onWall(false, [vent + 0.04, vent + 0.56, 1.39 + i * 0.04, 1.402 + i * 0.04], 0x5f6b65, 0x5f6b65);
    for (const [a] of room.sections) this.onWall(false, [a, a + 1.2, 0.84, 0.85], INK, INK);
    for (const { at: [a, b] } of room.desks) { this.shadow([a, a + 1, b + 0.03, b + 0.6]); this.roundShadow([a + 0.5, b + 0.82], 0.17); }
    this.shadow([-0.92, -0.65, 0.1, 1]);
    this.shadow([BENCH, BENCH + 0.6, room.front + 0.12, room.front + 0.42]);
    // A low cabinet with files on it, and one chair for waiting
    this.block([-0.92, 0.1, 0], [-0.65, 1, 0.3], 0xe9ece6);
    for (const [v, color] of [[0.18, INK], [0.32, 0x4f8a86], [0.46, INK]]) this.block([-0.87, v, 0.3], [-0.71, v + 0.1, 0.44], color);
    this.shape([-0.51, 1.41, 0], [-0.45, 1.47, 0.14], 0x8f9a94, 'round');
    this.shape([-0.62, 1.3, 0.14], [-0.34, 1.58, 0.22], 0x24473a, 'round');
    this.shape([-0.64, 1.31, 0.2], [-0.56, 1.57, 0.5], 0x24473a, 'round');
    this.sign(company, 1.3, vent - 0.15);
  }

  /** The company's name on the back wall between two points, in raised letters beside its mark, a cube. */
  sign(company, from, to) {
    const room = this.room, s = 0.16, text = lamps(company).trim(), drawn = [...text].every(c => GLYPHS[c]);
    const most = (to - from - 0.5) * room.unit; // what the letters may take
    const k = Math.max(1, Math.min(Math.round(room.unit * 0.052), Math.floor(most / Math.max(dots(text), 1))));
    const size = Math.min(0.26 * room.unit, drawn ? Infinity : most / [...company].length);
    const wide = (drawn ? dots(text) * k : this.measure(company, size)) / room.unit;
    const x = (from + to) / 2 - (wide + 0.45) / 2 + 0.15, z = 1.47;
    const at = (dx, dz) => [x + dx * s, -EDGE, z + dz * s], c = at(0, 0), r = at(0.9, 0.5), l = at(-0.9, 0.5);
    this.quad([at(0, 1), r, c, l], 0x9cc5bd);
    this.quad([l, c, at(0, -1), at(-0.9, -0.5)], 0x4f8a86);
    this.quad([c, r, at(0.9, -0.5), at(0, -1)], INK);
    const start = x + 0.3;
    if (!drawn) return this.onFace([start, -EDGE, z + size / room.unit / 2], () => this.text(company, 0, 0, most, size * 1.4, size, INK)); // letters without lamps
    const [px, py] = room.at([start, -EDGE, z + 2.5 * k / room.unit]).map(Math.round);
    // Two colours: from the second word on, or from halfway
    const space = text.indexOf(' '), cut = space > 0 ? space : Math.ceil(text.length / 2);
    for (const [off, a, b] of [[1, 0xaebbb4, 0xaebbb4], [0, INK, 0x4f9a94]]) {
      this.marquee([px + off, py + off], false, k, text.slice(0, cut), a);
      const across = (dots(text.slice(0, cut)) + 1) * k;
      this.marquee([px + across + off, py + across / 2 + off], false, k, text.slice(cut), b);
    }
  }
  /** Lamps in the shape of `s`, each `k` pixels wide, following the slant of the wall; only the columns from `from`, `many` of them. */
  marquee([x, y], left, k, s, color, from = 0, many = Infinity, line = 0) {
    this.g.fillStyle = css(color);
    let col = -from;
    for (const c of s) {
      const rows = glyph(c), w = wideOf(c);
      if (col + w >= 0 && col < many) for (let row = 0; row < 5; row++) for (let i = 0; i < w; i++)
        if (rows[row] >> (w - 1 - i) & 1 && col + i >= 0 && col + i < many) {
          const across = (col + i) * k;
          this.g.fillRect(Math.round(x + across), Math.round(y + row * k + (left ? -across : across) / 2), k - line, k - line);
        }
      col += w + 1;
    }
  }
  lamps(at, left, k, s, color) { this.marquee(at, left, k, s, color, 0, Infinity, k > 3 ? 1 : 0); }
  /** The casing of a display hanging from a corner, and that corner in pixels. `left`: it faces like the left wall. */
  display([x, y, z], left, size) {
    const unit = this.room.unit, [w, h] = size.map(v => v / unit), m = Math.max(unit * 0.035, 1) / unit;
    const at = (a, down) => left ? [x, y - a, z - down] : [x + a, y, z - down];
    if (left) this.block([x - 0.06, y - w, z - h], [x, y, z], CASE); else this.block([x, y - 0.06, z - h], [x + w, y, z], CASE);
    this.quad([at(m, m), at(w - m, m), at(w - m, h - m), at(m, h - m)], DARK);
    return this.room.at([x, y, z]).map(Math.round);
  }
  signs(agents) {
    const room = this.room, k = Math.max(1, Math.round(room.unit * 0.035));
    let wide = dots('EXIT') * k + 4 * k;
    let [x, y] = this.display([-LOUNGE + 0.06, room.size[1] + EDGE - 0.6 + wide / room.unit / 2, 1.56], true, [wide, 9 * k]);
    this.lamps([x + 2 * k, y + k], true, k, 'EXIT', 0x5ff08c);
    wide = (dots('00 WORKING') + 8) * k;
    [x, y] = this.display([room.size[0] + EDGE + 0.06, -EDGE + 0.25 + wide / room.unit, -0.16], true, [wide, 29 * k]);
    [['working', 'WORKING', 0x8ff0e6], ['idle', 'IDLE', 0xf2c14b], ['finished', 'DONE', 0x7fa8a6]].forEach(([state, word, color], i) => {
      const n = `${agents.filter(a => a.state === state).length}`, down = y + (4 + i * 8) * k;
      let across = (4 + dots('00') - dots(n)) * k;
      this.lamps([x + across, down - across / 2], true, k, n, color);
      across = (4 + dots('00 ')) * k;
      this.lamps([x + across, down - across / 2], true, k, word, color);
    });
  }
  /** The time now, and when Claude's limit starts again. */
  clock(usage, beat) {
    const room = this.room, now = new Date(), left = usage && Math.max(0, usage.resets - now / 1000), m = left && Math.floor(left / 60);
    const time = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const rows = [[time(now), 3, 0x7df0b0]];
    if (usage) rows.push([beat % 40 < 20 ? 'RESET' : m < 60 ? `${m}M` : `${Math.floor(m / 60)}H${pad(m % 60)}M`, 2, 0xb98a3a], [time(new Date(usage.resets * 1000 + 30000)), 3, 0xffb63d]);
    const k = Math.max(1, Math.round(room.unit * 0.052)), size = n => Math.max(1, Math.floor(k * n / 3)), edge = 2 * k, inner = dots('00:00') * k;
    const high = rows.reduce((h, r) => h + 5 * size(r[1]), 0) + (rows.length > 1 ? 5 * edge - k : 2 * edge);
    const [px, py] = this.display([-LOUNGE + 0.06, room.size[1] + EDGE - 1.03, 1.62], true, [inner + 2 * edge, high]);
    let down = edge;
    for (const [s, n, color] of rows) {
      const across = edge + (inner - dots(s) * size(n)) / 2;
      this.lamps([px + across, py + down - across / 2], true, size(n), s, color);
      down += 5 * size(n) + edge * 1.5;
    }
  }
  /** How much of Claude's limit is used: a long bar on the wall. */
  meter(usage) {
    const room = this.room, x = room.sections[0][0] + 1.35, x2 = room.sections[1][0] - 0.2, unit = room.unit, k = Math.max(1, Math.round(unit * 0.035));
    const [px, py] = this.display([x, -EDGE + 0.06, 0.84 + 9 * k / unit], false, [(x2 - x) * unit, 9 * k]);
    let wide = Math.floor((x2 - x) * unit) - 4 * k;
    const color = p => p > 85 ? 0xe8503f : p > 60 ? 0xf2b632 : 0x3fd07a;
    if (wide > 70) { // a short bar has no room for the number
      const s = `${usage.used}%`, across = 2 * k + wide - dots(s) * k;
      this.lamps([px + across, py + 2 * k + across / 2], false, k, s, color(usage.used));
      wide -= (dots('100%') + 2) * k;
    }
    for (let i = 0; i < 30; i++) {
      const a = 2 * k + Math.floor(wide * i / 30), b = 2 * k + Math.floor(wide * (i + 1) / 30), c = color((i + 1) * 100 / 30), on = usage.used > 0 && i * 100 < usage.used * 30;
      for (let n = a; n < b - (b - a > 2 ? 1 : 0); n++) this.rect(px + n, Math.round(py + 2 * k + n / 2), 1, 5 * k, on ? c : shade(c, 22));
    }
  }

  office([dx, dy], o, desk) {
    const l = dx - 0.15, r = dx + 1.15, back = dy - 0.08, front = dy + 1.1;
    this.glass([l, back], [r, back], o ? 0.55 : 1.4);
    this.glass([l, front], [l, back], 1.4);
    desk();
    this.block([dx + 0.12, dy + 0.29, TOP], [dx + 0.88, dy + 0.35, TOP + 0.19], [0xf2c14b, 0x9fd8d2][o]);
    this.glass([r, dy + 0.7], [r, back], 0.55); // open at the front, to walk out
    this.glass([l, front], [r, front], 0.55);
  }
  desk([dx, dy], i, state, away, tick) {
    const thing = (a, b, color, kind) => this.shape([a[0] + dx, a[1] + dy, a[2]], [b[0] + dx, b[1] + dy, b[2]], color, kind);
    // Dividers, then the desk
    thing([0, .03, 0], [1, .08, .53], 0x24604a); thing([-.01, .02, .53], [1.01, .09, .56], 0x6fa58c);
    thing([-.02, .03, 0], [.03, .6, .43], 0x24604a); thing([-.03, .03, .43], [.04, .61, .46], 0x6fa58c);
    thing([.06, .12, 0], [.1, .56, .24], 0xe4e8e4); thing([.9, .12, 0], [.94, .56, .24], 0xe4e8e4);
    thing([.68, .16, .02], [.89, .53, .24], 0xc9d3cd);
    const front = (a, b, z, z2, y) => [[dx + a, dy + y, z2], [dx + b, dy + y, z2], [dx + b, dy + y, z], [dx + a, dy + y, z]];
    for (const z of [.05, .145]) { this.quad(front(.7, .87, z, z + .08, .53), 0xe9eee9); this.patch(front(.76, .81, z + .045, z + .05, .53), 0x4c5a55); }
    thing([.04, .1, .24], [.96, .58, .255], 0xb98a5a); thing([.04, .1, .255], [.96, .58, .28], 0xf6f7f2);
    // Terminal
    thing([.08, .15, .28], [.92, .35, TOP], 0xe4e6dc);
    const working = state === 'working', idle = state === 'idle', screen = working ? 0x0b3a52 : idle ? 0x33434b : 0x14191c, t = TOP - .03;
    for (let n = 0; n < 3; n++) { const v = dy + .19 + n * .045; this.patch([[dx + .28, v, TOP], [dx + .72, v, TOP], [dx + .72, v + .004, TOP], [dx + .28, v + .004, TOP]], 0xa8aca0); }
    for (let n = 0; n < 6; n++) { const v = .55 + n * .07; this.patch([[dx + .92, dy + .19, v], [dx + .92, dy + .31, v], [dx + .92, dy + .31, v - .01], [dx + .92, dy + .19, v - .01]], 0x75796f); }
    this.quad(front(.11, .89, .33, t, .35), screen);
    this.patch(front(.13, .87, t - .024, t - .02, .35), shade(screen, 170));
    this.veil([[dx + .55, dy + .35, t], [dx + .75, dy + .35, t], [dx + .47, dy + .35, .33], [dx + .27, dy + .35, .33]], 0xffffff, 16);
    this.patch(front(.46, .54, .3, .31, .35), 0x8d9187);
    this.patch(front(.84, .87, .298, .312, .35), working ? 0x3fe07a : idle ? 0xf2b632 : 0x6b2f2a);
    if (working) this.veil([[dx + .1, dy + .36, .28], [dx + .9, dy + .36, .28], [dx + .8, dy + .57, .28], [dx + .2, dy + .57, .28]], 0x58c8f0, 70);
    thing([.31, .41, .28], [.67, .53, .295], 0x5f7a86);
    for (let row = 0; row < 3; row++) for (let key = 0; key < 8; key++) {
      const x = dx + .33 + key * .041, y = dy + .425 + row * .034;
      this.patch([[x, y, .295], [x + .022, y, .295], [x + .022, y + .014, .295], [x, y + .014, .295]], 0xdfe9ec);
    }
    // What people keep on their desk, different from one to the next
    const own = Math.floor(dx * 3 + dy * 4);
    thing([.73, .43, .28], [.79, .51, .31], 0xe4e8e4, 'ball');
    if (own % 4 === 0) { thing([.76, .19, TOP], [.86, .29, TOP + .08], 0xc8693a, 'round'); thing([.73, .16, TOP + .06], [.89, .32, TOP + .21], 0x4fa35a, 'ball'); }
    if (own % 4 === 1) for (const [z, off, color] of [[0, 0, 0xb8433a], [.045, .015, 0x3f6fa8], [.085, -.01, 0xe0a83a]]) thing([.7 + off, .18, TOP + z], [.88 + off, .29, TOP + z + .04], color);
    if (own % 4 === 2) { // a rubber duck to talk to
      thing([.74, .18, TOP], [.86, .28, TOP + .09], 0xf5cc3a, 'ball'); thing([.785, .2, TOP + .07], [.86, .275, TOP + .15], 0xf5cc3a, 'ball');
      thing([.81, .27, TOP + .1], [.84, .29, TOP + .115], 0xe8772e);
    }
    thing([.84, .43, .28], [.915, .505, .36], [0xd0503f, 0xf6f7f2, 0x3f8f8a, 0xe0a83a, 0x5b6fb0][own % 5], 'round');
    thing([.855, .445, .36], [.9, .49, .361], 0x4a2f20, 'round');
    // Chair, with someone in it unless the agent has finished or is on a break
    thing([.4, .7, 0], [.6, .9, .03], 0x3c4541, 'round'); thing([.47, .77, .03], [.53, .83, .16], 0x8f9a94, 'round'); thing([.36, .66, .16], [.64, .94, .21], 0x26332f, 'round');
    if ((working || idle) && !away) {
      const [suit, hair, skin] = looks(i);
      for (const [x, turn] of [[.33, 0], [.61, 1]]) // hands type in turn while working and hang down when idle
        if (working) {
          const up = tick % 2 === turn ? .04 : 0;
          thing([x, .54, .31 + up], [x + .07, .8, .38 + up], suit, 'round'); thing([x, .47, .31 + up], [x + .07, .54, .38 + up], skin, 'ball');
        } else thing([x, .76, .18], [x + .07, .83, .48], suit, 'round');
      thing([.38, .72, .21], [.62, .88, .46], suit, 'round'); thing([.38, .72, .38], [.62, .88, .54], suit, 'ball');
      thing([.42, .71, .52], [.58, .87, .69], skin, 'ball'); thing([.41, .73, .55], [.59, .9, .73], hair, 'ball');
      if (BUNS.includes(hair)) thing([.45, .85, .66], [.55, .95, .77], hair, 'ball');
      else if (working) { thing([.42, .79, .725], [.58, .82, .745], 0x2b3236); thing([.385, .76, .59], [.425, .84, .68], 0x2b3236, 'ball'); thing([.575, .76, .59], [.615, .84, .68], 0x2b3236, 'ball'); }
    }
    thing([.37, .89, .24], [.63, .95, .42], 0x2f403b, 'round');
    this.patch(front(.42, .58, .36, .37, .95), 0x5d776e);
  }
  /** Someone standing, walking or using a thing, seen from the front, the back or the side. */
  person([x, y], facing, [suit, hair, skin], step, holds, using, beat) {
    if (using === 'roll') return this.rolling([x, y], [suit, hair, skin], beat);
    const inside = using === 'sit' || using === 'hide', [fx, fy] = inside ? [0, 1] : facing, side = fx !== 0, near = fx + fy > 0;
    const up = using === 'hide' ? [.08, .2, .3, .3, .3, .3, .3, .2][beat % 8] : 0;
    const put = (a, f, z, color, kind) => { // `a` runs across the shoulders and `f` forwards
      if (!near) f = [-f[1], -f[0]];
      const [xs, ys] = side ? [f, a] : [a, f];
      this.shape([x + xs[0], y + ys[0], z[0] + up], [x + xs[1], y + ys[1], z[1] + up], color, kind);
    };
    const reaches = holds != null || using === 'reach' || using === 'water';
    const hands = () => {
      if (holds != null) { const box = holds === 0xc79a63, w = box ? .12 : .035; put([-w, w], [.14, .14 + 2 * w], [.38, .38 + (box ? .2 : .08)], holds, box ? '' : 'round'); }
      if (using === 'water') { const z = [.3, .22, .14][beat % 3]; put([-.02, .01], [.32, .35], [z, z + .06], 0x9fd0dc, 'ball'); put([-.06, .06], [.16, .28], [.4, .52], 0xf2c14b, 'round'); }
    };
    const arm = (a, turn) => {
      if (reaches) { const z = .43 + (using === 'reach' && beat % 2 === turn ? .05 : 0); put(a, [0, .2], [z, z + .07], suit, 'round'); put(a, [.17, .24], [z, z + .07], skin, 'ball'); }
      else { put(a, [-.035, .035], [.26, .33], skin, 'ball'); put(a, [-.035, .035], [.3, .54], suit, 'round'); }
    };
    if (!near) hands();
    if (!inside) [[-.1, -.01], [.01, .1]].forEach((a, leg) => {
      const s = step != null && step % 2 === leg ? .07 : 0;
      put(a, [-.05 + s, .05 + s], [.04, .28], shade(suit, 58), 'round'); put(a, [-.05 + s, .075 + s], [0, .055], 0x241f1d, 'round');
    });
    arm([-.17, -.1], 0);
    put([-.12, .12], [-.08, .08], [.25, .5], suit, 'round');
    const bend = using === 'lean' && beat % 12 < 8 ? .07 : 0;
    put([-.12, .12], [-.08 + bend, .08 + bend], [.42, .59], suit, 'ball');
    if (near && !inside) { put([-.03, .03], [.08, .084], [.5, .55], 0xf4f4ee); put([-.004, .004], [.084, .086], [.33, .49], shade(suit, 60)); put([-.09, .09], [.084, .086], [.27, .29], 0x2a211c); }
    arm([.1, .17], 1);
    const head = (a, f, z, color) => put([-a, a], f.map(f => f + bend * 2), z.map(z => z - bend / 2), color, 'ball');
    if (near) {
      head(.09, [-.1, .07], [.59, .78], hair); head(.08, [-.07, .08], [.56, .73], skin); head(.085, [-.09, .075], [.68, .78], hair);
      for (const a of [[-.045, -.02], [.02, .045]]) put(a, [.07, .072], [.63, .655], 0x1f1f24);
      put([-.014, .014], [.072, .074], [.598, .602], shade(skin, 62));
      hands();
    } else { head(.08, [-.07, .08], [.56, .73], skin); head(.09, [-.1, .07], [.59, .78], hair); }
    if (BUNS.includes(hair)) head(.05, near ? [-.13, -.03] : [-.15, -.05], [.74, .84], hair);
    if (using === 'sit') for (const a of [[-.1, -.01], [.01, .1]]) { put(a, [.04, .24], [.2, .29], 0x26332f, 'round'); put(a, [.16, .25], [.02, .26], 0x26332f, 'round'); }
  }
  /** Someone on their back on the floor, going to and fro over a roller. */
  rolling([x, y], [suit, hair, skin], beat) {
    const to = [-.06, 0, .06, 0][beat % 4], put = ([a, b], [c, d], [e, f], color, kind) => this.shape([x + a, y + c, e], [x + b, y + d, f], color, kind);
    put([-.41 + to, -.24 + to], [-.08, .08], [.1, .27], hair, 'ball'); put([-.36 + to, -.2 + to], [-.07, .07], [.11, .27], skin, 'ball');
    put([-.08, .06], [-.17, .17], [0, .13], 0x00b894, 'ball'); put([-.22 + to, .14 + to], [-.11, .11], [.1, .24], suit, 'round');
    for (const c of [-.1, .02]) { put([.08 + to, .28], [c, c + .08], [.12, .21], 0x26332f, 'round'); put([.22, .31], [c, c + .08], [0, .2], 0x26332f, 'round'); }
    put([-.18 + to, .08 + to], [.1, .16], [.13, .19], suit, 'round'); put([.05 + to, .12 + to], [.1, .16], [.13, .2], skin, 'ball');
  }

  /** Runs `draw` with its origin at a point of a wall or screen that faces down-left, slanted to lie flat on it. */
  onFace(corner, draw) { const g = this.g; g.save(); g.transform(1, 0.5, 0, 1, ...this.room.at(corner)); draw(); g.restore(); }
  measure(s, size) { this.g.font = `600 ${size}px ${FONT}`; return this.g.measureText(s).width; }
  /** Writes text in a box, over as many lines as fit, and returns the height it used. */
  text(s, x, y, w, h, size, color, wrap = false, centre = false) {
    const g = this.g, high = size * 1.2, most = wrap ? Math.max(1, Math.floor(h / high)) : 1, lines = [''];
    if (!s || h < size * 0.9) return 0;
    g.font = `600 ${size}px ${FONT}`; g.fillStyle = css(color); g.textBaseline = 'top'; g.textAlign = centre ? 'center' : 'left';
    const fits = t => g.measureText(t).width <= w;
    for (let word of s.split(/(?<=[\s\-/])/)) {
      if (!fits((lines.at(-1) + word).trimEnd()) && lines.at(-1)) lines.push('');
      while (!fits(word.trimEnd()) && word.length > 1) { // longer than a line: broken where it ends
        let n = word.length - 1; while (n > 1 && !fits(word.slice(0, n))) n--;
        lines[lines.length - 1] = word.slice(0, n); lines.push(''); word = word.slice(n);
      }
      lines[lines.length - 1] += word;
    }
    if (lines.length > most) { lines.length = most; let end = lines[most - 1].trimEnd(); while (end && !fits(end + '…')) end = end.slice(0, -1); lines[most - 1] = end + '…'; }
    lines.forEach((t, i) => g.fillText(t.trimEnd(), centre ? x + w / 2 : x, y + i * high + size * 0.1));
    return lines.length * high;
  }
  /** Says what someone is doing, above their head. */
  caption(at, s, color) {
    const [px, py] = this.room.at(at).map(Math.round), size = Math.max(11, Math.min(24, this.room.unit * 0.1)), w = Math.round(this.measure(s, size) + size), h = Math.round(size * 1.5), x = Math.round(px - w / 2), y = py - h;
    for (const [edge, c] of [[4, 0x0a1516], [2, 0x4f8a86], [0, 0x12292b]]) {
      this.rect(x - edge, y, w + 2 * edge, h, c); this.rect(x, y - edge, w, h + 2 * edge, c);
      this.rect(px - 4 - edge / 2, y + h, 8 + edge, 4 + edge, c); this.rect(px - 1 - edge / 2, y + h + 4, 2 + edge, 4 + edge, c);
    }
    this.text(s, x, y + h / 2 - size * 0.55, w, h, size, color, false, true);
  }
  screen([dx, dy], a, tick) {
    const unit = this.room.unit, w = .74 * unit, h = (TOP - .36) * unit, size = Math.max(7, Math.min(26, .09 * unit)), small = size * .9;
    const [label, bright, soft, now] = { working: ['WORKING', 0xffffff, 0x8ff0e6, a.now + (tick % 4 < 2 ? ' _' : '')], idle: ['IDLE', 0xd0d8dc, 0xa3b0b6, 'Waiting'], off: ['OFF', 0x939da2, 0x7b858a, 'Not running'], finished: ['FINISHED', 0x939da2, 0x7b858a, 'Desk is free'] }[a.state];
    this.onFace([dx + .14, dy + .35, TOP - .045], () => {
      let y = this.text(label, 0, 0, w, h, small, soft);
      y += this.text(a.task, 0, y, w, Math.min(size * 4, h - y - size), size, bright, true) + size / 8;
      this.text(now, 0, y, w, h - y, small, soft, h - y >= small * 3);
    });
  }
  /** The numbers of every desk and, passing by below them, those of the whole office, on a long display along the front edge. */
  board(stats, h, tick) {
    const room = this.room, desks = stats?.desks || [];
    if (!desks.length) return;
    const sum = key => desks.reduce((n, d) => n + (d[key] || 0), 0);
    const lines = [[['DESK', 'TOK/S', 'READ', 'WROTE', 'TOTAL', 'JOBS', 'WORKED'], 0xf2c14b], ...desks.map(d =>
      [[lamps(d.desk), d.speed > 0 ? d.speed.toFixed(0) : '-', short(d.read), short(d.wrote), short(d.total), `${d.jobs}`, worked(d.busy).toUpperCase()], d.busy > 0 ? 0x8ff0e6 : 0x5fa39d])];
    const best = desks.reduce((a, b) => b.busy > a.busy ? b : a);
    const facts = lamps(`TODAY  ${short(sum('wrote'))} TOKENS WRITTEN  -  ${sum('jobs')} JOBS DONE  -  ${worked(sum('busy'))} WORKED  -  EMPLOYEE OF THE DAY: ${best.desk}${stats.graphics ? '  -  ' + stats.graphics : ''}`);
    const gap = 7, edge = 4, columns = range(7, c => Math.max(...lines.map(l => dots(l[0][c])))), inner = columns.reduce((a, b) => a + b, 0) + 6 * gap;
    const wide = inner + 2 * edge, high = (lines.length + 1) * 8 + 2 * edge, x = -LOUNGE + .25, y = room.size[1] + EDGE + .06, z = -.16;
    // The largest lamps with which it stays in the window and is no longer than the floor
    const k = [8, 7, 6, 5, 4, 3, 2, 1].find(k => x + wide * k / room.unit < room.size[0] + EDGE && room.at([x + wide * k / room.unit, y, z - high * k / room.unit])[1] < h - 4);
    if (!k) return;
    const [px, py] = this.display([x, y, z], false, [wide * k, high * k]), at = (col, row) => [px + col * k, py + row * k + col * k / 2];
    lines.forEach(([line, color], i) => {
      let col = edge;
      line.forEach((s, c) => { this.lamps(at(col + (c ? columns[c] - dots(s) : 0), edge + i * 8), false, k, s, color); col += columns[c] + gap; }); // numbers line up on the right
    });
    this.marquee(at(edge, edge + lines.length * 8 + 3), false, k, facts, 0xffb63d, tick % (dots(facts) + inner) - inner, inner, k > 3 ? 1 : 0);
  }
}

/** The live office on a canvas. `data` is what /state says: company, sections, agents, stats, usage. */
export class Office {
  constructor(canvas, decor, onDesk) {
    this.canvas = canvas; this.life = new Life(decor); this.tick = 0;
    this.data = { company: '', sections: ['', ''], agents: [] };
    canvas.addEventListener('click', e => {
      const r = canvas.getBoundingClientRect(), d = this.room?.hit((e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height);
      if (d && onDesk) onDesk(d.agent >= 0 ? this.data.agents[d.agent] : null);
    });
    setInterval(() => { if (!document.hidden && canvas.isConnected && canvas.clientWidth) this.frame(); }, STEP);
  }
  frame() {
    const { canvas } = this, { agents, sections } = this.data, scale = Math.min(devicePixelRatio || 1, 2), w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
    if (w < 50 || h < 50) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const room = this.room = new Room(agents, sections.length, w, h);
    this.tick++;
    this.life.step(STEP / 1000, room.map, agents, room.seats);
    this.draw(canvas.getContext('2d'), room, w, h);
  }
  draw(g, room, w, h) {
    const { agents, sections, stats, usage, company } = this.data, { life, tick } = this, beat = Math.floor(tick * STEP / 250), art = new Art(g, room);
    // The empty room is drawn once and then copied, until desks come or go or the window changes
    const key = JSON.stringify([w, h, room.size, room.sections, company]);
    if (key !== this.key) {
      this.key = key; this.empty = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const back = new Art(this.empty.getContext('2d'), room);
      back.rect(0, 0, w, h, 0x0c1617); back.g.lineWidth = 1; back.g.lineJoin = 'round';
      back.wallsAndFloor(company);
      sections.forEach((name, s) => { const size = .165 * room.unit; back.onFace([room.sections[s][0], -EDGE, 1.12], () => back.text(name, 0, 0, size * 8, size * 2, size, INK)); });
    }
    g.lineWidth = 1; g.lineJoin = 'round';
    g.drawImage(this.empty, 0, 0);
    art.signs(agents); art.clock(usage, beat);
    if (usage) art.meter(usage);
    art.board(stats, h, tick);
    // Everything that stands on the floor and the space it takes, to draw from the back to the front
    const space = (x, x2, y, y2) => [[x, y, 0], [x2, y2, 1]], around = ([x, y]) => space(x - .07, x + .07, y - .07, y + .07), things = [], step = Math.floor(tick / 3);
    for (const { at: [x, y], blocks } of life.items) for (const [a, b] of blocks) if (a[2] < .05) art.shadow([x + a[0], x + b[0], y + a[1], y + b[1]]);
    const about = life.people.filter(p => p.plan !== 'seated').map(p => ({ p, use: life.using(p)?.[0], at: life.using(p)?.[1] || p.at, i: Math.max(0, agents.findIndex(a => a.key === p.key)) }));
    for (const { at } of about) art.roundShadow(at, .15);
    if (life.courier) art.roundShadow(life.courier.at, .15);
    for (const { at, agent, office } of room.desks) {
      const a = agents[agent], [x, y] = at, desk = () => {
        art.desk(at, Math.max(agent, 0), a?.state, about.some(o => o.i === agent), beat);
        if (a?.waiting) art.beacon(at, office != null ? .17 : 0, tick); // above the name plate
      };
      things.push(office != null ? [space(x - .15, x + 1.15, y - .08, y + 1.1), () => art.office(at, office, desk)] : [space(x, x + 1, y, y + .94), desk]);
    }
    things.push([space(BENCH, BENCH + .6, room.front + .12, room.front + .42), () => {
      art.block([BENCH, room.front + .12, 0], [BENCH + .6, room.front + .42, .22], 0xb98a5a);
      if (life.parcel?.waiting) { const x = BENCH + .12, y = room.front + .14; art.block([x, y, .22], [x + .36, y + .26, .46], 0xc79a63); art.block([x + .15, y, .46], [x + .21, y + .26, .465], 0xe8d3ad); }
    }]);
    const draw = ({ p, use, at, i }) => [use === 'roll' ? space(at[0] - .4, at[0] + .32, at[1] - .14, at[1] + .14) : around(at), () => art.person(at, p.facing, looks(i), p.walking ? step : null, p.holds, use, beat)];
    about.filter(o => o.use === 'hide').forEach(o => things.push(draw(o))); // behind the front of what they hide in
    for (const item of life.items) things.push([space(item.at[0], item.at[0] + TILE, item.at[1], item.at[1] + .38), () => {
      for (const [a, b, color, kind] of item.blocks) art.shape([a[0] + item.at[0], a[1] + item.at[1], a[2]], [b[0] + item.at[0], b[1] + item.at[1], b[2]], color, kind);
    }]);
    about.filter(o => o.use !== 'hide').forEach(o => things.push(draw(o)));
    const c = life.courier;
    if (c) things.push([around(c.at), () => art.person(c.at, c.facing, [0xb5651d, 0x5a3410, 0xe8b896], step, c.leaving ? null : 0xc79a63, null, beat)]);
    backToFront(things, t => t[0]).forEach(t => t[1]());
    for (const { at, agent, office } of room.desks) {
      if (agents[agent]) art.screen(at, agents[agent], beat);
      if (office != null) art.onFace([at[0] + .12, at[1] + .35, TOP + .19], () => { const high = .19 * room.unit; art.text(OFFICES[office], 0, high * .1, .76 * room.unit, high, high * .7, 0x12292b, false, true); });
    }
    for (const { p, use, at } of about) if (p.says) art.caption([at[0], at[1], use === 'roll' ? .36 : use === 'hide' ? 1.14 : .84], p.says, 0xffffff);
  }
}
