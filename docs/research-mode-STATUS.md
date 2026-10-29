# Research mode (FFL-Beta-1): build status

Branch `research-mode`, 29 Oct 2026. Nothing has been pushed, deployed, or run against any Supabase project.
The spec is `_working_files/Project_05_Partners_and_Beta/05_Protocol_and_Ethics/2026-10-29_app-research-feature-spec.md` (§8 acceptance tests, §9 compliance items).

**How it was tested.** `npm test` runs 74 tests in about 25 s. The SQL tests use PGlite, a real Postgres 18 running inside the Node process. It loads `schema.sql`, `schools.sql` and `research.sql` and emulates Supabase's roles, `auth.uid()`, default grants and pgcrypto. No network is used.
- This is strong evidence that the SQL logic and the RLS posture are right.
- It is **not** a substitute for running the same checks on a staging Supabase project. That run is the first step of `DEPLOY-CHECKLIST.md`.

Key to the status column:
- **done**: implemented, with an automated test that passes locally.
- **partial**: implemented, but something listed is missing or untested.
- **not started**: not built.

## Acceptance tests (spec §8)

| # | Test | Status | Where |
|---|---|---|---|
| 1 | Student `select` on each `research.*` table is denied | done | `supabase/research.sql` (schema revoke, RLS, no policies); `tests/research_acceptance.test.mjs` "1", "1b" (also anon and `research_private`) |
| 2 | Teacher is denied too; `study_key_export` errors | done | same; test "2", "2b" (internal functions are not callable) |
| 3 | Custodian key export works for their own site only and is audited | done | `public.study_key_export`; test "3", "3b" (staff cannot be custodian) |
| 4 | In research mode a student sees only themselves and staff in `institution_members` | done | `supabase/schools.sql` policy "members: read"; test "4", "4b" |
| 5 | `inst_leaderboard` errors; `leaderboard_on = true` is overridden | done | `schools.sql` (`inst_research_guard`, `inst_leaderboard`); test "5", "5b" (points, `inst_reviews` and `inst_progress` blocked) |
| 6 | `study_dashboard`: no cell under 5, no per-student rows | done | `public.study_dashboard` (consent-independent `daily_activity`); test "6" |
| 7 | `research_export_v1` as authenticated is denied | done | grants block at the end of `research.sql`; test "7" checks every `research_*` function for anon and authenticated, and every `study_*` function for anon |
| 8 | Option A non-consenter appears in no export row | done | `research.export_rows`; test "8" |
| 9 | 1,000 students × 3 units (odd and even sizes): \|spaced − standard\| ≤ 1 | done | `research.randomize`; test "9"; `tests/randomizer.test.mjs` (2,000 students) |
| 10 | Offline verifier matches 100% | done (Node, not Python) | `tools/verify_randomization.mjs`, `tools/randomizer.mjs`; test "10", "10b", randomizer CLI test |
| 11 | `study_open_unit` twice leaves assignments unchanged; UPDATE on assignments errors | done | append-only triggers; test "11", "11b" (also consents, events) |
| 12 | Per-item Spaced share ≈ 0.5; chi-square does not reject | done | test "12"; randomizer tests |
| 13 | Late joiner (after release + `late_join_days`) gets no assignment for that unit | done | `study_open_unit`, `study_joined_at` trigger; test "13" |
| 14 | First Learn view creates 4 rows at anchor + {1,3,7,14}, at a time-zone boundary | done (see note A) | `research.make_schedule`; test "14" (23:30 New York) |
| 15 | Standard card: no schedule rows, never in `study_today`, never in reminder `n` | done | test "15" (days 0–20); `tests/simulation.test.mjs` |
| 16 | "again" never changes `due_on` | done | test "16" |
| 17 | Late review inside the window completes it; after `window_end` it is free study | done | `study_review`; test "17"; simulation |
| 18 | Reminders: Spaced count only, no goal or points text, `reminder_sent` logged, quiet weekends and cap respected | partial | `supabase/functions/review-reminders/{index.ts,research.ts}`, `public.research_due_counts`, `research_log_reminder`. Tested: counts (SQL), message text, and code structure (`tests/reminders.test.mjs`). **Not run:** the Deno function itself (no Deno or Resend here). |
| 19 | No UI element shows "next due" or a condition label to students | partial | `js/study.js`; `tests/study_ui.test.mjs` renders every student screen in a stub DOM and checks the text. **Not done:** a real-browser pass. |
| 20 | Test start before opening, after closing, or a second time → error | done | `study_test_start`; test "20" (a refresh resumes; after submit, refused) |
| 21 | Answer after `per_item_seconds + 5 s` → `timed_out`, `final_correct = 0` | done | `study_test_answer` / `study_test_next`; test "21/22" |
| 22 | No test RPC response before submit contains correctness or the key | done | test "21/22" inspects every RPC payload |
| 23 | After submit, answers are shown; re-entry is refused | done | `study_test_submit`; test "23" |
| 24 | Scoring queue: no pid, name or condition; `final_correct = coalesce(human, auto)` | done | `study_score_queue`, `study_score`; test "24" |
| 25 | `study_schedule_test` refuses opens < release + 28 days | done | test "25"; release-by-week-9 rule tested in Integrity |
| 26 | No decision → no events except `consent_shown`, no export rows | done | `research.log_event`; test "26" |
| 27 | `age_18 = false` → ineligible, no data | done | test "27" |
| 28 | Withdraw with deletion: events, responses and imports gone; pid not exported; consent row kept | done | `study_withdraw`; test "28"; also withdraw-keep test |
| 29 | Account deletion: `user_id` NULL, `account_deleted` logged, export still works | done (policy per IRB) | `research.on_auth_user_delete`, FKs `on delete set null`; test "29" |
| 30 | Unlink: no `user_id` left in `research.*`; `typed_name` null | done | `research_close_site`, `research_unlink_site`; test "30"; simulation |
| 31 | Export columns, order, types and NA encoding exactly as protocol | done | `research.export_rows`, `tools/export.mjs`; `tests/export.test.mjs` (header compared with `SIMULATED_example_export.csv`) |
| 32 | Hand-computed fixture of 3 students × 6 items | done | `tests/export.test.mjs` "32" |
| 33 | Deleting a locked card errors; editing logs `deck_edit_after_lock` | done | `research.guard_locked_cards`; test "33", "33b" |
| 34 | An admin cannot turn `research_mode` off | done | `inst_research_guard`; test "34" (cannot turn it on either) |

