import { createClient } from "npm:@supabase/supabase-js@2.49.8";

const reply = (status: number, body: object) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  const secret = req.headers.get("x-arise-cron-secret");
  if (!secret) return reply(401, { error: "Unauthorized" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const verified = await db.rpc("arise_verify_reminder_secret", { candidate: secret });
  if (verified.error || verified.data !== true) return reply(401, { error: "Unauthorized" });
  const key = Deno.env.get("RESEND_API_KEY");
  const options = await req.json().catch(() => null);
  if (options?.check === true) return reply(200, { configured: Boolean(key) });
  if (!key) return reply(503, { error: "Email provider not configured" });
  const now = new Date();
  if (now.getUTCHours() < 8) return reply(200, { skipped: "Before 08:00 UTC" });
  const day = now.toISOString().slice(0, 10);
  const batch = await db.rpc("arise_reminder_batch");
  if (batch.error) return reply(500, { error: "Could not load reminders" });
  let sent = 0, skipped = 0, failed = 0;
  for (const entry of batch.data ?? []) {
    try {
      const prior = await db.from("reminder_deliveries").select("provider_id")
        .eq("user_id", entry.user_id).eq("organization_id", entry.organization_id)
        .eq("digest_date", day).maybeSingle();
      if (prior.error) { failed++; continue; }
      if (prior.data) { skipped++; continue; }
      const lines = entry.items.map((item: { title: string; deadline: string; customer: string }) =>
        `• ${item.title} — ${item.customer || "Customer"} — due ${item.deadline}`);
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`, "Content-Type": "application/json",
          "Idempotency-Key": `arise-${day}-${entry.user_id}-${entry.organization_id}`,
        },
        body: JSON.stringify({
          from: "A.R.I.S.E. <welcome@ariseflow.org>", to: [entry.email],
          subject: "Your A.R.I.S.E. deadline reminders",
          text: `Workspace: ${entry.workspace_name}\n\n${lines.join("\n")}\n\nOpen https://ariseflow.org/ to review commitments or turn off email reminders.`,
        }),
      });
      if (!response.ok) { failed++; continue; }
      const result = await response.json();
      if (!result.id) { failed++; continue; }
      const saved = await db.from("reminder_deliveries").upsert({
        user_id: entry.user_id, organization_id: entry.organization_id,
        digest_date: day, provider_id: result.id,
      }, { onConflict: "user_id,organization_id,digest_date" });
      if (saved.error) { failed++; continue; }
      sent++;
    } catch { failed++; }
  }
  return reply(failed ? 500 : 200, { sent, skipped, failed });
});
