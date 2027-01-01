// Draws a link as a QR code. Versions 1 to 5 at the lowest correction level: up to 106 letters, enough for the office's links.
const DATA = [0, 19, 34, 55, 80, 108], CHECK = [0, 7, 10, 15, 20, 26];
const EXP = [1], LOG = [];
for (let i = 1; i < 255; i++) EXP[i] = EXP[i - 1] * 2 ^ (EXP[i - 1] > 127 ? 285 : 0);
EXP.forEach((v, i) => LOG[v] = i);
const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0;

/** Rows of true (dark) and false, or null when the text is too long. */
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)], v = [1, 2, 3, 4, 5].find(v => bytes.length + 2 <= DATA[v]);
  if (!v) return null;
  let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map(b => b.toString(2).padStart(8, '0')).join('') + '0000';
  const data = bits.match(/.{1,8}/g).map(b => parseInt(b.padEnd(8, '0'), 2));
  for (let n = 0; data.length < DATA[v]; n++) data.push(n % 2 ? 17 : 236);
  let gen = [1];
  for (let i = 0; i < CHECK[v]; i++) { const next = [...gen, 0]; gen.forEach((c, j) => next[j + 1] ^= mul(c, EXP[i])); gen = next; }
  const rest = [...data, ...new Array(CHECK[v]).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) gen.forEach((c, j) => rest[i + j] ^= mul(c, f)); }
  bits = [...data, ...rest.slice(data.length)].map(b => b.toString(2).padStart(8, '0')).join('');

  const size = 17 + 4 * v, grid = Array.from({ length: size }, () => new Array(size).fill(null));
  const put = (x, y, dark) => { if (grid[y]?.[x] !== undefined) grid[y][x] = !!dark; };
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); put(cx + x, cy + y, d !== 2 && d !== 4); }
  if (v > 1) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) put(size - 7 + x, size - 7 + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  for (let i = 8; i < size - 8; i++) { grid[6][i] = i % 2 === 0; grid[i][6] = i % 2 === 0; }
  // The format: lowest correction, pattern 0
  let format = 0b01000 << 10;
  for (let i = 14; i >= 10; i--) if (format >> i & 1) format ^= 0b10100110111 << (i - 10);
  format = (0b01000 << 10 | format) ^ 0b101010000010010;
  for (let i = 0; i < 15; i++) {
    const dark = format >> i & 1;
    put(8, i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, dark);
    put(i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i, 8, dark);
  }
  grid[size - 8][8] = true;
  let n = 0, up = true;
  for (let right = size - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) for (const x of [right, right - 1]) {
      const y = up ? size - 1 - i : i;
      if (grid[y][x] === null) grid[y][x] = (bits[n++] === '1') !== ((x + y) % 2 === 0);
    }
  }
  return grid;
}

export function drawQr(canvas, text) {
  const grid = qr(text);
  if (!grid) return false;
  const wide = grid.length + 8, g = canvas.getContext('2d');
  canvas.width = canvas.height = wide * 6;
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#000';
  grid.forEach((row, y) => row.forEach((dark, x) => dark && g.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6)));
  return true;
}
