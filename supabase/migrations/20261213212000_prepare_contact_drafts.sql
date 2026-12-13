-- One transaction for saving a research batch. This never grants delivery approval.
create function public.prepare_contact_drafts(portfolio_name text, prospects jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare r record; saved_id uuid; total integer:=0;
begin
  if (public.outreach('list')->>'enabled') is distinct from 'true' then
    raise exception 'linked sender only' using errcode='42501';
  end if;
  if jsonb_typeof(prospects) is distinct from 'array' or jsonb_array_length(prospects) not between 1 and 30
    then raise exception 'invalid batch'; end if;
  for r in select * from jsonb_to_recordset(prospects)
    as t(company text,contact_email text,website text,source_url text,fit text,draft text)
  loop
    if r.contact_email is null or r.contact_email !~ '^[a-z]{2,20}@[a-z0-9.-]+\.[a-z]{2,63}$'
      or r.draft is null or r.draft !~ '^Subject: [^[:cntrl:]]{1,180}\n\n[^[:space:]]'
      or position(portfolio_name in r.draft)=0 then raise exception 'invalid draft'; end if;
    insert into public.leads(domain_name,company,contact_email,website,source_url,fit)
    values(portfolio_name,r.company,r.contact_email,r.website,r.source_url,r.fit)
    on conflict do nothing returning id into saved_id;
    if saved_id is not null then
      insert into public.offers(lead_id,domain_name,company,draft,kind)
      values(saved_id,portfolio_name,r.company,r.draft,'initial');
      total:=total+1;
    end if;
  end loop;
  return total;
end $$;
revoke all on function public.prepare_contact_drafts(text,jsonb) from public,anon;
grant execute on function public.prepare_contact_drafts(text,jsonb) to authenticated;
