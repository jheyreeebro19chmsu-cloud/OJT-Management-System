begin;
create schema if not exists private;
create table if not exists private.dtr_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  profile_id uuid not null unique,
  access_type text not null
);
alter table private.dtr_accounts enable row level security;
revoke all on private.dtr_accounts from public, anon, authenticated;
-- Freeze verified existing staff grants and legacy profile links. Provision future staff explicitly.
insert into private.dtr_accounts
select u.id, e.id, e.position
from public.employees e join auth.users u on u.id = e.id
where e.active and e.position in ('OJT Instructor','HTE Representative','OJT Trainee')
on conflict do nothing;
insert into private.dtr_accounts
select u.id, e.id, e.position
from public.employees e join auth.users u on lower(u.email) = lower(e.email)
where e.active and e.position = 'OJT Trainee' and u.email_confirmed_at is not null
and not exists (select 1 from public.employees p where p.id = u.id)
on conflict do nothing;

create or replace function public.dtr_scope()
returns table(profile_id uuid, staff_code text, writable boolean)
language sql stable security definer set search_path = '' as $$
  with caller as (
    select e.id, coalesce(a.access_type,'OJT Trainee') as kind
    from public.employees e
    left join private.dtr_accounts a on a.user_id = auth.uid()
    where e.id = coalesce(a.profile_id,auth.uid()) and e.active
  )
  select t.id,t.employee_id::text,c.kind = 'OJT Trainee' and t.id = c.id
  from caller c cross join public.employees t
  where (c.kind = 'OJT Trainee' and t.id = c.id)
     or (t.position = 'OJT Trainee' and
        (c.kind = 'OJT Instructor' or (c.kind = 'HTE Representative' and t.hte_id = c.id)));
$$;
revoke all on function public.dtr_scope() from public, anon;
grant execute on function public.dtr_scope() to authenticated;
alter table public.time_records enable row level security;
revoke all on public.time_records from public, anon, authenticated;
grant select, insert, update on public.time_records to authenticated;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='time_records' loop
    execute format('drop policy %I on public.time_records',p.policyname);
  end loop;
end $$;
create policy dtr_read on public.time_records for select to authenticated
using (employee_id in (select profile_id from public.dtr_scope()));
create policy dtr_insert on public.time_records for insert to authenticated
with check (employee_id in (select profile_id from public.dtr_scope() where writable));
create policy dtr_update on public.time_records for update to authenticated
using (employee_id in (select profile_id from public.dtr_scope() where writable))
with check (employee_id in (select profile_id from public.dtr_scope() where writable));

drop policy if exists guard_dtr_storage on storage.objects;
create policy guard_dtr_storage on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'dtr-private' and not (bucket_id='face-photos' and name='settings/dttr_store.json'))
with check (bucket_id <> 'dtr-private' and not (bucket_id='face-photos' and name='settings/dttr_store.json'));
commit;
select access_type,count(*) from private.dtr_accounts group by access_type;
