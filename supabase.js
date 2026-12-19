// Supabase project settings. The publishable/anon key is designed for browser
// use; keep data access protected with the row-level security policies in
// supabase-setup.sql. Never put a service-role key in this file.
const SUPABASE_URL = "https://elwmtxepgqanjrpgaouq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_1Dnn8HXlbqwigd23bSS4XQ_ppOm-Ii5";

if (!window.supabase || !SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error("A.R.I.S.E. could not initialize Supabase. Check the project configuration.");
}

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }
);
