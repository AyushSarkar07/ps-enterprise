-- PS Drishti · 0800 · Dashboard "free to sell" counts match the Availability screen.
-- Properties flagged needs_reconciliation cannot be booked (check_booking refuses them), so they
-- are not saleable and are left out of free_now / free_30 / free_60, as Availability already does.

create or replace function public.estate_summary(p_as_of date default current_date) returns jsonb
language sql stable set search_path = '' as $$
  with s as (select * from public.property_state(p_as_of)),
  p as (select * from public.properties)
  select jsonb_build_object(
    'total', (select count(*) from s),
    'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from s group by status) x),
    'flex_pending', (select count(*) from s where flex_pending),
    'dates_pending_properties', (select count(*) from s where dates_pending),
    'needs_reconciliation', (select count(*) from s where needs_reconciliation),
    'free_now', (select count(*) from s where status in ('available','partly_booked') and not needs_reconciliation),
    'free_30', (select count(*) from s where status not in ('disputed','construction') and not needs_reconciliation and free_from <= p_as_of + 30),
    'free_60', (select count(*) from s where status not in ('disputed','construction') and not needs_reconciliation and free_from <= p_as_of + 60),
    'ending_30', (select count(*) from public.bookings b where b.status = 'confirmed' and b.end_date between p_as_of and p_as_of + 30),
    'no_gps', (select count(*) from p where latitude is null),
    'no_lease', (select count(*) from p where lease_start is null or lease_end is null),
    'no_landlord', (select count(*) from p where landlord_id is null),
    'no_base_rate', (select count(*) from p where not exists (select 1 from public.property_rates r where r.property_id = p.id and r.base_rate is not null)),
    'no_photo', (select count(*) from p where not exists (select 1 from public.property_photos ph where ph.property_id = p.id)),
    'pending_approvals', (select count(*) from public.property_change_requests where status = 'pending'),
    'open_disputes', (select count(*) from public.disputes where status = 'open'),
    'long_disputes', (select count(*) from public.disputes where status = 'open' and reported_on < p_as_of - 30),
    'by_district', (
      select coalesce(jsonb_agg(jsonb_build_object('district', d.name, 'total', x.total, 'booked', x.booked, 'free', x.free, 'disputed', x.disputed) order by d.sort_order), '[]'::jsonb)
      from public.districts d
      join (
        select p.district_id, count(*) total,
               count(*) filter (where s.status in ('booked','partly_booked')) booked,
               count(*) filter (where s.status in ('available','partly_booked')) free,
               count(*) filter (where s.status = 'disputed') disputed
        from p join s on s.property_id = p.id group by p.district_id
      ) x on x.district_id = d.id
    )
  )
$$;
