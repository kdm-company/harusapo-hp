#!/usr/bin/env node
// サイトを dist/ に組み立てる（wrangler.jsonc の build.command から、配信のたびに動く）。
//   - 今のページ（*.html・CSS・画像など）はそのまま dist/ に写す
//   - content/column/*.md から、記事ページ（/<path>）・コラム一覧・トップの新着・sitemap を作る
// 記事を足すときは content/column/<path>.md を1つ足すだけでよい。見た目は column-01.html の型を使う。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DIR = path.join(ROOT, 'content', 'column');
const ORIGIN = 'https://haru-sapo.com';
const SUFFIX = '｜東大阪のハル行政書士事務所';
const LATEST = 3; // トップの新着に出す本数
const SKIP = new Set(['.git', '.github', '.wrangler', '.claude', 'node_modules', 'dist', 'content', 'tools', '_worker.js', 'wrangler.jsonc', '.gitignore']);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const fail = (m) => { throw new Error(m); };

function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(((?:https:\/\/|\/)[^)\s]*)\)/g, '<a href="$2">$1</a>');
}

/** 見出し（##）・段落・箇条書きだけの簡単な Markdown */
function render(md) {
  return md.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const lines = b.split('\n').map((l) => l.trim());
    if (/^## /.test(lines[0]) && lines.length === 1) return `   <h2>${inline(lines[0].slice(3))}</h2>`;
    if (/^### /.test(lines[0]) && lines.length === 1) return `   <h3>${inline(lines[0].slice(4))}</h3>`;
    if (lines.every((l) => /^- /.test(l))) return `   <ul>\n${lines.map((l) => `    <li>${inline(l.slice(2))}</li>`).join('\n')}\n   </ul>`;
    return `   <p>${lines.map(inline).join('')}</p>`;
  }).join('\n');
}

