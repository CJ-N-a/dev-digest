# specs
One feature = one file, written before the code by the `spec-creator` agent: `YYYY-MM-DD-<feature>.md` (creation date + feature name), in English. The header has `Spec ID: SPEC-NN`, one sequence across all specs folders.
A spec says what and why. It may include workflow diagrams, service communication and contracts, but no implementation details; those go to the plan, which `implementation-planner` writes from the spec.
Feature in one package → `<package>/specs/`; two or more → root `specs/`.
Sections: Problem and user · Goals / Non-goals · User stories · Acceptance criteria (EARS, `AC-N`) · Edge cases · Module interactions · Non-functional requirements (`NFR-N`) · Traceability (`AC`/`NFR` → goal, story, how to verify) · Inputs and provenance · Untrusted inputs · Open questions.
Status: `draft` → `approved` (only after the user says so) → `implemented`; `superseded` when a newer spec replaces it. Older `M*` specs keep their format.
When the implementation diverges from an approved spec: a correction that does not change behaviour is made in the spec by the main session in the same PR; changed behaviour needs a new spec with `Supersedes:`, and once that is approved the main session sets the old one to `superseded`.
