-- ============================================================
-- NO TRUNCATE — run last, and again after adding a table
--
-- The row rules (RLS) stop visitors deleting rows, but they don't cover
-- TRUNCATE (emptying a whole table), which Supabase grants to every role by
-- default. The website's API has no way to run it; this removes the
-- permission as well.
-- ============================================================

revoke truncate on all tables in schema public from anon, authenticated;
