// Reads and writes the Terrace menu data: drinks (const S in index.html) and food (food.js).
import fs from 'node:fs';
import vm from 'node:vm';

// Find the JS array literal that starts at `const NAME=` and return [start, end) of the literal.
function literalSpan(src, name) {
  const key = `const ${name}=`;
  const at = src.indexOf(key);
  if (at < 0) throw new Error(`${key} not found`);
  let i = at + key.length, depth = 0, q = null;
  const start = i;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') { depth--; if (depth === 0) return [start, i + 1]; }
  }
  throw new Error(`unterminated ${key}`);
}

export function readTerrace(dir) {
  const indexSrc = fs.readFileSync(`${dir}/index.html`, 'utf8');
  const foodSrc = fs.readFileSync(`${dir}/food.js`, 'utf8');
  const [a, b] = literalSpan(indexSrc, 'S');
  const S = vm.runInNewContext('(' + indexSrc.slice(a, b) + ')');
  const [c, d] = literalSpan(foodSrc, 'FOOD');
  const FOOD = vm.runInNewContext('(' + foodSrc.slice(c, d) + ')');
  return { S, FOOD, indexSrc, foodSrc };
}

// Write S back as one block per category, keeping the rest of index.html untouched.
export function writeTerrace(dir, t) {
  const [a, b] = literalSpan(t.indexSrc, 'S');
  const sJs = '[\n' + t.S.map(c => ' ' + JSON.stringify(c)).join(',\n') + '\n]';
  const index = t.indexSrc.slice(0, a) + sJs + t.indexSrc.slice(b);
  const [c, d] = literalSpan(t.foodSrc, 'FOOD');
  const food = t.foodSrc.slice(0, c) + JSON.stringify(t.FOOD) + t.foodSrc.slice(d);
  const changed = [];
  if (index !== t.indexSrc) { fs.writeFileSync(`${dir}/index.html`, index); changed.push('index.html'); }
  if (food !== t.foodSrc) { fs.writeFileSync(`${dir}/food.js`, food); changed.push('food.js'); }
  return changed;
}

// Flat list of every drink on the Terrace, with a pointer back into S.
export function terraceDrinks(S) {
  const out = [];
  S.forEach((cat, ci) => {
    (cat.b || []).forEach((blk, bi) => blk.r.forEach((r, ri) => out.push({ kind: 'row', cat: cat.id, ci, bi, ri, blk: blk.t, name: r[0], ref: r, holder: blk })));
    (cat.wg || []).forEach((g, gi) => g[1].forEach((r, ri) => out.push({ kind: 'card', cat: cat.id, ci, gi, ri, blk: g[0], name: r[1], ref: r, holder: g })));
  });
  return out;
}

// Flat list of every dish on the Terrace (sub-items of grouped cards and table rows included).
export function terraceDishes(FOOD) {
  const out = [];
  for (const r of FOOD) r.secs.forEach((sc, si) => {
    sc.i.forEach((it, ii) => {
      if (it[5]) it[5].forEach((sub, xi) => out.push({ rest: r.id, sec: sc.t, kind: 'sub', name: sub[0], ref: sub, pi: 1, di: 2 }));
      else out.push({ rest: r.id, sec: sc.t, kind: 'dish', name: it[0], ref: it, pi: 1, di: 2 });
    });
    if (sc.tb) sc.tb.r.forEach(row => out.push({ rest: r.id, sec: sc.t, kind: 'table', name: row[0], ref: row, cols: sc.tb.c }));
  });
  return out;
}
