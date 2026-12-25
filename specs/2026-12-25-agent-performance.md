# Spec: Agent Performance and per-agent Stats
Spec ID: SPEC-03
Status: approved
Supersedes: none

## Problem and user
The user runs reviews with several agents. DevDigest stores every run and every accept or dismiss decision, but no screen shows which agents are useful and what they cost. The user would have to open pull requests one by one and count.

The assignment assumes that the agent editor already has a Stats tab. It does not, so this spec covers both the tab and the dashboard, with one set of rules.

Terms used below:
- **Period:** a start and an end time. A run belongs to a period when its start time (`ran_at`) is at or after the start and before the end.
- **Decision:** a finding that the user accepted or dismissed. A finding with both marks counts as accepted, as in skill stats.
- **Accept rate:** accepted ÷ (accepted + dismissed), over the findings of the runs in the period, whenever the decision was made.
- **Costed run:** a run with status `done`, a known model, token counts and a known price.
- **Estimated cost:** tokens × the current price of the model, as on the run cost badge (M1). It is not the billed amount.
- **Small sample:** fewer than 5 decisions.
- **Previous period:** the period of the same length that ends where the selected one starts.

## Goals / Non-goals
Goals:
- **G-1:** The user can compare all agents by runs, cost, duration and accept rate for a chosen period.
- **G-2:** The user can see the same numbers for one agent in its Stats tab.
- **G-3:** Every total can be checked: parts add up, and rates show their denominator.
- **G-4:** The user can tell missing data from zero, and an estimate from a bill.

Non-goals:
- **Billing data.** DevDigest has no source of reconciled bills. The screens say so.
- **Storing the cost of a run.** Cost stays computed on read (M1), so past totals change when prices change.
- **Other items of the mockup's sidebar** (Memory, Multi-Agent Review, CI Runs, Onboarding Tour, Eval Dashboard). They have no screens.
- **Agent icons and colours of the mockup.** Agents have no icon of their own; the dashboard uses the icon of the agent list.
- Export, alerts, filters by repository or model, charts over time other than the run trend.

## User stories
- **US-1:** As a reviewer, I want to compare agents over a period, so that I keep the ones that find useful problems.
- **US-2:** As a reviewer, I want to see where the money goes by agent and model, so that I can choose cheaper models.
- **US-3:** As a reviewer, I want to open one agent and see the same numbers in detail, so that I can trust the dashboard.

## Acceptance criteria (EARS)
### Navigation and period
- **AC-1:** The sidebar shall show a GLOBAL group with the item "Agent Performance" that opens the dashboard.
- **AC-2:** The dashboard and the Stats tab shall offer the periods "1 day" (the last 24 hours), "30 days" (the last 30 × 24 hours) and "Custom range".
- **AC-3:** WHEN no period is chosen, both screens shall use 30 days.
- **AC-4:** WHEN the user chooses a custom range, both screens shall include both chosen days in full, in the time zone of the browser.
- **AC-5:** IF the end of a custom range is before its start, THEN the screen shall show a message next to the dates and keep the last valid period.
- **AC-6:** Both screens shall keep the period in the address, so that a reload or a shared link shows the same period.

### Shared rules
- **AC-7:** The dashboard and the Stats tab shall show the same runs, cost, average duration and accept rate for the same agent and the same period.
- **AC-8:** The number of runs shall count every run that started in the period, with any status.
- **AC-9:** Total cost shall be the sum of the estimated costs of the costed runs, and average cost that sum divided by the number of costed runs.
- **AC-10:** Average duration shall be the mean duration of the `done` runs that have a duration.
- **AC-11:** IF `done` runs in the period have no known cost, THEN the screen shall show how many runs are not included in the cost.
- **AC-12:** IF a value cannot be calculated, THEN the screen shall show "—" and not 0.
- **AC-13:** Both screens shall label cost as "Estimated by DevDigest" and state that no billing data is connected.

### Dashboard cards
- **AC-14:** The dashboard shall show four cards: Total runs, Total cost, Avg accept rate and Most-active agent.
- **AC-15:** The Total runs card shall show the runs of all agents in the period and a trend line of runs over the period.
- **AC-16:** WHEN both the selected and the previous period have costed runs, the Total cost card shall show the difference between them.
- **AC-17:** The Avg accept rate card shall show all accepted findings divided by all decisions of all agents, together with both numbers, for example "61% · 22 of 36 decisions".
- **AC-18:** The Most-active agent card shall show the agent with the most runs in the period, its number of runs and its accept rate.
- **AC-19:** IF several agents have the same highest number of runs, THEN the card shall show the one with the latest run.

### Dashboard table
- **AC-20:** The dashboard shall show a table with the columns Agent, Runs, Avg cost, Avg duration, Accept rate, Last run and View, with one row for each agent of the workspace, enabled or disabled.
- **AC-21:** The Accept rate column shall show the number of decisions next to the rate.
- **AC-22:** IF an agent has a small sample, THEN its row shall mark the accept rate as "small sample".
- **AC-23:** The user shall be able to sort the table by every column except View.
- **AC-24:** WHEN the table is sorted by accept rate in either direction, the agents with a small sample shall come after all others, and the agents without decisions last.
- **AC-25:** The dashboard shall open sorted by accept rate, highest first.
- **AC-26:** WHEN both periods have at least 5 decisions for an agent, its row shall show whether the accept rate rose or fell compared with the previous period.
- **AC-27:** WHEN the user expands a row, the dashboard shall show the agent's accepted, dismissed and undecided findings, total cost, and runs by status.
- **AC-28:** WHEN the user activates View, DevDigest shall open the Stats tab of that agent with the same period.
- **AC-29:** IF an agent has no runs in the period, THEN its row shall show 0 runs, "—" in the other columns and the text "No runs in this period".
- **AC-30:** IF runs in the period belong to agents that were deleted, THEN the table shall show them in one row "Deleted agents" without View, and the totals shall include them. They cannot be the most-active agent.

