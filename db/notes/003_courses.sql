begin;
create function public.notes_courses() returns table(course text)
 language sql stable security invoker set search_path='' as $$
 select distinct d.course from public.notes_docs d order by d.course
 $$;
revoke all on function public.notes_courses() from public,anon,authenticated;
grant execute on function public.notes_courses() to authenticated;
commit;
