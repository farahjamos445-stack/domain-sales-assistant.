-- Use one transaction. Dummy data only. No mail APIs or network calls.
begin;
insert into auth.users(id,email,email_confirmed_at) values
('2f05e11b-7e92-4c61-b53f-5c28210637ad','owner-test@example.invalid',now()),
('7da4bded-370f-4d31-bb24-2347dd5f446d','other-test@example.invalid',now());
-- Temporarily replace the sender inside this uncommitted, rolled-back fixture.
update brainixy_private.outreach_sender set owner_id='2f05e11b-7e92-4c61-b53f-5c28210637ad',
email='owner-test@example.invalid',enabled=true;
insert into brainixy_private.outreach_sender(owner_id,email,enabled) values
('2f05e11b-7e92-4c61-b53f-5c28210637ad','owner-test@example.invalid',true) on conflict do nothing;
set local role authenticated;
set local request.jwt.claim.sub='2f05e11b-7e92-4c61-b53f-5c28210637ad';
insert into public.domains(name) values ('sample.test');
insert into public.leads(domain_name,company,contact_email) values('sample.test','Test','info@example.invalid');
insert into public.offers(lead_id,domain_name,company,draft) select id,domain_name,company,E'Subject: Test: sample.test\n\nHello' from public.leads;
do $$
declare o record;
begin
select * into strict o from public.offers;
if has_function_privilege('authenticated','brainixy_private.claim_outreach(text)','execute')
 or has_function_privilege('authenticated','brainixy_private.finish_outreach(uuid,text)','execute')
 or has_table_privilege('authenticated','brainixy_private.outbox','select')
 then raise exception 'elevated access'; end if;
begin
 perform public.outreach('approve',o.id,'other@example.invalid',o.draft);
 raise exception 'wrong address accepted';
exception when sqlstate 'BX002' then null; end;
perform public.outreach('approve',o.id,'info@example.invalid',o.draft);
begin
 perform public.outreach('approve',o.id,'info@example.invalid',o.draft);
 raise exception 'duplicate accepted';
exception when unique_violation then null; end;
perform public.outreach('cancel',o.id);
perform public.outreach('approve',o.id,'info@example.invalid',o.draft);
update public.leads set status='blocked';
if public.outreach('list')->'items'<>'{}'::jsonb then raise exception 'not cancelled'; end if;
update public.leads set status='new';
perform public.outreach('approve',o.id,'info@example.invalid',o.draft);
update public.offers set draft=o.draft||' changed';
if public.outreach('list')->'items'<>'{}'::jsonb then raise exception 'edit not cancelled'; end if;
update public.offers set draft=o.draft||' $200';
begin
 perform public.outreach('approve',o.id,'info@example.invalid',o.draft||' $200');
 raise exception 'price accepted';
exception when sqlstate 'BX002' then null; end;
update public.offers set draft=o.draft;
perform public.outreach('approve',o.id,'info@example.invalid',o.draft);
perform set_config('request.jwt.claim.sub','7da4bded-370f-4d31-bb24-2347dd5f446d',true);
if public.outreach('list')<>'{}'::jsonb then raise exception 'sender leaked'; end if;
begin
 perform public.outreach('cancel',o.id);
 raise exception 'cross user';
exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
declare task jsonb;
begin
task:=brainixy_private.claim_outreach('owner-test@example.invalid');
if task is null or task->>'body'<>'Hello' or task->>'subject'<>'Test: sample.test'
 or brainixy_private.claim_outreach('owner-test@example.invalid') is not null
 then raise exception 'invalid or duplicate claim'; end if;
if not brainixy_private.finish_outreach((task->>'approval')::uuid,'fixture-id')
 then raise exception 'missing claim'; end if;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='2f05e11b-7e92-4c61-b53f-5c28210637ad';
do $$
begin
if not exists(select from public.offers where status='recorded')
 or not exists(select from public.leads where status='contacted') then raise exception 'not logged'; end if;
insert into public.offers(lead_id,domain_name,company,kind,draft) select id,domain_name,company,'follow',E'الموضوع: متابعة sample.test\n\nمرحبا' from public.leads;
perform public.outreach('approve',id,'info@example.invalid',draft) from public.offers where kind='follow';
end $$;
reset role;
do $$
declare task jsonb;
begin
task:=brainixy_private.claim_outreach('owner-test@example.invalid');
if task is null or task->>'body'<>'مرحبا' then raise exception 'follow up missing'; end if;
perform brainixy_private.finish_outreach((task->>'approval')::uuid,null);
if brainixy_private.claim_outreach('owner-test@example.invalid') is not null
 then raise exception 'retried'; end if;
end $$;
select true as tests_passed;
rollback;
