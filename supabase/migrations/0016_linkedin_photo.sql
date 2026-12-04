-- 0016: "Use my LinkedIn photo".
--
-- The app asks for a one-time code (start_linkedin_photo), then opens
-- LinkedIn's sign-in with it. LinkedIn sends the member back to the portal's
-- /api/linkedin/callback, which matches the code to the member, fetches their
-- LinkedIn photo, saves it as their avatar, and returns them to the app.
-- Codes last 15 minutes and work once. Nothing else from LinkedIn is kept.

create table public.linkedin_photo_requests (
    state text primary key,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    created_at timestamptz not null default now()
);

alter table public.linkedin_photo_requests enable row level security;
revoke all on public.linkedin_photo_requests from anon, authenticated;

create or replace function public.start_linkedin_photo()
returns text
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
    code text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
    if me is null or not public.is_active_member() then
        raise exception 'Only active members can do this.' using errcode = '42501', hint = '2ci';
    end if;
    delete from public.linkedin_photo_requests
    where member_profile_id = me or created_at < now() - interval '15 minutes';
    insert into public.linkedin_photo_requests (state, member_profile_id) values (code, me);
    return code;
end;
$$;

revoke execute on function public.start_linkedin_photo() from public, anon;
grant execute on function public.start_linkedin_photo() to authenticated;
