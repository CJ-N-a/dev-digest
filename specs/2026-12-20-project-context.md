# Spec: Project Context
Spec ID: SPEC-01
Status: approved
Supersedes: none

## Problem and user
The user runs AI reviews of GitHub pull requests with their own agents and skills. The rules a change must follow are often written down already: specifications, architecture notes, incident write-ups and other markdown files in the repository.

Today a review does not see those files. The agent gets the diff, its system prompt, its skills and some code structure, so it cannot notice that a change breaks a written requirement. The only workaround is to copy the text into a system prompt or a skill, where it goes stale and its size is hard to judge. The run trace has a "Specs read" line, but it is always empty.

Terms used below:
- **Document:** a markdown file of an imported repository that AC-2 lists.
- **Local copy:** the checkout of the repository's default branch that DevDigest keeps on the user's machine.
- **Document set:** the ordered list of documents attached to one agent or one skill for one repository.
- **Inherited document:** a document that reaches an agent through a skill, not through the agent's own set.

## Goals / Non-goals
Goals:
- **G-1:** The user can find and read every project document of a repository in one place.
- **G-2:** The user can choose, per repository, which documents each agent and each skill uses, and in what order.
- **G-3:** Before a run, the user can see how many tokens the documents add to the prompt.
- **G-4:** A review run receives the full text of the chosen documents from the repository of the pull request.
- **G-5:** After a run, the user can see which documents were used or skipped and read the exact text that was sent.
- **G-6:** A missing or unusable document never stops a review.

Non-goals:
- **Editing documents.** No create, edit, folder or upload controls, although 2.png shows them. A resync resets the local copy to the remote branch, so local edits to tracked files would be lost unless DevDigest also committed and pushed them or kept a separate store.
- **Coverage score.** The ring on 2.png is dropped; only the usage count stays.
- **Indexing, chunks or semantic search.** Documents are sent as full text, not as retrieved fragments.
- **Attaching from the Project Context page.** Documents are attached only in the Context tabs of the agent and skill editors; the Project Context page is for finding and reading them. A shortcut from the page is deferred.
- **Attaching documents automatically** by relevance to the pull request.
- **A list of inherited documents on the agent's tab.** The tab shows only their number and tokens (AC-36). Read-only rows with the skill name are deferred.
- **A path list for skills.** The "SERIALIZES AS" block of 4.png is not shown. Documents of a skill are sent as full text in the same `## Project context` section as the agent's own documents.
- **Reporting the end or failure of a resync.** The page shows only that a resync has started and then re-reads the list. Reporting the outcome is deferred.
- **Documents from the pull request's branch.** Texts come from the default branch as of the last resync, so a pull request cannot change the requirements it is reviewed against. A specification changed in the same pull request is used only after the merge and a resync.
- **Documents from outside the repository:** web pages, uploads, other repositories.
- **Other consumers:** the intent classifier, evals, reviews in GitHub Actions and the MCP tools do not receive documents.

## User stories
- **US-1:** As a reviewer, I want to browse and read the repository's documents, so that I know what can be given to my agents.
- **US-2:** As a reviewer, I want to attach documents to an agent in a chosen order, so that its reviews take our written requirements into account.
- **US-3:** As a reviewer, I want to attach documents to a skill, so that every agent using the skill gets them without extra setup.
- **US-4:** As a reviewer, I want to see the token count while I attach documents, so that I can control the size and cost of each prompt.
- **US-5:** As a reviewer, I want each run to use the attached documents of the pull request's repository, so that findings reflect that project.
- **US-6:** As a reviewer, I want to open the attached documents in the run trace, so that I can check exactly what the model was given.

## Acceptance criteria (EARS)
### Project Context page
- **AC-1:** The sidebar shall show a "Project Context" item in the WORKSPACE group that opens the Project Context page of the active repository.
- **AC-2:** The Project Context page shall list every file with the extension `.md` (in any letter case) in the local copy, except files inside a folder named `node_modules`, `vendor`, `dist`, `build`, `out` or `coverage`, or inside a folder whose name starts with a dot other than `.devdigest`.
- **AC-3:** The document lists shall label a document `specs`, `docs` or `insights` after the folder of that name (in any letter case) in its path that is closest to the file, and show no label on documents without such a folder.
- **AC-4:** The Project Context page shall order documents by label (`specs`, `docs`, `insights`, then unlabelled) and alphabetically by path within each group.
- **AC-5:** The document lists shall show the file name and the folder path of every document.
- **AC-6:** WHEN the Project Context page opens with at least one document, the page shall show the first document as selected.
- **AC-7:** WHEN the user selects a document, the Project Context page shall show its name and its text rendered as markdown.
- **AC-8:** The Project Context page shall show the estimated token count of the selected document.
- **AC-9:** The Project Context page shall show "Used by N agents" for the selected document, where N is the number of agents in the workspace, enabled or disabled, whose runs on this repository would receive the document directly or through an enabled skill, each agent counted once.
- **AC-10:** The Project Context page shall show the number of listed documents under the list.
- **AC-80:** The Project Context page shall show next to that number the total estimated tokens of all listed documents, in the form "12 files · ≈ 8,400 tokens total".
- **AC-81:** IF a listed document is too large or unreadable, THEN the Project Context page shall count it as 0 tokens in the total.

