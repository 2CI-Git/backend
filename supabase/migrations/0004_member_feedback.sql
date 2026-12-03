-- 0004_member_feedback.sql
--
-- In-app feedback for v1 (approved by Mark, 3 December 2026): members send a
-- short note from the app, from the menu or by shaking the phone. It is
-- named, carries the screen it came from and the app version, and gets no
-- reply in the app. Mark reads it on the portal's Feedback page and marks it
-- new, seen, or done; that status is for him only.
--
-- Also fixes the advisor warning from 0003: set_updated_at() had no pinned
-- search_path.
--
-- No member data changes. Runs once, in one transaction.

begin;

-- ---------------------------------------------------------------------------
-- 1. Feedback
-- ---------------------------------------------------------------------------

create table public.member_feedback (
    id uuid primary key default gen_random_uuid(),
    member_profile_id uuid not null default public.current_profile_id()
        references public.member_profiles (id) on delete cascade,
    body text not null check (length(btrim(body)) between 1 and 4000),
    source text not null default 'menu' check (source in ('menu', 'shake')),
    screen text check (length(screen) <= 80),
    app_version text check (length(app_version) <= 40),
    os_version text check (length(os_version) <= 40),
    device text check (length(device) <= 80),
    status text not null default 'new' check (status in ('new', 'seen', 'done')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index member_feedback_created_at_idx on public.member_feedback (created_at desc);
create index member_feedback_member_idx on public.member_feedback (member_profile_id);

alter table public.member_feedback enable row level security;

-- Members send feedback as themselves, and only while active.
create policy member_feedback_insert_own on public.member_feedback
for insert to authenticated
with check (
    member_profile_id = public.current_profile_id()
    and public.is_active_member()
    and status = 'new'
);

-- A member sees what they sent (so the app can confirm the save); admins see
-- everything.
create policy member_feedback_select on public.member_feedback
for select to authenticated
using (member_profile_id = public.current_profile_id() or public.is_admin());

-- Only admins change status. (The portal uses the secret key, which bypasses
-- RLS; this keeps the rule true for any other admin client too.)
create policy member_feedback_admin_update on public.member_feedback
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

revoke all on public.member_feedback from anon, authenticated;
grant select on public.member_feedback to authenticated;
-- Members can't set status, the sender, or timestamps.
grant insert (body, source, screen, app_version, os_version, device) on public.member_feedback to authenticated;
grant update (status, updated_at) on public.member_feedback to authenticated;

create trigger member_feedback_updated_at before update on public.member_feedback
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Advisor fix: pin set_updated_at()'s search_path
-- ---------------------------------------------------------------------------

alter function public.set_updated_at() set search_path = '';

commit;
