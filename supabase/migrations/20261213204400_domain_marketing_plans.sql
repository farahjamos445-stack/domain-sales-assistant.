-- The first portfolio entry keeps its free slot through archival and paid periods.
create table brainixy_private.first_domain (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  domain_name text not null
);
-- Only a trusted backend may record a settled USD payment. No card details.
create table brainixy_private.marketing_periods (
  payment_ref text primary key check (length(trim(payment_ref)) between 1 and 240),
  owner_id uuid not null references auth.users(id) on delete cascade,
  plan text not null,
  usd_cents integer not null,
  starts_at timestamptz not null check (isfinite(starts_at)),
  ends_at timestamptz not null,
  revoked_at timestamptz,
  check ((plan='monthly' and usd_cents=4500) or (plan='quarterly' and usd_cents=10000)),
  check (ends_at at time zone 'UTC' = (starts_at at time zone 'UTC') +
    case when plan='monthly' then interval '1 month' else interval '3 months' end)
);
create index marketing_period_owner on brainixy_private.marketing_periods(owner_id,ends_at desc);
alter table brainixy_private.first_domain enable row level security;
alter table brainixy_private.marketing_periods enable row level security;
revoke all on brainixy_private.first_domain,brainixy_private.marketing_periods from public,anon,authenticated,service_role;

create function brainixy_private.assign_first_domain() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into brainixy_private.first_domain(owner_id,domain_name)
    values (new.user_id,new.name) on conflict(owner_id) do nothing;
  return new;
end $$;
revoke all on function brainixy_private.assign_first_domain() from public,anon,authenticated;
create trigger assign_first_domain after insert on public.domains
  for each row execute function brainixy_private.assign_first_domain();
insert into brainixy_private.first_domain(owner_id,domain_name)
  select distinct on (user_id) user_id,name from public.domains
  order by user_id,created_at,id on conflict(owner_id) do nothing;

create function brainixy_private.can_market(account uuid, domain_name_arg text)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select from brainixy_private.first_domain f
    where f.owner_id=account and f.domain_name=domain_name_arg)
  or exists(select from brainixy_private.marketing_periods p
    where p.owner_id=account and p.revoked_at is null and p.starts_at<=now() and p.ends_at>now())
$$;
revoke all on function brainixy_private.can_market(uuid,text) from public,anon,authenticated;

create function brainixy_private.marketing_access() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('free_domain', f.domain_name,
    'plan',coalesce(p.plan,'free'),'ends_at',p.ends_at)
  from (select auth.uid() as uid) me
  left join brainixy_private.first_domain f on f.owner_id=me.uid
  left join lateral (
    select plan,ends_at from brainixy_private.marketing_periods
    where owner_id=me.uid and revoked_at is null and starts_at<=now() and ends_at>now()
    order by ends_at desc limit 1
  ) p on true
$$;
create function public.marketing_access() returns jsonb
language sql stable security invoker set search_path='' as $$
  select brainixy_private.marketing_access()
$$;

create function brainixy_private.reserve_domain_research(target uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare account uuid := auth.uid();
begin
  if not exists(select from public.domains d where d.id=target and d.user_id=account
      and d.status in ('available','reserved') and brainixy_private.can_market(account,d.name))
    then raise exception 'Marketing plan required' using errcode='BX403'; end if;
  return brainixy_private.reserve_research();
end $$;
create function public.reserve_domain_research(target uuid) returns boolean
language sql security invoker set search_path='' as $$
  select brainixy_private.reserve_domain_research(target)
$$;
revoke all on function public.marketing_access(),brainixy_private.marketing_access(),
  public.reserve_domain_research(uuid),brainixy_private.reserve_domain_research(uuid) from public,anon;
grant execute on function public.marketing_access(),brainixy_private.marketing_access(),
  public.reserve_domain_research(uuid),brainixy_private.reserve_domain_research(uuid) to authenticated;

-- Keep existing records readable. Historical contacts, cancellations and final
-- delivery receipts can still be recorded after a subscription expires.
create function brainixy_private.require_marketing() returns trigger
language plpgsql security definer set search_path='' as $$
declare account uuid; target_name text;
begin
  if tg_table_name='outbox' then
    select user_id,domain_name into account,target_name from public.offers where id=new.offer_id;
  else
    account:=new.user_id;
    target_name:=new.domain_name;
  end if;
  if not brainixy_private.can_market(account,target_name) then
    raise exception 'Marketing plan required' using errcode='BX403';
  end if;
  return new;
end $$;
revoke all on function brainixy_private.require_marketing() from public,anon,authenticated;
create trigger plan_leads before insert on public.leads
  for each row execute function brainixy_private.require_marketing();
create trigger plan_offers before insert or update of draft on public.offers
  for each row execute function brainixy_private.require_marketing();
create trigger plan_approvals before insert on brainixy_private.outbox
  for each row execute function brainixy_private.require_marketing();

-- Recheck entitlement when the hourly worker claims an approval.
create or replace function brainixy_private.claim_outreach(mailbox text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r record;
begin
  select q.approval,q.recipient,q.draft,o.domain_name,o.kind into r
    from brainixy_private.outbox q join public.offers o on o.id=q.offer_id
    join brainixy_private.verified_sender s on s.enabled and s.email=mailbox and o.user_id=s.owner_id
    join public.leads l on l.id=o.lead_id and l.user_id=o.user_id
    join public.domains d on d.name=o.domain_name and d.user_id=o.user_id
    where q.state='queued' and q.approved_at>=now()-interval '48 hours'
      and brainixy_private.can_market(o.user_id,o.domain_name)
      and o.status='draft' and o.draft=q.draft and l.contact_email=q.recipient
      and d.status in ('available','reserved')
      and ((o.kind='initial' and l.status='new') or (o.kind='follow' and l.status in ('contacted','negotiating')))
    order by q.approved_at limit 1 for update of q,o,l,d skip locked;
  if not found then return null; end if;
  update brainixy_private.outbox set state='sending',attempted_at=clock_timestamp() where approval=r.approval;
  return jsonb_build_object('approval',r.approval,'recipient',r.recipient,'domain',r.domain_name,
    'kind',r.kind,'subject',substr(split_part(r.draft,E'\n',1),strpos(r.draft,': ')+2),
    'body',substr(r.draft,strpos(r.draft,E'\n')+2));
end $$;
