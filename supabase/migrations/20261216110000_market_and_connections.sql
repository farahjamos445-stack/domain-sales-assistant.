-- All operations go through the Edge Function. Only accounts with a current
-- entitlement, successful DNS verification and explicit publication appear.
create table brainixy_private.catalog (
  domain_id uuid primary key references public.domains(id) on delete cascade,
  proof uuid not null default gen_random_uuid(),
  published_at timestamptz, destination text
);
create table brainixy_private.mailboxes (
  owner_id uuid primary key references auth.users on delete cascade,
  email text not null unique, sealed text not null
);
create table brainixy_private.gmail_log (
  offer_id uuid primary key references public.offers on delete cascade,
  recipient text not null, sender text not null,
  started_at timestamptz not null default clock_timestamp(),
  gmail_id text, thread_id text, checked_at timestamptz,
  verdict text check(verdict in ('interested','declined','stop','other','automatic')),
  reply_at timestamptz
);
create table brainixy_private.paypal_sub (
  sub_id text primary key, owner_id uuid not null references auth.users on delete cascade,
  plan text not null check(plan in ('monthly','quarterly')),
  phase text not null default 'pending', started_at timestamptz default now(),
  approval_url text
);
create unique index single_checkout on brainixy_private.paypal_sub(owner_id)
  where phase in ('pending','active','suspended');
create table brainixy_private.reversed_sales (sale text primary key);
alter table brainixy_private.catalog enable row level security;
alter table brainixy_private.mailboxes enable row level security;
alter table brainixy_private.gmail_log enable row level security;
alter table brainixy_private.paypal_sub enable row level security;
alter table brainixy_private.reversed_sales enable row level security;
revoke all on brainixy_private.catalog,brainixy_private.mailboxes,brainixy_private.gmail_log,
 brainixy_private.paypal_sub,brainixy_private.reversed_sales from public,anon,authenticated,service_role;

-- An edit withdraws the listing. A later edit cannot republish it silently.
create function brainixy_private.hide_listing() returns trigger language plpgsql
security definer set search_path='' as $$
begin
  delete from brainixy_private.catalog where domain_id=old.id;
  return new;
end $$;
revoke all on function brainixy_private.hide_listing() from public,anon,authenticated;
create trigger withdraw_listing before update of status,purchase_url on public.domains
for each row when (old.status is distinct from new.status or old.purchase_url is distinct from new.purchase_url)
execute function brainixy_private.hide_listing();

