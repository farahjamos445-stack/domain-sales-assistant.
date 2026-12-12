-- Extend the four existing, empty owner-scoped tables. Keep the owner_access policies.
alter table public.domains
  add column purchase_url text check (purchase_url ~ '^https?://' and length(purchase_url)<=500),
  add constraint domain_format check (length(name)<=253 and name ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  add unique(user_id,name),
  add check (status in ('available','reserved','sold','archived'));

alter table public.leads
  add column domain_name text not null,
  add column fit text check (length(fit)<=300),
  add column source_url text,
  add column follow_up date,
  add foreign key (user_id,domain_name) references public.domains(user_id,name),
  add unique(user_id,id,company,domain_name),
  add check (length(trim(company)) between 1 and 150),
  add check (status in ('new','contacted','negotiating','won','lost','blocked'));
create unique index lead_company on public.leads(user_id,lower(regexp_replace(company,'[[:space:]]+','','g')));
create unique index lead_address on public.leads(user_id,lower(trim(contact_email))) where nullif(trim(contact_email),'') is not null;
create index lead_domain on public.leads(user_id,domain_name);

alter table public.offers
  add column lead_id uuid not null,
  add column kind text not null default 'initial' check (kind in ('initial','follow')),
  add column recorded_at timestamptz,
  add check (length(trim(draft)) between 1 and 3000),
  add check (status in ('draft','recorded')),
  add foreign key (user_id,lead_id,company,domain_name)
    references public.leads(user_id,id,company,domain_name),
  add unique (user_id,lead_id,kind);

alter table public.negotiations
  add column lead_id uuid not null,
  add check (length(trim(notes)) between 1 and 3000),
  add check (status in ('open','won','lost')),
  add foreign key (user_id,lead_id,company,domain_name)
    references public.leads(user_id,id,company,domain_name);
create index negotiation_lead on public.negotiations(user_id,lead_id);

create schema if not exists brainixy_private;
revoke all on schema brainixy_private from public, anon, authenticated;
create function brainixy_private.check_offer() returns trigger language plpgsql
set search_path = '' as $$
declare stage text;
begin
  if tg_op='UPDATE' and old.status='recorded' then
    raise exception 'already recorded';
  end if;
  select l.status into stage from public.leads l join public.domains d
    on d.user_id=l.user_id and d.name=l.domain_name
    where l.user_id=new.user_id and l.id=new.lead_id and d.status in ('available','reserved')
    for update of l;
  if stage is null or stage in ('won','lost','blocked')
    or (new.kind='initial' and stage<>'new' and tg_op='INSERT')
    or (new.kind='follow' and stage not in ('contacted','negotiating'))
    or (new.kind='follow' and exists (select 1 from public.offers where user_id=new.user_id and lead_id=new.lead_id and kind='initial' and status='draft'))
    then raise exception 'contact unavailable'; end if;
  if new.status='recorded' then
    new.recorded_at=now();
    update public.leads set status=case when stage='new' then 'contacted' else stage end,
      follow_up=case when new.kind='follow' then null else follow_up end
      where user_id=new.user_id and id=new.lead_id;
  end if;
  return new;
end $$;
create trigger offer_guard before insert or update on public.offers
for each row execute function brainixy_private.check_offer();

-- Keep a separate counter for each signed-in user. No client access to counter rows.
create table brainixy_private.research_usage (
  owner_id uuid primary key references auth.users on delete cascade,
  day date not null, calls int not null
);
alter table brainixy_private.research_usage enable row level security;
create function public.reserve_research() returns boolean language plpgsql
security definer set search_path='' as $$
begin
  if auth.uid() is null then return false; end if;
  insert into brainixy_private.research_usage as u values(auth.uid(),current_date,1)
    on conflict(owner_id) do update set day=current_date,
      calls=case when u.day=current_date then u.calls+1 else 1 end
    where u.day<>current_date or u.calls<12;
  return found;
end $$;
revoke all on function public.reserve_research() from public,anon;
grant execute on function public.reserve_research() to authenticated;

alter table public.domains enable row level security;
alter table public.leads enable row level security;
alter table public.offers enable row level security;
alter table public.negotiations enable row level security;
revoke all on public.domains, public.leads, public.offers, public.negotiations from public, anon, authenticated;
grant select on public.domains, public.leads, public.offers, public.negotiations to authenticated;
grant insert(name,purchase_url), update(purchase_url,status) on public.domains to authenticated;
grant insert(company,domain_name,website,contact_email,fit,source_url),
  update(contact_email,website,fit,follow_up,status) on public.leads to authenticated;
grant insert(lead_id,domain_name,company,draft,kind), update(draft,status) on public.offers to authenticated;
grant insert(lead_id,domain_name,company,notes,status), update(notes,status) on public.negotiations to authenticated;
