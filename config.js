// ============================================================
// CONFIG — paste your two Supabase values between the quotes.
// Find them in Supabase: Project Settings > API
//   - "Project URL"          -> SUPABASE_URL
//   - "anon public" API key  -> SUPABASE_ANON_KEY
//
// The anon key is SAFE to put in frontend code — it only allows
// what your Row Level Security policies permit. Do NOT paste the
// "service_role" key here; that one is secret.
// ============================================================

const SUPABASE_URL      = "https://rdozvtawbtupaoqlrbhu.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_bY_R9mm6nyQCkmsoua2ilA_GvxoZE_4";

// ============================================================
// PRODUCT — placeholder name and address until a real one is picked.
//   APP_NAME     shown where no club is involved (e.g. "Start a club").
//   APP_DOMAIN   once you own a domain with wildcard subdomains, put it
//                here (e.g. "clubsite.app") and each club lives at
//                <club>.clubsite.app. Leave "" to use ?club=<address>.
//   DEFAULT_CLUB the club shown when the address doesn't name one.
// ============================================================
const APP_NAME     = "ClubSite";
const APP_DOMAIN   = "";
const DEFAULT_CLUB = "nepcali";
