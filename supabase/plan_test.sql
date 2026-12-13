begin;
insert into auth.users(id) values ('e395ea35-c4f8-4fe8-bfde-9a5b71fff801'),('e395ea35-c4f8-4fe8-bfde-9a5b71fff802');
set local role authenticated;
set local request.jwt.claim.sub='e395ea35-c4f8-4fe8-bfde-9a5b71fff801';
insert into public.domains(name) values('first.test'),('extra.test');
select set_config('brainixy_test.target',(select id::text from public.domains where name='extra.test'),true);
do $$
begin
  if (public.marketing_access()->>'free_domain') is distinct from 'first.test' or
     public.marketing_access()->>'plan'<>'free' then raise exception 'first slot'; end if;
  if has_table_privilege('authenticated','brainixy_private.marketing_periods','insert') or
     has_table_privilege('authenticated','brainixy_private.first_domain','update') or
     has_function_privilege('anon','public.marketing_access()','execute')
  then raise exception 'privileges'; end if;
  if not public.reserve_domain_research((select id from public.domains where name='first.test')) then raise exception 'free'; end if;
  update public.domains set status='archived' where name='first.test';
  begin
    perform public.reserve_domain_research(current_setting('brainixy_test.target')::uuid);
    raise exception 'free slot moved';
  exception when sqlstate 'BX403' then null; end;
  begin
    insert into public.leads(domain_name,company) values('extra.test','Blocked');
    raise exception 'unpaid lead';
  exception when sqlstate 'BX403' then null; end;
end $$;
reset role;
do $$ begin
  begin
    insert into brainixy_private.marketing_periods values('qa-receipt',auth.uid(),'monthly',1,now(),now()+interval '1 month',null);
    raise exception 'wrong amount';
  exception when check_violation then null; end;
end $$;
insert into brainixy_private.marketing_periods values('qa-receipt',auth.uid(),'monthly',4500,now(),now()+interval '1 month',null);
set local role authenticated;
do $$ begin
  if public.marketing_access()->>'plan'<>'monthly' or not public.reserve_domain_research(current_setting('brainixy_test.target')::uuid)
    then raise exception 'monthly'; end if;
end $$;
insert into public.leads(domain_name,company) values('extra.test','Example');
insert into public.offers(domain_name,company,lead_id,draft) select domain_name,company,id,'example' from public.leads;
set local request.jwt.claim.sub='e395ea35-c4f8-4fe8-bfde-9a5b71fff802';
do $$ begin
  if public.marketing_access()->>'free_domain' is not null or public.marketing_access()->>'plan'<>'free' then raise exception 'user leak'; end if;
  begin
    perform public.reserve_domain_research(current_setting('brainixy_test.target')::uuid);
    raise exception 'wrong account';
  exception when sqlstate 'BX403' then null; end;
end $$;
reset role;
set local request.jwt.claim.sub='e395ea35-c4f8-4fe8-bfde-9a5b71fff801';
update brainixy_private.marketing_periods set revoked_at=now() where payment_ref='qa-receipt';
insert into brainixy_private.marketing_periods values('qa-quarter',auth.uid(),'quarterly',10000,now(),now()+interval '3 months',null);
set local role authenticated;
do $$ begin
  if public.marketing_access()->>'plan'<>'quarterly' then raise exception 'quarterly'; end if;
end $$;
reset role;
update brainixy_private.marketing_periods set starts_at='2025-01-01',ends_at='2025-04-01' where payment_ref='qa-quarter';
set local role authenticated;
do $$ begin
  if public.marketing_access()->>'plan'<>'free' or (select count(*) from public.offers)<>1 then raise exception 'expired'; end if;
  begin
    update public.offers set draft='new';
    raise exception 'unpaid draft';
  exception when sqlstate 'BX403' then null; end;
end $$;
select true as plans_passed;
rollback;
