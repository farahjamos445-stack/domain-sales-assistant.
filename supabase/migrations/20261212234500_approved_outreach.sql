-- The operator binds one verified account to the connected mailbox outside source control.
create table brainixy_private.outreach_sender (
  singleton boolean primary key default true check(singleton),
  owner_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  enabled boolean not null default false
);
create table brainixy_private.outbox (
  offer_id uuid primary key references public.offers(id) on delete cascade,
  approval uuid not null unique default gen_random_uuid(),
  recipient text not null,
  draft text not null,
  state text not null default 'queued' check (state in ('queued','sending','review','sent')),
  approved_at timestamptz not null default now(),
  attempted_at timestamptz,
  message_id text unique
);
alter table brainixy_private.outreach_sender enable row level security;
alter table brainixy_private.outbox enable row level security;
revoke all on brainixy_private.outreach_sender, brainixy_private.outbox from public,anon,authenticated,service_role;
create unique index one_active_recipient on brainixy_private.outbox(lower(recipient)) where state <> 'sent';

create view brainixy_private.verified_sender with (security_invoker=true) as
select s.owner_id,s.email,s.enabled from brainixy_private.outreach_sender s
join auth.users u on u.id=s.owner_id and lower(u.email)=lower(s.email)
where u.email_confirmed_at is not null and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<now());
revoke all on brainixy_private.verified_sender from public,anon,authenticated,service_role;

-- JSON returned only to the signed-in mailbox owner. No caller-supplied sender or user ID.
create function brainixy_private.outreach(op text, target uuid, address text, content text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); sender text; active boolean; r record;
begin
  select email,enabled into sender,active from brainixy_private.verified_sender where owner_id=uid;
  if not found then
    if op='list' then return '{}'::jsonb; end if;
    raise exception 'owner only' using errcode='42501';
  end if;
  if op='list' then
    return jsonb_build_object('sender',sender,'enabled',active,'items',coalesce((
      select jsonb_object_agg(q.offer_id,jsonb_build_object(
        'state',case when q.state='sending' and q.attempted_at < now()-interval '20 minutes' then 'review'
          when q.state='queued' and q.approved_at < now()-interval '48 hours' then 'expired' else q.state end,
        'recipient',q.recipient))
      from brainixy_private.outbox q join public.offers o on q.offer_id=o.id where o.user_id=uid
    ),'{}'::jsonb));
  end if;
  if op='cancel' then
    delete from brainixy_private.outbox q using public.offers o
      where o.user_id=uid and o.id=target and q.offer_id=o.id and q.state='queued';
    if not found then raise exception 'no longer queued' using errcode='BX001'; end if;
    return 'true'::jsonb;
  end if;
  if op is distinct from 'approve' or not active then raise exception 'disabled' using errcode='42501'; end if;
  select o.*,l.contact_email into r from public.offers o
    join public.leads l on l.id=o.lead_id and l.user_id=uid
    join public.domains d on d.user_id=uid and d.name=o.domain_name
    where o.user_id=uid and o.id=target and o.status='draft' and d.status in ('available','reserved')
      and ((o.kind='initial' and l.status='new') or (o.kind='follow' and l.status in ('contacted','negotiating')))
    for update of o,l,d;
  if not found or r.draft is distinct from content or r.contact_email is distinct from address
      or address is null or length(address)>254
      or address !~ '^[a-zA-Z0-9_+%-]+([.][a-zA-Z0-9_+%-]+)*@[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?([.][a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*[.][a-zA-Z]{2,63}$'
      or lower(address)=lower(sender) or lower(split_part(address,'@',2)) in ('gmail.com','googlemail.com') and
        replace(split_part(split_part(lower(address),'@',1),'+',1),'.','')=replace(split_part(lower(sender),'@',1),'.','')
      or content !~ '^(Subject|الموضوع): [^[:cntrl:]]{1,180}\n\n[^[:space:]]'
      or position(r.domain_name in content)=0
      or replace(content,r.domain_name,'') ~* '[$€£¥]|\m(usd|jod|eur|price|pricing|amount|dollars?|cost|gbp|aed|sar)\M|سعر|ثمن|مبلغ|تكلفة|دينار|ريال|دولار|يورو|درهم|(^|[^[:alnum:]])[0-9٠-٩]+([^[:alnum:]]|$)'
    then raise exception 'invalid approval' using errcode='BX002'; end if;
  if exists(select 1 from brainixy_private.outbox q join public.offers o on o.id=q.offer_id
    where lower(q.recipient)=lower(address) and (o.lead_id<>r.lead_id or o.kind=r.kind))
    then raise exception 'already contacted' using errcode='23505'; end if;
  insert into brainixy_private.outbox(offer_id,recipient,draft) values(target,address,content);
  return 'true'::jsonb;
