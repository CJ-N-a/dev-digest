---
name: breaking-change
description: When a PR changes or removes a public HTTP route (path, method, params, required body field, status code), report it as CRITICAL and name the client call that breaks.
type: security
---
# Breaking change

A public contract is anything a caller outside this diff already relies on: route path, HTTP method, path/query params, required request fields, status codes and error codes.

## Flag as CRITICAL
- A route path is renamed or moved (`GET /skills/:id/stats` → `/skills/:id/statistics`) and the old path is not kept.
- A route or method is removed (`POST /agents/:id/skills` deleted).
- A request field becomes required, changes type, or a param is renamed.
- A success status code changes (200 → 201/204) or an error code string changes.

For each finding: cite the changed line, name the old contract, and name who breaks (the web client hook, CI runner, external API users).

## Good
```ts
// old path kept as a deprecated alias while clients migrate
app.get('/skills/:id/statistics', handler);
app.get('/skills/:id/stats', { deprecated: true }, handler);
```

## Bad
```ts
// old path silently gone — every caller of /stats now gets 404
app.get('/skills/:id/statistics', handler);
```

Not a breaking change: adding a new route, adding an OPTIONAL request field, internal refactors that keep the path and shape.
