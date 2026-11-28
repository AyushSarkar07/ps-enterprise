-- PS Drishti · 0200 · Core tables: reference data, activity log, landlords, properties, clients,
-- disputes, change requests, import staging.

-- ---------------------------------------------------------------------------------------------
-- Reference data (configurable by Super Admin)
-- ---------------------------------------------------------------------------------------------
create table public.districts (
  id           smallint generated always as identity primary key,
  name         text not null unique,
  code_prefix  text not null unique check (code_prefix ~ '^[A-Z]{3}$'),
  state        text not null default 'West Bengal',
  sort_order   int not null default 100
);

-- Prefixes match the codes already generated in the Master Data Template (e.g. SIL-0123).
insert into public.districts (name, code_prefix, state, sort_order) values
  ('Siliguri', 'SIL', 'West Bengal', 10),
  ('Darjeeling', 'DAR', 'West Bengal', 20),
  ('Jalpaiguri', 'JAL', 'West Bengal', 30),
  ('Alipurduar', 'ALI', 'West Bengal', 40),
  ('Coochbehar', 'COB', 'West Bengal', 50),
  ('Kalimpong', 'KAL', 'West Bengal', 60),
  ('Uttar Dinajpur', 'UTD', 'West Bengal', 70),
  ('Dakshin Dinajpur', 'DKD', 'West Bengal', 80),
  ('Malda', 'MAL', 'West Bengal', 90),
  ('Kishanganj', 'KIS', 'Bihar', 100);

create table public.holding_types (
  key         text primary key check (key ~ '^[a-z_]+$'),
  label       text not null unique,
  is_pooled   boolean not null default false,  -- sold in units (poles/kiosks) rather than whole faces
  active      boolean not null default true,
  sort_order  int not null default 100
);

insert into public.holding_types (key, label, is_pooled, sort_order) values
  ('hoarding', 'Hoarding', false, 10), ('unipole', 'Unipole', false, 20),
  ('billboard', 'Billboard', false, 30), ('gantry', 'Gantry', false, 40),
  ('wall_wrap', 'Wall-wrap', false, 50), ('electric_pole', 'Electric-pole', true, 60),
  ('booth', 'Booth', false, 70), ('kiosk', 'Kiosk', true, 80),
  ('kiosk_high_mast', 'Kiosk + High Mast', true, 85), ('gsb', 'GSB', false, 90),
  ('landmark', 'Landmark', false, 100), ('dropdown_facade', 'Dropdown Façade', false, 110),
  ('traffic_signal', 'Traffic Signal', false, 120), ('trivision', 'Trivision', false, 130),
  ('other', 'Other', false, 999);

create table public.client_segments (
  id          smallint generated always as identity primary key,
  name        text not null unique,
  active      boolean not null default true,
  sort_order  int not null default 100
);

insert into public.client_segments (name, sort_order) values
  ('Steel', 10), ('Healthcare', 20), ('Real Estate', 30), ('FMCG', 40), ('Retail', 50),
  ('Automotive', 60), ('Hospitality', 70), ('Education', 80), ('Jewellery', 90),
  ('Cement', 100), ('Pipes & Building Materials', 110), ('Furniture', 120),
  ('Financial Services', 130), ('Other', 999);

-- ---------------------------------------------------------------------------------------------
-- Activity log. Append-only: no policy and a trigger stop UPDATE/DELETE for everyone,
-- including the owner. Money values go to activity_log_money (admin-only).
-- ---------------------------------------------------------------------------------------------
create table public.activity_log (
  id            bigint generated always as identity primary key,
  occurred_at   timestamptz not null default now(),
  actor_id      uuid,                     -- null for system jobs and imports run by service role
  actor_name    text,
  actor_role    text,
  action        text not null,            -- e.g. property.change_submitted, booking.created
  entity_type   text not null,            -- property | booking | client | landlord | dispute | change_request | user | import
  entity_id     uuid,
  entity_label  text,                     -- human code at the time (SIL-0123, client name)
  property_id   uuid,                     -- denormalised so property history is one index scan
  summary       text,
  before        jsonb,
  after         jsonb,
  outcome       text                      -- approved | rejected | returned | blocked | ...
);
create index activity_log_occurred_idx on public.activity_log (occurred_at desc);
create index activity_log_property_idx on public.activity_log (property_id, occurred_at desc) where property_id is not null;
create index activity_log_entity_idx on public.activity_log (entity_type, entity_id);
create index activity_log_actor_idx on public.activity_log (actor_id, occurred_at desc);

create table public.activity_log_money (
  log_id  bigint primary key references public.activity_log(id),
  before  jsonb,
  after   jsonb
);

create function app.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;

create trigger activity_log_append_only before update or delete on public.activity_log
  for each row execute function app.forbid_mutation();
create trigger activity_log_money_append_only before update or delete on public.activity_log_money
  for each row execute function app.forbid_mutation();

