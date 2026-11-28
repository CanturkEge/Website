-- Private inbox for bug reports and suggestions. No campaign state is changed.
create table kadim_moderation_v85.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references public.accounts(id) on delete set null,
  username text not null,
  kind text not null check (kind in ('bug','suggestion')),
  title text not null check (length(title) between 5 and 120),
  body text not null check (length(body) between 10 and 2000),
  created_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz
);
create index on kadim_moderation_v85.feedback(user_id,created_at desc);
alter table kadim_moderation_v85.feedback enable row level security;
grant select on kadim_moderation_v85.feedback to service_role;

create function public.feedback_submit_v85(p_session_token text,p_kind text,p_title text,p_body text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=public.v66_session_user(p_session_token);
  author_name text;
  clean_title text:=trim(p_title);
  clean_body text:=trim(p_body);
begin
  select a.username into author_name from public.accounts a where a.id=actor for update;
  if not found or public.v66_session_user(p_session_token) is distinct from actor
     or kadim_moderation_v85.notice(actor) is not null then
    raise sqlstate 'PT401' using message='Oturum geçersiz. Yeniden giriş yapın.';
  end if;
  if p_kind is null or p_kind not in ('bug','suggestion')
     or not coalesce(length(clean_title) between 5 and 120 and length(clean_body) between 10 and 2000,false) then
    raise sqlstate 'PT400' using message='Bir tür seçin. Başlık 5–120, açıklama 10–2.000 karakter olmalı.';
  end if;
  if exists(select 1 from kadim_moderation_v85.feedback f where f.user_id=actor and f.created_at>clock_timestamp()-interval '30 seconds') then
    raise sqlstate 'PT429' using message='Yeni bir bildirim göndermeden önce 30 saniye bekleyin.';
  end if;
  insert into kadim_moderation_v85.feedback(user_id,username,kind,title,body)
    values(actor,author_name,p_kind,clean_title,clean_body);
  return true;
end
$$;

create function public.kadim_admin_feedback_list_v85(p_username text,p_password text,p_resolved boolean,p_offset integer)
returns table(id text,username text,kind text,title text,body text,created_at timestamptz,resolved_at timestamptz)
language plpgsql security invoker set search_path='' as $$
begin
  if not public.kadim_admin_valid(p_username,p_password) then raise sqlstate 'PT401' using message='Admin girişi reddedildi'; end if;
  return query select f.id::text,f.username,f.kind,f.title,f.body,f.created_at,f.resolved_at
    from kadim_moderation_v85.feedback f
    where (f.resolved_at is not null)=coalesce(p_resolved,false)
    order by f.id desc limit 26 offset greatest(0,p_offset);
end
$$;

create function public.kadim_admin_feedback_set_v85(p_username text,p_password text,p_id bigint,p_resolved boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not public.kadim_admin_valid(p_username,p_password) then raise sqlstate 'PT401' using message='Admin girişi reddedildi'; end if;
  if p_resolved is null then raise sqlstate 'PT400' using message='Geçersiz işlem.'; end if;
  update kadim_moderation_v85.feedback
    set resolved_at=case when p_resolved then coalesce(resolved_at,clock_timestamp()) else null end
    where id=p_id;
  if not found then raise sqlstate 'PT404' using message='Bildirim bulunamadı.'; end if;
  return true;
end
$$;

revoke all on function public.feedback_submit_v85(text,text,text,text),
  public.kadim_admin_feedback_list_v85(text,text,boolean,integer),
  public.kadim_admin_feedback_set_v85(text,text,bigint,boolean) from public,anon,authenticated;
grant execute on function public.feedback_submit_v85(text,text,text,text) to anon,authenticated;
grant execute on function public.kadim_admin_feedback_list_v85(text,text,boolean,integer),
  public.kadim_admin_feedback_set_v85(text,text,bigint,boolean) to service_role;

notify pgrst, 'reload schema';
