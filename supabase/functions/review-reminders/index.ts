// Flashcards for Life: daily review reminder emails
//
// Runs every hour (see supabase/reminders_cron.sql). For each user with email reminders on,
// it checks whether it is their chosen hour in their time zone, and if they have cards due,
// sends one summary email through Resend.
//
// It can also be called from the app ("Send test email") with the user's login token,
// which sends that user a reminder right away.
//
// Secrets to set (Supabase dashboard > Edge Functions > Secrets):
//   RESEND_API_KEY  your Resend API key
//   CRON_SECRET     any long random string; the same value goes in reminders_cron.sql
//   SITE_URL        your website address, e.g. https://flashcards-for-life.pages.dev
//   FROM_EMAIL      optional, e.g. "Flashcards for Life <reminders@yourdomain.com>"
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from "npm:@supabase/supabase-js@2";
import { researchMessage, type ResearchDue } from "./research.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";
const SITE_URL = (Deno.env.get("SITE_URL") ?? "").replace(/\/$/, "");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") ?? "Flashcards for Life <onboarding@resend.dev>";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

type Settings = {
  user_id: string;
  email_reminders: boolean;
  reminder_hour: number;
  timezone: string;
  last_reminder_on: string | null;
};

function localNow(tz: string) {
  let zone = tz;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); } catch { zone = "UTC"; }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((p) => [p.type, p.value]),
  );
  const weekday = new Date(new Date().toLocaleString("en-US", { timeZone: zone })).getDay();
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), weekday };
}

const esc = (s: string) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function emailHtml(count: number, fronts: string[], opts: { title?: string; view?: string; kicker?: string; intro?: string } = {}) {
  const link = SITE_URL ? `${SITE_URL}/?view=${opts.view || "review"}` : "";
  const items = fronts.map((f) =>
    `<tr><td style="padding:10px 14px;border-bottom:1px solid #eceef5;font-size:15px;color:#151826">${esc(f)}</td></tr>`
  ).join("");
  const more = count > fronts.length ? `<p style="margin:12px 0 0;color:#5e6679;font-size:13px">and ${count - fronts.length} more</p>` : "";
  return `<!doctype html><html><body style="margin:0;background:#f5f6fc;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e3e6f0">
      <tr><td style="background:linear-gradient(135deg,#7c6cff,#b46cff,#ff6fae);padding:28px 28px 24px;color:#ffffff">
        <div style="font-size:13px;font-weight:700;opacity:.9;letter-spacing:.04em;text-transform:uppercase">${esc(opts.kicker || "Flashcards for Life")}</div>
        <div style="font-size:26px;font-weight:800;margin-top:6px">${esc(opts.title || `${count} card${count === 1 ? "" : "s"} ready for review`)}</div>
      </td></tr>
      <tr><td style="padding:24px 28px">
        <p style="margin:0 0 16px;color:#5e6679;font-size:15px">${esc(opts.intro ?? "A few minutes now keeps them in your memory for good.")}</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #eceef5;border-radius:12px;border-collapse:separate">${items}</table>
        ${more}
        ${link ? `<p style="margin:24px 0 4px"><a href="${link}" style="display:inline-block;background:#6c5cf5;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:12px">Start review</a></p>` : ""}
      </td></tr>
      <tr><td style="padding:16px 28px 24px;color:#8e96ab;font-size:12px">You get this because email reminders are on in your review settings. You can turn them off there anytime.</td></tr>
    </table>
  </td></tr></table></body></html>`;
}

