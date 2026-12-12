begin;
insert into auth.users(id) values ('14ab9e09-5315-4436-af73-f203355df811'),('80e175a3-f1d5-4caa-aeb7-7c61b5f64a9a');
set local role authenticated;
set local request.jwt.claim.sub='14ab9e09-5315-4436-af73-f203355df811';
insert into public.domains(name) values ('example.test');
insert into public.leads(domain_name,company,contact_email) values ('example.test','Example Test','test@example.test');
insert into public.offers(lead_id,company,domain_name,draft) select id,company,domain_name,'hello' from public.leads;
do $$ begin
begin
insert into public.offers(lead_id,company,domain_name,draft) select id,company,domain_name,'duplicate' from public.leads;
raise exception 'duplicate allowed';
exception when unique_violation then null; end;
begin
insert into public.leads(domain_name,company,contact_email) values('example.test','Other','TEST@EXAMPLE.TEST');
raise exception 'duplicate email allowed';
exception when unique_violation then null; end;
end $$;
update public.offers set status='recorded';
insert into public.offers(lead_id,company,domain_name,draft,kind) select id,company,domain_name,'follow','follow' from public.leads;
insert into public.negotiations(lead_id,company,domain_name,notes) select id,company,domain_name,'sample' from public.leads;
do $$ begin
if (select count(*) from public.offers)<>2 then raise exception 'offer failure'; end if;
for i in 1..13 loop if public.reserve_research()<>(i<=12) then raise exception 'quota failure'; end if; end loop; end $$;
set local request.jwt.claim.sub='80e175a3-f1d5-4caa-aeb7-7c61b5f64a9a';
select (select count(*) from public.domains) domains,(select count(*) from public.offers) offers,(select count(*) from public.leads) leads,(select count(*) from public.negotiations) negotiations;
rollback;
