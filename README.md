<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">Crossly OpenAPI specs</h1>
<p align="center">Public OpenAPI 3.0 specs for the Crossly seller and buyer APIs, versioned daily with a changelog and signed releases.</p>
<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/crossly-api.svg" alt="Crossly API" height="28"></a><br>
  <a href="https://github.com/crossly-dev/crossly-openapi/actions/workflows/ci.yml"><img src="https://github.com/crossly-dev/crossly-openapi/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/crossly-dev/crossly-openapi/actions/workflows/release.yml"><img src="https://github.com/crossly-dev/crossly-openapi/actions/workflows/release.yml/badge.svg" alt="release"></a>
  <a href="https://github.com/crossly-dev/crossly-openapi/blob/main/LICENSE"><img src="https://img.shields.io/github/license/crossly-dev/crossly-openapi" alt="License"></a>
</p>
<p align="center">
  <a href="https://crossly.net/docs">Docs</a> ·
  <a href="https://crossly.net/docs/api-sdks">Guide</a> ·
  <a href="https://crossly.net/register">Free account</a> ·
  <a href="https://github.com/crossly-dev">All Crossly repos</a>
</p>

## Quick start

Download a spec from the latest release, from a pinned release, or from git at a tag:

```sh
# latest
curl -fsSLO https://github.com/crossly-dev/crossly-openapi/releases/latest/download/seller.json
# a specific version
curl -fsSLO https://github.com/crossly-dev/crossly-openapi/releases/download/v0.1.0/buyer.yaml
# or straight from git at a tag
curl -fsSLO https://raw.githubusercontent.com/crossly-dev/crossly-openapi/v0.1.0/openapi/seller.json
```

Verify that a file came from this repository's release workflow:

```sh
gh attestation verify seller.json --repo crossly-dev/crossly-openapi
sha256sum -c SHA256SUMS --ignore-missing
```

## Overview