create function app.log(
  p_action text, p_entity_type text, p_entity_id uuid, p_entity_label text,
  p_property_id uuid default null, p_summary text default null,
  p_before jsonb default null, p_after jsonb default null, p_outcome text default null,
  p_money_before jsonb default null, p_money_after jsonb default null
) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
  v_name text;
  v_role text;
begin
  select full_name, role_key into v_name, v_role from public.profiles where user_id = auth.uid();
  insert into public.activity_log (actor_id, actor_name, actor_role, action, entity_type, entity_id,
                                   entity_label, property_id, summary, before, after, outcome)
  values (auth.uid(), coalesce(v_name, 'System'), v_role, p_action, p_entity_type, p_entity_id,
          p_entity_label, p_property_id, p_summary, p_before, p_after, p_outcome)
  returning id into v_id;
  if p_money_before is not null or p_money_after is not null then
    insert into public.activity_log_money (log_id, before, after) values (v_id, p_money_before, p_money_after);
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Landlords (site owners). Bank details in a separate admin-only table.
-- ---------------------------------------------------------------------------------------------
create table public.landlords (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,              -- LL-0001
  name           text not null,
  phone          text,
  landlord_type  text not null default 'private' check (landlord_type in ('private','government')),
  address        text,
  tax_name       text,                              -- e.g. municipal tax / GST on government land
  tax_rate       numeric(5,2) check (tax_rate is null or (tax_rate >= 0 and tax_rate <= 100)),
  notes          text,
  source         jsonb,
  created_at     timestamptz not null default now(),
  created_by     uuid,
  updated_at     timestamptz not null default now()
);
create trigger landlords_touch before update on public.landlords for each row execute function app.touch_updated_at();

create table public.landlord_bank_accounts (
  landlord_id     uuid primary key references public.landlords(id) on delete cascade,
  account_name    text,
  account_number  text,
  ifsc            text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  upi             text,
  updated_at      timestamptz not null default now(),
  updated_by      uuid
);

-- ---------------------------------------------------------------------------------------------
-- Properties
-- ---------------------------------------------------------------------------------------------
create sequence public.property_code_seq;  -- the numeric part of DISTRICT-NNNN, estate-wide
create sequence public.client_code_seq;
create sequence public.landlord_code_seq;
create sequence public.dispute_code_seq;

create table public.properties (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique check (code ~ '^[A-Z]{3}-[0-9]{4,}$'),
  district_id       smallint not null references public.districts(id),
  city              text,
  place             text not null,                -- locality / location as written in the source
  location_desc     text,                         -- exact description ("facing Siliguri")
  landmark          text,
  latitude          numeric(9,6) check (latitude between -90 and 90),
  longitude         numeric(9,6) check (longitude between -180 and 180),
  holding_type      text not null references public.holding_types(key),
  width_ft          numeric(8,2) check (width_ft > 0),
  height_ft         numeric(8,2) check (height_ft > 0),
  area_sqft         numeric(12,2) generated always as (width_ft * height_ft) stored,
  size_note         text,                         -- composite sizes like 11x5+6x5 kept verbatim
  side_type         text not null check (side_type in ('one','both')),
  faces_count       smallint not null default 1 check (faces_count between 1 and 8),
  quantity          int not null default 1 check (quantity >= 1),   -- physical units (poles/kiosks)
  lighting          text not null default 'nonlit' check (lighting in ('nonlit','frontlit','backlit','led')),
  op_status         text not null default 'normal' check (op_status in ('normal','maintenance','construction')),
  landlord_id       uuid references public.landlords(id),
  lease_start       date,
  lease_end         date,
  remarks           text,
  needs_reconciliation boolean not null default false,
  source            jsonb,                        -- original spreadsheet values, kept for audit
  created_at        timestamptz not null default now(),
  created_by        uuid,
  approved_at       timestamptz,
  approved_by       uuid,
  updated_at        timestamptz not null default now(),
  constraint lease_order check (lease_start is null or lease_end is null or lease_start <= lease_end),
  constraint gps_pair check ((latitude is null) = (longitude is null))
);
create index properties_district_idx on public.properties (district_id);
create index properties_type_idx on public.properties (holding_type);
create index properties_landlord_idx on public.properties (landlord_id);
create index properties_place_idx on public.properties (lower(place));
create trigger properties_touch before update on public.properties for each row execute function app.touch_updated_at();

-- Base rate is office-visible but not view-only, so it lives beside the property.
create table public.property_rates (
  property_id  uuid primary key references public.properties(id) on delete cascade,
  base_rate    numeric(12,2) check (base_rate >= 0),
  rate_unit    text not null default 'month' check (rate_unit in ('month','campaign','year')),
  updated_at   timestamptz not null default now()
);

-- Admin-only commercial facts about the property (rent paid out to the landlord).
create table public.property_financials (
  property_id    uuid primary key references public.properties(id) on delete cascade,
  rent_paid_out  numeric(12,2) check (rent_paid_out >= 0),
  rent_cycle     text check (rent_cycle in ('monthly','quarterly','half_yearly','yearly')),
  updated_at     timestamptz not null default now()
);

