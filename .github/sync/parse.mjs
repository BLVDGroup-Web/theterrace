// Reads the 24 BLVD menu pages (drinks.html, food.html) into plain item lists.
import { parse } from 'node-html-parser';

const txt = el => (el ? el.text : '').replace(/\s+/g, ' ').trim();
const own = el => el ? el.childNodes.filter(n => n.nodeType === 3 || !['I', 'IMG'].includes(n.tagName)).map(n => n.text).join(' ').replace(/\s+/g, ' ').trim() : '';

// "2,500 / 720 ML" -> {l:'720 ML', v:'2,500'}
const priceSpan = s => { const m = s.match(/^([\d,.]+)\s*\/\s*(.+)$/); return m ? { l: m[2].trim(), v: m[1] } : { l: '', v: s.trim() }; };

export function parseDrinks(html) {
  const root = parse(html);
  const items = [];
  for (const sec of root.querySelectorAll('section.ch')) {
    const sid = sec.id;
    if (sid === 'play') continue;
    const secT = own(sec.querySelector('.chh h2')), secS = txt(sec.querySelector('.chm b'));
    // text blocks
    for (const blk of sec.querySelectorAll('.blk')) {
      const title = own(blk.querySelector('h3'));
      const cols = blk.querySelectorAll('.cols .chi').map(txt);
      for (const li of blk.querySelectorAll('ul > li')) {
        const nm = li.querySelector('.nm');
        if (!nm) continue;
        const vals = li.querySelectorAll('.pr b').map(txt);
        const prices = vals.map((v, i) => ({ l: cols[i] || '', v }));
        items.push({ sec: sid, secT, secS, blk: blk.id || title, bt: title, kind: 'row', name: txt(nm), prices, d: txt(li.querySelector('small')) });
      }
    }
    // cards (wine, sake, signatures, reserve, desserts)
    for (const card of sec.querySelectorAll('article.wc')) {
      const wg = card.closest('.wg');
      const gt = wg ? own(wg.querySelector('h3')) : '';
      const img = card.querySelector('img');
      items.push({
        sec: sid, secT, secS, blk: (wg && wg.id) || gt || sid, bt: gt, kind: 'card',
        name: txt(card.querySelector('h4')),
        tag: txt(card.querySelector('.tag')).replace(/^\[\s*|\s*\]$/g, ''),
        prices: card.querySelectorAll('.wp span').map(s => priceSpan(txt(s))),
        d: txt(card.querySelector('.wd')),
        img: img ? img.getAttribute('src') : ''
      });
    }
  }
  return items;
}

const OUTLETS = { 'm-amore': 'amore', 'm-beso': 'beso', 'm-lulu': 'lulu', 'm-hone': 'hone', 'm-thai': 'thai', 'm-sampao': 'sampao', 'm-mama': 'mama' };

const dishName = h4 => {
  if (!h4) return '';
  const parts = h4.childNodes.filter(n => n.tagName !== 'IMG' && !(n.classList && n.classList.contains('ic'))).map(n => n.text.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return parts.join(' ').trim();
};
const priceList = pr => {
  if (!pr) return [];
  const spans = pr.querySelectorAll('span');
  if (spans.length) return spans.map(txt).map(s => s.replace(/[^\d,]/g, '')).filter(Boolean);
  const m = txt(pr).replace(/THB/i, '').match(/[\d][\d,]*/g);
  return m || [];
};

export function parseFood(html) {
  const root = parse(html);
  const items = [];
  for (const panel of root.querySelectorAll('section.panel')) {
    const outlet = OUTLETS[panel.id];
    if (!outlet) continue;
    // mama donna's printed-menu layout: number, name, description, one price per size
    for (const el of panel.querySelectorAll('article.mdi')) {
      const h4 = el.querySelector('h4'), sec = el.closest('section.sec'), img = el.querySelector('.mdp img');
      const name = h4 ? h4.childNodes.filter(n => !(n.classList && n.classList.contains('mdn'))).map(n => n.text).join('').replace(/\s+/g, ' ').trim() : '';
      if (!name) continue;
      items.push({
        outlet, sec: sec ? sec.id : '', cd: txt(el.querySelector('.mdn')), name,
        p: el.querySelectorAll('.mdpz').map(z => own(z).replace(/[^\d,]/g, '')).filter(Boolean),
        d: txt(el.querySelector('.mdd')), img: img ? img.getAttribute('src').replace(/\?.*$/, '') : ''
      });
    }
    for (const el of panel.querySelectorAll('article.dish, li.row')) {
      if (el.classList.contains('rh')) continue;
      const sec = el.closest('section.sec');
      const img = el.querySelector('figure img') || (el.closest('.feat') && el.closest('.feat').querySelector('.fp img'));
      const name = dishName(el.querySelector('h4')) || txt(el.querySelector('.en'));
      if (!name) continue;
      items.push({
        outlet, sec: sec ? sec.id : '', cd: txt(el.querySelector('.cd')), name,
        p: el.querySelector('.pr') ? priceList(el.querySelector('.pr')) : el.querySelectorAll('.prs > li').map(li => txt(li.querySelectorAll('span').pop()).replace(/[^\d,]/g, '')),
        d: txt(el.querySelector('.ds')),
        img: el.tagName === 'ARTICLE' && img ? img.getAttribute('src').replace(/\?.*$/, '') : ''
      });
    }
  }
  return items;
}
