alter function public.reserve_research() set schema brainixy_private;
grant usage on schema brainixy_private to authenticated;
revoke execute on function brainixy_private.check_offer() from public,anon,authenticated;
create function public.reserve_research() returns boolean language sql security invoker
set search_path='' as $$select brainixy_private.reserve_research()$$;
revoke all on function public.reserve_research() from public,anon;
grant execute on function public.reserve_research() to authenticated;
