-- PS Drishti · 0900 · Speed: evaluate each read policy's permission check once per query.
-- Wrapping app.has_perm(...), app.current_role_key() and auth.uid() in (select ...) lets Postgres
-- run them once as an init-plan instead of once per row. Same rules, same results; on the live
-- data the dashboard summary went from 337 ms to 138 ms and the bookings list from 75 ms to 4 ms.
do $$
declare
  p record;
  q text;
begin
  for p in select schemaname, tablename, policyname, qual from pg_policies where schemaname = 'public' and qual is not null loop
    q := regexp_replace(p.qual, '(?<!select )app\.has_perm\(''([a-z_.]+)''::text\)', '(select app.has_perm(''\1''::text))', 'g');
    q := regexp_replace(q, '(?<!select )app\.current_role_key\(\)', '(select app.current_role_key())', 'g');
    q := regexp_replace(q, '(?<!select )auth\.uid\(\)', '(select auth.uid())', 'g');
    if q <> p.qual then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q);
    end if;
  end loop;
end $$;
