// Builds static pages from the City of Chicago building permits feed. No dependencies.
import fs from 'node:fs';
const cfg = JSON.parse(fs.readFileSync(new URL('./config.json', import.meta.url)));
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
function norm(r) {
  const street = [r.street_number, r.street_direction, r.street_name, r.suffix].filter(Boolean).join(' ');
  return {
    date: String(r.issue_date || '').slice(0, 10),
    type: title(String(r.permit_type || 'Other').replace(/^permit\s*-\s*/i, '')),
    where: title(street),
    cost: parseFloat(r.reported_cost || r.total_fee || '0') || 0,
    what: String(r.work_description || '').replace(/\s+/g, ' ').trim().slice(0, 160)
  };
}
const css = `body{font:16px/1.55 system-ui,sans-serif;margin:0;color:#1d2330;background:#f7f8fa}main{max-width:860px;margin:0 auto;padding:24px 16px}h1{font-size:1.7rem;line-height:1.25}h2{margin-top:2rem}table{width:100%;border-collapse:collapse;background:#fff;font-size:.9rem}th,td{padding:8px 10px;border-bottom:1px solid #e3e6ec;text-align:left;vertical-align:top}th{background:#eef1f6}.cta{background:#fff;border:2px solid #2d5be3;border-radius:10px;padding:16px;margin:20px 0}.cta a{display:inline-block;background:#2d5be3;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:6px}.muted{color:#5c6577;font-size:.85rem}nav a{margin-right:12px}@media(max-width:600px){th:nth-child(4),td:nth-child(4){display:none}}`;
function page({ t, desc, body, path }) {
  const base = process.env.SITE_BASE || '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title><meta name="description" content="${esc(desc)}">${base ? `<link rel="canonical" href="${esc(base + path)}">` : ''}<style>${css}</style></head><body><main><nav><a href="${path === 'index.html' ? '' : '../'}index.html">All permit types</a></nav>${body}
<p class="muted">${esc(cfg.brand)} is not a Chicago company. It uses software and AI to publish this. The data comes straight from the City of Chicago building permits dataset on the <a href="https://data.cityofchicago.org/Buildings/Building-Permits/ydr8-5enu">Chicago Data Portal</a>, refreshed daily. Permits are public records. Check anything important with the City before acting on it.</p></main></body></html>`;
}
function cta(label) {
  return `<div class="cta"><strong>Want ${label} in your inbox every morning?</strong><br>Tell us your trade and area and we email you only what fits. Free to join while we test it. We only email about this service, never sell or share your address, and you can leave any time.<br><a href="${esc(cfg.signupUrl)}" rel="nofollow">Join the early list</a></div>`;
}
function table(rows) {
  return `<table><tr><th>Issued</th><th>Address</th><th>Work</th><th>Cost</th></tr>${rows.map(r => `<tr><td>${esc(r.date)}</td><td>${esc(r.where)}</td><td>${esc(r.what || r.type)}</td><td>${esc(money(r.cost))}</td></tr>`).join('')}</table>`;
}
const raw = (await load()).map(norm).filter(r => r.date && r.where);
if (raw.length < 20) throw new Error('Too few permits (' + raw.length + '); keeping the old site.');
const byType = {};
raw.forEach(r => (byType[r.type] = byType[r.type] || []).push(r));
const types = Object.entries(byType).filter(([, v]) => v.length >= 5).sort((a, b) => b[1].length - a[1].length);
const today = new Date().toISOString().slice(0, 10);
fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist', { recursive: true });
const urls = ['index.html'];
for (const [type, rows] of types) {
  const s = slug(type), shown = rows.slice(0, cfg.perPage);
  const big = rows.filter(r => r.cost > 0).sort((a, b) => b.cost - a.cost)[0];
  const body = `<h1>Chicago ${esc(type)} permits issued in the last ${cfg.days} days</h1><p>${rows.length} ${esc(type.toLowerCase())} permits were issued in Chicago between ${esc(rows[rows.length - 1].date)} and ${esc(rows[0].date)}.${big ? ` The largest reported cost was ${esc(money(big.cost))} at ${esc(big.where)}.` : ''} Contractors use fresh permits to see who is starting work and where. The latest ${shown.length} are below. Updated ${today}.</p>${cta('new ' + type.toLowerCase() + ' permits')}<h2>Latest ${esc(type.toLowerCase())} permits</h2>${table(shown)}`;
  fs.mkdirSync('dist/' + s, { recursive: true });
  fs.writeFileSync('dist/' + s + '/index.html', page({ t: `Chicago ${type} Permits: ${rows.length} Issued in the Last ${cfg.days} Days`, desc: `${rows.length} Chicago ${type.toLowerCase()} permits issued recently, with addresses, work descriptions and costs. Updated ${today}.`, body, path: s + '/index.html' }));
  urls.push(s + '/index.html');
}
const list = types.map(([t, r]) => `<li><a href="${slug(t)}/index.html">${esc(t)}</a> (${r.length} permits)</li>`).join('');
fs.writeFileSync('dist/index.html', page({ t: 'Chicago Building Permits Issued This Month, by Type', desc: `Recently issued Chicago building permits by type, from the City of Chicago open data. Updated ${today}.`, path: 'index.html', body: `<h1>Chicago building permits issued in the last ${cfg.days} days</h1><p>${raw.length} permits, updated ${today}. Pick a permit type to see the newest ones.</p>${cta('the new permits for your trade')}<ul>${list}</ul>` }));
const base = process.env.SITE_BASE || '';
fs.writeFileSync('dist/robots.txt', 'User-agent: *\nAllow: /\n' + (base ? 'Sitemap: ' + base + 'sitemap.xml\n' : ''));
fs.writeFileSync('dist/sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls.map(u => `<url><loc>${esc(base + u)}</loc><lastmod>${today}</lastmod></url>`).join('') + '</urlset>');
console.log('Built ' + urls.length + ' pages from ' + raw.length + ' permits.');
