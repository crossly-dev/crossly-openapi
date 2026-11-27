#!/usr/bin/env node
// The YAML copies must say exactly what the JSON says (sync.mjs writes both; this catches hand edits).
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

let bad = 0;
for (const api of ['seller', 'buyer']) {
  const json = JSON.stringify(JSON.parse(readFileSync(`openapi/${api}.json`, 'utf8')));
  const yaml = JSON.stringify(parse(readFileSync(`openapi/${api}.yaml`, 'utf8'), { maxAliasCount: -1 }));
  if (json === yaml) console.log(`${api}: yaml == json`);
  else {
    console.error(`::error file=openapi/${api}.yaml::differs from openapi/${api}.json (run scripts/sync.mjs with FORCE=true)`);
    bad++;
  }
}
process.exit(bad ? 1 : 0);
