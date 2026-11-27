#!/usr/bin/env node
/**
 * Build the static API reference site into _site/ (published to GitHub Pages).
 *
 *   node scripts/build-site.mjs        after `npm install` (vendors Scalar from node_modules, no CDN at runtime)
 *
 *   _site/index.html            landing page: both APIs, version, download links
 *   _site/seller/index.html     Scalar reference for the seller API
 *   _site/buyer/index.html      Scalar reference for the buyer API
 *   _site/openapi/*.json|yaml   the spec files themselves (stable URLs for codegen tools)
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, '_site');
const require = createRequire(import.meta.url);
// The package's exports map hides package.json, so locate it on disk.
const scalarDir = join(dirname(require.resolve('@scalar/api-reference')).split('node_modules')[0], 'node_modules', '@scalar', 'api-reference');
const scalarVersion = JSON.parse(readFileSync(join(scalarDir, 'package.json'), 'utf8')).version;
const state = JSON.parse(readFileSync(join(ROOT, 'state.json'), 'utf8'));
const version = state.version ?? 'unreleased';
const repo = process.env.GITHUB_REPOSITORY || 'crossly-dev/crossly-openapi';

rmSync(SITE, { recursive: true, force: true });
mkdirSync(join(SITE, 'openapi'), { recursive: true });
mkdirSync(join(SITE, 'assets'), { recursive: true });
writeFileSync(join(SITE, '.nojekyll'), '');
copyFileSync(join(scalarDir, 'dist/browser/standalone.js'), join(SITE, 'assets/scalar.js'));

const apis = {
  seller: { title: 'Crossly Seller API', blurb: 'Your store: inventory, listings, crossposting, orders, shipping, analytics, webhooks.', auth: 'Personal Access Token (`crossly_pat_…`) or a seller OAuth token' },
  buyer: { title: 'Crossly Buyer API', blurb: 'Shopping: catalog search, cart, checkout, orders, wishlists, offers, cashback.', auth: 'Buyer OAuth token (`crossly_oat_…`) with `buyer:*` scopes' },
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const code = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

const stats = {};
for (const api of Object.keys(apis)) {
  const json = join(ROOT, 'openapi', `${api}.json`);
  if (!existsSync(json)) throw new Error(`${json} missing: run scripts/sync.mjs first`);
  for (const ext of ['json', 'yaml']) copyFileSync(join(ROOT, 'openapi', `${api}.${ext}`), join(SITE, 'openapi', `${api}.${ext}`));
  const spec = JSON.parse(readFileSync(json, 'utf8'));
  let ops = 0;
  for (const item of Object.values(spec.paths)) ops += ['get', 'put', 'post', 'delete', 'patch'].filter((m) => item[m]).length;
  stats[api] = { ops, models: Object.keys(spec.components?.schemas ?? {}).length };

  mkdirSync(join(SITE, api), { recursive: true });
  writeFileSync(
    join(SITE, api, 'index.html'),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(apis[api].title)} reference</title>
<meta name="description" content="${esc(apis[api].blurb)}">
</head>
<body>
<div id="app"></div>
<script src="../assets/scalar.js"></script>
<script>
  Scalar.createApiReference('#app', {
    url: '../openapi/${api}.json',
    hideClientButton: false,
    defaultOpenAllTags: false,
    metaData: { title: ${JSON.stringify(apis[api].title)} },
  });
</script>
</body>
</html>
`,
  );
}

const cards = Object.entries(apis)
  .map(
    ([api, a]) => `    <section class="card">
      <h2>${esc(a.title)}</h2>
      <p>${esc(a.blurb)}</p>
      <p class="muted">${stats[api].ops.toLocaleString('en-US')} operations · ${stats[api].models.toLocaleString('en-US')} models · auth: ${code(a.auth)}</p>
      <p class="links"><a class="primary" href="${api}/">Browse the reference</a> <a href="openapi/${api}.json">${api}.json</a> <a href="openapi/${api}.yaml">${api}.yaml</a></p>
    </section>`,
  )
  .join('\n');

writeFileSync(
  join(SITE, 'index.html'),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Crossly API Reference</title>
<meta name="description" content="OpenAPI reference for the Crossly seller and buyer APIs, version ${esc(version)}.">
<style>
  :root { --bg: #ffffff; --fg: #16181d; --muted: #5b616e; --card: #f6f7f9; --border: #e3e5e8; --accent: #3b5bdb; --accent-fg: #ffffff; }
  @media (prefers-color-scheme: dark) { :root { --bg: #111317; --fg: #e8eaee; --muted: #9aa1ad; --card: #1a1d23; --border: #2b2f37; --accent: #748ffc; --accent-fg: #0b0d10; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 880px; margin: 0 auto; padding: 48px 16px 64px; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  h2 { font-size: 19px; margin: 0 0 6px; }
  p { margin: 0 0 10px; }
  .muted { color: var(--muted); font-size: 14px; }
  .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin: 28px 0; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 20px; }
  a { color: var(--accent); }
  .links a { margin-right: 12px; font-size: 14px; }
  .links a.primary { display: inline-block; background: var(--accent); color: var(--accent-fg); padding: 6px 12px; border-radius: 6px; text-decoration: none; font-weight: 600; }
  code { font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--border); padding: 1px 4px; border-radius: 4px; overflow-wrap: anywhere; }
  pre { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 12px; overflow-x: auto; font: 13px ui-monospace, SFMono-Regular, Menlo, monospace; }
</style>
</head>
<body>
<main>
  <h1>Crossly API Reference</h1>
  <p class="muted">Spec version <strong>${esc(version)}</strong> · <a href="https://github.com/${repo}">github.com/${repo}</a> · <a href="https://github.com/${repo}/blob/main/CHANGELOG.md">changelog</a> · <a href="https://github.com/${repo}/releases">releases</a></p>
  <div class="grid">
${cards}
  </div>
  <h2>Generate a client</h2>
  <pre>npx @openapitools/openapi-generator-cli generate \\
  -i https://github.com/${repo}/releases/latest/download/seller.json \\
  -g typescript-fetch -o ./crossly-seller</pre>
  <p class="muted">Official SDKs already exist for many languages: see <a href="https://github.com/crossly-dev">github.com/crossly-dev</a>. A mock server for tests: <code>docker run -p 4010:4010 -p 4011:4011 ghcr.io/crossly-dev/crossly-mock</code>. Rendered with Scalar ${esc(scalarVersion)}.</p>
</main>
</body>
</html>
`,
);
console.log(`_site built: spec ${version}, seller ${stats.seller.ops} ops, buyer ${stats.buyer.ops} ops, Scalar ${scalarVersion}`);
