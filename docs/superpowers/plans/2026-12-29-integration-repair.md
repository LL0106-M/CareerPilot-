# Product integration repair and showcase

> Implementation: executing-plans, test-driven-development, verification-before-completion.

## Goal and approved scope

User approved a local product-code baseline commit, then repairs from the integration audit, with a separate repair commit. Also requested rewritten README/product documentation with screenshots. No push. Exclude coursework, model files, local configuration, user data and evaluation outputs. Preserve the existing 3D background.

## Design and constraints

Extend existing React/FastAPI/SQLite boundaries rather than introduce another agent runtime. External actions require explicit authorization, preview and confirmation. Treat failed and unknown receipts distinctly; never retry an uncertain external write automatically. Personal context is opt-in and owner-scoped; imagined futures never become factual memory. Notifications are persisted in-app reminders while the server runs, not unconfigured offline browser push. Showcase screenshots use synthetic demo data and say so.

## Tasks

- [x] 1. Baseline: stage only product sources/tests and launch scripts; record test results and commit before edits.
- [x] 2. External actions: test failed/unknown receipts and selected-task preview; display actual preview payload/time, reuse idempotency key, add integration status/grant/revoke UI. Verify Journey and Settings tests.
- [x] 3. Workspaces: test task context, opt-in governed memory and confirmed direction entries, history access and action takeaways; wire existing services, source provenance, and per-task reopening. Verify Python workspace and frontend workspace suites.
- [x] 4. Agent feedback: expose run id at stream start, show status and request cancellation without pretending cancellation is immediate. Verify API/stream and chat tests.
- [x] 5. Reminders: persistent owner-scoped due inbox, acknowledgement and worker; global frontend inbox; document server/notification limits. Test duplicates, account isolation, completed tasks and reload.
- [x] 6. Showcase: rewrite README and product document with actual features, architecture, setup, boundaries and safe demo screenshots. Check image and relative-link targets.
- [x] 7. Complete scoped frontend regression/build and backend suite, review changes, commit repairs/documentation separately from baseline. Full frontend verification remains limited as recorded below.

## Review focus

Unknown external outcomes must not show success or trigger duplicate writes. Cross-account memory/tasks/reminders must not leak. Revoked memory must not publish stale personal context. Historical workspaces must open after focus advances. Screenshot data must not be private account data.

## Progress

- Existing backend baseline selection: 107 tests passed. Frontend baseline suite running; initial sandbox Node EPERM required approved unsandboxed execution.
- Ruling: stay in the user's existing feature checkout, because the approved baseline contains uncommitted product dependencies; do not move or reset unrelated work.
- Ruling: use persisted in-app notifications, not Web Push: there is no approved push provider/credential setup. Cost: closed-browser OS delivery is not promised.

## Repair and review evidence

- Baseline committed locally as `9bf2960`; no remote push.
- Observed failing regressions before repairs: failed/unknown external receipts, missing authorization UI, action takeaways, historical workspace access, durable reminders, source opt-out and duplicate grants.
- Independent review identified research-dependent history remaining after opt-out, repeated permission grants, and action tasks mislabeled as future-workspace tasks. Added regressions and repaired all three; focused backend regression passed (28 tests).
- Preserved legacy workspace request fingerprints when the new personal-context opt-in is false.
- Latest complete backend run: `652 passed, 50 warnings` (Starlette cookie deprecation warnings), 349.74 seconds. This count describes the current working tree, including existing tests outside this commit's scope.
- Final production build: `npm run build` passed, including TypeScript; Vite completed in 36.98 seconds. A final `tsc -b` after test-fixture changes also exited 0.
- Frontend verification completed in three independent suites: boundary 4 files / 15 tests; journey/workspace/chat 3 files / 40 tests; app shell/core routes/settings 4 files / 9 tests. Total: 11 files, 64 tests passed, all three commands exited 0 with no unhandled errors. Existing settings and logout fixtures were updated to route responses by URL instead of relying on request order after adding reminders/integrations.
- Verification scope adjustment: the full frontend thread-pool run produced no test results after more than 11 minutes and was interrupted. Earlier fork-pool full attempts were also interrupted. Do not claim full frontend coverage; validate the affected pages and interfaces with independently completing suites instead. This is a verification limitation, not proof that the untested suite passes or fails.
- Showcase: rewrote README, product guide and presentation walkthrough; captured and visually inspected four JPEG screenshots from isolated synthetic data at port 5175. All local documentation links and screenshots resolve. No real private data, model call or third-party write used for screenshots.
- No real Feishu execution or offline push delivery was attempted or claimed. Running user services were not restarted.
- Product repairs committed locally as `018d22d`, separate from the baseline. Showcase documentation and screenshot fixtures are delivered in the following documentation-only commit. No push; unrelated work remains untouched.