create function brainixy_private.integration(op text, account uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare d record; x record; val jsonb; st timestamptz; payment text; addr text;
begin
  if op='catalog' then
    select coalesce(jsonb_agg(t),'[]') into val from (
      select dom.name, c.destination as url from brainixy_private.catalog c
      join public.domains dom on dom.id=c.domain_id
      where dom.status='available' and dom.purchase_url=c.destination
      and c.published_at>now()-interval '30 days'
      and brainixy_private.can_market(dom.user_id,dom.name)
      and (nullif(payload->>'name','') is null or dom.name=payload->>'name')
      and (nullif(payload->>'after','') is null or dom.name>payload->>'after')
      order by dom.name limit 40
    ) t;
    return val;
  end if;
  if op='reverse' then
    payment:='paypal:'||(payload->>'sale');
    insert into brainixy_private.reversed_sales values(payment) on conflict do nothing;
    update brainixy_private.marketing_periods set revoked_at=now() where payment_ref=payment;
    return 'true';
  end if;
  if op in ('settle','phase') then
    select * into x from brainixy_private.paypal_sub where sub_id=payload->>'id' for update;
    if not found or x.owner_id::text is distinct from payload->>'owner' or x.plan is distinct from payload->>'plan' then raise exception 'subscription mismatch'; end if;
    if op='phase' then
      update brainixy_private.paypal_sub set phase=payload->>'phase' where sub_id=x.sub_id;
    else
      payment:='paypal:'||(payload->>'sale');
      st:=(payload->>'time')::timestamptz;
      if st>now()+interval '5 minutes' or st<x.started_at-interval '5 minutes' then raise exception 'payment time'; end if;
      insert into brainixy_private.marketing_periods(payment_ref,owner_id,plan,usd_cents,starts_at,ends_at)
        values(payment,x.owner_id,x.plan,(payload->>'cents')::int,st,
          ((st at time zone 'UTC') + case when x.plan='monthly' then interval '1 month' else interval '3 months' end) at time zone 'UTC')
        on conflict(payment_ref) do nothing;
      if exists(select from brainixy_private.reversed_sales where sale=payment) then
        update brainixy_private.marketing_periods set revoked_at=now() where payment_ref=payment;
      end if;
    end if;
    return 'true';
  end if;
  if account is null then raise exception 'auth'; end if;
  if op='state' then
    return jsonb_build_object(
      'published',coalesce((select jsonb_object_agg(dom.id,c.published_at) from brainixy_private.catalog c
        join public.domains dom on dom.id=c.domain_id where dom.user_id=account and c.published_at>now()-interval '30 days'
        and brainixy_private.can_market(account,dom.name)),'{}'::jsonb),
      'mail',(select email from brainixy_private.mailboxes where owner_id=account),
      'billing',(select jsonb_build_object('phase',phase,'plan',plan,'url',case when phase='pending' then approval_url end)
        from brainixy_private.paypal_sub where owner_id=account and phase in ('active','pending','suspended')),
      'messages',coalesce((select jsonb_object_agg(o.id,jsonb_build_object('sent',g.gmail_id is not null,
        'verdict',g.verdict,'reply_at',g.reply_at)) from brainixy_private.gmail_log g
        join public.offers o on g.offer_id=o.id where o.user_id=account),'{}'::jsonb));
  elsif op='checkout' then
    insert into brainixy_private.paypal_sub(sub_id,owner_id,plan,approval_url)
      values(payload->>'id',account,payload->>'plan',payload->>'url');
  elsif op in ('challenge','publish','unpublish') then
    select * into d from public.domains where user_id=account and id=(payload->>'id')::uuid for update;
    if not found then raise exception 'unknown domain'; end if;
    if op='unpublish' then
      delete from brainixy_private.catalog where domain_id=d.id;
      return 'true';
    end if;
    if d.status<>'available' or not brainixy_private.can_market(account,d.name)
      or d.purchase_url is null or d.purchase_url !~ '^https://' then raise exception 'listing not eligible'; end if;
    perform pg_advisory_xact_lock(hashtext(d.name));
    if op='challenge' then
      insert into brainixy_private.catalog(domain_id) values(d.id) on conflict do nothing;
      return (select jsonb_build_object('proof',c.proof,'name',d.name,'url',d.purchase_url) from brainixy_private.catalog c where domain_id=d.id);
    end if;
    update brainixy_private.catalog set destination=d.purchase_url,published_at=now()
      where domain_id=d.id and proof=(payload->>'proof')::uuid and d.purchase_url=payload->>'url';
    if not found then raise exception 'listing changed'; end if;
    delete from brainixy_private.catalog c using public.domains dom where c.domain_id=dom.id and dom.name=d.name and dom.id<>d.id and c.published_at is not null;
  elsif op='connect' then
    insert into brainixy_private.mailboxes(owner_id,email,sealed) values(account,payload->>'email',payload->>'sealed')
      on conflict(owner_id) do update set email=excluded.email,sealed=excluded.sealed;
  elsif op='secret' then
    return (select jsonb_build_object('sealed',sealed,'email',email) from brainixy_private.mailboxes where owner_id=account);
  elsif op='disconnect' then
    delete from brainixy_private.mailboxes where owner_id=account;
  elsif op='reserve' then
    -- Never bypass the owner's separate Gmail automation.
    if exists(select from brainixy_private.outreach_sender where owner_id=account) then raise exception 'owner automation'; end if;
    select email into addr from brainixy_private.mailboxes where owner_id=account for update;
    select o.*,l.contact_email into x from public.offers o join public.leads l on o.lead_id=l.id
      join public.domains dom on o.user_id=dom.user_id and o.domain_name=dom.name
      where o.id=(payload->>'id')::uuid and o.user_id=account and o.status='draft'
      and dom.status in ('available','reserved') and brainixy_private.can_market(account,o.domain_name)
      and ((o.kind='initial' and l.status='new') or (o.kind='follow' and l.status='contacted'))
      and o.domain_name=payload->>'domain' and o.draft=payload->>'draft' and l.contact_email=payload->>'address'
      for update of o,l,dom;
    if not found or addr is null or addr is distinct from payload->>'sender' or lower(addr)=lower(x.contact_email)
      or exists(select from brainixy_private.gmail_log g join public.offers o on g.offer_id=o.id
        where o.user_id=account and (o.lead_id=x.lead_id or lower(g.recipient)=lower(x.contact_email))
        and (g.gmail_id is null or g.verdict is not null or o.kind=x.kind or o.lead_id<>x.lead_id))
      then raise exception 'delivery unavailable'; end if;
    if (select count(*) from brainixy_private.gmail_log where sender=addr and started_at>now()-interval '1 hour')>=10
      then raise exception 'hourly limit'; end if;
    insert into brainixy_private.gmail_log(offer_id,recipient,sender) values(x.id,x.contact_email,addr);
  elsif op='receipt' then
    update brainixy_private.gmail_log g set gmail_id=payload->>'message',thread_id=payload->>'thread'
      from public.offers o where o.user_id=account and o.id=g.offer_id and g.gmail_id is null
      and o.id=(payload->>'id')::uuid and o.draft=payload->>'draft' and o.status='draft';
    if not found then raise exception 'review'; end if;
    update public.offers set status='recorded' where id=(payload->>'id')::uuid and user_id=account;
  elsif op='threads' then
    -- Include messages sent by the existing owner automation for read-only monitoring.
    insert into brainixy_private.gmail_log(offer_id,recipient,sender,gmail_id,started_at)
      select o.id,q.recipient,s.email,q.message_id,q.attempted_at from public.offers o
      join brainixy_private.outbox q on o.id=q.offer_id
      join brainixy_private.outreach_sender s on s.owner_id=o.user_id
      where o.user_id=account and q.state='sent' and q.message_id is not null on conflict do nothing;
    with batch as (
      select g.offer_id from brainixy_private.gmail_log g join public.offers o on g.offer_id=o.id
      join brainixy_private.mailboxes m on m.owner_id=o.user_id and m.email=g.sender
      where o.user_id=account and g.gmail_id is not null and g.verdict is distinct from 'stop'
        and (g.checked_at is null or g.checked_at<now()-interval '3 minutes')
      order by g.checked_at nulls first, g.started_at desc limit 12 for update of g skip locked
    ), touched as (
      update brainixy_private.gmail_log g set checked_at=now() from batch b where g.offer_id=b.offer_id
      returning g.offer_id,g.gmail_id,g.thread_id,g.recipient,g.started_at,g.reply_at
    ) select coalesce(jsonb_agg(t),'[]') into val from touched t;
    return val;
  elsif op='reply' then
    update brainixy_private.gmail_log g set verdict=payload->>'verdict',reply_at=(payload->>'time')::timestamptz,
      thread_id=payload->>'thread' from public.offers o where o.user_id=account and o.id=g.offer_id and g.gmail_id is not null
      and o.id=(payload->>'id')::uuid and (g.reply_at is null or g.reply_at<(payload->>'time')::timestamptz)
      and g.verdict is distinct from 'stop' returning o.lead_id,g.recipient into x;
    if found then
      delete from brainixy_private.outbox q using public.offers o where q.offer_id=o.id and o.lead_id=x.lead_id and q.state='queued';
      update public.leads set follow_up=null,status=case when payload->>'verdict'='stop' and status not in ('won','lost')
        then 'blocked' else status end where user_id=account and id=x.lead_id and contact_email=x.recipient;
    end if;
  else raise exception 'unsupported';
  end if;
  return 'true';
end $$;
create function public.bx_integration(op text, account uuid, payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select brainixy_private.integration(op,account,payload)
$$;
revoke all on function public.bx_integration(text,uuid,jsonb),brainixy_private.integration(text,uuid,jsonb)
  from public, anon, authenticated;
grant usage on schema brainixy_private to service_role;
grant execute on function public.bx_integration(text,uuid,jsonb),brainixy_private.integration(text,uuid,jsonb) to service_role;

-- Keep the original owner queue independent. A detected reply blocks
-- any newly queued follow-up even when the old review dialog is still open.
create function brainixy_private.guard_replied() returns trigger language plpgsql
security definer set search_path='' as $$
begin
 if exists(select from public.offers requested join public.offers earlier on earlier.lead_id=requested.lead_id
   join brainixy_private.gmail_log g on g.offer_id=earlier.id
   where requested.id=new.offer_id and g.verdict is not null)
   then raise exception 'reply present' using errcode='BX001'; end if;
 return new;
end $$;
revoke all on function brainixy_private.guard_replied() from public,anon,authenticated;
create trigger block_replied before insert on brainixy_private.outbox
  for each row execute function brainixy_private.guard_replied();
