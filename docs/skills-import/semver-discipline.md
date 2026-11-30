---
name: semver-discipline
description: When a PR contains a breaking API change, check that it ships as a major version bump with a changelog entry; report a breaking change without a major bump as a WARNING.
type: security
---
# Semver discipline

Version numbers tell clients whether an upgrade is safe.

- **MAJOR** — any breaking change: removed/renamed route, removed/renamed/retyped response field, new required request field, changed status or error code.
- **MINOR** — backwards-compatible additions: new route, new optional field, new enum value in a request.
- **PATCH** — bug fixes that keep the contract.

## Flag
- A breaking change (see `breaking-change` / `response-schema`) without a MAJOR bump of the API version (`package.json` `version`, `/v1` → `/v2` prefix, or an `API_VERSION` constant) → WARNING.
- A breaking change without a CHANGELOG / migration note in the PR → WARNING.
- A MAJOR bump for a purely additive change → SUGGESTION (over-bumping trains clients to ignore majors).

## Good
```diff
- "version": "1.4.0"
+ "version": "2.0.0"
+ ## 2.0.0 — BREAKING: GET /skills/:id/stats renamed to /skills/:id/statistics
```

## Bad
```diff
- "version": "1.4.0"
+ "version": "1.4.1"   # route removed in a patch release
```
