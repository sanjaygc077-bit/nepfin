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
// PRODUCT — its name and web address.
//   APP_NAME     shown where no club is involved (e.g. "Start a club").
//   APP_SHORT    short form of the name, shown in the logo badge.
//   APP_DOMAIN   once you own a domain with wildcard subdomains, put it
//                here (e.g. "example.com") and each club lives at
//                <club>.example.com. Leave "" to use ?club=<address>.
//   LEGACY_CLUB  the club that lived at the bare address before the product
//                page existed. Old links like ".../nepfin/#rsvp" and people
//                who have visited it before are sent there. "" = nobody.
// The bare address (no ?club=) shows the product page: what APP_NAME does
// and "Create your club". Add ?home to always see it.
// ============================================================
const APP_NAME     = "SquadNest";
const APP_SHORT    = "SNJ";
const APP_DOMAIN   = "";
const LEGACY_CLUB  = "nepcali";
