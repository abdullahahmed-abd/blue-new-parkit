// Clips the OpenStreetMap layers of Köln-Ehrenfeld to the area the demo actually uses,
// so the map stays light on a phone. Run: node scripts/build-ground.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = JSON.parse(readFileSync(path.join(root, 'src/world/ehrenfeld.json'), 'utf8'));

// the demo area (metres around the origin): every space, place and the walk-away point sit inside this box, plus a margin
const BOX = { x0: -215, y0: -435, x1: 800, y1: 610 };
const inBox = (x, y) => x >= BOX.x0 && x <= BOX.x1 && y >= BOX.y0 && y <= BOX.y1;

// every layer is a run of subpaths "M x y l dx dy l dx dy ... (z)": absolute start, then relative steps.
// Numbers can touch each other ("M319.1-345"), so they are read with a number pattern, not by spaces.
const NUM = /-?\d*\.?\d+/g;
function clip(d) {
  if (!d) return '';
  const keep = [];
  for (const s of d.split(/(?=M)/)) {
    const nums = s.match(NUM);
    if (!nums || nums.length < 2) continue;
    let x = +nums[0], y = +nums[1];
    let hit = inBox(x, y);
    for (let i = 2; !hit && i + 1 < nums.length; i += 2) {
      x += +nums[i]; y += +nums[i + 1];
      if (inBox(x, y)) hit = true;
    }
    if (hit) keep.push(s);
  }
  return keep.join('');
}

const out = {};
for (const [k, v] of Object.entries(W.draw)) out[k] = clip(v);
writeFileSync(path.join(root, 'src/world/ground.json'), JSON.stringify(out));
for (const k of Object.keys(out)) console.log(k.padEnd(9), String(W.draw[k].length).padStart(7), '->', String(out[k].length).padStart(7));
