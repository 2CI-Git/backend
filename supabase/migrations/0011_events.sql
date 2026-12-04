-- 0011: events, RSVPs, monthly cohort calls, and 1:1s with Mark.
--
-- Mark (4 Dec 2026) moved events before launch:
--   * Network events of any kind (a cohort's sessions, Open Circle, area
--     dinners, the Back Room), each one added by hand in the portal.
--   * Each event is for any mix of: everyone, cohorts, metro areas, Council,
--     and named members.
--   * Members RSVP Going or Can't make it, and see who else is going.
--   * Every cohort has a monthly video call on a fixed pattern (say, the
--     second Tuesday at noon Eastern). Mark can move or cancel one month, and
--     the cohort hears about it.
--   * Members see their upcoming 1:1s with Mark (synced from his Calendly by
--     the portal) and get one friendly nudge after a stretch with none. Mark
--     sets the stretch in the portal.
--
-- Monthly calls are stored as ordinary events, made ahead from each cohort's
-- pattern, so the app has one list to read and one month can change on its
-- own.

begin;

-- ---------------------------------------------------------------------------
-- 1. Events
-- ---------------------------------------------------------------------------

create table public.event_series (
    id uuid primary key default gen_random_uuid(),
    cohort_id uuid not null references public.cohorts (id) on delete cascade,
    title text not null check (length(btrim(title)) between 1 and 120),
    -- 1-4 for the first to fourth, -1 for the last.
    week_of_month int not null check (week_of_month in (1, 2, 3, 4, -1)),
    -- 0 Sunday to 6 Saturday.
    weekday int not null check (weekday between 0 and 6),
    local_time time not null,
    duration_minutes int not null default 60 check (duration_minutes between 15 and 480),
    time_zone text not null default 'America/New_York',
    video_url text not null default '' check (video_url = '' or video_url ~* '^https://'),
    starts_on date not null default current_date,
    ends_on date,
    is_active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (ends_on is null or ends_on >= starts_on)
);

create unique index event_series_one_per_cohort on public.event_series (cohort_id) where is_active;

