-- PS Drishti · 0100 · Foundation: extensions, private helper schema, roles & permissions, profiles.
--
-- Conventions used across all migrations
--   * Every table lives in `public` and has RLS enabled. Authenticated users get SELECT through
--     policies only. No table grants INSERT/UPDATE/DELETE to `authenticated`: every write goes
--     through a SECURITY DEFINER function that checks a permission and writes the activity log.
--     That is what makes "cannot bypass approval via the API" true rather than a UI promise.
--   * Private helpers live in schema `app`, which PostgREST does not expose.
--   * Money is never stored on a row that non-money roles can read. It sits in side tables
--     (booking_financials, property_financials, landlord_bank_accounts, activity_log_money)
--     whose RLS policy requires the `money.view` / `landlord.bank.view` permission.

create extension if not exists btree_gist;

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Roles and permissions (data, not code, so Phase 2/3 roles are inserts, not migrations of logic)
-- ---------------------------------------------------------------------------------------------
create table public.roles (
  key          text primary key check (key ~ '^[a-z_]+$'),
  label        text not null,
  description  text,
  is_system    boolean not null default false,
  sort_order   int not null default 100
);

create table public.permissions (
  key          text primary key check (key ~ '^[a-z_.]+$'),
  label        text not null,
  is_money     boolean not null default false
);

create table public.role_permissions (
  role_key        text not null references public.roles(key) on delete cascade,
  permission_key  text not null references public.permissions(key) on delete cascade,
  primary key (role_key, permission_key)
);

create table public.profiles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null,
  phone       text not null unique check (phone ~ '^\+?[0-9]{10,15}$'),
  role_key    text not null references public.roles(key),
  active      boolean not null default true,
  locale      text not null default 'en' check (locale in ('en','bn','hi')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

insert into public.roles (key, label, description, is_system, sort_order) values
  ('super_admin',   'Super Admin',   'Owner. Full visibility including money; approves master changes.', true, 10),
  ('sales',         'Sales Team',    'Clients, bookings, availability and vacancy PDFs. Quotes base price.', true, 20),
  ('stock_manager', 'Stock Manager', 'Maintains the property master (via approval) and flex removal.', true, 30),
  ('view_only',     'View Only',     'Read-only inventory, bookings and operational reports. No money.', true, 40);

insert into public.permissions (key, label, is_money) values
  ('property.view',            'View properties',                         false),
  ('property.submit_change',   'Submit property additions and core edits', false),
  ('property.routine_edit',    'Routine property edits (remarks, photos)', false),
  ('property.op_status',       'Set maintenance / construction status',   false),
  ('rates.base.view',          'See base (rate-card) price',              false),
  ('money.view',               'See booked rates, booking values, rent paid out, profit', true),
  ('client.view',              'View clients',                            false),
  ('client.edit',              'Create and edit clients',                 false),
  ('booking.view',             'View bookings',                           false),
  ('booking.create',           'Create bookings and fill booking dates',  false),
  ('booking.cancel',           'Cancel bookings',                         false),
  ('booking.flex_mark',        'Mark flex removed',                       false),
  ('po.view',                  'View purchase-order attachments',         false),
  ('vacancy.export',           'Export the vacancy PDF',                  false),
  ('landlord.view',            'View landlords (no bank details)',        false),
  ('landlord.edit',            'Create and edit landlords (no bank details)', false),
  ('landlord.bank.view',       'See and edit landlord bank details',      true),
  ('dispute.view',             'View the dispute register',               false),
  ('dispute.raise',            'Flag a property as disputed',             false),
  ('dispute.resolve',          'Resolve disputes',                        false),
  ('approvals.decide',         'Approve, reject or return change requests', false),
  ('activity.view',            'View the full activity log',              false),
  ('import.run',               'Run data imports and reconciliation',     false),
  ('settings.manage',          'Manage segments, holding types and users', false);

-- Super Admin gets everything.
insert into public.role_permissions (role_key, permission_key)
  select 'super_admin', key from public.permissions;

insert into public.role_permissions (role_key, permission_key) values
  ('sales', 'property.view'), ('sales', 'rates.base.view'),
  ('sales', 'client.view'), ('sales', 'client.edit'),
  ('sales', 'booking.view'), ('sales', 'booking.create'), ('sales', 'booking.cancel'),
  ('sales', 'po.view'), ('sales', 'vacancy.export'),
  ('sales', 'landlord.view'), ('sales', 'dispute.view'), ('sales', 'dispute.raise'),

  ('stock_manager', 'property.view'), ('stock_manager', 'rates.base.view'),
  ('stock_manager', 'property.submit_change'), ('stock_manager', 'property.routine_edit'),
  ('stock_manager', 'property.op_status'),
  ('stock_manager', 'client.view'), ('stock_manager', 'booking.view'), ('stock_manager', 'booking.flex_mark'),
  ('stock_manager', 'landlord.view'), ('stock_manager', 'landlord.edit'),
  ('stock_manager', 'dispute.view'), ('stock_manager', 'dispute.raise'),

  ('view_only', 'property.view'), ('view_only', 'client.view'), ('view_only', 'booking.view'),
  ('view_only', 'landlord.view'), ('view_only', 'dispute.view');

-- ---------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------
create function app.current_role_key() returns text
language sql stable security definer set search_path = '' as $$
  select p.role_key from public.profiles p where p.user_id = auth.uid() and p.active
$$;

create function app.has_perm(p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles pr
    join public.role_permissions rp on rp.role_key = pr.role_key
    where pr.user_id = auth.uid() and pr.active and rp.permission_key = p_perm
  )
$$;

create function app.require_perm(p_perm text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_perm(p_perm) then
    raise exception 'Permission denied: %', p_perm using errcode = '42501';
  end if;
end $$;

create function app.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();

-- What the signed-in user may do; the UI uses this to shape navigation, the database enforces it.
create function public.my_permissions() returns table (permission_key text)
language sql stable security definer set search_path = '' as $$
  select rp.permission_key
  from public.profiles pr
  join public.role_permissions rp on rp.role_key = pr.role_key
  where pr.user_id = auth.uid() and pr.active
$$;

grant execute on function app.current_role_key(), app.has_perm(text), app.require_perm(text)
  to authenticated, service_role;
