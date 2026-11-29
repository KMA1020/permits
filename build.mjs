// Builds static pages from the City of Chicago building permits feed. No dependencies.
import fs from 'node:fs';
const cfg = JSON.parse(fs.readFileSync(new URL('./config.json', import.meta.url)));
const BASE = process.env.SITE_BASE || (process.env.GITHUB_REPOSITORY ? 'https://' + process.env.GITHUB_REPOSITORY.split('/')[0].toLowerCase() + '.github.io/' + process.env.GITHUB_REPOSITORY.split('/')[1] + '/' : '');
const FEED = 'https://data.cityofchicago.org/resource/ydr8-5enu.json';
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const title = s => String(s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const money = n => n > 0 ? '$' + Math.round(n).toLocaleString('en-US') : '';

async function load() {
  if (process.env.AV_SAMPLE) return JSON.parse(fs.readFileSync(process.env.AV_SAMPLE, 'utf8'));
  const since = new Date(Date.now() - cfg.days * 86400000).toISOString().slice(0, 10) + 'T00:00:00';
  const url = FEED + '?$where=' + encodeURIComponent("issue_date >= '" + since + "'") + '&$order=' + encodeURIComponent('issue_date DESC') + '&$limit=' + cfg.maxRows;
  const r = await fetch(url);
  if (!r.ok) throw new Error('Permit feed answered ' + r.status);
  return r.json();
}
function blockOf(r) {
  const n = parseInt(r.street_number, 10);
  const rest = [r.street_direction, r.street_name, r.suffix].filter(Boolean).join(' ');
  return Number.isFinite(n) ? (Math.floor(n / 100) * 100) + ' block of ' + title(rest) : title(rest);
}
const BIZ = /\b(llc|inc|corp|co|company|ltd|lp|llp|group|construction|contracting|contractors|builders|electric|electrical|plumbing|roofing|heating|cooling|mechanical|restoration|remodeling|services|enterprises|masonry|exteriors)\b\.?/i;
function contractors(r) {
  const out = [];
  for (let i = 1; i <= 4; i++) {
    const type = String(r['contact_' + i + '_type'] || ''), name = String(r['contact_' + i + '_name'] || '').replace(/\s+/g, ' ').trim();
    if (/contractor/i.test(type) && name && BIZ.test(name) && out.indexOf(name) < 0) out.push(title(name));
  }
  return out.slice(0, 2);
}
function norm(r) {
  const street = [r.street_number, r.street_direction, r.street_name, r.suffix].filter(Boolean).join(' ');
  return {
    date: String(r.issue_date || '').slice(0, 10),
    type: title(String(r.permit_type || 'Other').replace(/^permit\s*-\s*/i, '')),
    where: blockOf(r),
    addr: [r.street_number, r.street_direction, r.street_name, r.suffix].filter(Boolean).join(' ').toUpperCase(),
    full: String(r.work_description || ''),
    biz: contractors(r),
    bizRaw: contractors(r).map(x => x),
    cost: parseFloat(r.reported_cost || r.total_fee || '0') || 0,
    what: String(r.work_description || '').replace(/\s+/g, ' ').trim().slice(0, 160)
  };
}
const css = `body{font:16px/1.55 system-ui,sans-serif;margin:0;color:#1d2330;background:#f7f8fa}main{max-width:860px;margin:0 auto;padding:24px 16px}h1{font-size:1.7rem;line-height:1.25}h2{margin-top:2rem}table{width:100%;border-collapse:collapse;background:#fff;font-size:.9rem}th,td{padding:8px 10px;border-bottom:1px solid #e3e6ec;text-align:left;vertical-align:top}th{background:#eef1f6}.cta{background:#fff;border:2px solid #2d5be3;border-radius:10px;padding:16px;margin:20px 0}.cta a{display:inline-block;background:#2d5be3;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:6px}.muted{color:#5c6577;font-size:.85rem}nav a{margin-right:12px}@media(max-width:600px){th:nth-child(4),td:nth-child(4){display:none}}`;
let TRUST = { about: '', assurance: '', faq: [] };
try {
  const u = new URL(cfg.signupUrl); u.searchParams.delete('s'); u.searchParams.set('trust', '1');
  const r = await fetch(u, { redirect: 'follow' });
  const j = await r.json();
  TRUST = { about: String(j.about || ''), assurance: String(j.assurance || ''), faq: Array.isArray(j.faq) ? j.faq : [] };
  console.log('Trust text from the Trust Agent: ' + (TRUST.about ? 'loaded' : 'not written yet'));
} catch (e) { console.log('Trust text not available this run: ' + e.message); }
function trustBlock() {
  if (!TRUST.about) return '';
  const faq = TRUST.faq.map(x => `<details><summary>${esc(x.q)}</summary><p>${esc(x.a)}</p></details>`).join('');
  return `<h2>Who is behind this</h2><p>${esc(TRUST.about)}</p>${faq}`;
}
function page({ t, desc, body, path }) {
  const base = BASE;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title><meta name="description" content="${esc(desc)}">${base ? `<link rel="canonical" href="${esc(base + path)}">` : ''}<style>${css}</style></head><body><main><nav><a href="${path === 'index.html' ? '' : '../'}index.html">All permit types</a></nav>${body}
${trustBlock()}<p class="muted">Data: <a href="https://data.cityofchicago.org/Buildings/Building-Permits/ydr8-5enu">City of Chicago building permits</a>, refreshed daily. Permits are public records.</p></main></body></html>`;
}
const EDGE = 'What is different here: every permit shows the other trades its work description names, and shows the contractor company on file when the City lists one, with its business phone when the company appears on the licensed contractor list of the City, and flags jobs with no electrical wiring permit filed yet at that address (checked against the last ' + cfg.days + ' days of permits). We cannot see who has been hired.';
function cta(label) {
  return `<div class="cta"><strong>Want ${label} in your inbox every morning?</strong><br>${EDGE}<br>Tell us your trade and area and we email you only what fits.${TRUST.assurance ? '<br>' + esc(TRUST.assurance) : ''}<br><a href="${esc(cfg.signupUrl)}" rel="nofollow">Join the early list</a></div>`;
}
function table(rows) {
  return `<table><tr><th>Issued</th><th>Address</th><th>Work</th><th>Cost</th><th>Trades named in scope</th><th>Contractor on file (business phone from the City license list)</th></tr>${rows.map(r => `<tr><td>${esc(r.date)}</td><td>${esc(r.where)}</td><td>${esc(r.what || r.type)}</td><td>${esc(money(r.cost))}</td><td>${esc((r.trades || []).join(', ') || '-')}</td><td>${esc((r.bizShow || []).join(', ') || '-')}</td></tr>`).join('')}</table>`;
}
// City of Chicago licensed contractor lists (public). Used only to attach a company's listed BUSINESS phone to a permit.
const DIRPAGES = ['active', 'general', 'electrical', 'plumbing'];
const keyOf = n => String(n || '').toUpperCase().replace(/\./g, '').replace(/&/g, ' AND ').replace(/[^A-Z0-9 ]/g, ' ').replace(/\b(LLC|INC|CORP|CORPORATION|CO|COMPANY|LTD|LP|LLP|THE)\b/g, ' ').replace(/\s+/g, ' ').trim();
function parseTable(html) {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => c[1].replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()));
  const hi = rows.findIndex(r => r.some(c => /^phone$/i.test(c)) && r.some(c => /^name$/i.test(c)));
  if (hi < 0) return [];
  const ni = rows[hi].findIndex(c => /^name$/i.test(c)), pi = rows[hi].findIndex(c => /^phone$/i.test(c));
  return rows.slice(hi + 1).filter(r => r.length > pi).map(r => ({ name: r[ni], phone: r[pi] }));
}
function fromJson(j, out) {
  if (Array.isArray(j)) { j.forEach(x => fromJson(x, out)); return; }
  if (j && typeof j === 'object') {
    const ks = Object.keys(j), nk = ks.find(k => /^(name|business_?name|company|licensee)/i.test(k)), pk = ks.find(k => /phone/i.test(k));
    if (nk && pk && typeof j[nk] === 'string') out.push({ name: j[nk], phone: String(j[pk] || '') });
    ks.forEach(k => { if (j[k] && typeof j[k] === 'object') fromJson(j[k], out); });
  }
}
async function loadDirectory() {
  const dir = new Map(), diag = [];
  const add = list => list.forEach(e => { const k = keyOf(e.name), ph = String(e.phone || '').trim(); if (k && /\d{3}\D{0,3}\d{3}\D{0,3}\d{4}/.test(ph) && !dir.has(k)) dir.set(k, ph); });
  for (const pg of DIRPAGES) {
    try {
      const url = 'https://webapps1.chicago.gov/licensedcontractors/' + pg;
      const html = process.env.AV_DIR_FILE ? fs.readFileSync(process.env.AV_DIR_FILE, 'utf8') : await (await fetch(url, { signal: AbortSignal.timeout(25000) })).text();
      let rows = parseTable(html), how = 'table';
      if (!rows.length) {
        how = 'endpoints';
        const host = new URL(url).origin;
        const urlRe = /["'`]((?:https?:\/\/[^"'`\s]+|\/[A-Za-z0-9_\-\/\.]+)(?:\?[^"'`\s]*)?)["'`]/g;
        const good = u => /api|json|data|list|search|contractor|ajax|rest/i.test(u) && !/\.(css|png|jpg|svg|woff2?|ico|gif|js)(\?|$)/i.test(u);
        let cands = [...html.matchAll(urlRe)].map(m => m[1]).filter(good);
        const scripts = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m => new URL(m[1], url).href).filter(u => u.startsWith(host)).slice(0, 8);
        for (const sc of scripts) { try { const js = await (await fetch(sc, { signal: AbortSignal.timeout(25000) })).text(); cands = cands.concat([...js.matchAll(urlRe)].map(m => m[1]).filter(good)); } catch (e) { /* next */ } }
        cands = [...new Set(cands)].slice(0, 20);
        diag.push(pg + ': no table in page; ' + scripts.length + ' script(s) read; tried ' + cands.length + ' endpoint(s)');
        for (const c of cands) {
          try {
            const u = c.startsWith('http') ? c : new URL(c, url).href;
            const resp = await fetch(u, { signal: AbortSignal.timeout(25000), headers: { Accept: 'application/json, text/html' } }), t = await resp.text();
            const before = rows.length;
            try { fromJson(JSON.parse(t), rows); } catch (e) { rows = rows.concat(parseTable(t)); }
            if (pg === 'general') console.log('DIAG ' + u + ' -> ' + resp.status + ' ' + (resp.headers.get('content-type') || '') + ' ' + t.length + ' chars, ' + (rows.length - before) + ' rows. Starts: ' + t.slice(0, 90).replace(/\s+/g, ' '));
          } catch (e) { if (pg === 'general') console.log('DIAG ' + c + ' -> ' + e.message); }
        }
      }
      add(rows); diag.push(pg + ': ' + rows.length + ' rows via ' + how);
    } catch (e) { diag.push(pg + ': ' + e.message); }
  }
  console.log('Licensed contractor lists: ' + dir.size + ' companies with a phone. ' + diag.join(' | '));
  return dir;
}
const DIR = await loadDirectory();
const raw = (await load()).map(norm).filter(r => r.date && r.where);
for (const r of raw) r.bizShow = r.biz.map(n => { const ph = DIR.get(keyOf(n)); return ph ? n + ' (' + ph + ')' : n; });
console.log('Permits with a listed business phone: ' + raw.filter(r => r.bizShow.some(x => /\(/.test(x))).length + ' of ' + raw.length);
if (raw.length < 20) throw new Error('Too few permits (' + raw.length + '); keeping the old site.');
const byType = {};
raw.forEach(r => (byType[r.type] = byType[r.type] || []).push(r));
const types = Object.entries(byType).filter(([, v]) => v.length >= 5).sort((a, b) => b[1].length - a[1].length);
const today = new Date().toISOString().slice(0, 10);
const TRADES = [
  ['Roofing', /roof|shingle|flashing|gutter/i], ['HVAC', /hvac|furnace|boiler|air condition|a\/c|heating|ventilat|duct|mini.?split/i],
  ['Plumbing', /plumb|water heater|sewer|drain|water service|fixture/i], ['Electrical', /electric|wiring|panel|service upgrade|circuit/i],
  ['Demolition', /demoli|wreck/i], ['Windows and Doors', /window|door|storefront/i], ['Masonry and Tuckpointing', /tuckpoint|masonry|brick|facade|parapet/i],
  ['Porches and Decks', /porch|deck|stair|balcon/i], ['Fire Sprinkler and Alarm', /sprinkler|fire alarm|fire suppression|standpipe/i],
  ['Siding and Exterior', /siding|exterior|fence|garage/i], ['Elevators', /elevator|escalator/i], ['Signs', /\bsign\b|signage|awning/i]
];
// EDGE: the trades each permit's scope names, and whether a wiring permit exists yet at that address (full address used here only; pages show blocks)
const wired = new Set(raw.filter(r => /electric/i.test(r.type)).map(r => r.addr));
for (const r of raw) {
  r.trades = TRADES.filter(([n, re]) => re.test(r.full) && !re.test(r.type)).map(([n]) => (n === 'Electrical' && !wired.has(r.addr)) ? 'Electrical (no wiring permit filed yet)' : n);
}
const groups = types.map(([type, rows]) => ({ label: type, rows, slug: slug(type) }));
for (const [name, re] of TRADES) {
  const rows = raw.filter(r => re.test(r.what + ' ' + r.type));
  if (rows.length >= 5) groups.push({ label: name, rows, slug: slug(name) + '-permits-chicago' });
}
fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist', { recursive: true });
const urls = ['index.html'];
for (const g of groups) {
  const type = g.label, rows = g.rows, s = g.slug, shown = rows.slice(0, cfg.perPage);
  const big = rows.filter(r => r.cost > 0).sort((a, b) => b.cost - a.cost)[0];
  const body = `<h1>Chicago ${esc(type)} permits issued in the last ${cfg.days} days</h1><p>${rows.length} ${esc(type.toLowerCase())} permits were issued in Chicago between ${esc(rows[rows.length - 1].date)} and ${esc(rows[0].date)}.${big ? ` The largest reported cost was ${esc(money(big.cost))} at ${esc(big.where)}.` : ''} Contractors use fresh permits to see who is starting work and where. The latest ${shown.length} are below. Updated ${today}.</p>${cta('new ' + type.toLowerCase() + ' permits')}<h2>Latest ${esc(type.toLowerCase())} permits</h2>${table(shown)}<p class="muted"><a href="feed.xml">Subscribe with an RSS reader</a></p>`;
  fs.mkdirSync('dist/' + s, { recursive: true });
  fs.writeFileSync('dist/' + s + '/index.html', page({ t: `Chicago ${type} Permits: ${rows.length} Issued in the Last ${cfg.days} Days`, desc: `${rows.length} Chicago ${type.toLowerCase()} permits issued recently, with locations by block, work descriptions and costs. Updated ${today}.`, body, path: s + '/index.html' }));
  fs.writeFileSync('dist/' + s + '/feed.xml', `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Chicago ${esc(type)} permits</title><link>${esc(BASE + s + '/index.html')}</link><description>Newest Chicago ${esc(type.toLowerCase())} permits from City of Chicago open data</description>${rows.slice(0, 20).map(r => `<item><title>${esc(r.where + ': ' + (r.what || r.type))}</title><link>${esc(BASE + s + '/index.html')}</link><guid isPermaLink="false">${esc(r.date + r.where + r.type)}</guid><pubDate>${new Date(r.date + 'T12:00:00Z').toUTCString()}</pubDate></item>`).join('')}</channel></rss>`);
  urls.push(s + '/index.html');
}
const list = groups.map(g => `<li><a href="${g.slug}/index.html">${esc(g.label)}</a> (${g.rows.length} permits)</li>`).join('');
fs.writeFileSync('dist/index.html', page({ t: 'Chicago Building Permits Issued This Month, by Type', desc: `Recently issued Chicago building permits by type, from the City of Chicago open data. Updated ${today}.`, path: 'index.html', body: `<h1>Chicago building permits issued in the last ${cfg.days} days</h1><p>${raw.length} permits, updated ${today}. Here are the 10 newest. Pick a type or trade below to see more.</p>${table(raw.slice(0, 10))}<h2>Browse by type or trade</h2><ul>${list}</ul>${cta('the new permits for your trade')}` }));
const base = BASE;
fs.writeFileSync('dist/robots.txt', 'User-agent: *\nAllow: /\n' + (base ? 'Sitemap: ' + base + 'sitemap.xml\n' : ''));
fs.writeFileSync('dist/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u => `<url><loc>${esc(base + u)}</loc><lastmod>${today}</lastmod></url>`).join('') + '</urlset>');
// tell search engines that support IndexNow (Bing, Yandex and others) that the pages changed; key file is published with the site
fs.writeFileSync('dist/' + cfg.indexNowKey + '.txt', cfg.indexNowKey);
if (BASE && !process.env.AV_SAMPLE && new Date().getUTCHours() < 4) { // once a day, on the first run after midnight UTC
  try {
    const r = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host: new URL(BASE).host, key: cfg.indexNowKey, keyLocation: BASE + cfg.indexNowKey + '.txt', urlList: urls.map(u => BASE + u) }) });
    console.log('IndexNow answered ' + r.status);
  } catch (e) { console.log('IndexNow skipped: ' + e.message); }
}
console.log('Permits with a contractor company on file: ' + raw.filter(r => r.biz.length).length + ' of ' + raw.length);
console.log('Built ' + urls.length + ' pages from ' + raw.length + ' permits.');
