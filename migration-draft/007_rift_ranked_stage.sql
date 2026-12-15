begin;
create table notes_internal.rift_legacy_attempts (like public.study_rift_attempts including defaults including constraints including indexes);
revoke all on notes_internal.rift_legacy_attempts from public,anon,authenticated;
commit;