**Also tested (V3-06 "synthetic end-to-end test").** `tests/simulation.test.mjs` walks a 50-day term for two sites on the staging study clock:
- University site, Option A, New York.
- Clinical site, Option B, Chicago.
- Events covered: staggered releases, decliners, an under-18 student, a late joiner, withdrawals (keep and delete), stochastic adherence, free study, reminders, three delayed tests, then close and unlink.

A separate JS model of the protocol predicts every student's due list every day and every export cell. The database agreed on 100% of them.

**Note A.** The spec asks for `STUDY_TIME_SCALE`, which compresses days into minutes. I built a **staging-only clock offset** instead (`research.clock()`, `research_staging_set_clock` / `_advance_clock`). It is ignored when `env = 'production'`, and a test checks that. It moves time forward rather than compressing it. It covers the same need (walking a term in minutes) without making date arithmetic depend on a scale factor.

## Compliance items (spec §9)

| # | Item | Status | Where / what remains |
|---|---|---|---|
| C1 | Harvard/MIT names and brand styling | done | Commit 7a35c3b: `js/fx.js` (neutral rotating words), `css/styles.css`, `js/schools.js` palette. Older commits stay in git history (7d6cc5e, f87a10f, 4fc310a); the live site is fixed once merged. |
| C2 | "Sponsored by Lumino Institute …" | done | Removed from `index.html` (hero chip, section, footer), along with its CSS. No replacement claim. |
| C3 | Rankings and performance visible to peers and staff | partial | Done: `leaderboard_on` defaults to false for new institutions; research mode forces it off and restricts member visibility; aggregate-only dashboard. **Remains:** existing non-research institutions keep their current `leaderboard_on`; ordinary courses still give staff per-student data (`inst_dashboard`, progress RLS). |
| C4 | Terms allow 13+ | partial | 18+ attestation at study consent (done). **Remains:** `terms.html` still says 13+. Your decision: raise Schools to 18+, or add a minors section. |
| C5 | Privacy policy gaps | partial | Done: visible contact placeholder with a TODO, a "Schools and research use" section, and the corrected Resend line. **Remains:** real contact address (**must be set before this branch reaches `main`**), controller identity, retention, subprocessor regions, Schools visibility section; class reminders opt-in or disclosed at join (`reminders_on` still defaults to true); `terms.html` contact is still `support@example.com`. |
| C6 | Subprocessors and email limits | not started | Operations work: verified Resend domain and `FROM_EMAIL`, paid Resend tier, custom SMTP for auth email, Supabase paid tier (no pausing), region recorded, DPAs filed. Reminders will not reach students without this. |
| C7 | Client writes its own schedule and points | done (research mode) | RLS and the trigger block client writes in research-mode institutions; all study writes go through server RPCs. |
| C8 | No objective outcome | done | Delayed test mode (timed, blind scoring) and course-quiz import. |
| C9 | Accounts cascade-delete | done (research data) | `on delete set null` plus an `account_deleted` event. Note: an **instructor** who created a research institution cannot delete their account while the study site exists (`institutions → research.sites` is `on delete restrict`). This is intended for integrity; the account can be handled by the PI. |
| C10 | Anyone can create an institution with any name | partial | Research sites can only be created by the service role (`research_create_site`), after verification by the PI. **Remains:** a name policy or "verified" flag for ordinary institutions. |
| C11 | Points reward due cards (differential incentive) | done | Points trigger refuses in research mode; the client shows no points. |
| C12 | Continuous deploy, no staging, no tests | partial | Done: `npm test` (74 tests) and `.github/workflows/test.yml`. **Remains:** a staging Supabase project, tagged releases (`v1.0-study`), a change freeze during term, and optionally making `deploy.yml` depend on tests. |