The public [OpenAPI 3.0](https://spec.openapis.org/oas/v3.0.3) descriptions of the [Crossly](https://crossly.net) API,
versioned in git. Crossly is a multi-marketplace crossposting platform for resellers: list once, sell on every
marketplace, and manage inventory, orders and shipping in one place.

| file | API | auth |
|---|---|---|
| [`openapi/seller.json`](https://github.com/crossly-dev/crossly-openapi/blob/main/openapi/seller.json) · [`.yaml`](https://github.com/crossly-dev/crossly-openapi/blob/main/openapi/seller.yaml) | **Seller**: your store, inventory, listings, crossposting, orders, shipping, analytics, webhooks | Personal Access Token (`crossly_pat_…`, Settings → API & developers → Personal Access Tokens) or a seller OAuth token |
| [`openapi/buyer.json`](https://github.com/crossly-dev/crossly-openapi/blob/main/openapi/buyer.json) · [`.yaml`](https://github.com/crossly-dev/crossly-openapi/blob/main/openapi/buyer.yaml) | **Buyer**: catalog search, cart, checkout, orders, wishlists, offers, cashback | Buyer OAuth token (`crossly_oat_…`) with `buyer:*` scopes |

Both use the server `https://crossly.net/api` and bearer authentication. The two tokens are not interchangeable.

**Browse the reference:** <https://crossly-dev.github.io/crossly-openapi/>

## How it updates

A [daily workflow](https://github.com/crossly-dev/crossly-openapi/blob/main/.github/workflows/release.yml) fetches `https://crossly.net/openapi/{seller,buyer}.json`. When the
sha256 of either spec's canonical JSON (keys sorted) differs from [`state.json`](https://github.com/crossly-dev/crossly-openapi/blob/main/state.json), it:

1. writes the JSON and YAML copies into `openapi/`,
2. prepends a [CHANGELOG](https://github.com/crossly-dev/crossly-openapi/blob/main/CHANGELOG.md) entry listing the operations and models that were added, changed or removed,
3. bumps the version (a removed operation or model is **breaking**: minor bump while 0.x, major after 1.0; anything
   else is a patch),
4. commits, tags `vX.Y.Z`, and creates a [GitHub Release](https://github.com/crossly-dev/crossly-openapi/releases)
   with the four spec files and `SHA256SUMS`, each with signed SLSA build provenance,
5. rebuilds the reference site.

A reordering that does not change the canonical JSON is not a release. "Changed" means anything other than the
summary or description of an operation, or anything at all in a model; a changed operation can still be breaking (a
new required field), so read the entry when upgrading.

## Generate your own client

Official SDKs already exist (TypeScript, Python, Go, Ruby, PHP, Java, Kotlin, C#, Rust, Swift, Dart, Elixir; see
[github.com/crossly-dev](https://github.com/crossly-dev)) and a CLI (`npm i -g @crossly/cli`). For anything else,
point a generator at a pinned spec.

[OpenAPI Generator](https://openapi-generator.tech) (Java 11+):

```sh
npx @openapitools/openapi-generator-cli generate \
  -i https://github.com/crossly-dev/crossly-openapi/releases/download/v0.1.0/seller.json \
  -g python -o ./crossly-seller --additional-properties=packageName=crossly_seller
```

[openapi-typescript](https://openapi-ts.dev) (types only, pairs with `openapi-fetch`):

```sh
npx openapi-typescript https://github.com/crossly-dev/crossly-openapi/releases/latest/download/buyer.json -o crossly-buyer.d.ts
```

[oapi-codegen](https://github.com/oapi-codegen/oapi-codegen) (Go):

```sh
go run github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@latest -generate types,client -package crossly seller.json > crossly.gen.go
```

Notes for generators:

- The seller spec is large (about 2,700 operations and 5,600 models, 11 MB). Most generators handle it but need memory:
  give Java `-Xmx4g`, Node `NODE_OPTIONS=--max-old-space-size=6144`. Generate only the tags you need where the tool
  supports it (OpenAPI Generator: `--openapi-normalizer FILTER="tag:Inventory|Orders"`).
- Every operation has an `operationId`, so method names are stable across releases; the CHANGELOG lists removals by
  `operationId`.
- Error responses share one `Error` schema (`{ error: { code, message, details? }, correlationId? }`); branch on
  `error.code`, not the message, and quote `correlationId` when you report
  a problem.

## Test against a mock

[crossly-mock](https://github.com/crossly-dev/crossly-mock) serves these specs with realistic example responses and
request validation:

```sh
docker run --rm -p 4010:4010 -p 4011:4011 ghcr.io/crossly-dev/crossly-mock
curl -H 'Authorization: Bearer crossly_pat_test' http://localhost:4010/v1/me
```

## Repository layout

| path | what |
|---|---|
| `openapi/` | the specs (generated: do not edit by hand, the next sync overwrites them) |
| `state.json` | current version and the canonical sha256 of each spec |
| `scripts/sync.mjs` | fetch, diff, version, CHANGELOG |
| `scripts/lint.mjs` | Redocly `recommended` lint: new structural errors fail CI, style is reported in the job summary |
| `lint-baseline.json` | structural problems the live spec already has; listed in each release's notes until fixed upstream |
| `scripts/build-site.mjs` | the reference site (Scalar, vendored) for GitHub Pages |

The specs are generated from the Crossly API's route schemas. Report a wrong or missing description as an
[issue](https://github.com/crossly-dev/crossly-openapi/issues); pull requests that edit `openapi/` cannot be merged
because the next sync replaces them, but they are a fine way to show the fix. Security reports: use
[private vulnerability reporting](https://github.com/crossly-dev/crossly-openapi/security/advisories/new).

## Links

- [Create a free Crossly account](https://crossly.net/register)
- [Documentation](https://crossly.net/docs)

## License

[MIT](https://github.com/crossly-dev/crossly-openapi/blob/main/LICENSE)

---

<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/crossly.svg" alt="Crossly"></a>
</p>
<p align="center">
  <b>Crossly</b>: list once, sell everywhere.<br>
  <a href="https://crossly.net">Website</a> · <a href="https://crossly.net/docs">API docs</a> · <a href="https://github.com/crossly-dev/crossly-sdk">SDK</a> · <a href="https://github.com/crossly-dev/crossly-cli">CLI</a> · <a href="https://github.com/crossly-dev/crossly-mcp">MCP</a> · <a href="https://github.com/crossly-dev">All repos</a>
</p>