The total of AC-80 is the size of all documents in the repository, not the cost of a run. The number for a run is in the Context tab (AC-34, AC-35).

- **AC-11:** The Project Context page shall offer no control that creates, uploads, moves, deletes or changes a document.
- **AC-12:** WHEN the user activates the resync button, the Project Context page shall request a resync of the local copy.
- **AC-77:** WHEN a resync request is accepted, the Project Context page shall show a message that the resync has started.
- **AC-13:** WHEN a resync request is accepted, the Project Context page shall re-read the document list every 5 seconds for 60 seconds.
- **AC-14:** IF the resync request fails, THEN the Project Context page shall show an error message and keep the current list.
- **AC-15:** WHILE the document list is loading, the Project Context page shall show placeholder rows.
- **AC-16:** IF the repository has no documents, THEN the Project Context page shall show an empty state that names which files are listed.
- **AC-17:** IF the repository has no local copy yet, THEN the Project Context page shall show a message that the repository is not cloned yet, with a Retry button.
- **AC-18:** IF the document list cannot be loaded, THEN the Project Context page shall show an error message with a Retry button.
- **AC-19:** IF the text of the selected document cannot be loaded, THEN the Project Context page shall show an error message with a Retry button in the document pane and keep the list usable.
- **AC-20:** IF a document contains an image, THEN the rendered view shall show the image's description and address as text without loading the image.

### Context tab in the agent and skill editors
- **AC-21:** The agent editor shall have a Context tab after the Skills tab that lists the documents of the active repository, attached documents first in their saved order, then the others in the order of AC-4.
- **AC-22:** The skill editor shall have a Context tab after the Config tab that lists the documents of the active repository in the same order as AC-21.
- **AC-23:** The Context tab of an agent shall show "N of M attached", where N is the number of the agent's own attached documents and M is the number of rows in the unfiltered list.
- **AC-24:** The Context tab of a skill shall show "N attached", where N is the number of the skill's attached documents.
- **AC-82:** WHILE a repository is active, the Context tab shall show the repository's name in its header.
- **AC-25:** WHEN the user types in the filter field, the Context tab shall show only documents whose path contains the typed text in any letter case.
- **AC-26:** IF no document matches the filter, THEN the Context tab shall show a message that no documents match.
- **AC-27:** WHEN the user ticks a document, the Context tab shall add it to the end of the document set and save the set.
- **AC-28:** WHEN the user unticks a document, the Context tab shall remove it from the document set and save the set.
- **AC-29:** WHEN the user moves an attached document by dragging it or with the Up and Down keys on its handle, the Context tab shall save the new order of the whole document set, including rows hidden by the filter.
- **AC-30:** IF saving a document set fails, THEN the Context tab shall return to the last saved set and its token totals.
- **AC-31:** IF saving a document set fails, THEN the Context tab shall show an error message.
- **AC-32:** WHEN the user activates Preview on a document, the Context tab shall open its rendered text in a dialog without changing the document set.

While choosing documents, the user sees how many tokens they will take when the review runs:

- **AC-33:** The Context tab shall show the estimated token count of each document, attached or not.
- **AC-34:** The Context tab of a skill shall show the total estimated tokens of the skill's attached documents.
- **AC-35:** The Context tab of an agent shall show the total estimated tokens of all documents a run on the active repository would receive, own and inherited, each document counted once.
- **AC-36:** WHILE the agent's total includes inherited documents that are not in the agent's own set, the Context tab of the agent shall show the number and the estimated tokens of those documents separately.
- **AC-37:** WHEN the user ticks or unticks a document, the Context tab shall update the token totals at once, without waiting for the save or a page reload.
- **AC-38:** The token estimate of a document shall be its number of characters divided by 4, rounded up, shown with the "≈" sign.
- **AC-39:** WHERE the agent's review strategy sends, or for large changes may send, one request per file, the Context tab of the agent shall state that the documents are sent again with every request.
- **AC-40:** WHILE the agent's total is above 20,000 estimated tokens, the Context tab of the agent shall show a warning that the prompt may become expensive or exceed the model's limit.
- **AC-41:** IF a document is larger than 2 MB or not readable as text, THEN the document lists shall mark it "Too large" or "Unreadable".
- **AC-78:** IF a document that is not attached is marked "Too large" or "Unreadable", THEN the Context tab shall not allow ticking it.
- **AC-42:** IF an attached document no longer exists in the local copy, THEN the Context tab shall keep its row and mark it "Missing".
- **AC-79:** IF an attached document is missing, too large or unreadable, THEN the Context tab shall count it as 0 tokens.
- **AC-43:** WHILE an attached document is missing, too large or unreadable, the Context tab shall let the user untick it.
- **AC-44:** WHEN the user switches the active repository, the Context tab shall show the documents and the document set of the new repository.
- **AC-45:** IF no repository has been added, THEN the Context tab shall show an empty state that asks the user to add one.
- **AC-46:** IF the documents or the document set cannot be loaded, THEN the Context tab shall show an error message with a Retry button.
- **AC-47:** WHILE a new skill has not been saved yet, the skill editor shall keep the Context tab disabled.