## Not built, or built server-side only

| Item | State | Estimate (days) |
|---|---|---|
| Run the acceptance checks on a **staging Supabase project** (port the PGlite tests or run them through `psql`) and fix any platform differences | not started | 1–2 |
| Real-browser QA of `js/study.js` (student, staff, mobile) and Phase 0 fixes | not started | 3–5 |
| MCQ test authoring UI (the server side exists in `study_set_test_item`; the UI offers typed answers only) | partial | 1 |
| Key-custodian UI or CLI for `study_key_export` and `study_quiz_import`, including a CSV template | server only | 1 |
| Per-site consent documents in `consent/<doc_version>.html` (text from the IRB-approved sheet) | template only | 0.5 dev, plus IRB text |
| Python version of the verifier, if the statistician wants an independent language (Node exists) | not started | 0.5 |
| Email infrastructure (C6) and a test send from staging | not started | 1–2 |
| `terms.html` and privacy completion (C4, C5); counsel review separate | partial | 0.5–1 |
| Staging project, release tag, freeze process (C12) | not started | 1 |
| Scheduled unlink job (the function exists; it is run by hand) | not started | 0.25 |
| **Total remaining** | | **≈ 10–14 developer-days** |

## Decisions for Sameer

1. **Odd-item bit.** Implemented as **bit 0 of byte 0** of `HMAC(seed_s, 'odd:'||unit_id)` (1 = Spaced), following the spec sketch. "Lowest bit" in protocol §5.2 is ambiguous: it could also mean the last byte. Make the protocol text exact before registration.
2. **Free study of a due Spaced card.** As specified, only "Today's review" completes a window; a free-study review in the window is logged as free study. Protocol §6 can be read as "any review in the window counts". Choose one.
3. **Unanswered test items** (not shown, or submitted early) are scored **0**, not NA. Confirm.
4. **Change of mind.** A student who declined can consent later. Units opened before consenting are excluded from the export. Confirm.
5. **Late join** uses the course-join time (`institution_members`), not the first app visit.
6. **Export schema.** `export_v1` stays exactly the 11 preregistered columns. `primary_eligible`, `baseline_active_days_14`, `free_study_views` and `anchor_date` are in `export_ext_v1`, which `tools/export.mjs` now writes by default. The analysis code should read the extended file.
7. **Staging clock offset** instead of `STUDY_TIME_SCALE` (note A).
8. **Non-consenters' test answers** are deleted at submit and are never shown to the scorer. The scoring queue therefore contains consenters only, so its size hints at the number of consenters (never who they are). The alternative is to score everyone and delete afterwards.
9. **`leaderboard_on` default** changed to false for *all* new institutions, not only study ones.
10. **LICENSE** names "Mahdeen Khan". The V3-03 plan says to fix the name; I did not change it. Which legal name should it be?
11. **Contact email** for `privacy.html` and `terms.html`, and whether Schools becomes 18+ (C4).
12. **Per site:** Option A or B, information sheet or consent form (model A/B), `last_test_day`, `late_join_days`.
