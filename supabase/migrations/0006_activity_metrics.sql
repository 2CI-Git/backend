-- 0006: activity metrics.
--
-- Mark's metrics spec (3 Dec 2026): a member is active on a day when they make
-- a real visit (open a post, open a profile, stay 30 seconds, or do anything),
-- not when the app merely opens. The app decides when a visit qualifies and
-- reports it, along with posts opened, profiles viewed, and profile edits.
--
-- Privacy: only the kind of activity, the day, and a count are stored. Never
-- which post was opened or whose profile was viewed.
--
-- Posts, replies, and feedback are already in their own tables, so the portal
-- counts those directly.

create table public.member_daily_activity (
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    active_on date not null,
    kind text not null check (kind in ('visit', 'post_opened', 'profile_viewed', 'profile_edited')),
    count integer not null default 1 check (count between 0 and 1000),
    primary key (member_profile_id, active_on, kind)
);

create index member_daily_activity_day_idx on public.member_daily_activity (active_on);

alter table public.member_daily_activity enable row level security;

create policy member_daily_activity_admin_read on public.member_daily_activity
for select to authenticated
using (public.is_admin());

revoke all on public.member_daily_activity from anon, authenticated;
grant select on public.member_daily_activity to authenticated;

-- The app's only way to write activity. Counts are capped per day so a
-- misbehaving build can't flood the table.
create or replace function public.record_activity(p_kind text)
returns void
language plpgsql volatile security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
    today date := (now() at time zone 'America/New_York')::date;
begin
    if me is null then
        return;
    end if;
    if p_kind not in ('visit', 'post_opened', 'profile_viewed', 'profile_edited') then
        raise exception 'Unknown activity kind' using errcode = 'invalid_parameter_value';
    end if;

    insert into public.member_daily_activity (member_profile_id, active_on, kind)
    values (me, today, p_kind)
    on conflict (member_profile_id, active_on, kind)
        do update set count = least(public.member_daily_activity.count + 1, 1000);

    -- A real visit is what "last active" and weekly actives now mean.
    if p_kind = 'visit' then
        update public.member_profiles set last_active_at = now() where id = me;
        insert into public.member_activity (member_profile_id, active_on)
        values (me, today)
        on conflict do nothing;
    end if;
end;
$$;

revoke execute on function public.record_activity(text) from public, anon;
grant execute on function public.record_activity(text) to authenticated;

-- Opening the app no longer counts on its own. Kept so a build that still
-- calls it doesn't error.
create or replace function public.touch_last_active()
returns void
language plpgsql volatile security definer
set search_path = public
as $$
begin
    null;
end;
$$;
