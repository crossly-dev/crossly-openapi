#!/usr/bin/env node
/**
 * Lint the committed specs with Redocly and report, failing only when a spec is structurally invalid.
 *
 *   node scripts/lint.mjs [openapi/seller.json openapi/buyer.json]
 *
 * Runs `redocly lint --format=json` (the `recommended` ruleset, redocly.yaml), groups the problems by rule, writes a
 * table to $GITHUB_STEP_SUMMARY, and exits 1 only if a BLOCKING rule fired: the document does not match the OpenAPI
 * 3.0 schema or a $ref does not resolve. Style findings never fail the build.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';

const BLOCKING = new Set(['struct', 'no-unresolved-refs', 'spec']);
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['openapi/seller.json', 'openapi/buyer.json'];
const bin = process.platform === 'win32' ? 'node_modules\.bin\redocly.cmd' : 'node_modules/.bin/redocly';
let blocking = 0;
const summary = ['## OpenAPI lint (Redocly `recommended`, report-only except structural errors)', ''];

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
  const report = JSON.parse(res.stdout.slice(start));
  const byRule = new Map();
  for (const p of report.problems ?? []) {
    const r = byRule.get(p.ruleId) ?? { severity: p.severity, count: 0, example: p };
    r.count++;
    byRule.set(p.ruleId, r);
  }
  const rows = [...byRule.entries()].sort((a, b) => b[1].count - a[1].count);
  summary.push(`### ${file}`, '', rows.length ? '| rule | severity | count | first finding |' : 'No problems.', ...(rows.length ? ['|---|---|---:|---|'] : []));
  for (const [rule, r] of rows) {
    const where = r.example.location?.[0]?.pointer ?? '';
    const msg = String(r.example.message ?? '').replace(/\|/g, '\|').replace(/\s+/g, ' ').slice(0, 140);
    const isBlocking = BLOCKING.has(rule);
    summary.push(`| \`${rule}\` | ${isBlocking ? '**blocking**' : r.severity} | ${r.count} | ${msg} \`${where.slice(0, 80)}\` |`);
    console.log(`${file}: ${rule} x${r.count}${isBlocking ? ' (BLOCKING)' : ''}`);
    if (isBlocking) {
      blocking += r.count;
      for (const p of (report.problems ?? []).filter((x) => x.ruleId === rule).slice(0, 20)) {
        console.log(`::error file=${file},title=${rule}::${String(p.message).replace(/\n/g, ' ')} at ${p.location?.[0]?.pointer ?? '?'}`);
      }
    }
  }
  summary.push('');
}

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
if (blocking) {
  console.error(`${blocking} structural problem(s): the spec is not valid OpenAPI`);
  process.exit(1);
}
console.log('specs are structurally valid (style findings are in the job summary)');
