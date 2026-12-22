import { createClient } from "npm:@supabase/supabase-js@2.49.8";

const headers = {
  "Access-Control-Allow-Origin": "https://ariseflow.org",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return reply(401, { error: "Sign in first" });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: user, error: authError } = await db.auth.getUser(authorization.slice(7));
  if (authError || !user.user) return reply(401, { error: "Sign in first" });
  const body = await req.json().catch(() => null);
  if (typeof body?.token !== "string") return reply(400, { error: "Invalid invitation" });
  const { data, error } = await db.rpc("arise_invite_details", { invite_token: body.token });
  if (error || !data?.[0]) return reply(403, { error: "Invitation unavailable" });
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return reply(503, { error: "Email unavailable" });
  const invitation = data[0];
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json",
      "Idempotency-Key": `arise-invite-${body.token}` },
    body: JSON.stringify({
      from: "A.R.I.S.E. <welcome@ariseflow.org>", to: [invitation.email],
      subject: `Invitation to ${invitation.workspace_name} on A.R.I.S.E.`,
      text: `You have been invited to ${invitation.workspace_name} as a ${invitation.role}.\n\nOpen this link and sign in with the invited email address to join:\nhttps://ariseflow.org/?invite=${encodeURIComponent(body.token)}\n\nThis invitation expires in 7 days. If you were not expecting it, you can ignore it.`,
    }),
  });
  return reply(response.ok ? 200 : 502, { sent: response.ok });
});
