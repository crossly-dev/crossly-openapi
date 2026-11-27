#!/usr/bin/env node
/**
 * Lint the committed specs with Redocly and report, failing only when a spec is structurally invalid.
 *
 *   node scripts/lint.mjs [--report-only] [openapi/seller.json openapi/buyer.json]
 *
 * Runs `redocly lint --format=json` (the `recommended` ruleset, redocly.yaml), groups the problems by rule and writes a
 * table to $GITHUB_STEP_SUMMARY. Exits 1 only if a BLOCKING rule fired somewhere lint-baseline.json does not already
 * list: the document does not match the OpenAPI 3.0 schema, or a $ref does not resolve. Style findings never fail.
 *
 * lint-baseline.json holds structural problems the live spec already has (reported upstream). They are still printed,
 * as warnings, and written to lint-report.md for the release notes; a NEW one fails. --report-only never fails: the
 * release workflow uses it, because a snapshot of what Crossly publishes is worth versioning, problems and all.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const BLOCKING = new Set(['struct', 'no-unresolved-refs', 'spec']);
const args = process.argv.slice(2);
const reportOnly = args.includes('--report-only');
const positional = args.filter((a) => !a.startsWith('--'));
const files = positional.length ? positional : ['openapi/seller.json', 'openapi/buyer.json'];
const baseline = existsSync('lint-baseline.json') ? (JSON.parse(readFileSync('lint-baseline.json', 'utf8')).known ?? []) : [];
const pointerOf = (p) => p.location?.[0]?.pointer ?? '';
const isKnown = (file, p) => baseline.some((b) => b.file === file && b.rule === p.ruleId && b.pointer === pointerOf(p));
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const bin = process.platform === 'win32' ? 'node_modules\\.bin\\redocly.cmd' : 'node_modules/.bin/redocly';

let fresh = 0;
const structural = [];
const summary = ['## OpenAPI lint (Redocly `recommended`; only structural errors block)', ''];

for (const file of files) {
  if (!existsSync(file)) {
    console.error(`${file}: missing`);
    process.exit(2);
  }
  const res = spawnSync(bin, ['lint', file, '--format=json', '--max-problems=1000000', '--config=redocly.yaml'], {
    encoding: 'utf8',
    maxBuffer: 1 << 30,
    shell: process.platform === 'win32',
  });
  const start = res.stdout.indexOf('{');
  if (start < 0) {
    console.error(res.stdout, res.stderr);
    console.error(`${file}: redocly produced no JSON report (exit ${res.status})`);
    process.exit(2);
  }
  const problems = JSON.parse(res.stdout.slice(start)).problems ?? [];
  const byRule = new Map();
  for (const p of problems) {
    const r = byRule.get(p.ruleId) ?? { severity: p.severity, count: 0, example: p };
    r.count++;
    byRule.set(p.ruleId, r);
  }
  const rows = [...byRule.entries()].sort((a, b) => b[1].count - a[1].count);
  summary.push(`### ${file}`, '');
  if (rows.length) summary.push('| rule | severity | count | first finding |', '|---|---|---:|---|');
  else summary.push('No problems.');
  for (const [rule, r] of rows) {
    const msg = oneLine(r.example.message).replace(/\|/g, '\\|').slice(0, 140);
    const blocking = BLOCKING.has(rule);
    summary.push(`| \`${rule}\` | ${blocking ? '**structural**' : r.severity} | ${r.count} | ${msg} \`${pointerOf(r.example).slice(0, 90)}\` |`);
    console.log(`${file}: ${rule} x${r.count}${blocking ? ' (structural)' : ''}`);
    if (!blocking) continue;
    for (const p of problems.filter((x) => x.ruleId === rule)) {
      const known = isKnown(file, p);
      if (!known) fresh++;
      structural.push(`- \`${file}\` \`${pointerOf(p)}\`: ${oneLine(p.message)}${known ? '' : ' (new)'}`);
      const level = known || reportOnly ? 'warning' : 'error';
      console.log(`::${level} file=${file},title=${rule}${known ? ' (known, in lint-baseline.json)' : ''}::${oneLine(p.message)} at ${pointerOf(p)}`);
    }
  }
  summary.push('');
}

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
writeFileSync(
  'lint-report.md',
  structural.length
    ? `### Known spec problems\n\nThese parts of the published spec are not valid OpenAPI 3.0.3; strict tools may reject them:\n\n${structural.join('\n')}\n`
    : '',
);
if (fresh && !reportOnly) {
  console.error(`${fresh} new structural problem(s): the spec is not valid OpenAPI (known ones live in lint-baseline.json)`);
  process.exit(1);
}
console.log(
  fresh
    ? `${fresh} new structural problem(s), reported only`
    : `no new structural problems (${structural.length} known); style findings are in the job summary`,
);
