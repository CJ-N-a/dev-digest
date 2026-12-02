---
name: response-schema
description: When a PR changes a response schema (renamed, removed or retyped field, optional↔required), report each field change and how existing readers of that field break.
type: security
---
# Response schema

Clients read response fields by name and type. Any change to an existing field in a response contract (Zod schema in `vendor/shared/contracts`, DTO mapper, serializer) is a contract change.

## Flag
- **CRITICAL** — field renamed or removed (`pull_rate` → `pull_frequency`), type changed (`number` → `string`), nullable/optional field that clients dereference becomes absent.
- **WARNING** — optional → required in a request, required → optional in a response (readers may now get `undefined`), enum value removed.
- Check that the server schema, the DTO mapper and every client copy (`client/src/vendor/shared`) change together. A server-only rename means the client still reads the old name.

## Good
```ts
// additive: new name added, old one kept until clients migrate
SkillSummary = z.object({ pull_rate: z.number().nullable(), pull_frequency: z.number().nullable() });
```

## Bad
```ts
// rename in the server contract only — the client still renders summary.pull_rate → undefined
SkillSummary = z.object({ pull_frequency: z.number().nullable() });
```