export function readPost(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const name = path.basename(file);
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) || fail(`${name}: 記事の頭（---）が読めません`);
  const meta = {};
  for (const l of m[1].split('\n')) { const kv = l.match(/^([\w-]+):\s*(.*)$/); if (kv) meta[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2'); }
  for (const k of ['title', 'date', 'path', 'description', 'card', 'image', 'alt']) if (!meta[k]) fail(`${name}: ${k} がありません`);
  if (!/^column-[a-z0-9-]+$/.test(meta.path)) fail(`${name}: path は column-（英小文字・数字・ハイフン）にしてください`);
  if (meta.path + '.md' !== name) fail(`${name}: ファイル名と path が違います（${meta.path}）`);
  if (fs.existsSync(path.join(ROOT, `${meta.path}.html`))) fail(`${name}: 同じ名前のページがもうあります`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) fail(`${name}: date は YYYY-MM-DD にしてください`);
  if (!/^img\/column\/[\w-]+\.(webp|jpg)$/.test(meta.image) || !fs.existsSync(path.join(ROOT, meta.image))) fail(`${name}: 写真がありません（${meta.image}）`);
  const blocks = m[2].trim().split(/\n\s*\n/);
  if (/^#/.test(blocks[0])) fail(`${name}: 本文の最初は、見出しではなく導入の段落にしてください`);
  return { ...meta, lead: blocks[0].replace(/\n/g, ''), body: blocks.slice(1).join('\n\n') };
}

function postPage(p, tpl) {
  const url = `${ORIGIN}/${p.path}`;
  const cut = (a, b) => tpl.slice(tpl.indexOf(a) >= 0 ? tpl.indexOf(a) : fail(`column-01.html に「${a}」がありません`), b ? tpl.indexOf(b) : undefined);
  const ld = {
    '@context': 'https://schema.org', '@graph': [
      { '@type': 'BlogPosting', headline: p.title, description: p.description, image: `${ORIGIN}/${p.image}`, datePublished: p.date, dateModified: p.date, inLanguage: 'ja',
        author: { '@type': 'Person', name: '金 裕人', jobTitle: '行政書士' }, publisher: { '@type': 'LegalService', name: 'ハル行政書士事務所', url: `${ORIGIN}/` }, mainEntityOfPage: url },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'ホーム', item: `${ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: 'コラム', item: `${ORIGIN}/column` },
        { '@type': 'ListItem', position: 3, name: p.title, item: url }] },
    ],
  };
  const head = `<title>${esc(p.title)}${SUFFIX}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="img/brand-symbol.png" type="image/png">
<link rel="apple-touch-icon" href="img/brand-symbol.png">
<meta name="theme-color" content="#FEFDFC">
<meta property="og:type" content="article">
<meta property="og:site_name" content="ハル行政書士事務所">
<meta property="og:locale" content="ja_JP">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ORIGIN}/${p.image}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">
${JSON.stringify(ld).replace(/</g, '\\u003c')}
</script>
`;
  const main = `<section class="phd">
 <div class="phd-inner">
  <p class="crumb"><a href="/">ホーム</a>＞<a href="/column">コラム</a>＞${esc(p.title)}</p>
  <h1>${esc(p.title)}</h1>
  <p class="art-meta"><time datetime="${p.date}">${p.date.replace(/-/g, '.')}</time></p>
 </div>
</section>

<section class="sec">
 <div class="wrap">
  <figure class="art-img"><img src="${p.image}" alt="${esc(p.alt)}" width="1200" height="675"></figure>
  <p class="art-lead">${inline(p.lead)}</p>
  <div class="prose">
${render(p.body)}
  </div>
  <p class="art-back"><a href="/column">コラム一覧にもどる</a></p>
 </div>
</section>

`;
  return tpl.slice(0, tpl.indexOf('<title>')) + head + cut('<link rel="stylesheet" href="home.css">', '<section class="phd">') + main + cut('<section class="sec cta cta-slim">');
}

const jpDate = (d) => { const [y, m, x] = d.split('-').map(Number); return `${y}年${m}月${x}日`; };
const card = (p) => `   <a class="col-card" href="/${p.path}">
    <img class="col-thumb" src="${p.image}" alt="${esc(p.alt)}" width="1200" height="675" loading="lazy">
    <h3>${esc(p.title)}</h3>
    <span class="col-meta"><span class="bmark" aria-hidden="true"></span><span class="col-by">ハルサポ</span><time datetime="${p.date}">${jpDate(p.date)}</time></span>
   </a>
`;

/** 一覧の先頭に新しい記事を足す。max があれば、手で書いた記事（column-01）も合わせてその本数まで */
function addCards(html, posts, max = Infinity) {
  const m = html.match(/( {2}<div class="col-list">\n)([\s\S]*?)(\n? {2}<\/div>)/) || fail('col-list がありません');
  const old = m[2].match(/ {3}<a class="col-card"[\s\S]*?<\/a>\n?/g) || [];
  const all = [...posts.map((p) => card(p)), ...old.map((c) => c.replace(/\n?$/, '\n'))].slice(0, max);
  return html.replace(m[0], () => m[1] + all.join('') + '  </div>');
}

export function build() {
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.md')) : [];
  const posts = files.map((f) => readPost(path.join(DIR, f))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.path < b.path ? 1 : -1));
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST);
  for (const f of fs.readdirSync(ROOT)) {
    if (SKIP.has(f) || f.endsWith('.md')) continue;
    fs.cpSync(path.join(ROOT, f), path.join(DIST, f), { recursive: true });
  }
  if (posts.length) {
    const tpl = read('column-01.html');
    for (const p of posts) fs.writeFileSync(path.join(DIST, `${p.path}.html`), postPage(p, tpl));
    fs.writeFileSync(path.join(DIST, 'column.html'), addCards(read('column.html'), posts));
    fs.writeFileSync(path.join(DIST, 'index.html'), addCards(read('index.html'), posts, LATEST));
    const urls = posts.map((p) => `  <url><loc>${ORIGIN}/${p.path}</loc><lastmod>${p.date}</lastmod></url>\n`).join('');
    const sm = read('sitemap.xml')
      .replace(/(<loc>https:\/\/haru-sapo\.com\/(?:column)?<\/loc><lastmod>)([\d-]+)/g, (_, a, d) => a + (d > posts[0].date ? d : posts[0].date))
      .replace('</urlset>', () => urls + '</urlset>');
    fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sm);
    fs.appendFileSync(path.join(DIST, '_redirects'), '\n' + posts.map((p) => `/${p.path}.html /${p.path} 301`).join('\n') + '\n');
  }
  console.log(`組み立てました：dist/（記事 ${posts.length}本）`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) build();
