-- 0018: Find a time, a light poll for picking when something happens.
--
-- Mark (4 Dec 2026): members can't connect their calendars yet, so he offers
-- two to four times to any group events can be for (everyone, cohorts, metro
-- areas, Council, named people). Each of them taps every time that works (or
-- "None of these work"), and he picks the winner in the portal:
--   * new: the winner becomes a new event for the same group (a Dallas
--     dinner while he's in town), announced by 0011's event push,
--   * pattern: sets a cohort's monthly call series (0011), and
--   * move: moves one existing event, which pushes "New time" through 0011.
-- No standing preferences and no free-text counter-offers, on purpose.
-- Members see how many can make each time, with faces. Only admins start polls.
-- Admins see every poll, as with events, but only the group is asked.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.time_polls (
    id uuid primary key default gen_random_uuid(),
    -- new: make an event. pattern: set a cohort's monthly call. move: move one event.
    purpose text not null check (purpose in ('new', 'pattern', 'move')),
    -- The cohort whose monthly call this sets (pattern polls only).
    cohort_id uuid references public.cohorts (id) on delete cascade,
    -- The event being moved (move polls), or the one the winner made (new polls).
    event_id uuid references public.events (id) on delete set null,
    title text not null check (length(btrim(title)) between 1 and 120),
    note text not null default '' check (length(note) <= 500),
    -- Who's asked: everyone, or the rows in time_poll_audiences.
    for_everyone boolean not null default false,
    -- What the event will be (new polls): copied onto it when Mark picks.
    kind text not null default 'other'
        check (kind in ('cohort_session', 'cohort_call', 'open_circle', 'dinner', 'gathering', 'other')),
    place text not null default '' check (length(place) <= 200),
    address text not null default '' check (length(address) <= 300),
    video_url text not null default '' check (video_url = '' or video_url ~* '^https://'),
    duration_minutes int not null default 60 check (duration_minutes between 15 and 480),
    -- Answers are taken through this day (in Eastern time).
    closes_on date not null,
    status text not null default 'open' check (status in ('open', 'picked', 'cancelled')),
    picked_option_id uuid,
    last_nudged_at timestamptz,
    is_sample boolean not null default false,
    created_by uuid references public.member_profiles (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (purpose <> 'pattern' or cohort_id is not null)
);

-- Who a poll asks, beyond "everyone". Same shape as event_audiences.
create table public.time_poll_audiences (
    id uuid primary key default gen_random_uuid(),
    poll_id uuid not null references public.time_polls (id) on delete cascade,
    cohort_id uuid references public.cohorts (id) on delete cascade,
    area text,
    council boolean not null default false,
    member_profile_id uuid references public.member_profiles (id) on delete cascade,
    check (num_nonnulls(cohort_id, area, member_profile_id) + council::int = 1)
);

create index time_poll_audiences_poll_idx on public.time_poll_audiences (poll_id);

create index time_polls_open_idx on public.time_polls (created_at) where status = 'open';

create table public.time_poll_options (
    id uuid primary key default gen_random_uuid(),
    poll_id uuid not null references public.time_polls (id) on delete cascade,
    position int not null default 0,
    -- The first (or only) time this option means. For a pattern, it's the
    -- next call on that pattern, so the app can show it in the member's own
    -- time zone and say "First one Jan 12".
    starts_at timestamptz not null default now(),
    time_zone text not null default 'America/New_York',
    -- Pattern options only: same meaning as event_series (0011).
    week_of_month int check (week_of_month in (1, 2, 3, 4, -1)),
    weekday int check (weekday between 0 and 6),
    local_time time,
    created_at timestamptz not null default now(),
    check ((week_of_month is null) = (weekday is null) and (weekday is null) = (local_time is null))
);

create index time_poll_options_poll_idx on public.time_poll_options (poll_id);

-- A pattern option's first call: the next date on that pattern that's still
-- ahead, so the portal only has to send the pattern.
create or replace function public.time_poll_option_first_call()
returns trigger
language plpgsql
set search_path = public
as $$
declare
    m date := date_trunc('month', now() at time zone new.time_zone)::date;
    starts timestamptz;
begin
    if new.week_of_month is null then return new; end if;
    for i in 0..2 loop
        starts := (public.nth_weekday((m + make_interval(months => i))::date, new.week_of_month, new.weekday)
                   + new.local_time) at time zone new.time_zone;
        exit when starts > now();
    end loop;
    new.starts_at := starts;
    return new;
end;
$$;

create trigger time_poll_options_first_call before insert or update on public.time_poll_options
for each row execute function public.time_poll_option_first_call();

alter table public.time_polls add constraint time_polls_picked_option_fk
    foreign key (picked_option_id) references public.time_poll_options (id) on delete set null;

-- One row per member who answered. none_work means "None of these work".
-- (A surrogate id, not a two-column key, so PostgREST embeds stay
-- unambiguous: see 0015.)
create table public.time_poll_answers (
    id bigint generated always as identity primary key,
    poll_id uuid not null references public.time_polls (id) on delete cascade,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    none_work boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (poll_id, member_profile_id)
);

-- Each time a member said works.
create table public.time_poll_votes (
    id bigint generated always as identity primary key,
    option_id uuid not null references public.time_poll_options (id) on delete cascade,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    created_at timestamptz not null default now(),
    unique (option_id, member_profile_id)
);

create trigger time_polls_updated_at before update on public.time_polls
for each row execute function public.set_updated_at();
create trigger time_poll_answers_updated_at before update on public.time_poll_answers
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Who sees what
-- ---------------------------------------------------------------------------

-- Is this member one of the people the poll asks? (Same rules as events.)
create or replace function public.time_poll_asks(p_poll uuid, p_profile uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.time_polls p
        join public.member_profiles m on m.id = p_profile
        where p.id = p_poll
          and m.is_active
          and p.is_sample = m.is_sample
          and (
              p.for_everyone
              or exists (
                  select 1 from public.time_poll_audiences a
                  where a.poll_id = p.id
                    and (exists (select 1 from public.member_cohorts mc
                                 where mc.member_profile_id = m.id and mc.cohort_id = a.cohort_id)
                         or (a.area is not null and a.area <> '' and a.area = m.area)
                         or (a.council and m.role = 'council')
                         or a.member_profile_id = m.id)
              )
          )
    );
$$;

-- The people it asks, plus admins (in the same world).
create or replace function public.can_see_time_poll(p_poll uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.time_polls p
        join public.member_profiles m on m.user_id = auth.uid() and m.is_active
        where p.id = p_poll
          and p.status <> 'cancelled'
          and p.is_sample = m.is_sample
          and (m.role = 'admin' or public.time_poll_asks(p.id, m.id))
    );
$$;

alter table public.time_polls enable row level security;
alter table public.time_poll_audiences enable row level security;
alter table public.time_poll_options enable row level security;
alter table public.time_poll_answers enable row level security;
alter table public.time_poll_votes enable row level security;
revoke all on public.time_polls, public.time_poll_audiences, public.time_poll_options, public.time_poll_answers,
    public.time_poll_votes from anon, authenticated;

-- Members only read. Answers go through answer_time_poll(); the portal
-- writes everything else with the secret key.
grant select on public.time_polls, public.time_poll_audiences, public.time_poll_options, public.time_poll_answers,
    public.time_poll_votes to authenticated;

create policy time_polls_read on public.time_polls for select to authenticated
    using (public.can_see_time_poll(id));
create policy time_poll_audiences_read on public.time_poll_audiences for select to authenticated
    using (public.can_see_time_poll(poll_id));
create policy time_poll_options_read on public.time_poll_options for select to authenticated
    using (public.can_see_time_poll(poll_id));
create policy time_poll_answers_read on public.time_poll_answers for select to authenticated
    using (public.can_see_time_poll(poll_id) and public.in_viewers_world(member_profile_id));
create policy time_poll_votes_read on public.time_poll_votes for select to authenticated
    using (exists (select 1 from public.time_poll_options o
                   where o.id = option_id and public.can_see_time_poll(o.poll_id))
           and public.in_viewers_world(member_profile_id));

-- ---------------------------------------------------------------------------
-- 3. Answering
-- ---------------------------------------------------------------------------

-- Replaces the signed-in member's answer with exactly these options. An
-- empty list means "None of these work".
create or replace function public.answer_time_poll(p_poll uuid, p_options uuid[])
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
    p public.time_polls;
    wanted uuid[] := coalesce(p_options, '{}');
begin
    select * into p from public.time_polls where id = p_poll;
    if me is null or not found or not public.can_see_time_poll(p_poll) then
        raise exception 'This poll isn''t available.' using hint = '2ci';
    end if;
    if p.status <> 'open' or p.closes_on < (now() at time zone 'America/New_York')::date then
        raise exception 'This poll has closed.' using hint = '2ci';
    end if;
    if exists (select 1 from unnest(wanted) w
               where not exists (select 1 from public.time_poll_options o where o.id = w and o.poll_id = p_poll)) then
        raise exception 'That time isn''t part of this poll.' using hint = '2ci';
    end if;

    insert into public.time_poll_answers (poll_id, member_profile_id, none_work)
    values (p_poll, me, cardinality(wanted) = 0)
    on conflict (poll_id, member_profile_id) do update set none_work = excluded.none_work, updated_at = now();

    delete from public.time_poll_votes v
    using public.time_poll_options o
    where v.option_id = o.id and o.poll_id = p_poll and v.member_profile_id = me
      and not (v.option_id = any (wanted));

    insert into public.time_poll_votes (option_id, member_profile_id)
    select w, me from unnest(wanted) w
    on conflict (option_id, member_profile_id) do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Pushes
-- ---------------------------------------------------------------------------

-- A push can open a poll.
alter table public.push_outbox add column poll_id uuid references public.time_polls (id) on delete cascade;

-- The people the poll asks (never the admin who started it), optionally only
-- those who haven't answered.
create or replace function public.time_poll_recipients(p_poll uuid, only_unanswered boolean)
returns uuid[]
language sql stable security definer
set search_path = public
as $$
    select coalesce(array_agg(m.id), '{}')
    from public.time_polls p
    join public.member_profiles m on public.time_poll_asks(p.id, m.id)
    where p.id = p_poll
      and m.id is distinct from p.created_by
      and (not only_unanswered
           or not exists (select 1 from public.time_poll_answers a
                          where a.poll_id = p.id and a.member_profile_id = m.id));
$$;

create or replace function public.queue_time_poll_push(p_poll uuid, p_title text, p_body text, only_unanswered boolean)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    n int;
begin
    insert into public.push_outbox (member_profile_id, topic, title, body, poll_id)
    select m.id, 'events', public.push_snippet(p_title, 80), public.push_snippet(p_body), p_poll
    from public.member_profiles m
    where m.id = any (public.time_poll_recipients(p_poll, only_unanswered))
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and not exists (
          select 1 from public.notification_preferences np
          where np.member_profile_id = m.id and np.type = 'events' and not np.push_enabled
      );
    get diagnostics n = row_count;
    return n;
end;
$$;

-- "Fri 11 Dec"
create or replace function public.time_poll_deadline(p public.time_polls)
returns text
language sql immutable
as $$ select to_char(p.closes_on, 'Dy FMDD Mon') $$;

-- The portal calls this once the options are in: the cohort hears once.
create or replace function public.open_time_poll(p_poll uuid)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    p public.time_polls;
begin
    select * into p from public.time_polls where id = p_poll and status = 'open';
    if not found then return 0; end if;
    return public.queue_time_poll_push(p_poll,
        'Find a time: ' || p.title,
        'Tap every time that works for you, by ' || public.time_poll_deadline(p) || '.',
        false);
end;
$$;

-- One nudge to those who haven't answered, at most about once a day.
create or replace function public.nudge_time_poll(p_poll uuid)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    p public.time_polls;
begin
    select * into p from public.time_polls where id = p_poll and status = 'open' for update;
    if not found then
        raise exception 'This poll is closed.' using hint = '2ci';
    end if;
    if p.last_nudged_at > now() - interval '20 hours' then
        raise exception 'Already nudged in the last day.' using hint = '2ci';
    end if;
    update public.time_polls set last_nudged_at = now() where id = p_poll;
    return public.queue_time_poll_push(p_poll,
        'Still need your answer: ' || p.title,
        'Tap the times that work, by ' || public.time_poll_deadline(p) || '.',
        true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Picking the winner
-- ---------------------------------------------------------------------------

create or replace function public.pick_time_poll(p_poll uuid, p_option uuid)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
    p public.time_polls;
    o public.time_poll_options;
    c public.cohorts;
    s public.event_series;
    e public.events;
    first_call public.events;
    weekday_name text;
    week_name text;
    time_text text;
    zone_text text;
begin
    select * into p from public.time_polls where id = p_poll for update;
    if not found or p.status = 'cancelled' then
        raise exception 'This poll isn''t available.' using hint = '2ci';
    end if;
    select * into o from public.time_poll_options where id = p_option and poll_id = p_poll;
    if not found then
        raise exception 'That time isn''t part of this poll.' using hint = '2ci';
    end if;
    select * into c from public.cohorts where id = p.cohort_id;

    if p.purpose = 'new' then
        -- 0011's trigger announces it to the same group.
        insert into public.events (kind, title, details, starts_at, ends_at, time_zone, place, address, video_url,
                                   for_everyone, rsvp_enabled, status, is_sample, published_at, created_by)
        values (p.kind, p.title, p.note, o.starts_at, o.starts_at + make_interval(mins => p.duration_minutes), o.time_zone,
                p.place, p.address, p.video_url, p.for_everyone, true, 'draft', p.is_sample, null, p.created_by)
        returning * into e;
        insert into public.event_audiences (event_id, cohort_id, area, council, member_profile_id)
        select e.id, a.cohort_id, a.area, a.council, a.member_profile_id
        from public.time_poll_audiences a where a.poll_id = p_poll;
        update public.events set status = 'published', published_at = now() where id = e.id;
        update public.time_polls set status = 'picked', picked_option_id = o.id, event_id = e.id where id = p_poll;
        return e.id;
    end if;

    if p.purpose = 'move' then
        select * into e from public.events where id = p.event_id for update;
        if not found then
            raise exception 'The call this poll was moving is gone.' using hint = '2ci';
        end if;
        -- 0011's trigger tells everyone the new time.
        update public.events
        set starts_at = o.starts_at,
            ends_at = case when e.ends_at is null then null else o.starts_at + (e.ends_at - e.starts_at) end,
            time_zone = o.time_zone,
            series_override = (e.series_id is not null) or e.series_override,
            status = case when e.status = 'cancelled' then 'published' else e.status end
        where id = e.id;
        update public.time_polls set status = 'picked', picked_option_id = o.id where id = p_poll;
        return e.id;
    end if;

    -- Pattern: update the cohort's running series, or start one.
    select * into s from public.event_series where cohort_id = p.cohort_id and is_active for update;
    if found then
        update public.event_series
        set week_of_month = o.week_of_month, weekday = o.weekday, local_time = o.local_time,
            time_zone = o.time_zone, starts_on = greatest(starts_on, current_date)
        where id = s.id;
    else
        insert into public.event_series (cohort_id, title, week_of_month, weekday, local_time, time_zone, starts_on)
        values (p.cohort_id, 'Cohort ' || c.number || ' monthly call', o.week_of_month, o.weekday, o.local_time,
                o.time_zone, current_date)
        returning * into s;
    end if;
    perform public.sync_event_series(s.id);
    update public.time_polls set status = 'picked', picked_option_id = o.id where id = p_poll;

    select * into first_call from public.events
    where series_id = s.id and starts_at > now() and status = 'published'
    order by starts_at limit 1;

    weekday_name := (array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[o.weekday + 1];
    week_name := case o.week_of_month when 1 then '1st' when 2 then '2nd' when 3 then '3rd' when 4 then '4th' else 'Last' end;
    time_text := to_char(timestamp '2000-01-01' + o.local_time, 'FMHH12:MI AM');
    zone_text := case o.time_zone when 'America/New_York' then 'ET' when 'America/Chicago' then 'CT'
                                  when 'America/Denver' then 'MT' when 'America/Phoenix' then 'MT'
                                  when 'America/Los_Angeles' then 'PT' else '' end;

    -- The series makes its calls quietly, so the cohort hears it here, once.
    insert into public.push_outbox (member_profile_id, topic, title, body, event_id)
    select m.id, 'events',
           public.push_snippet('Set: ' || s.title, 80),
           public.push_snippet(week_name || ' ' || weekday_name || ' of the month, ' || time_text || ' ' || zone_text
               || case when first_call.id is not null then '. First one ' || public.event_when(first_call) || '.' else '.' end),
           first_call.id
    from public.member_profiles m
    where m.id = any (public.time_poll_recipients(p_poll, false))
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and not exists (
          select 1 from public.notification_preferences np
          where np.member_profile_id = m.id and np.type = 'events' and not np.push_enabled
      );
    return first_call.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on function public.time_poll_option_first_call() from public, anon, authenticated;
revoke execute on function public.time_poll_asks(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.can_see_time_poll(uuid) from public, anon;
grant execute on function public.can_see_time_poll(uuid) to authenticated;
revoke execute on function public.answer_time_poll(uuid, uuid[]) from public, anon;
grant execute on function public.answer_time_poll(uuid, uuid[]) to authenticated;

do $$
declare
    fn text;
begin
    foreach fn in array array[
        'public.time_poll_recipients(uuid, boolean)',
        'public.queue_time_poll_push(uuid, text, text, boolean)',
        'public.open_time_poll(uuid)',
        'public.nudge_time_poll(uuid)',
        'public.pick_time_poll(uuid, uuid)'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
        execute format('grant execute on function %s to service_role', fn);
    end loop;
end
$$;

notify pgrst, 'reload schema';

commit;