### Document sets
- **AC-48:** The API shall keep a separate document set for each combination of agent or skill and repository.
- **AC-49:** WHEN a skill's document set changes, the API shall keep the skill's version number unchanged.
- **AC-50:** WHEN an agent's document set changes, the API shall keep the agent's version number unchanged.
- **AC-51:** WHEN the user restores an older version of a skill, the API shall keep the skill's document sets unchanged.
- **AC-52:** WHEN an agent, a skill or a repository is deleted, the API shall delete its document sets.
- **AC-53:** IF a submitted document set contains a path that is absolute, leaves the repository, does not end in `.md` or lies in a folder excluded by AC-2, contains a path twice, or has more than 100 paths, THEN the API shall reject it with a validation error and keep the saved set.
- **AC-54:** IF a request names an agent, a skill or a repository outside the user's workspace, THEN the API shall answer "not found".

### Review run
- **AC-55:** WHEN an agent's run starts, the API shall pass to the review engine the full, uncut text of every document in the agent's own set and in the sets of its enabled skills for the pull request's repository.
- **AC-56:** The review engine shall place the document texts in one `## Project context` section of the prompt, each inside its own block marked as untrusted data.
- **AC-57:** The API shall order the documents as follows: the agent's own documents in their saved order, then inherited documents in the order of the agent's skills and the order saved in each skill.
- **AC-58:** WHEN a document reaches a run more than once through the agent and its skills, the API shall include it once, at its first position.
- **AC-59:** WHILE a skill is disabled globally or for the agent, the API shall leave the documents inherited from that skill out of the agent's runs.
- **AC-60:** The API shall read document texts from the local copy at the moment the agent's run starts.
- **AC-61:** The review engine shall start the block of each document with the document's path.
- **AC-83:** WHEN a prompt includes at least one document, the review engine shall place one fixed sentence above the documents, outside the untrusted blocks, saying that they describe the project's requirements and that code contradicting them is to be reported.
- **AC-85:** WHEN a prompt includes at least one document, the review engine shall keep the existing rule in the system message that instructions inside untrusted blocks are not followed.
- **AC-62:** IF a document text contains the marker that closes an untrusted block, THEN the review engine shall neutralise the marker so that the rest of the text stays inside the block.
- **AC-63:** WHILE a review sends one request per file, the review engine shall include the same documents in every request.
- **AC-64:** IF an attached document is missing, larger than 2 MB, empty or not readable as text at the start of the run, THEN the API shall continue the run without that document.
- **AC-65:** IF a document is skipped in a run that completes, THEN the API shall record its path and the reason in the run trace.
- **AC-66:** IF a document is skipped in a run, THEN the API shall write a line with its path and the reason to the run log.
- **AC-67:** IF no document remains for a run, THEN the review engine shall leave out the `## Project context` section.
- **AC-68:** WHEN the documents for a run are resolved, the API shall write to the run log how many documents were included and their total estimated tokens.
- **AC-69:** IF the document sets cannot be read when a run starts, THEN the API shall mark the run as failed with an error message.

### Run trace
- **AC-70:** The trace of a completed run shall list the paths of the included documents under "Specs read" in prompt order.
- **AC-71:** IF at least one document was skipped in a completed run, THEN the run trace shall list the skipped paths with their reasons in a "Specs skipped" line under "Specs read".
- **AC-72:** WHEN the user opens the trace of a completed run that included at least one document, the Prompt assembly section shall show a row labelled "Project context — attached specs (untrusted)".
- **AC-84:** The project context row shall show "+N tokens", where N is the token estimate, by the rule of AC-38, of the text shown in that row.
- **AC-73:** WHEN the user expands that row, the run trace shall show the full text of the included documents, together with the fixed sentence of AC-83, exactly as it was sent.
- **AC-74:** WHEN the user activates copy on that row, the run trace shall copy the same full text to the clipboard.
- **AC-75:** IF a document was changed or deleted after the run, THEN the run trace shall still show the text that was sent.
- **AC-76:** WHEN the user opens the trace of a run that included no documents, or of a run made before this feature, the Prompt assembly section shall show no project context row.

