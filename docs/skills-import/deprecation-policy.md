---
name: deprecation-policy
description: When a PR removes or renames a public route or field, require a deprecation step instead of silent removal (deprecated alias, Deprecation/Sunset headers, @deprecated JSDoc); report silent removal as CRITICAL.
type: security
---
# Deprecation policy

Public API is removed in two steps, never in one PR:

1. **Deprecate** — keep the old route/field working, mark it, and point to the replacement:
   - routes: keep the old path as an alias; send `Deprecation: true` and `Sunset: <date>` headers; log usage;
   - fields: keep the old field next to the new one, mark it `/** @deprecated use pull_frequency */`;
   - document the replacement and the sunset date in the changelog.
2. **Remove** — only after the sunset date, in a MAJOR release.

## Flag
- A public route or response field removed or renamed with no deprecated alias → CRITICAL ("silent removal").
- A deprecation without a replacement or a sunset date → WARNING.

## Good
```ts
/** @deprecated use PUT /agents/:id/skills; removed after 2027-03-01 */
app.post('/agents/:id/skills', (req, reply) => {
  reply.header('Deprecation', 'true').header('Sunset', 'Mon, 01 Mar 2027 00:00:00 GMT');
  return legacyLinkSkills(req);
});
```

## Bad
```diff
- app.post('/agents/:id/skills', legacyLinkSkills);
  // removed — callers now get 404 with no warning
```