### Cost breakdown
- **AC-31:** The dashboard shall show the estimated cost by agent and by model, each with a chart and a list of amounts.
- **AC-32:** The amounts by agent and the amounts by model shall each add up to Total cost. Amounts are added before rounding.
- **AC-33:** The breakdown by model shall use the model recorded with each run, not the model the agent uses now.

### Stats tab
- **AC-34:** The agent editor shall have a Stats tab with runs, accept rate with its decisions, total and average cost, average duration, last run, findings by outcome and by severity.
- **AC-35:** IF the agent has no runs in the period, THEN the Stats tab shall show an empty state that names the period.

### States and safety
- **AC-36:** WHILE data is loading, both screens shall show placeholders without numbers.
- **AC-37:** IF loading fails, THEN both screens shall show an error with a Retry button and no numbers.
- **AC-38:** IF the workspace has no runs in the period, THEN the dashboard shall show an empty state that names the period instead of cards, table and breakdown.
- **AC-39:** Opening, reloading, sorting, expanding and changing the period shall not start a review or a model call.

## Edge cases
| Case | Expected behaviour | AC |
|---|---|---|
| A run at exactly the end of the period | Not included; it belongs to the next period | AC-2 |
| Failed, cancelled and running runs | Count as runs; not in cost or duration | AC-8, AC-9, AC-10 |
| A model without a known price | "—" if no run has a price, otherwise a sum with the number of runs left out | AC-11, AC-12 |
| Agent switched models | One row in the table, two entries by model | AC-33 |
| Review findings without a run | Not included, on both screens | AC-7 |
| All agents have a small sample | Table is still sortable; every row is marked | AC-22, AC-24 |
| No decisions at all | Avg accept rate "—", "0 decisions" | AC-12, AC-17 |
| Prices change between two requests | Small differences are possible; both screens use the same price source | AC-7, AC-9 |

## Module interactions
| From | To | Data | On failure |
|---|---|---|---|
| Dashboard | API, `GET /agents/performance` | Start and end of the period; totals, rows and breakdown back | Error state with Retry (AC-37) |
| Stats tab | API, `GET /agents/:id/stats` | Same period; numbers of one agent back | Error state; 404 when the agent does not exist |
| Both endpoints | One shared calculation | Stored runs, findings and decisions | The request fails as a whole; no partial numbers |
| Shared calculation | Price source of M1 | Model and tokens | Unknown price: run left out of the cost and counted (AC-11) |

The price source can refresh its public price list over HTTP. That is not a model call.

## Non-functional requirements
| ID | Category | Requirement |
|---|---|---|
| NFR-1 | Security | Both endpoints shall return data of the current workspace only. |
| NFR-2 | Performance | The dashboard shall load runs with a fixed number of database queries, independent of the number of agents. |
| NFR-3 | Accessibility | Sorting, expanding, View and the period shall work with the keyboard, and the sort direction and small sample shall not be shown by colour alone. |
| NFR-4 | Reliability | The endpoints shall reject an invalid period, or one longer than 366 days, with a 4xx error. |

## Traceability
| ID | Serves | Verify by |
|---|---|---|
| AC-1 to AC-6 | G-1, G-2, US-1 | component tests; browser check of the address after a reload |
| AC-7 to AC-12 | G-2, G-3, G-4, US-3 | unit tests of the shared calculation; integration test that compares both endpoints for every agent |
| AC-13 | G-4 | component tests of both screens |
| AC-14 to AC-19 | G-1, US-1 | unit and component tests |
| AC-20 to AC-30 | G-1, G-3, US-1 | unit tests of sorting; component tests; integration test with a deleted agent |
| AC-31 to AC-33 | G-3, US-2 | integration test: both breakdowns equal the total |
| AC-34, AC-35 | G-2, US-3 | component tests |
| AC-36 to AC-38 | G-4 | component tests of each state |
| AC-39 | G-1 | integration test with a model mock that fails when called |
| NFR-1, NFR-2, NFR-4 | G-3 | integration tests |
| NFR-3 | G-1 | component tests with the keyboard |

## Inputs and provenance
| Input | Source | Used for |
|---|---|---|
| Assignment text | User, 2026-12-25 | All goals, periods, cards, columns, states |
| Mockup of the dashboard | User, 2026-12-25 | Layout, trend, comparison with the previous period, breakdown |
| Rules: pooled accept rate, small sample below 5, all runs counted, deleted agents, unknown prices | Proposed by Claude, 2026-12-25 | AC-8, AC-11, AC-17, AC-22, AC-30 |
| Skill stats and run cost | `specs/M2-skills.md`, `specs/M1-run-cost-badge.md` | Accept rate, estimated cost |

The mockup's own numbers do not add up: its cost by agent is $10.75 and its total is $8.74. Its 61% is the average of the three agents' rates; AC-17 divides all accepted findings by all decisions instead, so that an agent with few decisions does not distort the result.

## Untrusted inputs
| Input | What could go wrong | Required handling |
|---|---|---|
| Period in the address | Invalid dates or a very long period | Validated by the API (NFR-4); the screen falls back to 30 days |

## Open questions
None. On 2026-12-25 the user approved the spec with the recommended answers: the content of an expanded row (AC-27), the pooled accept rate (AC-17), and 5 decisions as the limit for a small sample (AC-22).