-- A face is the thing that gets booked. Single faces have capacity 1 and are exclusive.
-- Pooled inventory (kiosks, poles) is one face with capacity = number of units; bookings take units.
create table public.property_faces (
  id              uuid primary key default gen_random_uuid(),
  property_id     uuid not null references public.properties(id) on delete cascade,
  label           text not null,                 -- A, B, C, D or POOL
  capacity_units  int not null default 1 check (capacity_units >= 1),
  active          boolean not null default true,
  needs_reconciliation boolean not null default false,
  reconciliation_note  text,
  unique (property_id, label)
);
create index property_faces_property_idx on public.property_faces (property_id);

create table public.property_photos (
  id            uuid primary key default gen_random_uuid(),
  property_id   uuid not null references public.properties(id) on delete cascade,
  storage_path  text not null unique,
  caption       text,
  taken_on      date,
  is_field      boolean not null default true,
  uploaded_by   uuid,
  uploaded_at   timestamptz not null default now()
);
create index property_photos_property_idx on public.property_photos (property_id, uploaded_at desc);

-- ---------------------------------------------------------------------------------------------
-- Clients
-- ---------------------------------------------------------------------------------------------
create table public.clients (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,          -- CL-0001
  name             text not null,
  segment_id       smallint references public.client_segments(id),
  is_agency        boolean not null default false,
  contact_person   text,
  phone            text,
  email            text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  billing_address  text,
  gstin            text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]Z[0-9A-Z]$'),
  pan              text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  remarks          text,
  active           boolean not null default true,
  source           jsonb,
  created_at       timestamptz not null default now(),
  created_by       uuid,
  updated_at       timestamptz not null default now()
);
create unique index clients_name_ci_idx on public.clients (lower(name));
create trigger clients_touch before update on public.clients for each row execute function app.touch_updated_at();

-- Spelling variants seen in source sheets ("SHYAM STEEL", "Siliguri nursing home").
-- Only explicit, reviewed aliases live here; the importer never merges on similarity alone.
create table public.client_aliases (
  alias      text primary key,                   -- stored lower-cased and trimmed
  client_id  uuid not null references public.clients(id) on delete cascade,
  created_by uuid,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------
-- Disputes
-- ---------------------------------------------------------------------------------------------
create table public.disputes (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,             -- DSP-0001
  property_id   uuid not null references public.properties(id),
  reason_code   text not null check (reason_code in
                  ('ownership_contested','municipal_notice','rent_arrears','permission_issue','other')),
  reason_text   text,
  reported_on   date not null default current_date,
  reported_by   uuid,
  status        text not null default 'open' check (status in ('open','resolved')),
  remarks       text,
  resolution    text,
  resolved_on   date,
  resolved_by   uuid,
  source        jsonb,
  created_at    timestamptz not null default now(),
  constraint resolution_complete check (status = 'open' or (resolution is not null and resolved_on is not null))
);
create unique index disputes_one_open_per_property on public.disputes (property_id) where status = 'open';

-- ---------------------------------------------------------------------------------------------
-- Owner approval: proposed property additions and core edits. The live row is untouched until
-- a Super Admin approves.
-- ---------------------------------------------------------------------------------------------
create table public.property_change_requests (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('create','update')),
  property_id    uuid references public.properties(id),
  proposed       jsonb not null,                  -- only the fields being changed
  base_snapshot  jsonb,                           -- live values of those fields at submission
  note           text,
  status         text not null default 'pending' check (status in ('pending','approved','rejected','returned','withdrawn')),
  submitted_by   uuid not null,
  submitted_at   timestamptz not null default now(),
  decided_by     uuid,
  decided_at     timestamptz,
  decision_note  text,
  constraint update_has_property check (kind = 'create' or property_id is not null)
);
create index pcr_status_idx on public.property_change_requests (status, submitted_at);
create index pcr_property_idx on public.property_change_requests (property_id);

-- ---------------------------------------------------------------------------------------------
-- Data import staging and history
-- ---------------------------------------------------------------------------------------------
create table public.import_jobs (
  id            uuid primary key default gen_random_uuid(),
  source_file   text not null,
  file_sha256   text not null,
  kind          text not null,                    -- master_template | site_list | empty_list
  status        text not null default 'previewed' check (status in ('previewed','committed','failed','discarded')),
  stats         jsonb not null default '{}',
  created_by    uuid,
  created_at    timestamptz not null default now(),
  committed_at  timestamptz
);

create table public.import_issues (
  id           bigint generated always as identity primary key,
  job_id       uuid not null references public.import_jobs(id) on delete cascade,
  severity     text not null check (severity in ('error','warning','info')),
  entity       text not null,                     -- property | booking | client | landlord
  source_ref   text,                              -- sheet!row or property code
  issue_code   text not null,                     -- e.g. face_overflow, pool_total_mismatch
  message      text not null,
  raw          jsonb,
  resolution   text not null default 'open' check (resolution in ('open','resolved','accepted')),
  resolved_by  uuid,
  resolved_at  timestamptz,
  resolution_note text
);
create index import_issues_job_idx on public.import_issues (job_id, severity);
