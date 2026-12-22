import { createClient } from "npm:@supabase/supabase-js@2.49.8";

const encoder = new TextEncoder();
function escapeText(value: unknown): string {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;").replace(/,/g, "\\,");
}
function fold(line: string): string {
  const parts: string[] = [];
  let current = "", size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) { parts.push(current); current = " "; size = 1; }
    current += char; size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n");
}
function stamp(value: string): string {
  return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}
function dateValue(value: string): string { return value.replace(/-/g, ""); }
function nextDay(value: string): string {
  const d = new Date(value + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return new Response("Method not allowed", { status: 405 });
  const token = new URL(req.url).searchParams.get("token") || "";
  if (!/^[0-9a-f-]{72}$/.test(token)) return new Response("Not found", { status: 404 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("arise_calendar_feed", { feed_token: token });
  if (error) return new Response("Calendar unavailable", { status: 503 });
  if (!data) return new Response("Not found", { status: 404 });
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//A.R.I.S.E.//Deadline Calendar//EN",
    "CALSCALE:GREGORIAN", `X-WR-CALNAME:${escapeText("A.R.I.S.E. · " + data.name)}`,
  ];
  for (const item of data.items ?? []) {
    lines.push("BEGIN:VEVENT", `UID:${item.id}@ariseflow.org`,
      `DTSTAMP:${stamp(item.updated_at)}`,
      `DTSTART;VALUE=DATE:${dateValue(item.deadline)}`,
      `DTEND;VALUE=DATE:${dateValue(nextDay(item.deadline))}`,
      `SUMMARY:${escapeText(item.title)}`,
      `DESCRIPTION:${escapeText("A.R.I.S.E. commitment · " + item.priority + " priority")}`,
      "STATUS:CONFIRMED", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
});