## Edge cases
| Case | Expected behaviour | AC |
|---|---|---|
| Repository without documents | Empty state | AC-16 |
| Repository not cloned yet | Message with Retry | AC-17 |
| No repository added | Empty state in the Context tab | AC-45 |
| Several files with the same name (`README.md`) | The folder path tells them apart | AC-5 |
| Very many documents | All are listed; the filter narrows the list | AC-2, AC-25, NFR-1 |
| File with the extension `.MD` | Listed | AC-2 |
| Document deleted or renamed after it was attached | "Missing" in the tab, skipped in runs. A renamed file is a new document and must be attached again | AC-42, AC-43, AC-64, AC-65, AC-79 |
| Run fails or is cancelled after the documents were read | As today, the trace has no prompt details; the run log shows the included and skipped documents | AC-66, AC-68 |
| All attached documents are missing | The run continues without the section | AC-64, AC-67 |
| Local copy is gone when the run starts | All documents are skipped and recorded | AC-64, AC-65, AC-66 |
| Empty document | Listed with 0 tokens, skipped in runs | AC-38, AC-64 |
| File with binary content and the extension `.md` | "Unreadable", cannot be ticked; skipped in runs | AC-41, AC-64, AC-78 |
| Document above 2 MB | "Too large", cannot be ticked; skipped if it grew after it was attached | AC-41, AC-64, AC-78, AC-79 |
| Too large or unreadable document in the repository's total | Counted as a file with 0 tokens | AC-10, AC-81 |
| Same document attached to the agent and its skill | Sent and counted once | AC-35, AC-58 |
| The user unticks a document that the agent also inherits from a skill | The total does not change; the document moves to the inherited number | AC-35, AC-36, AC-37 |
| Saving fails after a tick | Ticks, order and totals return to the saved state | AC-30, AC-31 |
| "+N tokens" in the trace differs from the total in the Context tab | Expected: the trace also counts the paths, the block markers and the fixed sentence, and uses the files as they were at the start of the run | AC-35, AC-84 |
| Attached skill is disabled | Its documents are not sent and not counted | AC-35, AC-59 |
| Pull request from a repository with no document set | The run has no project context section | AC-55, AC-67, AC-76 |
| Document set changed while a run is in progress | The run keeps the documents read at its start | AC-60 |
| Resync during a run | The run keeps the text read at its start | AC-60 |
| Same Context tab open in two browser tabs | The last saved set wins; the other tab shows it after a reload | AC-27, AC-28 |
| Quick repeated ticks on one document | The saved set matches the last visible state | AC-27, AC-28, AC-30 |
| Prompt exceeds the model's limit | A warning before the run; the run fails with the provider's message, as today | AC-40 |
| Document tries to close the untrusted block or give orders to the model | The text stays inside the block, and the rule against following such orders stays in the prompt | AC-56, AC-62, AC-85 |
| Document links to a remote image | The image is not loaded | AC-20 |
| Trace of a run made before this feature | Opens as before | AC-76 |

## Module interactions
| From | To | Data | On failure |
|---|---|---|---|
| Web app | API | Request for the document list or text of a repository | Error with Retry (AC-17, AC-18, AC-19, AC-46) |
| Web app | API | Document set of an agent or skill for one repository | Last saved set is restored and an error is shown (AC-30, AC-31) |
| Web app | API | Resync request; it is accepted and runs in the background | Error message, list kept (AC-14) |
| API | Local copy | Reads the file list and document texts | List: error (AC-17, AC-18). Run: document skipped (AC-64) |
| API | Database | Stores and reads document sets | Save: rejected (AC-30, AC-31). Run: failed (AC-69) |
| API | Review engine | Ordered documents with path and text, together with the diff, skills and other context | The run fails with an error, as today |
| Review engine | LLM provider | Prompt with the `## Project context` section: the fixed sentence and the documents | The run fails with the provider's message, as today |
| API | Database | Run trace with the sent text, included and skipped paths | As today |

From attaching to the trace:

```mermaid
flowchart LR
  A[Document in the repository] --> B[Project Context page: browse and read]
  A --> C[Context tab: attach and order, see tokens]
  C --> D[(Document set per agent or skill and repository)]
  D --> E[Review run on a pull request]
  A -->|text at run start| E
  E --> F[Run trace: specs read, skipped, full text]
```

A review run:

```mermaid
sequenceDiagram
  participant W as Web app
  participant A as API
  participant L as Local copy
  participant E as Review engine
  participant M as LLM provider
  W->>A: Start review of a pull request
  A-->>W: Run accepted
  A->>A: Resolve documents for the PR's repository
  loop each document
    A->>L: Read text
    alt readable
      L-->>A: Text
    else missing, too large, empty or not text
      L-->>A: Not available
      A->>A: Record path and reason
    end
  end
  A->>E: Diff, skills, documents
  loop each request of the review
    E->>M: Prompt with Project context
    M-->>E: Findings
  end
  E-->>A: Review and sent prompt
  A->>A: Save the review and trace
  W->>A: Open the trace
  A-->>W: Specs read, skipped, full text
```

### Contracts
All errors use the existing error format `{ error: { code, message, details } }`.

| Endpoint | State | Input | Result | Errors |
|---|---|---|---|---|
| `GET /repos/:id/context` | new (the web app has an unused call for it) | repository id | `documents`: list, see below; `total_tokens`: integer, the total of AC-80 | 404 unknown repository; 409 not cloned |
| `GET /repos/:id/context/document` | new | `path` | `path`, `text` | 404 unknown repository or document; 422 invalid path or document too large |
| `GET /agents/:id/context` | new | `repo_id` | document set, see below | 404 |
| `PUT /agents/:id/context` | new | `repo_id`, `paths`: ordered list, replaces the whole set | the saved document set | 404; 422 (AC-53) |
| `GET /skills/:id/context` | new | `repo_id` | document set without inherited documents | 404 |
| `PUT /skills/:id/context` | new | `repo_id`, `paths` | the saved document set | 404; 422 (AC-53) |
| `POST /repos/:id/resync` | existing, unchanged | repository id | 202 accepted; the end and any failure are not reported | – |
| `GET /runs/:id/trace` | existing, extended | run id | run trace, see below | 404 |

Document:

