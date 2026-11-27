#!/usr/bin/env node
/**
 * Fetch the public Crossly OpenAPI specs and, when they changed, write them into openapi/ with a CHANGELOG entry
 * and the next version.
 *
 *   node scripts/sync.mjs              FORCE=true to release even when nothing changed
 *
 * Change = a different sha256 of the spec's canonical JSON (keys sorted, recursively) than state.json records, so a
 * re-serialisation that only reorders keys is not a release.
 *
 * The diff compares the fresh spec against the copy committed in openapi/: one hash per operation (method + path,
 * ignoring summary/description) and one per component schema (the same fingerprint the Crossly SDK repos use).
 *
 *   operation or model REMOVED   breaking   0.x: minor bump (0.4.2 -> 0.5.0); >=1.0: major
 *   anything added or changed    additive   patch bump
 *   docs-only change             patch bump (the files still changed)
 *   first run (no openapi/*.json) 0.1.0
 *
 * Writes openapi/{seller,buyer}.{json,yaml}, state.json, CHANGELOG.md, release-notes.md (this release's entry, for
 * the GitHub Release; gitignored) and `changed=`, `version=`, `tag=` to $GITHUB_OUTPUT.
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify as toYaml } from 'yaml';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'openapi');
const BASE = process.env.CROSSLY_OPENAPI_BASE || 'https://crossly.net/openapi';
const APIS = ['seller', 'buyer'];
const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace'];
const LIST_CAP = 80;
const FIRST_VERSION = '0.1.0';

const read = (p, dflt) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : dflt);
const hash = (v) => createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 12);
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
      : v;
const sha256 = (spec) => createHash('sha256').update(JSON.stringify(canonical(spec))).digest('hex');

function fingerprint(spec) {
  const ops = {};
  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const m of METHODS) {
      if (!item[m]) continue;
      const { summary: _s, description: _d, ...shape } = item[m];
      // Path-level parameters belong to every operation under the path.
      ops[`${m.toUpperCase()} ${path}`] = { id: item[m].operationId ?? null, sig: hash(canonical([item.parameters ?? null, shape])) };
    }
  }
  const schemas = {};
  for (const [name, s] of Object.entries(spec.components?.schemas ?? {})) schemas[name] = hash(canonical(s));
  return { ops, schemas };
}

function diff(before, after) {
  const d = { opsAdded: [], opsRemoved: [], opsChanged: [], schemasAdded: [], schemasRemoved: [], schemasChanged: [] };
  for (const [k, v] of Object.entries(after.ops)) {
    if (!before.ops[k]) d.opsAdded.push(k);
    else if (before.ops[k].sig !== v.sig) d.opsChanged.push(k);
  }
  for (const k of Object.keys(before.ops)) if (!after.ops[k]) d.opsRemoved.push(k);
  for (const [k, v] of Object.entries(after.schemas)) {
    if (!(k in before.schemas)) d.schemasAdded.push(k);
    else if (before.schemas[k] !== v) d.schemasChanged.push(k);
  }
  for (const k of Object.keys(before.schemas)) if (!(k in after.schemas)) d.schemasRemoved.push(k);
  for (const list of Object.values(d)) list.sort();
  return d;
}

function bump(v, level) {
  const [maj, min, pat] = v.split('-')[0].split('.').map(Number);
  if (level === 'breaking') return maj === 0 ? `0.${min + 1}.0` : `${maj + 1}.0.0`;
  return `${maj}.${min}.${pat + 1}`;
}

async function fetchSpec(api) {
  const url = `${BASE}/${api}.json`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'crossly-openapi-sync' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const spec = await res.json();
      if (typeof spec.openapi !== 'string' || !spec.paths || !spec.info) throw new Error('not an OpenAPI document');
      return spec;
    } catch (err) {
      if (attempt >= 3) {
        console.error(`${url}: ${err.message}`);
        process.exit(1);
      }
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

const state = read(join(ROOT, 'state.json'), { version: null, specs: {} });
const fresh = {};
const shas = {};
let changed = process.env.FORCE === 'true';
for (const api of APIS) {
  fresh[api] = await fetchSpec(api);
  shas[api] = sha256(fresh[api]);
  const was = state.specs?.[api];
  const ops = Object.keys(fingerprint(fresh[api]).ops).length;
  console.log(`${api}: ${ops} operations, sha ${shas[api].slice(0, 9)}${was === shas[api] ? ' (unchanged)' : was ? ` (was ${was.slice(0, 9)})` : ' (first run)'}`);
  if (was !== shas[api]) changed = true;
}

const output = (s) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, s);
if (!changed) {
  console.log('specs unchanged: nothing to release');
  output('changed=false\n');
  process.exit(0);
}

let level = 'none';
const first = !state.version;
const sections = [];
mkdirSync(OUT, { recursive: true });
for (const api of APIS) {
  const spec = fresh[api];
  const jsonPath = join(OUT, `${api}.json`);
  const after = fingerprint(spec);
  const prior = read(jsonPath, null);
  const title = `### ${api} (${spec.info.title}, OpenAPI ${spec.openapi})`;
  if (!prior) {
    sections.push(`${title}\n\nFirst release: ${Object.keys(after.ops).length} operations, ${Object.keys(after.schemas).length} models.`);
  } else {
    const before = fingerprint(prior);
    const d = diff(before, after);
    if (d.opsRemoved.length || d.schemasRemoved.length) level = 'breaking';
    else if (level !== 'breaking' && Object.values(d).some((l) => l.length)) level = 'additive';
    const label = (op) => {
      const id = after.ops[op]?.id ?? before.ops[op]?.id;
      return id ? `\`${id}\` (${op})` : `\`${op}\``;
    };
    const block = (heading, items, fmt = (x) => `\`${x}\``) =>
      items.length
        ? [`**${heading}** (${items.length})`, '', ...items.slice(0, LIST_CAP).map((x) => `- ${fmt(x)}`), ...(items.length > LIST_CAP ? [`- … and ${items.length - LIST_CAP} more`] : []), '']
        : [];
    const lines = [
      ...block('Removed operations (breaking)', d.opsRemoved, label),
      ...block('Removed models (breaking)', d.schemasRemoved),
      ...block('New operations', d.opsAdded, label),
      ...block('Changed operations', d.opsChanged, label),
      ...block('New models', d.schemasAdded),
      ...block('Changed models', d.schemasChanged),
    ];
    const totals = `${Object.keys(after.ops).length} operations, ${Object.keys(after.schemas).length} models.`;
    sections.push(`${title}\n\n${lines.length ? lines.join('\n').trimEnd() : 'No operation or model changes (descriptions, metadata or ordering only).'}\n\n${totals}`);
  }
  writeFileSync(jsonPath, `${JSON.stringify(spec, null, 2)}\n`);
  writeFileSync(join(OUT, `${api}.yaml`), toYaml(spec, { lineWidth: 0, aliasDuplicateObjects: false }));
}

const version = first ? FIRST_VERSION : bump(state.version, level);
const date = new Date().toISOString().slice(0, 10);
const entry = [
  `## ${version} (${date})`,
  '',
  `Fetched from ${BASE}: seller \`${shas.seller.slice(0, 12)}\`, buyer \`${shas.buyer.slice(0, 12)}\` (sha256 of the canonical JSON).${level === 'breaking' ? ' **Contains breaking changes.**' : ''}`,
  '',
  sections.join('\n\n'),
  '',
].join('\n');

const changelogPath = join(ROOT, 'CHANGELOG.md');
const head =
  '# Changelog\n\nEvery release is a snapshot of the public Crossly OpenAPI specs; each entry lists the operations and models that were added, changed or removed. A removal is breaking and bumps the minor version while 0.x.\n\n';
const priorLog = existsSync(changelogPath) ? readFileSync(changelogPath, 'utf8') : '';
const at = priorLog.search(/^## /m);
const old = at >= 0 ? priorLog.slice(at) : '';
writeFileSync(changelogPath, `${head}${entry}\n${old.trimStart()}`.trimEnd() + '\n');
writeFileSync(join(ROOT, 'release-notes.md'), entry);
writeFileSync(join(ROOT, 'state.json'), `${JSON.stringify({ version, specs: shas }, null, 2)}\n`);

console.log(`version ${state.version ?? '(none)'} -> ${version} (${first ? 'first release' : level})`);
output(`changed=true\nversion=${version}\ntag=v${version}\nlevel=${first ? 'first' : level}\n`);
