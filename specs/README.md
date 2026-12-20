# specs
Only specs of features that touch **several modules** (two or more of `server/`, `client/`, `reviewer-core/`, `mcp/`).
A feature inside one module goes to that module's own folder: `server/specs/`, `client/specs/`, `reviewer-core/specs/`, `mcp/specs/`.
One feature = one file, written before the code by the `spec-creator` agent: `YYYY-MM-DD-<feature>.md` (creation date + feature name), in English. The header has `Spec ID: SPEC-NN`, one sequence across all specs folders.
A spec says what and why. It may include workflow diagrams, service communication and contracts, but no implementation details; those go to the plan, which `implementation-planner` writes from the spec.
A multi-module feature gets one spec here, not one per module; `Module interactions` describes how the modules work together.
Sections: Problem and user · Goals / Non-goals · User stories · Acceptance criteria (EARS, `AC-N`) · Edge cases · Module interactions · Non-functional requirements (`NFR-N`) · Traceability (`AC`/`NFR` → goal, story, how to verify) · Inputs and provenance · Untrusted inputs · Open questions.
Status: `draft` → `approved` (only after the user says so) → `implemented`; `superseded` when a newer spec replaces it. Older `M*` specs keep their format.
When the implementation diverges from an approved spec: a correction that does not change behaviour is made in the spec by the main session in the same PR; changed behaviour needs a new spec with `Supersedes:`, and once that is approved the main session sets the old one to `superseded`.
`plans/` holds implementation plans for all features, written by `implementation-planner`; they are not specs.