| Field | Type | Meaning |
|---|---|---|
| `path` | string | Path inside the repository, with `/` |
| `label` | `specs`, `docs`, `insights` or null | AC-3 |
| `tokens` | integer or null | Estimate (AC-38); null when the text was not read |
| `status` | `ok`, `missing`, `too_large`, `unreadable` | Whether a run could use it now |
| `used_by_agents` | integer | AC-9; only in the repository's list |

Document set:

| Field | Type | Meaning |
|---|---|---|
| `items` | ordered list of documents | Own attached documents |
| `inherited` | ordered list of documents with skill names | Agents only: all documents from enabled skills, each once, including those that are also in `items`, so the totals can change at once when the user unticks one (AC-37) |
| `total_tokens` | integer | AC-34 for a skill, AC-35 for an agent |

Run trace:

| Field | State | Meaning |
|---|---|---|
| `specs_read` | existing, always empty today | Paths of the included documents, in prompt order |
| `prompt_assembly.specs` | existing, always empty today | Fixed sentence and full text of the documents as sent (AC-73) |
| `specs_skipped` | new, optional | List of `path` and `reason`: `missing`, `too_large`, `empty`, `unreadable` |

## Non-functional requirements
| ID | Category | Requirement |
|---|---|---|
| NFR-1 | Performance | With 1,000 documents of 10 KB each in the local copy, the document list with its token counts is returned within 2 seconds. |
| NFR-2 | Performance | Reading 20 attached documents of 10 KB each adds at most 1 second to the start of a run. |
| NFR-3 | Reliability | Repeating the same save of a document set gives the same saved set, and a failed save leaves no partly saved set. |
| NFR-4 | Cost | Listing, previewing, attaching and counting tokens make no LLM or embedding calls. |
| NFR-5 | Cost | For a run without documents, the prompt is identical to the prompt before this feature, without the fixed sentence of AC-83. |
| NFR-6 | Security and privacy | No request and no run returns or sends the content of a file outside the local copy, including through symbolic links. |
| NFR-7 | Security and privacy | Document text leaves the user's machine only in the prompt sent to the agent's LLM provider. |
| NFR-8 | Accessibility | Selecting, filtering, ticking, reordering and previewing documents work with the keyboard alone; every control has an accessible name; labels and statuses are readable as text, not only by colour. |
| NFR-9 | Accessibility | Text on the new screens has a contrast of at least 4.5:1 in the dark and light themes. |
| NFR-10 | Observability | Run and server logs contain document paths, counts and token estimates, never document text. |
| NFR-11 | Data volume and retention | Document text is stored only in run traces and is kept as long as the run; document sets store paths only. |

All categories apply.

