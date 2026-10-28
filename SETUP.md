# Flashcards for Life: setup guide

You need to do this once. It takes about 10 minutes and everything is free.

```
index.html          the website
css/styles.css      the design
js/app.js           the app logic
js/config.js        your Supabase keys go here
supabase/schema.sql database setup script
supabase/schools.sql Schools feature (institutions, class decks, points, dashboard)
supabase/functions/review-reminders/index.ts   sends the review reminder emails
supabase/reminders_cron.sql                    runs the reminder check every hour
offline/index.html  the old offline version (open it to export cards you made before)
```

---

## 1. Create the database (Supabase)

1. Go to **https://supabase.com** and sign up (no credit card needed).
2. Click **New project**. Pick any name, set a database password (save it somewhere), choose the region closest to you, and click **Create**. Wait about a minute.
3. In the left menu open **SQL Editor**, click **New query**, paste everything from `supabase/schema.sql`, and click **Run**. You should see "Success. No rows returned".
   This creates the cards and groups tables, the private image storage, and the security rules so each person only sees their own cards.

## 2. Connect the website to Supabase

1. In Supabase go to **Project Settings > API** (it may be called **Data API** or **API Keys**).
2. Copy the **Project URL** and the **anon public** key (it may be labelled **publishable** key).
3. Open `js/config.js` and paste them in:

```js
window.FFL_CONFIG = {
  SUPABASE_URL: "https://abcdefgh.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOi..."
};
```

The anon key is safe to put in a website; the security rules protect your data.
**Never** put the `service_role` / secret key in this file.

## 3. Email login settings

In Supabase go to **Authentication > Sign In / Providers > Email** (older dashboards: **Authentication > Providers > Email**):

- **Confirm email** is ON by default. New users get an email with a link they must click before they can log in. This is recommended for a real website.
- While testing, you can turn it OFF so sign up logs you in straight away.

Then go to **Authentication > URL Configuration**:

- **Site URL**: the address of your website, for example `https://flashcards-for-life.pages.dev` (or your own domain later).
- **Redirect URLs**: add the same address. If you test on your computer, also add `http://localhost:8000`.

These make the "confirm your email" and "reset password" links come back to your site.

> Supabase's built-in email sender only sends a few emails per hour, which is fine for you and a few friends.
> If you open the site to many people, connect a free email service (for example Resend or Brevo) under
> **Authentication > Emails > SMTP Settings**.

## 4. Try it on your computer

The site must be opened through a small local web server (not by double-clicking the file), because logins need a proper web address.

In Terminal:

```
cd "/Users/sameerkhan/Desktop/Flashcard for Life"
python3 -m http.server 8000
```

Then open **http://localhost:8000** in your browser. Press `Ctrl + C` in Terminal to stop it.

## 5. Put it online (Cloudflare Pages, free)

1. Sign up at **https://dash.cloudflare.com** (free).
2. Go to **Workers & Pages > Create > Pages > Upload assets** (sometimes shown as "Drag and drop your files").
3. Give the project a name, for example `flashcards-for-life`. This becomes `flashcards-for-life.pages.dev`.
4. Drag the whole **Flashcard for Life** folder in (you can leave out `grevocab-main.zip`). Click **Deploy**.
5. Copy your new address into Supabase **Authentication > URL Configuration** (Site URL and Redirect URLs, from step 3).

To update the site later, open the project in Cloudflare, click **Create new deployment**, and upload the folder again.

## 6. Your own domain (later)

1. Buy a domain. Cloudflare Registrar sells them at cost (a `.com` is about $10 a year), or use any other registrar.
2. In your Cloudflare Pages project open **Custom domains > Set up a custom domain** and follow the steps.
3. Update the **Site URL** and **Redirect URLs** in Supabase to the new domain.

Nothing in the code needs to change.

## 7. Bring over cards from the old version

1. Open `offline/index.html` by double-clicking it.
2. Go to **Add Card > Backup & Data > Export** to download a backup file.
3. In the new website, log in, click your profile circle (top right), choose **Import backup**, and pick that file.

## 8. Email reminders for spaced repetition (optional)

Everything in the Review tab works without this. This part only adds the reminder emails.

**Already ran `schema.sql` before spaced repetition was added?** Run it again in the SQL Editor. It is safe and only adds what is missing.

### a) Get an email sending key (Resend, free: 3,000 emails a month)
1. Sign up at **https://resend.com**.
2. Go to **API Keys > Create API key** and copy it.
3. Until you own a domain, Resend only lets you send to the email address you signed up to Resend with. That is fine for your own reminders. Once you buy a domain, add it under **Domains** in Resend, and you can send to anyone from an address like `reminders@yourdomain.com`.

### b) Add the reminder function to Supabase
1. In Supabase open **Edge Functions** and choose **Deploy a new function > Via Editor**.
2. Name it exactly `review-reminders`.
3. Delete the sample code, paste everything from `supabase/functions/review-reminders/index.ts`, and click **Deploy**.
4. Open the function's **Details** or settings page and turn **OFF** "Verify JWT" / "Enforce JWT verification". The function checks who is calling by itself.
5. Go to **Edge Functions > Secrets** and add:

| Name | Value |
|---|---|
| `RESEND_API_KEY` | the key from Resend |
| `CRON_SECRET` | any long random text, e.g. `k8Zq2v...` (make one up, 30+ characters) |
| `SITE_URL` | your website address, e.g. `https://flashcards-for-life.pages.dev` |
| `FROM_EMAIL` | optional. Leave it out until you verify a domain in Resend, then use e.g. `Flashcards for Life <reminders@yourdomain.com>` |

### c) Run it every hour
1. Open `supabase/reminders_cron.sql` and replace:
   - `REPLACE-WITH-YOUR-PROJECT-REF` with the part of your Project URL before `.supabase.co`
   - `REPLACE-WITH-YOUR-CRON-SECRET` with the same `CRON_SECRET` you just made
2. Paste it into the SQL Editor and click **Run**.

### d) Turn it on in the app
Open the **Review** tab, switch on **Email reminders**, choose the time, click **Save settings**, then **Send test email**.

Each user gets at most one email a day, at the hour they picked in their own time zone, and only on days when they have cards due.

## 9. Schools (institutions)

Run `supabase/schools.sql` in the SQL Editor once, after `schema.sql` (already done for your project). It adds institutions, class decks, points, leaderboards and the staff dashboard, with all permissions and point rules enforced by the database.

If you set up email reminders (section 8), paste the latest `supabase/functions/review-reminders/index.ts` into the function again and click **Deploy**. It also sends class reminders that follow each institution's rules (reminder time, quiet weekends, weekly maximum).

## Free plan limits (check supabase.com/pricing for current numbers)

- 500 MB database: hundreds of thousands of text cards
- 1 GB image storage: roughly 4,000 to 8,000 images (they are shrunk automatically)
- 50,000 monthly active users
- Resend: 3,000 emails a month, 100 a day
- A free project pauses after about a week with no visits. Open the Supabase dashboard and click **Restore**; nothing is lost.
