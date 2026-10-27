-- Flashcards for Life: run the reminder function every hour
-- Run this in Supabase > SQL Editor AFTER you have deployed the review-reminders function
-- (see SETUP.md, section 8). Replace the two values marked REPLACE first.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- remove an older copy of the job if you run this again
select cron.unschedule('review-reminders')
where exists (select 1 from cron.job where jobname = 'review-reminders');

select cron.schedule(
  'review-reminders',
  '0 * * * *',  -- at minute 0 of every hour
  $$
  select net.http_post(
    url     := 'https://REPLACE-WITH-YOUR-PROJECT-REF.supabase.co/functions/v1/review-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', 'REPLACE-WITH-YOUR-CRON-SECRET'
    ),
    body    := '{}'::jsonb
  );
  $$
);

-- To check it is running:  select * from cron.job_run_details order by start_time desc limit 5;
-- To stop it:              select cron.unschedule('review-reminders');