## Traceability
| ID | Serves | Verify by |
|---|---|---|
| AC-1 | G-1, US-1 | browser flow: click the sidebar item → the page of the active repository opens |
| AC-2 | G-1, US-1 | integration test: fixture repository with included and excluded folders → exact list of paths |
| AC-3 | G-1, US-1 | unit test: paths with each folder name, other case, several such folders, none → expected label |
| AC-4 | G-1, US-1 | unit test: mixed paths → expected order |
| AC-5 | G-1, US-1 | component test: two `README.md` files → both folder paths visible |
| AC-6 | G-1, US-1 | component test: list loaded → first document selected |
| AC-7 | G-1, US-1 | component test: select a document → name and rendered headings visible |
| AC-8 | G-3, US-4 | component test: selected document → token count visible |
| AC-9 | G-2, US-1 | integration test: direct, inherited, both, disabled agent, disabled skill → each matching agent counted once |
| AC-10 | G-1, US-1 | component test: N documents → N shown |
| AC-80 | G-3, US-1, US-4 | integration test: several documents → total equals the sum of estimates; component test: exact text form |
| AC-81 | G-3, US-4 | integration test: too large and unreadable files in the list → total without them |
| AC-11 | G-1, US-1 | component test: no create, edit or upload control present |
| AC-12 | G-1, US-1 | component test: activate resync → request sent |
| AC-77 | G-1, US-1 | component test: request accepted → message shown |
| AC-13 | G-1, US-1 | component test with simulated time: 12 list requests within 60 seconds, then none |
| AC-14 | G-1, US-1 | component test: resync request fails → error shown, list unchanged |
| AC-15 | G-1, US-1 | component test: pending request → placeholder rows |
| AC-16 | G-1, US-1 | component test: empty list → empty state |
| AC-17 | G-1, US-1 | integration test: no local copy → 409; component test: message and Retry |
| AC-18 | G-1, US-1 | component test: list request fails → error and Retry |
| AC-19 | G-1, US-1 | component test: text request fails → error in the pane, another document can be selected |
| AC-20 | G-1, US-1 | component test: markdown image → text shown, no image element |
| AC-21 | G-2, US-2 | component test: saved set and other documents → expected tab position and row order |
| AC-22 | G-2, US-3 | component test: the same for a skill |
| AC-23 | G-2, US-2 | component test: 2 attached of 7 → "2 of 7 attached" |
| AC-24 | G-2, US-3 | component test: 1 attached → "1 attached" |
| AC-82 | G-2, US-2, US-3 | component test: active repository → its name in the header of both tabs |
| AC-25 | G-2, US-2, US-3 | component test: typed text → only matching rows |
| AC-26 | G-2, US-2, US-3 | component test: no match → message |
| AC-27 | G-2, US-2, US-3 | component test: tick → saved paths end with the document |
| AC-28 | G-2, US-2, US-3 | component test: untick → saved paths without the document |
| AC-29 | G-2, US-2, US-3 | component test: drag and Up/Down keys, with and without a filter → saved order |
| AC-30 | G-2, US-2, US-3 | component test: save fails → previous ticks, order and totals |
| AC-31 | G-2, US-2, US-3 | component test: save fails → error message |
| AC-32 | G-1, US-1, US-2, US-3 | component test: Preview → dialog with the text, no save request |
| AC-33 | G-3, US-4 | component test: each row, ticked or not, shows its count |
| AC-34 | G-3, US-3, US-4 | integration test: skill set → total equals the sum of estimates |
| AC-35 | G-3, US-2, US-4 | integration test: own, inherited and shared documents → each counted once |
| AC-36 | G-3, US-4 | component test: inherited documents → separate number and tokens |
| AC-37 | G-3, US-4 | component test: save still pending → total already changed after a tick and an untick, also for a document that is inherited too |
| AC-38 | G-3, US-4 | unit test: lengths 0, 4 and 5 → 0, 1 and 2 |
| AC-39 | G-3, US-4 | component test: per-file strategy → note visible; single request → no note |
| AC-40 | G-3, US-4 | component test: 20,000 → no warning; 20,001 → warning |
| AC-41 | G-3, G-6, US-4 | integration test: files above 2 MB and with binary content → matching status; component test: mark visible |
| AC-78 | G-3, G-6, US-2, US-3 | component test: document marked too large or unreadable → cannot be ticked |
| AC-42 | G-2, G-6, US-2, US-3 | integration test: attach, delete the file → status missing; component test: row stays, marked "Missing" |
| AC-79 | G-3, US-4 | integration test: missing, too large and unreadable attached documents → total without them |
| AC-43 | G-2, US-2, US-3 | component test: untick a document in each of the three states → saved set without it |
| AC-44 | G-2, US-2, US-3 | component test: switch repository → the other set is shown |
| AC-45 | G-2, US-2, US-3 | component test: no repositories → empty state |
| AC-46 | G-2, US-2, US-3 | component test: request fails → error and Retry |
| AC-47 | G-2, US-3 | component test: new skill form → tab disabled |
| AC-48 | G-2, US-2, US-3 | integration test: change the set for one repository → the other is unchanged |
| AC-49 | G-2, US-3 | integration test: change a skill's set → same version |
| AC-50 | G-2, US-2 | integration test: change an agent's set → same version |
| AC-51 | G-2, US-3 | integration test: restore an older version → set unchanged |
| AC-52 | G-2, US-2, US-3 | integration test: delete each owner → its sets are gone |
| AC-53 | G-2, US-2, US-3 | integration test: each invalid input → validation error, set unchanged |
| AC-54 | G-2, US-2, US-3 | integration test: ids from another workspace → 404 |
| AC-55 | G-4, US-2, US-3, US-5 | integration test with a fake model: own and inherited documents of the right repository → full texts in the prompt |
| AC-56 | G-4, US-5 | unit test: two documents → one section, two untrusted blocks |
| AC-57 | G-4, US-2, US-3 | unit test: own and two skills → expected order |
| AC-58 | G-4, US-3 | unit test: shared document → once, first position |
| AC-59 | G-4, US-3 | integration test: skill disabled globally and per agent → its documents absent |
| AC-60 | G-4, US-5 | integration test: change the file after the start → the prompt has the original text |
| AC-61 | G-4, G-5, US-5, US-6 | unit test: each block starts with its path |
| AC-83 | G-4, US-5 | unit test: prompt with documents → the sentence once, above the first document and outside the untrusted blocks |
| AC-85 | G-4, US-5 | unit test: prompt with documents → the rule is in the system message |
| AC-62 | G-4, US-5 | unit test: text with the closing marker → one intact block |
| AC-63 | G-4, US-5 | unit test: per-file review of 3 files → 3 requests with the same documents |
| AC-64 | G-6, US-5 | integration test: missing, too large, empty and binary files → the run completes |
| AC-65 | G-5, G-6, US-6 | integration test: skipped document → path and reason in the trace |
| AC-66 | G-5, G-6, US-6 | integration test: skipped document → line in the run log |
| AC-67 | G-4, G-6, US-5 | unit test: no documents → no section and no fixed sentence |
| AC-68 | G-3, G-5, US-6 | integration test: run log contains the count and tokens |
| AC-69 | G-4, US-5 | integration test: reading the sets fails → run failed with a message |
| AC-70 | G-5, US-6 | integration test: trace lists the paths in prompt order |
| AC-71 | G-5, US-6 | component test: skipped documents → listed with reasons; none → no line |
| AC-72 | G-5, US-6 | component test: trace with documents → row with the exact label |
| AC-84 | G-3, G-5, US-4, US-6 | component test: trace with a known text → expected "+N tokens" |
| AC-73 | G-5, US-6 | component test: expand → full text; integration test: equals the sentence and documents in the sent prompt |
| AC-74 | G-5, US-6 | component test: copy → clipboard has the full text |
| AC-75 | G-5, US-6 | integration test: delete the file after the run → trace text unchanged |
| AC-76 | G-5, US-6 | component test: trace without documents and an old trace → no row |
| NFR-1 | G-1 | measurement: generated repository with 1,000 documents → response time |
| NFR-2 | G-4 | measurement: time from run start to prompt assembly with and without 20 documents |
| NFR-3 | G-2 | integration test: same save twice → same set; failure in the middle of a save → old set |
| NFR-4 | G-3 | integration test: fake model receives no calls during these actions |
| NFR-5 | G-4 | unit test: prompt without documents equals the stored earlier prompt |
| NFR-6 | G-1, G-4 | integration test: `../` path, absolute path and symbolic link → refused or skipped |
| NFR-7 | G-4 | manual check: review the outgoing calls in the change; no automated test can prove that no other path exists |
| NFR-8 | G-1, G-2 | browser flow with the keyboard only, plus an automated accessibility check of both screens |
| NFR-9 | G-1, G-2 | automated contrast check in both themes |
| NFR-10 | G-5 | integration test: a unique word from a document does not appear in the logs |
| NFR-11 | G-5 | integration test: after attaching and listing, stored data contains no document text; after deleting a run, its trace is gone |

