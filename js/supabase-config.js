/* ================================================================
   Fill these in from your Supabase project:
   Dashboard → Project Settings → API
   - "Project URL"          → SUPABASE_URL
   - "anon" "public" key    → SUPABASE_ANON_KEY  (safe to expose in
     front-end code — it only grants what your RLS policies allow)
================================================================ */
const SUPABASE_URL = "https://rlmowkpvstwnhxbuvdem.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJsbW93a3B2c3R3bmh4YnV2ZGVtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQzMDY4ODUsImV4cCI6MjA5OTg4Mjg4NX0.1h4Bi1sKHSKwBrOxyxViO98j2cEaoqxNWcLggM_4G8g";

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
