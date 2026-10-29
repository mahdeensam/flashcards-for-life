# Deploy checklist: research mode (FFL-Beta-1)

For Sameer, after review of the `research-mode` branch. **Staging first, then production.** Every push to `main` deploys the website to production, so do not merge until the production database steps below are done.

The SQL files are plain migrations. Paste each into the Supabase **SQL Editor**, where you run as `postgres`. Each file is safe to re-run. Order matters: `schema.sql` → `schools.sql` → `research.sql`.

---

## 0. Before anything

- [ ] Read the diff: `git log --oneline main..research-mode`, then `git diff main..research-mode`.
- [ ] `npm ci && npm test`. All 74 tests should pass. They run offline.
- [ ] Decide the open items in `docs/research-mode-STATUS.md` → "Decisions for Sameer". Items 1–3 change behaviour.
- [ ] **Replace the contact placeholder** `[CONTACT EMAIL — set before release]` in `privacy.html`, and `support@example.com` in `terms.html`. The placeholder is public the moment the branch reaches `main`.

## 1. Create a staging project

- [ ] Supabase dashboard → New project, e.g. `ffl-staging`. Choose the **same region** as production and note it (C6).
- [ ] Check that pgcrypto is available: `select extname, extnamespace::regnamespace from pg_extension where extname = 'pgcrypto';`. It should show schema `extensions`. If it is missing: `create extension pgcrypto with schema extensions;`.
- [ ] Auth → URL configuration: set Site URL to `http://localhost:8000` for staging.

## 2. Apply the migrations to staging

- [ ] SQL Editor: run `supabase/schema.sql`.
- [ ] Run `supabase/schools.sql`.
- [ ] Run `supabase/research.sql`.
- [ ] Sanity checks, each in the SQL Editor:
  ```sql
  -- research schemas are closed to clients
  select has_schema_privilege('authenticated', 'research', 'usage'),          -- false
         has_schema_privilege('anon', 'research_private', 'usage');           -- false
  -- admin functions are service-role only
  select has_function_privilege('authenticated', 'public.research_export_v1(text)', 'execute');   -- false
  -- every research table has RLS on and no policies
  select tablename, rowsecurity from pg_tables where schemaname in ('research','research_private');            -- all true
  select count(*) from pg_policies where schemaname in ('research','research_private');                        -- 0
  ```
- [ ] Settings → API → **Exposed schemas**: make sure `research` and `research_private` are **not** listed. The defaults are `public, graphql_public`.

## 3. Staging master seed (throwaway)

- [ ] On your machine: `openssl rand -hex 32`. Use this for staging only.
- [ ] SQL Editor: `select public.research_init_settings('<64 hex chars>', 'staging');`. This returns the SHA-256.

## 4. Point a local copy of the site at staging

- [ ] In a scratch copy (do **not** commit), edit `js/config.js`: put the staging URL and the staging **publishable/anon** key. Never the service-role key.
- [ ] `python3 -m http.server 8000`, then open http://localhost:8000.
- [ ] Add a consent document: copy `consent/TEMPLATE-infosheet.html` to `consent/A-infosheet-v1.0.html`, with test text.

## 5. Set up a test site on staging

- [ ] In the app, as a "teacher" account, register an institution. Create 2–3 decks of about 10 cards each.
- [ ] SQL Editor, with the institution id taken from `public.institutions`:
  ```sql
  select public.research_create_site('<institution uuid>', 'A', 'university', 'v0.1', 'A-infosheet-v1.0',
                                     'A', 'A', '<last test day, e.g. 2027-04-30>');
  select public.research_add_custodian('A', '<custodian user uuid: NOT a course member>');
  select public.research_set_enrollment('A', true);
  ```
- [ ] Join with 3–5 student accounts from other browsers or private windows. Consent with one, decline with one, and leave one without a choice.

## 6. Walk a term on staging (time travel)