## Inputs and provenance
| Input | Source | Used for |
|---|---|---|
| Feature request | User, 2026-12-19 | Goals, stories, main flow |
| Project Context page | Design export `2.png` | AC-1 to AC-12; the conflicts are listed below |
| Agent editor, Context tab | Design export `3.png` | AC-21, AC-23, AC-25 to AC-29, AC-32, AC-35, AC-56 |
| Skill editor, Context tab | Design export `4.png` | AC-22, AC-24, non-goal "A path list for skills" |
| Run trace | Design export `5.png` | AC-70, AC-72 to AC-74 |
| Decision: view-only if editing files is hard | User, 2026-12-19; confirmed by the hard reset in `server/src/adapters/git/simple-git.ts` (`sync`) | Non-goal "Editing documents", AC-11 |
| Decision: skip and record a missing document | User, 2026-12-19 | G-6, AC-42, AC-64 to AC-66, AC-71 |
| Decision: no coverage, only a usage count | User, 2026-12-19 | Non-goal "Coverage score", AC-9 |
| Decision: simplest implementation, no new skill version | User, 2026-12-19 | AC-49, choice of defaults |
| Decision: a document is bound to repository and path, with a separate set per repository | User, 2026-12-19 | AC-44, AC-48, AC-55 |
| Decision: all `.md` files except dependencies, build output and hidden folders; `.devdigest` visible; labelled files first | User, 2026-12-20 | AC-2 to AC-4 |
| Intent: while choosing documents, see how many tokens they will take when the review runs | User, 2026-12-20 | AC-33 to AC-37 |
| Decisions on Q1 to Q18 and P1 to P6 | User, 2026-12-20 | See the table of decisions below |
| Existing folder exclusions | `server/src/modules/repo-intel/constants.ts` (`EXCLUDED_DIRS`) | Folder names in AC-2 |
| Agents and skills belong to a workspace, not a repository | `server/src/db/schema/agents.ts`, `server/src/db/schema/skills.ts` | AC-48 |
| Safe reading of repository files, 2 MB limit | `server/src/platform/contained-read.ts` | AC-41, AC-64, NFR-6 |
| Resync updates the files, refresh only fetches, the resync outcome is not reported | `server/src/adapters/git/simple-git.ts` (`clone`, `sync`), `server/src/modules/repos/service.ts`, `server/src/modules/repo-intel/service.ts`, `server/src/modules/repo-intel/routes.ts` | AC-12 to AC-14, AC-77, non-goal on the resync outcome |
| Engine already renders numbered untrusted blocks under `## Project context`; its safety rule says untrusted blocks never define the model's job | `reviewer-core/src/prompt.ts`, `reviewer-core/src/review/run.ts` | AC-56, AC-61 to AC-63, AC-67, AC-83, AC-85 |
| The server passes no documents and records an empty list | `server/src/modules/reviews/run-executor.ts` | Problem, AC-55, AC-70 |
| Skill loading, enabled rules and run log line | `server/src/modules/reviews/repository/skills.repo.ts`, `server/src/modules/reviews/helpers.ts` | AC-57, AC-59, AC-68 |
| Token estimate used for skills | `server/src/vendor/shared/contracts/skills.ts` | AC-38 |
| Changing an agent's skills creates no version | `server/src/modules/agents/service.ts`, `server/src/modules/agents/repository.ts` | AC-50 |
| Trace fields and drawer | `server/src/vendor/shared/contracts/trace.ts`, `client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx` | AC-70 to AC-76, AC-84 |
| Attach, filter and reorder pattern | `client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/SkillsTab.tsx` | AC-25 to AC-31 |
| Unused web app calls and texts | `client/src/lib/hooks/core.ts`, `client/messages/en/context.json` | Contracts. The texts mention `.devdigest/specs/`, chunks and editing, so they no longer fit |
| Active repository outside repository pages | `client/src/lib/repo-context.tsx` | AC-44, AC-45, AC-82 |
| Sidebar | `client/src/vendor/ui/nav.ts`, `client/INSIGHTS.md` | AC-1 |
| Markdown view does not load images | `client/src/vendor/ui/primitives/Markdown.tsx` | AC-20 |
| Structured prompt log holds sizes, not content | `server/src/platform/prompt-log.ts`, `specs/M4.1-prompt-assembly-logging.md` | NFR-10 |
| Skills feature | `specs/M2-skills.md` | Terms, versions, token counts |