create table public.events (
    id uuid primary key default gen_random_uuid(),
    kind text not null default 'other'
        check (kind in ('cohort_session', 'cohort_call', 'open_circle', 'dinner', 'gathering', 'other')),
    title text not null check (length(btrim(title)) between 1 and 120),
    details text not null default '' check (length(details) <= 4000),
    starts_at timestamptz not null,
    ends_at timestamptz,
    -- Times show in the event's own zone ("6:30 PM CT"), since a dinner in
    -- Dallas happens at Dallas time wherever the member is.
    time_zone text not null default 'America/New_York',
    all_day boolean not null default false,
    place text not null default '' check (length(place) <= 200),
    address text not null default '' check (length(address) <= 300),
    video_url text not null default '' check (video_url = '' or video_url ~* '^https://'),
    for_everyone boolean not null default true,
    rsvp_enabled boolean not null default true,
    status text not null default 'draft' check (status in ('draft', 'published', 'cancelled')),
    series_id uuid references public.event_series (id) on delete set null,
    series_month date,
    -- True once Mark changes one month of a series by hand, so remaking the
    -- series never undoes his change.
    series_override boolean not null default false,
    is_sample boolean not null default false,
    published_at timestamptz,
    created_by uuid references public.member_profiles (id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (ends_at is null or ends_at >= starts_at),
    check ((series_id is null) = (series_month is null))
);

create index events_upcoming_idx on public.events (starts_at) where status <> 'draft';
create unique index events_series_month on public.events (series_id, series_month) where series_id is not null;

-- Who an event is for, beyond "everyone". One kind per row.
create table public.event_audiences (
    id uuid primary key default gen_random_uuid(),
    event_id uuid not null references public.events (id) on delete cascade,
    cohort_id uuid references public.cohorts (id) on delete cascade,
    area text,
    council boolean not null default false,
    member_profile_id uuid references public.member_profiles (id) on delete cascade,
    check (num_nonnulls(cohort_id, area, member_profile_id) + council::int = 1)
);

create index event_audiences_event_idx on public.event_audiences (event_id);

create table public.event_rsvps (
    event_id uuid not null references public.events (id) on delete cascade,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    response text not null check (response in ('going', 'not_going')),
    updated_at timestamptz not null default now(),
    primary key (event_id, member_profile_id)
);

create trigger event_series_updated_at before update on public.event_series
for each row execute function public.set_updated_at();
create trigger events_updated_at before update on public.events
for each row execute function public.set_updated_at();

-- Can this member see this event? Admins see every published event too.
create or replace function public.event_is_for(p_event uuid, p_profile uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.events e
        join public.member_profiles m on m.id = p_profile
        where e.id = p_event
          and e.status <> 'draft'
          and m.is_active
          and e.is_sample = m.is_sample
          and (
              m.role = 'admin'
              or e.for_everyone
              or exists (
                  select 1 from public.event_audiences a
                  where a.event_id = e.id
                    and (a.cohort_id = m.cohort_id
                         or (a.area is not null and a.area <> '' and a.area = m.area)
                         or (a.council and m.role = 'council')
                         or a.member_profile_id = m.id)
              )
          )
    );
$$;

create or replace function public.can_see_event(p_event uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select public.event_is_for(p_event, public.current_profile_id());
$$;

alter table public.event_series enable row level security;
alter table public.events enable row level security;
alter table public.event_audiences enable row level security;
alter table public.event_rsvps enable row level security;

revoke all on public.event_series, public.events, public.event_audiences, public.event_rsvps from anon, authenticated;

-- Members read events meant for them; the portal writes with the secret key.
grant select on public.events to authenticated;
create policy events_read on public.events for select to authenticated
    using (public.can_see_event(id));

-- RSVPs: anyone who can see the event sees who's going, and members set
-- their own answer.
grant select, insert, update, delete on public.event_rsvps to authenticated;
create policy event_rsvps_read on public.event_rsvps for select to authenticated
    using (public.can_see_event(event_id) and public.in_viewers_world(member_profile_id));
create policy event_rsvps_insert on public.event_rsvps for insert to authenticated
    with check (member_profile_id = public.current_profile_id() and public.can_see_event(event_id)
                and exists (select 1 from public.events e where e.id = event_id and e.rsvp_enabled and e.status = 'published'));
create policy event_rsvps_update on public.event_rsvps for update to authenticated
    using (member_profile_id = public.current_profile_id())
    with check (member_profile_id = public.current_profile_id() and public.can_see_event(event_id)
                and exists (select 1 from public.events e where e.id = event_id and e.rsvp_enabled and e.status = 'published'));
create policy event_rsvps_delete on public.event_rsvps for delete to authenticated
    using (member_profile_id = public.current_profile_id());

create trigger event_rsvps_updated_at before update on public.event_rsvps
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Monthly cohort calls
-- ---------------------------------------------------------------------------

-- The date of the nth (or last) weekday in a month.
create or replace function public.nth_weekday(p_month date, p_week int, p_weekday int)
returns date
language sql immutable
set search_path = ''
as $$
    select case when p_week > 0 then
        first_day + ((p_weekday - extract(dow from first_day)::int + 7) % 7) + (p_week - 1) * 7
    else
        last_day - ((extract(dow from last_day)::int - p_weekday + 7) % 7)
    end
    from (select date_trunc('month', p_month)::date as first_day,
                 (date_trunc('month', p_month) + interval '1 month - 1 day')::date as last_day) d;
$$;

-- Makes (or refreshes) a series' calls from this month through `months_ahead`
-- months. Months Mark changed by hand are left alone, and so are past ones.
-- Calls made this way are published quietly: the cohort hears about a call
-- only when it moves or is cancelled.
create or replace function public.sync_event_series(p_series uuid, months_ahead int default 6)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    s public.event_series;
    c public.cohorts;
    m date;
    d date;
    starts timestamptz;
begin
    select * into s from public.event_series where id = p_series;
    if not found then return; end if;
    -- Changing the pattern moves many calls at once. Mark tells the cohort
    -- himself (a post) rather than everyone getting a push per month.
    perform set_config('twoci.quiet_events', 'on', true);
    select * into c from public.cohorts where id = s.cohort_id;

    -- Future calls that no longer fit (series stopped, or ended earlier)
    -- go away, unless Mark changed them by hand.
    delete from public.events e
    where e.series_id = s.id and not e.series_override and e.starts_at > now()
      and (not s.is_active or (s.ends_on is not null and e.series_month > s.ends_on));

    if not s.is_active then return; end if;

    for m in
        select generate_series(date_trunc('month', greatest(s.starts_on, current_date)),
                               date_trunc('month', current_date) + make_interval(months => months_ahead),
                               interval '1 month')::date
    loop
        d := public.nth_weekday(m, s.week_of_month, s.weekday);
        continue when d < s.starts_on or (s.ends_on is not null and d > s.ends_on);
        starts := (d + s.local_time) at time zone s.time_zone;
        continue when starts < now();

        insert into public.events (kind, title, starts_at, ends_at, time_zone, video_url,
                                   for_everyone, rsvp_enabled, status, series_id, series_month,
                                   is_sample, published_at)
        values ('cohort_call', s.title, starts, starts + make_interval(mins => s.duration_minutes), s.time_zone,
                s.video_url, false, true, 'published', s.id, m, coalesce(c.is_sample, false), now())
        on conflict (series_id, series_month) where series_id is not null do update
            set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
                time_zone = excluded.time_zone, video_url = excluded.video_url
            where not events.series_override and events.starts_at > now();
    end loop;

    insert into public.event_audiences (event_id, cohort_id)
    select e.id, s.cohort_id from public.events e
    where e.series_id = s.id
      and not exists (select 1 from public.event_audiences a where a.event_id = e.id and a.cohort_id = s.cohort_id);
    perform set_config('twoci.quiet_events', 'off', true);
end;
$$;

create or replace function public.sync_all_event_series()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    sid uuid;
begin
    for sid in select id from public.event_series loop
        perform public.sync_event_series(sid);
    end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Pushes for events
-- ---------------------------------------------------------------------------
-- New topics, both on unless a member switches them off:
--   events      a new event for you, or one you can see moved or was cancelled
--   one_on_ones the occasional nudge to book time with Mark

alter table public.notification_preferences drop constraint notification_preferences_type_valid;
alter table public.notification_preferences add constraint notification_preferences_type_valid
    check (type in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones'));
alter table public.push_outbox drop constraint push_outbox_topic_check;
alter table public.push_outbox add constraint push_outbox_topic_check
    check (topic in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones'));

-- A push can open an event, or a web page (the nudge opens Mark's Calendly).
alter table public.push_outbox add column event_id uuid references public.events (id) on delete cascade;
alter table public.push_outbox add column url text;

create or replace function public.event_audience_ids(p_event uuid)
returns uuid[]
language sql stable security definer
set search_path = public
as $$
    select coalesce(array_agg(m.id), '{}')
    from public.member_profiles m
    where public.event_is_for(p_event, m.id);
$$;

-- "Tue 13 Jan, 12:00 PM ET" in the event's own zone. US zones read the way
-- people say them (ET, CT, MT, PT); anything else uses the zone's own short
-- name.
create or replace function public.event_when(e public.events)
returns text
language sql stable
set search_path = public
as $$
    select case when e.all_day
        then to_char(e.starts_at at time zone e.time_zone, 'Dy FMDD Mon')
        else to_char(e.starts_at at time zone e.time_zone, 'Dy FMDD Mon, FMHH12:MI AM') || ' ' ||
            case e.time_zone
                when 'America/New_York' then 'ET'
                when 'America/Chicago' then 'CT'
                when 'America/Denver' then 'MT'
                when 'America/Phoenix' then 'MT'
                when 'America/Los_Angeles' then 'PT'
                else coalesce((select abbrev from pg_timezone_names where name = e.time_zone), '')
            end
    end;
$$;

create or replace function public.queue_event_push()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    push_title text;
    push_body text;
    who uuid[];
begin
    -- Only events still ahead, and never the quiet monthly calls when they
    -- are first made.
    if new.starts_at < now() or current_setting('twoci.quiet_events', true) = 'on' then
        return null;
    end if;

    if tg_op = 'INSERT' then
        if new.status <> 'published' or new.series_id is not null then return null; end if;
        push_title := 'New event: ' || new.title;
    elsif new.status = 'published' and old.status = 'draft' then
        push_title := 'New event: ' || new.title;
    elsif new.status = 'cancelled' and old.status = 'published' then
        push_title := 'Cancelled: ' || new.title;
    elsif new.status = 'published' and old.status = 'published' and new.starts_at <> old.starts_at then
        push_title := 'New time: ' || new.title;
    else
        return null;
    end if;

    push_body := public.event_when(new)
        || case when new.place <> '' then ' · ' || new.place
                when new.video_url <> '' then ' · Video call' else '' end;
    if new.status = 'cancelled' then
        push_body := 'It was set for ' || public.event_when(old) || '.';
    end if;

    who := public.event_audience_ids(new.id);
    insert into public.push_outbox (member_profile_id, topic, title, body, event_id, cohort_id)
    select m.id, 'events', public.push_snippet(push_title, 80), public.push_snippet(push_body), new.id, null
    from public.member_profiles m
    where m.id = any (who)
      and m.is_active
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and not exists (
          select 1 from public.notification_preferences np
          where np.member_profile_id = m.id and np.type = 'events' and not np.push_enabled
      );
    return null;
end;
$$;

create trigger events_queue_push after insert or update of status, starts_at on public.events
for each row execute function public.queue_event_push();

-- ---------------------------------------------------------------------------
-- 4. 1:1s with Mark (from Calendly) and the nudge
-- ---------------------------------------------------------------------------

-- Settings Mark changes in the portal.
create table public.app_settings (
    key text primary key,
    value jsonb not null,
    updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to authenticated;
-- Only the booking link is readable by members; the rest is portal-only.
create policy app_settings_read on public.app_settings for select to authenticated
    using (key in ('one_on_one_booking_url') and public.is_active_member());

insert into public.app_settings (key, value) values
    ('one_on_one_booking_url', to_jsonb('https://calendly.com/mark-zvgg/2ci-coaching-session'::text)),
    -- Days without a 1:1 before the nudge. 0 turns the nudge off.
    ('one_on_one_nudge_days', '90'::jsonb),
    -- Nobody is nudged for time before the nudge existed.
    ('one_on_one_nudge_since', to_jsonb(current_date));

-- Synced from Calendly by the portal. Matched to members by email.
create table public.one_on_ones (
    calendly_uri text primary key,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    starts_at timestamptz not null,
    ends_at timestamptz not null,
    status text not null check (status in ('active', 'canceled')),
    join_url text not null default '',
    reschedule_url text not null default '',
    cancel_url text not null default '',
    synced_at timestamptz not null default now()
);

create index one_on_ones_member_idx on public.one_on_ones (member_profile_id, starts_at);

alter table public.one_on_ones enable row level security;
revoke all on public.one_on_ones from anon, authenticated;
grant select on public.one_on_ones to authenticated;
create policy one_on_ones_own on public.one_on_ones for select to authenticated
    using (member_profile_id = public.current_profile_id());

create table public.one_on_one_nudges (
    id bigint generated always as identity primary key,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    sent_at timestamptz not null default now()
);

alter table public.one_on_one_nudges enable row level security;
revoke all on public.one_on_one_nudges from anon, authenticated;

-- Once a day: members with no 1:1 booked ahead, none in the last N days, and
-- no nudge in the last N days get one push. Tapping it opens Mark's Calendly.
-- Admins and the sample network are never nudged.
create or replace function public.queue_one_on_one_nudges()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    n_days int := coalesce((select (value #>> '{}')::int from public.app_settings where key = 'one_on_one_nudge_days'), 0);
    since date := coalesce((select (value #>> '{}')::date from public.app_settings where key = 'one_on_one_nudge_since'), current_date);
    link text := (select value #>> '{}' from public.app_settings where key = 'one_on_one_booking_url');
    queued int;
begin
    if n_days <= 0 or coalesce(link, '') = '' then
        return 0;
    end if;

    with due as (
        select m.id
        from public.member_profiles m
        where m.is_active and not m.is_sample and m.role <> 'admin'
          and m.user_id is not null
          and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
          and not exists (
              select 1 from public.notification_preferences np
              where np.member_profile_id = m.id and np.type = 'one_on_ones' and not np.push_enabled)
          and not exists (
              select 1 from public.one_on_ones o
              where o.member_profile_id = m.id and o.status = 'active'
                and o.starts_at > now() - make_interval(days => n_days))
          and not exists (
              select 1 from public.one_on_one_nudges x
              where x.member_profile_id = m.id and x.sent_at > now() - make_interval(days => n_days))
          and greatest(since, coalesce(m.onboarding_completed_at::date, since)) <= current_date - n_days
    ), sent as (
        insert into public.one_on_one_nudges (member_profile_id) select id from due returning member_profile_id
    )
    insert into public.push_outbox (member_profile_id, topic, title, body, url)
    select s.member_profile_id, 'one_on_ones', 'Time for a catch-up?',
           'It’s been a while since your last 1:1 with Mark. Grab a time that works for you.', link
    from sent s;
    get diagnostics queued = row_count;
    return queued;
end;
$$;

-- Asks the portal to pull Mark's Calendly. Same secret and host as the push
-- sender; does nothing locally or before the Vault secrets exist.
create or replace function public.kick_calendly_sync()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    drain_url text;
    drain_secret text;
begin
    if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
        return;
    end if;
    execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_drain_url'$q$ into drain_url;
    execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_drain_secret'$q$ into drain_secret;
    if drain_url is null or drain_secret is null then
        return;
    end if;
    execute $q$select net.http_post(url := replace($1, '/api/push/drain', '/api/calendly/sync'), body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || $2),
        timeout_milliseconds := 10000)$q$
    using drain_url, drain_secret;
end;
$$;

-- The app calls this after a member comes back from booking, so the new 1:1
-- shows up within seconds. At most once a minute per member.
create table public.calendly_sync_requests (
    member_profile_id uuid primary key references public.member_profiles (id) on delete cascade,
    requested_at timestamptz not null default now()
);
alter table public.calendly_sync_requests enable row level security;
revoke all on public.calendly_sync_requests from anon, authenticated;

create or replace function public.request_one_on_one_sync()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
begin
    if me is null then return; end if;
    if exists (select 1 from public.calendly_sync_requests
               where member_profile_id = me and requested_at > now() - interval '1 minute') then
        return;
    end if;
    insert into public.calendly_sync_requests (member_profile_id) values (me)
    on conflict (member_profile_id) do update set requested_at = now();
    perform public.kick_calendly_sync();
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Scheduled jobs
-- ---------------------------------------------------------------------------

do $$
begin
    if to_regnamespace('cron') is not null then
        perform cron.unschedule(j) from unnest(array['2ci-event-series', '2ci-calendly-sync', '2ci-one-on-one-nudges']) j
        where exists (select 1 from cron.job where jobname = j);
        -- Make next months' calls each night.
        perform cron.schedule('2ci-event-series', '10 7 * * *', 'select public.sync_all_event_series()');
        -- Pull Mark's Calendly every 15 minutes.
        perform cron.schedule('2ci-calendly-sync', '*/15 * * * *', 'select public.kick_calendly_sync()');
        -- Nudges at 10 AM Eastern (15:00 UTC; 11 AM during daylight time).
        perform cron.schedule('2ci-one-on-one-nudges', '0 15 * * *', 'select public.queue_one_on_one_nudges()');
    end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 6. The sample network
-- ---------------------------------------------------------------------------

create policy sample_world on public.event_rsvps as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

do $$
declare
    fn text;
begin
    foreach fn in array array[
        'public.can_see_event(uuid)',
        'public.request_one_on_one_sync()'
    ] loop
        execute format('revoke execute on function %s from public, anon', fn);
        execute format('grant execute on function %s to authenticated', fn);
    end loop;

    foreach fn in array array[
        'public.event_is_for(uuid, uuid)',
        'public.event_audience_ids(uuid)',
        'public.sync_event_series(uuid, int)',
        'public.sync_all_event_series()',
        'public.queue_one_on_one_nudges()',
        'public.kick_calendly_sync()'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
        execute format('grant execute on function %s to service_role', fn);
    end loop;

    execute 'revoke execute on function public.queue_event_push() from public, anon, authenticated';
end
$$;

commit;
