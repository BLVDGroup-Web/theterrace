// Keeps The Terrace menu in step with the 24 BLVD menu (24blvd.menu.24blvd.com).
//  Drinks: the Terrace mirrors 24 BLVD. Prices and notes follow, new drinks are added
//          next to their neighbours, drinks taken off 24 BLVD are taken off the Terrace.
//  Food:   only the dishes the Terrace already carries. Prices follow 24 BLVD, a dish
//          renamed or re-described on 24 BLVD is renamed or re-described here, and a dish
//          24 BLVD stops selling comes off the Terrace (and goes back in its place if
//          24 BLVD sells it again). New 24 BLVD dishes are not added.
// Usage: node sync.mjs --drinks drinks.html --food food.html --site <repo> --state state.json [--log changes.txt]
import fs from 'node:fs';
import { parseDrinks, parseFood } from './parse.mjs';
import { readTerrace, writeTerrace, terraceDrinks, terraceDishes, parkDish, restoreDish, removeDish } from './terrace.mjs';

const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const site = arg('site') || '.';
const statePath = arg('state');
const log = [];
const say = s => { log.push(s); console.log(s); };
const warn = s => console.log(`::warning::${s}`);

// ---------- text helpers ----------
export const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\blt\b\.?/g, 'l').replace(/&/g, ' and ').replace(/[^a-z0-9%]+/g, ' ').trim();
const nlab = s => String(s || '').toLowerCase().replace(/½/g, '1/2').replace(/\blt\b\.?/g, 'l').replace(/[^a-z0-9/%]+/g, '');
const labEq = (a, b) => { a = nlab(a); b = nlab(b); return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a)); };
const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
const UPPER = /^(XO|VSOP|VS|AOP|AOC|DOC|DOCG|IPA|YR|JW\.?|NV|ML|LT\.?|II|III|IV|[A-Z]?\d[\d.,%A-Z]*)$/;
const SMALL = new Set(['de', 'del', 'di', 'da', 'la', 'le', 'y', 'e', 'of', 'the', 'and', 'con', 'el', 'en', 'a', 'with']);
const smartTitle = s => String(s).trim().split(/\s+/).map((w, i) => {
  const bare = w.replace(/^[(\["'¡¿]+|[)\]"',.:;]+$/g, '');
  if (UPPER.test(bare)) return w;
  const l = w.toLowerCase();
  if (i > 0 && SMALL.has(bare.toLowerCase())) return l;
  return l.replace(/^([(\["'¡¿]*)(\p{L})/u, (m, a, b) => a + b.toUpperCase());
}).join(' ');
const labelTitle = l => cap(String(l).toLowerCase().replace(/\blt\b\.?/g, 'l').replace(/(\d)\s*l\b/g, '$1 L').trim());
const slug = s => norm(s).replace(/%/g, '').trim().replace(/\s+/g, '-');
const pstr = v => Array.isArray(v) ? v.join(' / ') : String(v ?? '');

// How a 24 BLVD drink reads on the Terrace
const priceStr = x => x.prices.filter(p => p.v).map(p => p.l ? `${p.v} / ${p.l.toLowerCase()}` : p.v).join('|');
const descOf = x => x.kind === 'card'   // e.g. sake: "Medium-dry · floral aroma · pairs with …"; bottles without a note get none
  ? (x.d ? [x.tag ? cap(x.tag.toLowerCase()) : '', x.d.toLowerCase().replace(/ & /g, ' and ')].filter(Boolean).join(' · ') : '')
  : (x.d || '');
const labelOf = x => x.kind === 'card' ? (x.tag ? cap(x.tag.toLowerCase()) : '') : (x.d || '').replace(/\.$/, '');

// ---------- drinks ----------
const SKIP_SECS = new Set(['play', 'desserts']);   // desserts live on the Terrace's Food side
// One-time links where the Terrace label deliberately differs from 24 BLVD.
const ALIASES = { 'wine/WHITE WINE/gerard bertrand art de vivre languedoc aop rouge': 'Gerard Bertrand Art de Vivre Languedoc AOP' };

function rowPrices(r) { return r.slice(1).filter(v => typeof v !== 'object'); }
function setRowPrices(r, vals) { const n = rowPrices(r).length; r.splice(1, n, ...vals); }

// Put 24 BLVD prices into a Terrace text row, adding a column to the block if 24 BLVD has a new one.
function fitRow(blk, r, x) {
  const cols = blk.c || [];
  const ps = x.prices;
  let vals;
  if (cols.length <= 1 && ps.length <= 1) vals = [ps[0] ? ps[0].v : ''];
  else {
    vals = cols.map(() => '');
    const taken = new Set(), at = new Map(), free = [];
    for (const p of ps) {
      let i = cols.findIndex((c, j) => !taken.has(j) && nlab(c) === nlab(p.l));
      if (i < 0) i = cols.findIndex((c, j) => !taken.has(j) && labEq(c, p.l));
      if (i >= 0) { taken.add(i); at.set(p, i); vals[i] = p.v; } else free.push(p);
    }
    if (free.length === ps.length && ps.length === cols.length) ps.forEach((p, i) => { vals[i] = p.v; });   // headings worded differently: go by position
    else for (const p of free) {
      if (!p.v) continue;
      // new column goes right after the column of the price listed before it on 24 BLVD
      const prevP = ps.slice(0, ps.indexOf(p)).reverse().find(q => at.has(q));
      const ins = prevP ? at.get(prevP) + 1 : 0;
      blk.c = blk.c || [];
      blk.c.splice(ins, 0, labelTitle(p.l || 'Price'));
      for (const row of blk.r) if (row !== r) { const pv = rowPrices(row); pv.splice(ins, 0, ''); setRowPrices(row, pv); }
      vals.splice(ins, 0, p.v);
      for (const [q, i] of at) if (i >= ins) at.set(q, i + 1);
      at.set(p, ins);
      say(`Drinks: new price column "${labelTitle(p.l)}" in ${blk.t}`);
    }
  }
  const before = rowPrices(r);
  if (JSON.stringify(before) !== JSON.stringify(vals)) { setRowPrices(r, vals); return before; }
  return null;
}

function pruneColumns(S) {
  for (const cat of S) for (const blk of cat.b || []) {
    if (!blk.c || blk.c.length < 2 || !blk.r.length) continue;
    for (let i = blk.c.length - 1; i >= 0; i--) {
      if (blk.r.every(r => !rowPrices(r)[i])) {
        say(`Drinks: removed empty column "${blk.c[i].replace(/\n/g, ' ')}" from ${blk.t}`);
        blk.c.splice(i, 1);
        for (const r of blk.r) { const pv = rowPrices(r); pv.splice(i, 1); setRowPrices(r, pv); }
      }
    }
  }
}

function setDesc(r, d) {
  const i = r.findIndex(v => typeof v === 'object');
  if (d) { if (i >= 0) r[i] = { ...r[i], d }; else r.push({ d }); }
  else if (i >= 0) { const o = { ...r[i] }; delete o.d; if (Object.keys(o).length) r[i] = o; else r.splice(i, 1); }
}
const getDesc = r => { const o = r.find(v => typeof v === 'object'); return o ? o.d || '' : ''; };

function syncDrinks(S, items, prev) {
  items = items.filter(x => !SKIP_SECS.has(x.sec));
  // The same drink listed more than once in a block with different price headings
  // (e.g. "1 bottle" and "2 bottles" promo cards): one Terrace row carrying all its prices.
  const byName = new Map();
  items = items.filter(x => {
    const k = `${x.sec}/${x.blk}/${norm(x.name)}`, m = byName.get(k);
    if (m && x.prices.every(p => p.l && !m.prices.some(q => nlab(q.l) === nlab(p.l)))) { m.prices = [...m.prices, ...x.prices]; return false; }
    if (!m) byName.set(k, x = Object.assign(x, { prices: x.prices.slice() }));
    return true;
  });
  const seen = {};
  for (const x of items) { let k = `${x.sec}/${x.blk}/${norm(x.name)}`; seen[k] = (seen[k] || 0) + 1; x.k = seen[k] > 1 ? `${k}#${seen[k]}` : k; }
  const prevN = Object.keys(prev).length;
  if (!items.length || (prevN && items.length < prevN * 0.7)) { warn(`24 BLVD drinks page gave ${items.length} drinks (was ${prevN}); drinks left as they are`); return prev; }

  let TD = terraceDrinks(S);
  const used = new Set(), link = new Map();
  const take = (x, t) => { used.add(t.ref); link.set(x.k, t); };
  const cands = name => TD.filter(t => !used.has(t.ref) && norm(t.name) === norm(name));
  // 1. links kept from earlier runs
  for (const x of items) { const p = prev[x.k]; if (!p) continue; const c = cands(p.terr); const t = c.find(t => t.cat === p.cat && t.blk === p.blk) || c[0]; if (t) take(x, t); }
  // 2. deliberate label differences
  for (const x of items) if (!link.has(x.k) && ALIASES[x.k]) { const t = cands(ALIASES[x.k])[0]; if (t) take(x, t); }
  // 3. same name in a block of the same name, then same name anywhere
  for (const x of items) if (!link.has(x.k)) { const t = cands(x.name).find(t => norm(t.blk) === norm(x.bt)); if (t) take(x, t); }
  for (const x of items) if (!link.has(x.k)) { const t = cands(x.name)[0]; if (t) take(x, t); }

  // prices and notes for every linked drink
  for (const x of items) {
    const t = link.get(x.k); if (!t) continue;
    const p = prev[x.k];
    if (t.kind === 'card') {
      const ns = priceStr(x);
      if (ns && t.ref[2] !== ns) { say(`Drinks: ${t.name} ${t.ref[2].replace(/\|/g, ' · ')} → ${ns.replace(/\|/g, ' · ')}`); t.ref[2] = ns; }
      if (p && labelOf(p) !== labelOf(x) && t.ref[0] === labelOf(p)) { say(`Drinks: ${t.name} label → ${labelOf(x) || '(none)'}`); t.ref[0] = labelOf(x); }
    } else {
      const before = fitRow(t.holder, t.ref, x);
      if (before) say(`Drinks: ${t.name} ${before.filter(Boolean).join(' / ') || '–'} → ${rowPrices(t.ref).filter(Boolean).join(' / ')}`);
      if (p && descOf(p) !== descOf(x) && getDesc(t.ref) === descOf(p)) { say(`Drinks: ${t.name} note updated`); setDesc(t.ref, descOf(x)); }
    }
  }

  // drinks gone from 24 BLVD
  const cur = new Set(items.map(x => x.k));
  for (const [k, p] of Object.entries(prev)) {
    if (cur.has(k)) continue;
    const t = TD.find(t => !used.has(t.ref) && t.cat === p.cat && t.blk === p.blk && norm(t.name) === norm(p.terr)) || TD.find(t => !used.has(t.ref) && norm(t.name) === norm(p.terr));
    if (!t) continue;
    used.add(t.ref);
    const list = t.kind === 'card' ? t.holder[1] : t.holder.r;
    list.splice(list.indexOf(t.ref), 1);
    say(`Drinks: removed ${t.name} (${t.blk})`);
  }
  for (const cat of S) {
    if (cat.b) cat.b = cat.b.filter(b => b.r.length);
    if (cat.wg) cat.wg = cat.wg.filter(g => g[1].length);
    if (cat.b && !cat.b.length) delete cat.b;
    if (cat.wg && !cat.wg.length) delete cat.wg;
  }
  for (let i = S.length - 1; i >= 0; i--) if (!S[i].b && !S[i].wg) { say(`Drinks: removed empty section ${S[i].t}`); S.splice(i, 1); }

  // drinks new on 24 BLVD
  TD = terraceDrinks(S);
  const where = t => TD.find(d => d.ref === t.ref) || t;
  for (const x of items) {
    if (link.has(x.k)) continue;
    const sib = items.filter(y => y.sec === x.sec && y.blk === x.blk);
    const i = sib.indexOf(x);
    const before = sib.slice(0, i).reverse().find(y => link.has(y.k));
    const after = sib.slice(i + 1).find(y => link.has(y.k));
    let holder, kind, at;
    if (before || after) {
      const t = where(link.get((before || after).k));
      holder = t.holder; kind = t.kind;
      const list = kind === 'card' ? holder[1] : holder.r;
      at = before ? list.indexOf(t.ref) + 1 : list.indexOf(t.ref);
    } else {
      const counts = {};
      for (const y of items) if (y.sec === x.sec && link.has(y.k)) { const c = where(link.get(y.k)).cat; counts[c] = (counts[c] || 0) + 1; }
      const catId = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
      let cat = S.find(c => c.id === catId);
      if (!cat) { cat = { id: x.sec, t: smartTitle(x.secT || x.sec), s: cap((x.secS || '').toLowerCase()), c: '' }; S.push(cat); say(`Drinks: new section ${cat.t}`); }
      const title = smartTitle(x.bt || x.secT || x.sec);
      if (x.kind === 'card' && cat.wg) { holder = cat.wg.find(g => norm(g[0]) === norm(title)); if (!holder) { holder = [title, []]; cat.wg.push(holder); } kind = 'card'; at = holder[1].length; }
      else {
        cat.b = cat.b || [];
        holder = cat.b.find(b => norm(b.t) === norm(title));
        if (!holder) { const labs = x.prices.map(p => p.l).filter(Boolean); holder = { t: cap(title.toLowerCase()), ...(labs.length ? { c: labs.map(labelTitle) } : {}), r: [] }; cat.b.push(holder); }
        kind = 'row'; at = holder.r.length;
      }
    }
    let ref;
    if (kind === 'card') {
      const key = saveImage(x);
      ref = [labelOf(x), smartTitle(x.name), priceStr(x), key];
      holder[1].splice(at, 0, ref);
    } else {
      ref = [smartTitle(x.name)];
      holder.r.splice(at, 0, ref);
      fitRow(holder, ref, x);
      if (descOf(x)) ref.push({ d: descOf(x) });
    }
    say(`Drinks: added ${ref[kind === 'card' ? 1 : 0]} (${kind === 'card' ? holder[0] : holder.t})`);
    TD = terraceDrinks(S);
    link.set(x.k, TD.find(t => t.ref === ref));
  }
  pruneColumns(S);

  TD = terraceDrinks(S);
  const next = {};
  for (const x of items) {
    const t = link.get(x.k); const now = t && TD.find(d => d.ref === t.ref);
    next[x.k] = { terr: now ? now.name : x.name, cat: now ? now.cat : '', blk: now ? now.blk : '', kind: x.kind, tag: x.tag || '', d: x.d || '' };
  }
  return next;
}

function saveImage(x) {
  let key = slug(x.name);
  const m = String(x.img || '').match(/^data:image\/[a-z]+;base64,(.+)$/);
  if (!m) { warn(`no picture for ${x.name}`); return key; }
  const buf = Buffer.from(m[1], 'base64');
  let n = 1;
  while (fs.existsSync(`${site}/img/${key}.webp`) && !fs.readFileSync(`${site}/img/${key}.webp`).equals(buf)) key = `${slug(x.name)}-${++n}`;
  fs.mkdirSync(`${site}/img`, { recursive: true });
  fs.writeFileSync(`${site}/img/${key}.webp`, buf);
  return key;
}

// ---------- food ----------
const OUTLET = { amore: 'amore', beso: 'beso', hone: 'hone', mama: 'mama', lulu: 'lulu', thai: 'thai', sampao: 'sampao' };

function syncFood(FOOD, items, prevList, prevParked) {
  const parked = (prevParked || []).slice();
  const prevBy = {}, curBy = {};
  for (const p of prevList) (prevBy[p.outlet] = prevBy[p.outlet] || []).push(p);
  for (const c of items) (curBy[c.outlet] = curBy[c.outlet] || []).push(c);
  const skip = new Set();
  for (const o of Object.keys(prevBy)) {
    const n = (curBy[o] || []).length;
    if (n < prevBy[o].length * 0.7) { warn(`24 BLVD food page gave ${n} ${o} dishes (was ${prevBy[o].length}); ${o} left as it is`); skip.add(o); }
  }
  // pair each dish with how it looked last time
  const pairOf = new Map(), gone = [];
  for (const [o, plist] of Object.entries(prevBy)) {
    if (skip.has(o)) continue;
    const pool = (curBy[o] || []).slice(), took = new Set();
    const pick = (p, f) => { const c = pool.find(c => !took.has(c) && f(c)); if (c) { took.add(c); pairOf.set(c, p); return true; } return false; };
    const rest = plist.filter(p => !pick(p, c => c.cd === p.cd && norm(c.name) === norm(p.name)));
    const rest2 = rest.filter(p => !pick(p, c => norm(c.name) === norm(p.name)));
    const rest3 = rest2.filter(p => !(p.img && pick(p, c => c.img === p.img)));
    rest3.filter(p => !(p.cd && pick(p, c => c.cd === p.cd))).forEach(p => { if (p.t && p.t.length) gone.push(p); });
  }

  const TF = () => terraceDishes(FOOD);
  const inPool = (t, outlet) => OUTLET[t.rest] === outlet || t.rest === 'desserts' || !OUTLET[t.rest];
  const linked = new Set();
  const next = [];
  for (const c of items) {
    const p = pairOf.get(c);
    const entry = { outlet: c.outlet, cd: c.cd, name: c.name, img: c.img, d: c.d, t: [] };
    next.push(entry);
    if (skip.has(c.outlet)) { if (p) entry.t = p.t || []; continue; }
    const names = p ? (p.t || []) : [];
    for (const tn of names) {
      const t = TF().find(t => inPool(t, c.outlet) && !linked.has(t.ref) && norm(t.name) === norm(tn));
      if (!t) continue;
      linked.add(t.ref);
      apply(t, c, p);
      entry.t.push(t.ref[0]);
    }
  }
  // dishes taken off earlier that 24 BLVD sells again: back in their place (latest first keeps the order)
  for (let i = parked.length - 1; i >= 0; i--) {
    const k = parked[i];
    if (skip.has(k.outlet)) continue;
    const ci = items.findIndex(c => c.outlet === k.outlet && (norm(c.name) === norm(k.name) || (k.img && c.img === k.img)));
    if (ci < 0) continue;
    parked.splice(i, 1);
    if (TF().some(t => inPool(t, k.outlet) && norm(t.name) === norm(k.item[0]))) continue;   // already back by hand
    const ref = restoreDish(FOOD, k);
    linked.add(ref);
    say(`Food: ${ref[0]} is on the 24 BLVD menu again, back on the Terrace`);
    apply(TF().find(t => t.ref === ref), items[ci], null);
    next[ci].t.push(ref[0]);
  }
  // dishes on the Terrace not linked yet (first run, or added by hand): link by name
  for (const t of TF()) {
    if (linked.has(t.ref)) continue;
    const ci = items.findIndex(c => !skip.has(c.outlet) && inPool(t, c.outlet) && norm(c.name) === norm(t.name));
    if (ci < 0) continue;
    linked.add(t.ref);
    apply(t, items[ci], null);
    next[ci].t.push(t.ref[0]);
  }
  // dishes 24 BLVD no longer sells
  for (const p of gone) for (const tn of p.t) {
    const t = TF().find(t => inPool(t, p.outlet) && !linked.has(t.ref) && norm(t.name) === norm(tn));
    if (!t) continue;
    parked.push({ outlet: p.outlet, cd: p.cd, name: p.name, img: p.img, ...parkDish(FOOD, t) });
    removeDish(FOOD, t);
    say(`Food: removed ${t.name} (${t.rest}${t.sec ? ' · ' + t.sec : ''}), no longer on the 24 BLVD menu`);
  }
  return { next, parked };
}

function apply(t, c, p) {
  const label = `Food: ${t.name}`;
  if (p && norm(p.name) !== norm(c.name) && t.kind !== 'table') { say(`${label} renamed → ${c.name}`); t.ref[0] = c.name; }
  if (c.p.length) {
    if (t.kind === 'table') {
      const cur = t.ref.slice(1);
      if (cur.length === c.p.length) { if (cur.join() !== c.p.join()) { say(`${label} ${cur.join(' / ')} → ${c.p.join(' / ')}`); t.ref.splice(1, cur.length, ...c.p); } }
      else warn(`${t.name}: 24 BLVD has ${c.p.length} prices, the Terrace table has ${cur.length}; left as it is`);
    } else {
      const cur = t.ref[1];
      const nv = Array.isArray(cur) ? c.p.slice() : c.p.join(' / ');
      if (JSON.stringify(cur) !== JSON.stringify(nv)) { say(`${label} ${pstr(cur) || '–'} → ${pstr(nv)}`); t.ref[1] = nv; }
    }
  }
  if (p && t.kind !== 'table' && p.d !== c.d && t.ref[2] === p.d && c.d) { say(`${label} description updated`); t.ref[2] = c.d; }
}

// ---------- run ----------
const state = statePath && fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : { drinks: {}, food: [] };
const t = readTerrace(site);
const drinksHtml = arg('drinks') && fs.readFileSync(arg('drinks'), 'utf8');
const foodHtml = arg('food') && fs.readFileSync(arg('food'), 'utf8');
const next = { drinks: state.drinks, food: state.food, parked: state.parked || [] };
if (drinksHtml) next.drinks = syncDrinks(t.S, parseDrinks(drinksHtml), state.drinks || {});
if (foodHtml) ({ next: next.food, parked: next.parked } = syncFood(t.FOOD, parseFood(foodHtml), state.food || [], state.parked || []));
const changed = writeTerrace(site, t);
if (statePath) {
  const out = JSON.stringify({ note: 'Last seen 24 BLVD menu and its links to the Terrace. Written by sync.mjs.', drinks: next.drinks, food: next.food, parked: next.parked }, null, 1);
  if (!fs.existsSync(statePath) || fs.readFileSync(statePath, 'utf8') !== out) fs.writeFileSync(statePath, out);
}
const n = log.length;
const head = n ? `Sync from 24 BLVD: ${n} change${n > 1 ? 's' : ''}` : 'Sync from 24 BLVD: no menu changes';
if (arg('log')) fs.writeFileSync(arg('log'), head + '\n\n' + log.join('\n') + '\n');
console.log(`${head}${changed.length ? ' (' + changed.join(', ') + ')' : ''}`);
