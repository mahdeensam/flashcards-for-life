# Flashcards for Life

Live: https://flashcards-for-life.pages.dev

Make flashcards for anything (words, questions, formulas, pictures), organize them into concept groups, track what you know, and review them with spaced repetition and email reminders.

## Features

- Email and password accounts, password reset
- Two-sided cards with text and/or images on each side
- Concept groups (categories), card types: Word, Question, Other
- Study mode with shuffle, front/back/random side, status tags (Learning, Almost, Learned, Confused, Hard)
- Spaced repetition with custom review series (for example 3, 7, 30 days), presets, pick-a-date, and Again / Hard / Good / Easy answers
- Daily email reminders for due cards
- Card list with search, filters, compact view; export and import backups
- Works on desktop and phone, light and dark themes

## Tech

Plain HTML, CSS and JavaScript (no build step), with [Supabase](https://supabase.com) for auth, Postgres and image storage, and a Supabase Edge Function plus [Resend](https://resend.com) for reminder emails.

```
index.html                     app and landing page
privacy.html, terms.html       legal pages
css/styles.css                 styles
js/app.js                      app logic
js/config.js                   Supabase URL and publishable key (safe to be public)
supabase/schema.sql            database tables, security rules, storage bucket
supabase/functions/review-reminders/index.ts   reminder email function
supabase/reminders_cron.sql    hourly schedule for the reminder function
offline/index.html             older offline-only version (for exporting old cards)
```

## Run locally

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Tests

```
npm ci && npm test
```

Runs offline against an in-process Postgres (PGlite) loaded with the `supabase/*.sql` migrations. Research mode (study courses): see `docs/research-mode-STATUS.md` and `docs/DEPLOY-CHECKLIST.md`.

## Setup and deployment

See [SETUP.md](SETUP.md). Every push to `main` deploys to Cloudflare Pages through `.github/workflows/deploy.yml` (needs the `CLOUDFLARE_API_TOKEN` repository secret).
