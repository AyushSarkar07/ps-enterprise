-- PS Drishti · 0700 · Hardening from the Supabase security advisor.
-- Pin search_path on the remaining helpers and keep extensions out of the exposed schema.
-- (The advisor's "authenticated can execute SECURITY DEFINER" notices on the public write API are
-- intentional: each function checks its own permission and is the only write path.)

alter function app.forbid_mutation() set search_path = '';
alter function app.touch_updated_at() set search_path = '';
alter function app.core_property_fields() set search_path = '';

create schema if not exists extensions;
alter extension btree_gist set schema extensions;
