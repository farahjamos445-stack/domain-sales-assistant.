begin;
insert into auth.users(id,email,email_confirmed_at) values
('46e8a079-5fe4-419b-b865-b63b6cbeee02','batch-test@example.invalid',now()),
('46e8a079-5fe4-419b-b865-b63b6cbeee03','other-batch-test@example.invalid',now());
update brainixy_private.outreach_sender set owner_id='46e8a079-5fe4-419b-b865-b63b6cbeee02',
email='batch-test@example.invalid',enabled=true;
insert into brainixy_private.outreach_sender(owner_id,email,enabled)
values ('46e8a079-5fe4-419b-b865-b63b6cbeee02','batch-test@example.invalid',true) on conflict do nothing;
set local role authenticated;
set local request.jwt.claim.sub='46e8a079-5fe4-419b-b865-b63b6cbeee02';
insert into public.domains(name) values('sample.test'),('locked.test');
do $$
declare rows jsonb;
begin
  select jsonb_agg(jsonb_build_object('company','Demo '||n,'contact_email','info@company'||n||'.test',
    'draft',E'Subject: sample.test\n\nHello, sample.test is available.')) into rows from generate_series(1,17) n;
  if public.prepare_contact_drafts('sample.test',rows) <> 17 then raise exception 'save';end if;
  if public.prepare_contact_drafts('sample.test',rows) <> 0 then raise exception 'duplicate';end if;
  if (select count(*) from public.offers where status='draft')<>17
    or public.outreach('list')->'items'<>'{}'::jsonb then raise exception 'unexpected approval';end if;
  begin
    perform public.prepare_contact_drafts('locked.test',replace(rows::text,'sample.test','locked.test')::jsonb);
    raise exception 'plan bypass';
  exception when sqlstate 'BX403' then null;end;
  perform set_config('request.jwt.claim.sub','46e8a079-5fe4-419b-b865-b63b6cbeee03',true);
  begin
    perform public.prepare_contact_drafts('sample.test',rows);
    raise exception 'account bypass';
  exception when insufficient_privilege then null;end;
end $$;
select true as pass;
rollback;
