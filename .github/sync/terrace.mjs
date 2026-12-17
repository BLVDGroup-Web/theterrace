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
  for (const r of FOOD) r.secs.forEach(sc => {
    sc.i.forEach(it => {
      if (it[5]) it[5].forEach(sub => out.push({ rest: r.id, sec: sc.t, kind: 'sub', name: sub[0], ref: sub, list: it[5], parent: it, sc, r }));
      else out.push({ rest: r.id, sec: sc.t, kind: 'dish', name: it[0], ref: it, list: sc.i, sc, r });
    });
    if (sc.tb) sc.tb.r.forEach(row => out.push({ rest: r.id, sec: sc.t, kind: 'table', name: row[0], ref: row, cols: sc.tb.c, list: sc.tb.r, sc, r }));
  });
  return out;
}

const clone = x => JSON.parse(JSON.stringify(x));

// Note where a dish sits, so it can go back in the same place later.
export function parkDish(FOOD, t) {
  const before = (list, x) => { const i = list.indexOf(x); return i > 0 ? list[i - 1][0] : null; };
  const secTpl = clone({ ...t.sc, i: [] }); delete secTpl.tb;
  const ri = FOOD.indexOf(t.r), si = t.r.secs.indexOf(t.sc);
  return {
    kind: t.kind, item: clone(t.ref), after: before(t.list, t.ref),
    rest: t.r.id, restTpl: clone({ ...t.r, secs: [] }), restAfter: ri > 0 ? FOOD[ri - 1].id : null,
    sec: t.sc.t, secTpl, secAfter: si > 0 ? t.r.secs[si - 1].t : null,
    tbTpl: t.kind === 'table' ? clone({ ...t.sc.tb, r: [] }) : null,
    group: t.kind === 'sub' ? clone([...t.parent.slice(0, 5), []]) : null,
    groupAfter: t.kind === 'sub' ? before(t.sc.i, t.parent) : null
  };
}

// Put a parked dish back where it was.
export function restoreDish(FOOD, k) {
  const ins = (list, x, after) => { const i = after == null ? 0 : list.findIndex(y => y[0] === after) + 1; list.splice(i > 0 || after == null ? i : list.length, 0, x); };
  let r = FOOD.find(r => r.id === k.rest);
  if (!r) { r = clone(k.restTpl); r.secs = []; FOOD.splice(FOOD.findIndex(x => x.id === k.restAfter) + 1, 0, r); }
  let sc = r.secs.find(s => s.t === k.sec);
  if (!sc) { sc = clone(k.secTpl); sc.i = []; r.secs.splice(r.secs.findIndex(s => s.t === k.secAfter) + 1, 0, sc); }
  const ref = clone(k.item);
  if (k.kind === 'table') { if (!sc.tb) sc.tb = clone(k.tbTpl); ins(sc.tb.r, ref, k.after); }
  else if (k.kind === 'sub') {
    let g = sc.i.find(it => it[5] && it[0] === k.group[0]);
    if (!g) { g = clone(k.group); ins(sc.i, g, k.groupAfter); }
    ins(g[5], ref, k.after);
  } else ins(sc.i, ref, k.after);
  return ref;
}

// Take a dish off the Terrace; empty groups, sections and restaurants go with it.
export function removeDish(FOOD, t) {
  t.list.splice(t.list.indexOf(t.ref), 1);
  if (t.kind === 'sub' && !t.parent[5].length) t.sc.i.splice(t.sc.i.indexOf(t.parent), 1);
  if (t.kind === 'table' && !t.sc.tb.r.length) delete t.sc.tb;
  if (!t.sc.i.length && !t.sc.tb) t.r.secs.splice(t.r.secs.indexOf(t.sc), 1);
  if (!t.r.secs.length) FOOD.splice(FOOD.indexOf(t.r), 1);
}