- [ ] Teacher → Dashboard → lock and release a unit. Students → Home → Learn.
- [ ] Move the study clock: `select public.research_staging_set_clock('1 day');`, then `'3 days'`, and so on. You can also use `research_staging_advance_clock('1 hour')`. Check that "Today's review" appears on days 1, 3, 7 and 14 and lists only some cards.
- [ ] Teacher → schedule the delayed test. Set the clock to `'29 days'`, take the test as a student, and check that the timer works, a refresh resumes, and nothing is revealed before you submit.
- [ ] Teacher → score typed answers.
- [ ] Student → Settings → Leave study (try both options with two students).
- [ ] Export: `SUPABASE_URL=https://<staging-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<staging service key> node tools/export.mjs --site A --assignments --out /tmp/ffl-staging`. Keep the key in your shell only.
- [ ] Verify: `node tools/verify_randomization.mjs --seed <staging hex> --assignments /tmp/ffl-staging/*_assignments.csv --units /tmp/ffl-staging/*_units.csv`. It should report `OK: 100% match`.
- [ ] Reset the clock: `select public.research_staging_set_clock('0');`.

## 7. Reminder function on staging

- [ ] `supabase functions deploy review-reminders --project-ref <staging-ref>`. This is the only Supabase CLI step, and it targets the staging ref.
- [ ] Secrets: `RESEND_API_KEY`, `CRON_SECRET`, `SITE_URL`, `FROM_EMAIL`. Use a verified domain, or Resend only delivers to the account owner (C6).
- [ ] Trigger it once with the cron secret. Check the study students' emails: a count only, no points or daily goal. Check the event log: `select event_type, payload from research.events where event_type like 'reminder%';`.

## 8. Production (only after staging passes)

1. [ ] **Back up** production: Dashboard → Database → Backups (confirm a recent one exists), or `pg_dump` from your machine.
2. [ ] SQL Editor (production): run `supabase/schools.sql`, then `supabase/research.sql`.
   - `schools.sql` drops and re-creates its own policies, which is safe. Existing data is untouched.
   - Existing institutions keep their current `leaderboard_on`. Only the default changes.
3. [ ] Re-run the sanity checks from step 2, and check the Exposed schemas setting.
4. [ ] **Production master seed**: generate it offline with `openssl rand -hex 32`.
   - Store it in two places that are not this repo, for example a password manager and a sealed offline copy.
   - Then: `select public.research_init_settings('<hex>', 'production');`.
   - Record the returned SHA-256 in the OSF registration. The seed can never be changed afterwards.
5. [ ] Deploy the reminder function to production **after step 2**: the new function reads `institutions.research_mode`.
6. [ ] Merge `research-mode` → `main`, which deploys the website. Check the live site:
   - the logo words;
   - no sponsor text;
   - the privacy page shows the real contact address.
7. [ ] Tag the release: `git tag v1.0-study && git push origin v1.0-study`. Start the change freeze (protocol §15). Log any hotfix as a deviation.

## 9. Per site, after its IRB determination and data-use letter

- [ ] Save the approved text as `consent/<consent_doc_version>.html`, then commit and deploy.
- [ ] Create the site and register its custodian:
  ```sql
  select public.research_create_site(...);
  select public.research_add_custodian(...);
  ```
- [ ] When the class is introduced: `research_set_enrollment('<code>', true)`.
- [ ] At term end:
  1. Export with `node tools/export.mjs --site <code> --assignments`.
  2. Run the verifier.
  3. Close the site: `research_close_site('<code>')`.
  4. On the unlink date in the DMP: `research_unlink_site('<code>')`. This is irreversible.

## Never

- Never put the service-role key or the master seed in this repo, `js/`, or any browser code.
- Never run `research_staging_set_clock` on production. It refuses there anyway.
- Never edit `research.assignments`, `consents` or `events` by hand. They are append-only, and the triggers will refuse.
