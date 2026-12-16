begin;
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); did uuid; lead uuid; msg uuid; v jsonb;
   u text:='https://example.test/checkout'; sub text:='test-'||gen_random_uuid()::text;
begin
 if has_function_privilege('anon','public.bx_integration(text,uuid,jsonb)','execute')
   or has_function_privilege('authenticated','public.bx_integration(text,uuid,jsonb)','execute')
   or has_table_privilege('authenticated','brainixy_private.mailboxes','select') then raise exception 'access'; end if;
 insert into auth.users(id) values(a),(b);
 insert into public.domains(user_id,name,purchase_url) values(a,'market-demo.test',u) returning id into did;
 v:=public.bx_integration('challenge',a,jsonb_build_object('id',did));
 perform public.bx_integration('publish',a,v||jsonb_build_object('id',did));
 if jsonb_array_length(public.bx_integration('catalog',null,'{"name":"market-demo.test"}'))<>1 then raise exception 'missing listing'; end if;
 update public.domains set purchase_url=null where id=did;
 if jsonb_array_length(public.bx_integration('catalog',null,'{"name":"market-demo.test"}'))<>0 then raise exception 'leak'; end if;
 perform public.bx_integration('checkout',a,jsonb_build_object('plan','monthly','id',sub));
 v:=jsonb_build_object('plan','monthly','id',sub,'owner',a,'cents',4500,'time',now(),'sale',sub);
 perform public.bx_integration('settle',null,v);
 perform public.bx_integration('settle',null,v);
 if (select count(*) from brainixy_private.marketing_periods where owner_id=a)<>1 then raise exception 'duplicate';end if;
 perform public.bx_integration('reverse',null,v);
 if brainixy_private.can_market(a,'other.test') then raise exception 'refund';end if;
 perform public.bx_integration('connect',a,'{"email":"demo@example.test","sealed":"ciphertext"}');
 if public.bx_integration('secret',b,'{}') is not null then raise exception 'mailbox leak';end if;
 insert into public.leads(user_id,domain_name,company,contact_email) values(a,'market-demo.test','Demo','buyer@example.test') returning id into lead;
 insert into public.offers(user_id,lead_id,domain_name,company,draft) values(a,lead,'market-demo.test','Demo','sample') returning id into msg;
 v:=jsonb_build_object('domain','market-demo.test','id',msg,'sender','demo@example.test','address','buyer@example.test','draft','sample','message','id','thread','thread');
 perform public.bx_integration('reserve',a,v);
 begin
   perform public.bx_integration('reserve',a,v);
   raise exception 'duplicate delivery';
 exception when unique_violation then null; when raise_exception then if sqlerrm<>'delivery unavailable' then raise; end if; end;
 perform public.bx_integration('receipt',a,v);
 if jsonb_array_length(public.bx_integration('threads',a,'{}'))<>1 then raise exception 'threads';end if;
 perform public.bx_integration('reply',a,v||jsonb_build_object('time',now(),'verdict','stop'));
 if (select status from public.leads where id=lead)<>'blocked' then raise exception 'stop';end if;
 perform public.bx_integration('state',a,'{}');
end $$;
rollback;
