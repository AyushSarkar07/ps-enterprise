-- PS Drishti · 0500 · Row Level Security and grants.
--
-- Model
--   * anon: nothing at all.
--   * authenticated: SELECT on tables, filtered by permission-based policies. No direct writes.
--   * Money side tables require money.view; landlord bank details require landlord.bank.view.
--   * Deactivating a profile (active = false) removes every permission immediately, because
--     app.has_perm checks profiles.active on every call.

do $$
declare
  t text;
begin
  foreach t in array array[
    'roles','permissions','role_permissions','profiles','districts','holding_types','client_segments',
    'activity_log','activity_log_money','landlords','landlord_bank_accounts','properties','property_rates',
    'property_financials','property_faces','property_photos','clients','client_aliases','disputes',
    'property_change_requests','import_jobs','import_issues','bookings','booking_financials','booking_attachments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

revoke all on public.property_overview, public.booking_overview from anon, authenticated;
grant select on public.property_overview, public.booking_overview to authenticated;
revoke all on sequence public.property_code_seq, public.booking_no_seq, public.client_code_seq,
  public.landlord_code_seq, public.dispute_code_seq from anon, authenticated;

-- Reference data: any active user.
create policy roles_read on public.roles for select to authenticated using (app.current_role_key() is not null);
create policy permissions_read on public.permissions for select to authenticated using (app.current_role_key() is not null);
create policy role_permissions_read on public.role_permissions for select to authenticated using (app.current_role_key() is not null);
create policy districts_read on public.districts for select to authenticated using (app.current_role_key() is not null);
create policy holding_types_read on public.holding_types for select to authenticated using (app.current_role_key() is not null);
create policy segments_read on public.client_segments for select to authenticated using (app.current_role_key() is not null);

-- Profiles: everyone sees their own; user managers see all.
create policy profiles_read on public.profiles for select to authenticated
  using (user_id = auth.uid() or app.has_perm('settings.manage'));

-- Properties and their non-money parts.
create policy properties_read on public.properties for select to authenticated using (app.has_perm('property.view'));
create policy faces_read on public.property_faces for select to authenticated using (app.has_perm('property.view'));
create policy photos_read on public.property_photos for select to authenticated using (app.has_perm('property.view'));
create policy rates_read on public.property_rates for select to authenticated using (app.has_perm('rates.base.view'));
create policy property_fin_read on public.property_financials for select to authenticated using (app.has_perm('money.view'));

-- Clients.
create policy clients_read on public.clients for select to authenticated using (app.has_perm('client.view'));
create policy client_aliases_read on public.client_aliases for select to authenticated using (app.has_perm('client.view'));

-- Bookings: operational facts for anyone with booking.view; money and PO files gated.
create policy bookings_read on public.bookings for select to authenticated using (app.has_perm('booking.view'));
create policy booking_fin_read on public.booking_financials for select to authenticated using (app.has_perm('money.view'));
create policy booking_att_read on public.booking_attachments for select to authenticated using (app.has_perm('po.view'));

-- Landlords.
create policy landlords_read on public.landlords for select to authenticated using (app.has_perm('landlord.view'));
create policy landlord_bank_read on public.landlord_bank_accounts for select to authenticated using (app.has_perm('landlord.bank.view'));

-- Disputes.
create policy disputes_read on public.disputes for select to authenticated using (app.has_perm('dispute.view'));

-- Change requests: deciders see all; submitters see their own.
create policy pcr_read on public.property_change_requests for select to authenticated
  using (app.has_perm('approvals.decide') or submitted_by = auth.uid());

-- Activity log: the full log needs activity.view. Anyone who can see properties can see the
-- property history entries (money values are never in this table; they are in activity_log_money).
create policy activity_read on public.activity_log for select to authenticated
  using (app.has_perm('activity.view') or (property_id is not null and app.has_perm('property.view')));
create policy activity_money_read on public.activity_log_money for select to authenticated using (app.has_perm('money.view'));

-- Imports.
create policy import_jobs_read on public.import_jobs for select to authenticated using (app.has_perm('import.run'));
create policy import_issues_read on public.import_issues for select to authenticated using (app.has_perm('import.run'));

-- ---------------------------------------------------------------------------------------------
-- Function privileges: nothing callable by anon; the write API callable by authenticated
-- (each function checks its own permission).
-- ---------------------------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on all functions in schema public to authenticated, service_role;
grant execute on function
  app.current_role_key(), app.has_perm(text), app.require_perm(text),
  app.face_peak_units(uuid, daterange, uuid), app.face_earliest_start(uuid, date, int, int, uuid)
  to authenticated;
grant execute on all functions in schema app to service_role;

alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema public revoke all on tables from anon;