async function sendDigest(userId: string, opts: { test?: boolean } = {}) {
  const { data: due, count, error } = await db.from("cards")
    .select("front, front_img", { count: "exact" })
    .eq("user_id", userId).eq("sr_on", true).eq("sr_done", false)
    .lte("due_at", new Date().toISOString())
    .order("due_at", { ascending: true }).limit(10);
  if (error) throw error;
  const n = count ?? 0;
  if (!n && !opts.test) return { sent: false, reason: "nothing due" };

  const { data: u, error: uErr } = await db.auth.admin.getUserById(userId);
  if (uErr || !u?.user?.email) throw uErr ?? new Error("No email for user");

  const fronts = (due ?? []).map((c) => (c.front || "").split("\n")[0] || (c.front_img ? "Image card" : "Untitled"));
  const subject = n
    ? `${n} flashcard${n === 1 ? "" : "s"} ready for review`
    : "Test: your review reminders are working";
  const html = n ? emailHtml(n, fronts)
    : emailHtml(0, ["Nothing is due right now. When cards are due, they will be listed here."]).replace("0 cards ready for review", "Reminders are working");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to: [u.user.email], subject, html }),
  });
  if (!res.ok) throw new Error(`Resend: ${res.status} ${await res.text()}`);
  return { sent: true, email: u.user.email, due: n };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!RESEND_API_KEY) return json({ error: "RESEND_API_KEY is not set" }, 500);

  // 1) Hourly run from pg_cron
  if (CRON_SECRET && req.headers.get("x-cron-secret") === CRON_SECRET) {
    const { data: rows, error } = await db.from("user_settings")
      .select("user_id, email_reminders, reminder_hour, timezone, last_reminder_on")
      .eq("email_reminders", true);
    if (error) return json({ error: error.message }, 500);

    let sent = 0;
    const errors: string[] = [];
    for (const s of (rows ?? []) as Settings[]) {
      const { date, hour } = localNow(s.timezone);
      if (hour !== s.reminder_hour || s.last_reminder_on === date) continue;
      try {
        const r = await sendDigest(s.user_id);
        // mark the day as handled either way, so we check each user once per day
        await db.from("user_settings").update({ last_reminder_on: date }).eq("user_id", s.user_id);
        if (r.sent) sent++;
      } catch (e) {
        errors.push(`${s.user_id}: ${(e as Error).message}`);
      }
    }
    // institution class reminders, following each institution's own rules
    let classSent = 0;
    const { data: insts } = await db.from("institutions")
      .select("id, name, timezone, reminder_hour, quiet_weekends, max_reminders_week, daily_goal, research_mode")
      .eq("reminders_on", true).gt("max_reminders_week", 0);
    for (const inst of insts ?? []) {
      const { date, hour, weekday } = localNow(inst.timezone);
      if (hour !== inst.reminder_hour) continue;
      if (inst.quiet_weekends && (weekday === 0 || weekday === 6)) continue;
      const weekStart = new Date(new Date(date + "T00:00:00Z").getTime() - 6 * 864e5).toISOString().slice(0, 10);
      // Research-mode (study) courses: Spaced reviews only, no points or daily-goal text, events logged.
      if (inst.research_mode) {
        const { data: dues, error: dErr } = await db.rpc("research_due_counts", { p_inst: inst.id });
        if (dErr) { errors.push(`${inst.id}: ${dErr.message}`); continue; }
        for (const r of (dues ?? []) as ResearchDue[]) {
          const msg = researchMessage(inst.name, r);
          if (!msg) continue;
          try {
            const { data: logs } = await db.from("inst_reminder_log").select("sent_on")
              .eq("institution_id", inst.id).eq("user_id", r.user_id).gte("sent_on", weekStart);
            if ((logs ?? []).some((l) => l.sent_on === date) || (logs ?? []).length >= inst.max_reminders_week) continue;
            const { data: u } = await db.auth.admin.getUserById(r.user_id);
            if (!u?.user?.email) continue;
            const html = emailHtml(r.due, msg.lines, { title: msg.title, view: "schools", kicker: inst.name, intro: "Open the course in Flashcards for Life when you have a few minutes." });
            const res = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
              body: JSON.stringify({ from: FROM_EMAIL, to: [u.user.email], subject: msg.subject, html }),
            });
            const ok = res.ok;
            const detail = ok ? null : `${res.status} ${await res.text()}`;
            await db.rpc("research_log_reminder", { p_inst: inst.id, p_user: r.user_id, p_ok: ok, p_due: r.due, p_detail: detail });
            if (!ok) throw new Error(`Resend: ${detail}`);
            await db.from("inst_reminder_log").insert({ institution_id: inst.id, user_id: r.user_id, sent_on: date });
            classSent++;
          } catch (e) {
            errors.push(`${inst.id}/${r.user_id}: ${(e as Error).message}`);
          }
        }
        continue;
      }
      const { count: totalCards } = await db.from("inst_cards").select("id", { count: "exact", head: true }).eq("institution_id", inst.id);
      const { data: members } = await db.from("institution_members").select("user_id").eq("institution_id", inst.id);
      for (const m of members ?? []) {
        try {
          const { data: logs } = await db.from("inst_reminder_log").select("sent_on")
            .eq("institution_id", inst.id).eq("user_id", m.user_id).gte("sent_on", weekStart);
          if ((logs ?? []).some((l) => l.sent_on === date) || (logs ?? []).length >= inst.max_reminders_week) continue;
          const nowIso = new Date().toISOString();
          const [{ count: due }, { count: started }] = await Promise.all([
            db.from("inst_progress").select("card_id", { count: "exact", head: true }).eq("institution_id", inst.id).eq("user_id", m.user_id).eq("done", false).lte("due_at", nowIso),
            db.from("inst_progress").select("card_id", { count: "exact", head: true }).eq("institution_id", inst.id).eq("user_id", m.user_id),
          ]);
          const fresh = Math.max(0, (totalCards ?? 0) - (started ?? 0));
          const n = (due ?? 0) + Math.min(fresh, inst.daily_goal);
          if (!n) continue;
          const { data: u } = await db.auth.admin.getUserById(m.user_id);
          if (!u?.user?.email) continue;
          const html = emailHtml(n, [
            `${due ?? 0} card${due === 1 ? "" : "s"} due for review`,
            `${Math.min(fresh, inst.daily_goal)} new card${fresh === 1 ? "" : "s"} to learn`,
            `Daily goal: ${inst.daily_goal} cards for a +25 point bonus`,
          ], { title: `${n} class card${n === 1 ? "" : "s"} waiting for you`, view: "schools", kicker: inst.name });
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify({ from: FROM_EMAIL, to: [u.user.email], subject: `${inst.name}: ${n} class card${n === 1 ? "" : "s"} to review today`, html }),
          });
          if (!res.ok) throw new Error(`Resend: ${res.status} ${await res.text()}`);
          await db.from("inst_reminder_log").insert({ institution_id: inst.id, user_id: m.user_id, sent_on: date });
          classSent++;
        } catch (e) {
          errors.push(`${inst.id}/${m.user_id}: ${(e as Error).message}`);
        }
      }
    }
    return json({ checked: rows?.length ?? 0, sent, classSent, errors });
  }

  // 2) "Send test email" from the app, using the user's own login token
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Unauthorized" }, 401);
  const { data: auth, error: authErr } = await db.auth.getUser(token);
  if (authErr || !auth?.user) return json({ error: "Unauthorized" }, 401);
  try {
    return json(await sendDigest(auth.user.id, { test: true }));
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