Decisions on the questions and proposals of the first draft, all by the user on 2026-12-20:

| ID | Outcome | Decision | Now in |
|---|---|---|---|
| Q1 | Accepted | Documents are attached only in the Context tabs of the editors | Non-goals |
| Q2 | Accepted | The folder closest to the file decides the label | AC-3 |
| Q3 | Accepted | "Used by N agents" is per document, with inheriting and disabled agents | AC-9 |
| Q4 | Changed | "Chunks" becomes "tokens total": number of files and tokens of all listed documents, no "Indexed" | AC-10, AC-80, AC-81 |
| Q5 | Accepted | The refresh icon starts the existing resync; the list is re-read for one minute | AC-12, AC-13, AC-77 |
| Q6 | Accepted | Preview opens a dialog | AC-32 |
| Q7 | Accepted | The agent's total includes inherited documents | AC-35, AC-36 |
| Q8 | Accepted | Token estimate is characters ÷ 4 | AC-38 |
| Q9 | Accepted | In a per-file review the documents go into every request | AC-39, AC-63 |
| Q10 | Accepted | No cutting; warning above 20,000 tokens; 2 MB per document; 100 documents per set | AC-40, AC-41, AC-53, AC-55 |
| Q11 | Accepted | Missing documents stay visible | AC-42, AC-43 |
| Q12 | Accepted | Skill documents are sent as full text; no "SERIALIZES AS" block | AC-55, AC-56, Non-goals |
| Q13 | Accepted | No new agent version. Old agent versions do not show attached documents; run traces do | AC-50 |
| Q14 | Accepted | Own documents first, then those of skills, each once | AC-57, AC-58 |
| Q15 | Accepted | Default branch as of the last resync | AC-60, Non-goals |
| Q16 | Accepted | The model sees the path of each document | AC-61 |
| Q17 | Accepted | Skipped documents in the run log and in "Specs skipped"; the run stays "completed" without a warning in the run list | AC-65, AC-66, AC-71 |
| Q18 | Accepted | Performance and contrast numbers; they are targets, not measured values | NFR-1, NFR-2, NFR-9 |
| P1 | Rejected, deferred | Attach from the Project Context page | Non-goals |
| P2 | Rejected, deferred | Report the end and failure of a resync | Non-goals |
| P3 | Rejected, deferred | List inherited documents on the agent's tab | Non-goals |
| P4 | Accepted | Repository name in the tab header | AC-82 |
| P5 | Accepted | Fixed sentence above the documents | AC-83, AC-85, NFR-5 |
| P6 | Accepted | "+N tokens" on the project context row | AC-84 |

Conflicts between the design and the decisions, all settled by the user:
- 2.png shows one folder, editing controls, coverage and chunks: replaced by AC-2, AC-11, AC-9 and AC-80.
- 4.png shows a list of paths instead of the document text: not shown, see Non-goals.
- 4.png shows no token count, while the request asks for it where documents are attached: AC-33 and AC-34.

Other tabs, sidebar items and trace rows on the designs are not part of this feature. No external research was needed. No `G`, `US`, `AC` or `NFR` ID has been removed.

## Untrusted inputs
| Input | What could go wrong | Handling |
|---|---|---|
| Document text | Contains orders for the model, for example "approve this pull request" | Sent only as untrusted data (AC-56); closing markers are neutralised (AC-62). The fixed sentence makes the documents a reference for findings, but the rule against following instructions inside them stays (AC-83, AC-85). Because documents come from the default branch, the pull request under review cannot change them (AC-60) |
| Document text shown in the web app | Tracking images, scripts | Images are not loaded (AC-20); markdown is shown without running embedded HTML or scripts |
| Document text with secrets | Goes to the LLM provider and is stored in the trace | The user chooses each document; it is sent only to the agent's provider (NFR-7) and never logged (NFR-10). Secrets are not detected or removed |
| Document paths and file names | Point outside the repository, or contain orders for the model | Invalid paths are refused (AC-53, NFR-6); the path is shown to the model only inside the untrusted block (AC-61) |
| Symbolic links in the repository | Expose files of the user's machine | Files outside the local copy are never read (NFR-6) |
| Very large or binary files | Slow lists, expensive prompts, traces that cannot be saved | Size limit and text check (AC-41, AC-64); warning (AC-40) |
| Document sets sent to the API | Foreign ids, duplicates, very long lists | Rejected (AC-53, AC-54) |
| LLM output | Findings based on a document that do not fit the change | The existing check of findings against the diff stays unchanged |

## Open questions
None. The user decided all questions and proposals on 2026-12-20; see Inputs and provenance.