end $$;
create function public.outreach(op text, target uuid default null, address text default null, content text default null)
returns jsonb language sql security invoker set search_path='' as $$
  select brainixy_private.outreach(op,target,address,content)
$$;
revoke all on function brainixy_private.outreach(text,uuid,text,text), public.outreach(text,uuid,text,text) from public,anon;
grant execute on function brainixy_private.outreach(text,uuid,text,text), public.outreach(text,uuid,text,text) to authenticated;

-- Editing an approved message or changing eligibility cancels pending work.
-- Hold an uncertain delivery for manual review even if the worker times out.
create function brainixy_private.invalidate_outreach() returns trigger
language plpgsql security definer set search_path='' as $$
declare entry record; ref uuid; lead uuid; domain text;
begin
  if tg_table_name='offers' then ref=old.id;
  elsif tg_table_name='leads' then lead=old.id;
  else domain=old.name;
  end if;
  for entry in select q.offer_id,q.state from brainixy_private.outbox q
    join public.offers o on o.id=q.offer_id
    where o.user_id=old.user_id and (o.id=ref or o.lead_id=lead or o.domain_name=domain)
      and q.state<>'sent' for update of q
  loop
    if entry.state='queued' then
      delete from brainixy_private.outbox where offer_id=entry.offer_id;
    elsif tg_table_name='offers' then
      raise exception 'delivery locked' using errcode='BX001';
    end if;
  end loop;
  return new;
end $$;
revoke all on function brainixy_private.invalidate_outreach() from public,anon,authenticated;
create trigger invalidate_outreach before update of draft,status on public.offers
  for each row when (old.draft is distinct from new.draft or old.status is distinct from new.status)
  execute function brainixy_private.invalidate_outreach();
create trigger invalidate_outreach before update of contact_email,status on public.leads
  for each row when (old.contact_email is distinct from new.contact_email or old.status is distinct from new.status)
  execute function brainixy_private.invalidate_outreach();
create trigger invalidate_outreach before update of status on public.domains
  for each row when (old.status is distinct from new.status)
  execute function brainixy_private.invalidate_outreach();

-- Privileged worker only. A claimed approval is never retried automatically.
create function brainixy_private.claim_outreach(mailbox text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r record;
begin
  select q.approval,q.recipient,q.draft,o.domain_name,o.kind into r
    from brainixy_private.outbox q join public.offers o on o.id=q.offer_id
    join brainixy_private.verified_sender s on s.enabled and s.email=mailbox and o.user_id=s.owner_id
    join public.leads l on l.id=o.lead_id and l.user_id=o.user_id
    join public.domains d on d.name=o.domain_name and d.user_id=o.user_id
    where q.state='queued' and q.approved_at>=now()-interval '48 hours'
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
create function brainixy_private.finish_outreach(ticket uuid,gmail_id text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare ref uuid;
begin
  if gmail_id is not null and gmail_id !~ '^[A-Za-z0-9_-]{1,200}$' then raise exception 'invalid message id'; end if;
  update brainixy_private.outbox set state=case when gmail_id is null then 'review' else 'sent' end,
    message_id=gmail_id where approval=ticket and state='sending' returning offer_id into ref;
  if not found then return false; end if;
  if gmail_id is not null then
    update public.offers set status='recorded' where id=ref and status='draft';
    if not found then raise exception 'state changed'; end if;
  end if;
  return true;
end $$;
revoke all on function brainixy_private.claim_outreach(text),brainixy_private.finish_outreach(uuid,text) from public,anon,authenticated,service_role;
