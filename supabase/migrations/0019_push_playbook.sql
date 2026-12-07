-- 0019: The push playbook, batch 1 (approved by Mark, 7 Dec 2026).
--
-- What changes:
--   1. Each member's time zone (sent by the phone) and their choice for
--      main-feed posts: every post as it happens (default) or one daily
--      summary at a time they pick.
--   2. Apple's urgency levels on every push (passive, active, time-sensitive)
--      and a category, so event pushes can carry Going / Can't make it
--      buttons and video calls a Join button.
--   3. Replies reach everyone in the conversation, not only the post's
--      author, and any conversation can be muted.
--   4. Event reminders: "Are you coming?" 3 days out to anyone who hasn't
--      answered, the day before and 1 hour before to those going.
--   5. Find a time: polls get their own switch, a "closes tomorrow" reminder
--      to anyone who hasn't answered, and a "ready to pick" push to the admin
--      who made the poll.
--   6. New members: one quiet push a day at most, naming who joined.
--   7. Push opens, counted per day and type. No member is recorded.
--
-- Overnight is left to each phone (Sleep Focus, Do Not Disturb). Pushes the
-- system schedules itself only go out between 8 AM and 8 PM in the member's
-- own time.

-- ---------------------------------------------------------------------------
-- 1. Time zone and delivery choice
-- ---------------------------------------------------------------------------

create table public.member_push_settings (
    member_profile_id uuid primary key references public.member_profiles (id) on delete cascade,
    -- From the phone, e.g. America/Chicago. Null until a recent build opens.
    time_zone text,
    -- Main-feed posts: as they happen, or one summary a day.
    post_delivery text not null default 'live' check (post_delivery in ('live', 'summary')),
    summary_time time not null default '08:00',
    last_summary_at timestamptz,
    last_new_members_at timestamptz,
    updated_at timestamptz not null default now()
);

alter table public.member_push_settings enable row level security;
revoke all on public.member_push_settings from anon, authenticated;
grant select on public.member_push_settings to authenticated;
create policy member_push_settings_own on public.member_push_settings for select to authenticated
    using (member_profile_id = public.current_profile_id());

create trigger member_push_settings_updated_at before update on public.member_push_settings
for each row execute function public.set_updated_at();

-- Nothing that happened before this migration is pushed as "new".
insert into public.app_settings (key, value) values ('push_playbook_since', to_jsonb(now()))
on conflict (key) do nothing;

-- The phone's zone wins; else the state's main zone; else Eastern.
create or replace function public.member_time_zone(p_profile uuid)
returns text
language sql stable security definer
set search_path = public
as $$
    select coalesce(
        (select s.time_zone from public.member_push_settings s where s.member_profile_id = p_profile),
        (select case upper(btrim(m.state))
            when 'WA' then 'America/Los_Angeles' when 'OR' then 'America/Los_Angeles'
            when 'CA' then 'America/Los_Angeles' when 'NV' then 'America/Los_Angeles'
            when 'AZ' then 'America/Phoenix'
            when 'MT' then 'America/Denver' when 'ID' then 'America/Denver' when 'WY' then 'America/Denver'
            when 'UT' then 'America/Denver' when 'CO' then 'America/Denver' when 'NM' then 'America/Denver'
            when 'ND' then 'America/Chicago' when 'SD' then 'America/Chicago' when 'NE' then 'America/Chicago'
            when 'KS' then 'America/Chicago' when 'OK' then 'America/Chicago' when 'TX' then 'America/Chicago'
            when 'MN' then 'America/Chicago' when 'IA' then 'America/Chicago' when 'MO' then 'America/Chicago'
            when 'AR' then 'America/Chicago' when 'LA' then 'America/Chicago' when 'WI' then 'America/Chicago'
            when 'IL' then 'America/Chicago' when 'MS' then 'America/Chicago' when 'AL' then 'America/Chicago'
            when 'TN' then 'America/Chicago'
            when 'AK' then 'America/Anchorage' when 'HI' then 'Pacific/Honolulu'
            end
         from public.member_profiles m where m.id = p_profile),
        'America/New_York');
$$;

-- The member's wall clock right now.
create or replace function public.member_local_now(p_profile uuid)
returns timestamp
language sql stable security definer
set search_path = public
as $$ select now() at time zone public.member_time_zone(p_profile) $$;

-- 8:00 AM to 7:59 PM in the member's own time.
create or replace function public.is_daytime_for(p_profile uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$ select extract(hour from public.member_local_now(p_profile)) between 8 and 19 $$;

-- The app calls this each time it opens.
create or replace function public.set_my_time_zone(p_time_zone text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
begin
    if me is null then return; end if;
    if not exists (select 1 from pg_timezone_names where name = p_time_zone) then
        raise exception 'Unknown time zone' using errcode = 'invalid_parameter_value';
    end if;
    insert into public.member_push_settings (member_profile_id, time_zone) values (me, p_time_zone)
    on conflict (member_profile_id) do update set time_zone = excluded.time_zone
    where member_push_settings.time_zone is distinct from excluded.time_zone;
end;
$$;

-- Settings: every post as it happens, or one summary a day at p_time.
create or replace function public.set_my_post_delivery(p_delivery text, p_time time default '08:00')
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
begin
    if me is null or not public.is_active_member() then
        raise exception 'Only active members can change this' using errcode = 'insufficient_privilege';
    end if;
    if p_delivery not in ('live', 'summary') then
        raise exception 'Choose live or summary' using errcode = 'invalid_parameter_value';
    end if;
    insert into public.member_push_settings (member_profile_id, post_delivery, summary_time, last_summary_at)
    values (me, p_delivery, coalesce(p_time, '08:00'), now())
    on conflict (member_profile_id) do update
        set post_delivery = excluded.post_delivery,
            summary_time = excluded.summary_time,
            -- Switching to the summary starts it from now, not from long ago.
            last_summary_at = case when member_push_settings.post_delivery = 'summary'
                                   then member_push_settings.last_summary_at else now() end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. New push types, urgency, and buttons
-- ---------------------------------------------------------------------------

alter table public.notification_preferences drop constraint notification_preferences_type_valid;
alter table public.notification_preferences add constraint notification_preferences_type_valid
    check (type in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                    'event_reminders', 'polls', 'new_members'));
alter table public.push_outbox drop constraint push_outbox_topic_check;
alter table public.push_outbox add constraint push_outbox_topic_check
    check (topic in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                     'event_reminders', 'polls', 'new_members'));

-- Polls used to ride on the Events switch. Anyone who turned Events off keeps
-- polls off too.
insert into public.notification_preferences (member_profile_id, type, push_enabled)
select member_profile_id, 'polls', false from public.notification_preferences
where type = 'events' and not push_enabled
on conflict do nothing;

-- Apple's urgency levels. Time sensitive only for something within the hour.
alter table public.push_outbox
    add column interruption_level text not null default 'active'
        check (interruption_level in ('passive', 'active', 'time-sensitive')),
    -- event_rsvp: Going / Can't make it buttons. event_join: a Join button.
    add column category text check (category in ('event_rsvp', 'event_join')),
    -- Opens this member's profile (one new member).
    add column member_id uuid references public.member_profiles (id) on delete cascade;

-- Is this member's switch for a topic on? No row means on.
create or replace function public.push_topic_on(p_profile uuid, p_topic text)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select not exists (
        select 1 from public.notification_preferences np
        where np.member_profile_id = p_profile and np.type = p_topic and not np.push_enabled);
$$;

-- An active member with a phone registered.
create or replace function public.push_reachable(p_profile uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (select 1 from public.member_profiles m where m.id = p_profile and m.is_active)
       and exists (select 1 from public.device_tokens d where d.member_profile_id = p_profile);
$$;

-- ---------------------------------------------------------------------------
-- 3. Conversations: replies to everyone in them, and muting
-- ---------------------------------------------------------------------------

create table public.conversation_mutes (
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    post_id uuid not null references public.feed_posts (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (member_profile_id, post_id)
);

alter table public.conversation_mutes enable row level security;
revoke all on public.conversation_mutes from anon, authenticated;
grant select, insert, delete on public.conversation_mutes to authenticated;
create policy conversation_mutes_read on public.conversation_mutes for select to authenticated
    using (member_profile_id = public.current_profile_id());
create policy conversation_mutes_insert on public.conversation_mutes for insert to authenticated
    with check (member_profile_id = public.current_profile_id() and public.is_active_member());
create policy conversation_mutes_delete on public.conversation_mutes for delete to authenticated
    using (member_profile_id = public.current_profile_id());

-- Same rules as before, plus: main-feed posts skip members who chose the
-- daily summary, and replies skip anyone who muted that conversation.
create or replace function public.queue_push(
    recipients uuid[], author uuid, p_topic text, p_title text, p_body text, p_post uuid, p_cohort uuid
)
returns void
language sql security definer
set search_path = public
as $$
    insert into public.push_outbox (member_profile_id, topic, title, body, post_id, cohort_id)
    select m.id, p_topic, public.push_snippet(p_title, 80), public.push_snippet(p_body), p_post, p_cohort
    from public.member_profiles m
    where m.id = any (recipients)
      and m.id is distinct from author
      and m.is_active
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and public.push_topic_on(m.id, p_topic)
      and not (p_topic = 'new_posts' and exists (
          select 1 from public.member_push_settings s
          where s.member_profile_id = m.id and s.post_delivery = 'summary'))
      and not (p_topic = 'replies' and p_post is not null and exists (
          select 1 from public.conversation_mutes cm
          where cm.member_profile_id = m.id and cm.post_id = p_post));
$$;

-- The post's author and everyone who has replied, except the person replying.
create or replace function public.queue_reply_push()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    post public.feed_posts;
    replier text;
    people uuid[];
begin
    select * into post from public.feed_posts where id = new.post_id;
    select name into replier from public.member_profiles where id = new.author_profile_id;
    select array_agg(distinct x) into people from (
        select post.author_profile_id as x
        union
        select r.author_profile_id from public.feed_replies r where r.post_id = post.id
    ) t;
    perform public.queue_push(people, new.author_profile_id, 'replies',
        coalesce(replier, 'Someone') || ' replied to “' || public.push_snippet(post.title, 60) || '”',
        new.body, post.id, post.cohort_id);
    return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Events: buttons, urgency, and reminders
-- ---------------------------------------------------------------------------

-- 0011's push, now with Going / Can't make it buttons, and time sensitive
-- when the change is to an event starting within the hour.
create or replace function public.queue_event_push()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    push_title text;
    push_body text;
    who uuid[];
    soon boolean;
    old_start timestamptz := case when tg_op = 'UPDATE' then old.starts_at end;
begin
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

    -- Within the hour, either the old time or the new one.
    soon := tg_op = 'UPDATE' and push_title not like 'New event:%'
        and least(new.starts_at, coalesce(old_start, new.starts_at)) < now() + interval '1 hour';

    who := public.event_audience_ids(new.id);
    insert into public.push_outbox (member_profile_id, topic, title, body, event_id, cohort_id, interruption_level, category)
    select m.id, 'events', public.push_snippet(push_title, 80), public.push_snippet(push_body), new.id, null,
           case when soon then 'time-sensitive' else 'active' end,
           case when new.status = 'published' and new.rsvp_enabled then 'event_rsvp' end
    from public.member_profiles m
    where m.id = any (who)
      and m.is_active
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and public.push_topic_on(m.id, 'events');
    return null;
end;
$$;

-- One row per reminder sent, so nothing goes twice.
create table public.push_reminders_sent (
    kind text not null,
    subject_id uuid not null,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    sent_at timestamptz not null default now(),
    primary key (kind, subject_id, member_profile_id)
);

alter table public.push_reminders_sent enable row level security;
revoke all on public.push_reminders_sent from anon, authenticated;

-- "6:30 PM CT", or "6:30 PM" when the zone has no short name we use.
create or replace function public.event_clock(e public.events)
returns text
language sql stable
set search_path = public
as $$
    select to_char(e.starts_at at time zone e.time_zone, 'FMHH12:MI AM')
        || case e.time_zone
               when 'America/New_York' then ' ET' when 'America/Chicago' then ' CT'
               when 'America/Denver' then ' MT' when 'America/Phoenix' then ' MT'
               when 'America/Los_Angeles' then ' PT' else '' end;
$$;

-- Queues one reminder per member in `who`, skipping anyone already reminded.
create or replace function public.queue_event_reminder(
    e public.events, p_kind text, who uuid[], p_title text, p_body text, p_level text, p_category text
)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    n int;
begin
    with fresh as (
        insert into public.push_reminders_sent (kind, subject_id, member_profile_id)
        select p_kind, e.id, x from unnest(who) x
        on conflict do nothing
        returning member_profile_id
    )
    insert into public.push_outbox (member_profile_id, topic, title, body, event_id, interruption_level, category, url)
    select f.member_profile_id, 'event_reminders', public.push_snippet(p_title, 80), public.push_snippet(p_body),
           e.id, p_level, p_category, case when p_category = 'event_join' then e.video_url end
    from fresh f;
    get diagnostics n = row_count;
    return n;
end;
$$;

-- Runs every 5 minutes.
--   Are you coming?  3 days out, to the audience with no answer yet
--   Day before       about 24 hours out, to those going
--   1 hour before    to those going; time sensitive; video calls get Join
-- Events without RSVP remind their whole audience, minus anyone who said they
-- can't make it. All-day events skip the 1-hour reminder.
create or replace function public.queue_event_reminders()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    e public.events;
    who uuid[];
    total int := 0;
    has_video boolean;
begin
    for e in
        select * from public.events
        where status = 'published' and starts_at > now() and starts_at < now() + interval '3 days'
    loop
        has_video := e.video_url <> '';

        -- Are you coming? Not for events announced inside the 3 days, which
        -- just had their own push, and not to admins, who see every event.
        if e.rsvp_enabled and e.starts_at < now() + interval '3 days' and e.starts_at > now() + interval '30 hours'
           and coalesce(e.published_at, e.created_at) < e.starts_at - interval '3 days' then
            select array_agg(m.id) into who
            from public.member_profiles m
            where m.id = any (public.event_audience_ids(e.id))
              and m.id is distinct from e.created_by
              and m.role <> 'admin'
              and public.push_reachable(m.id)
              and public.push_topic_on(m.id, 'event_reminders')
              and public.is_daytime_for(m.id)
              and not exists (select 1 from public.event_rsvps r where r.event_id = e.id and r.member_profile_id = m.id);
            if who is not null then
                total := total + public.queue_event_reminder(e, 'coming', who,
                    public.event_short_day(e) || ': ' || e.title,
                    'Are you coming? Let everyone know.',
                    'active', 'event_rsvp');
            end if;
        end if;

        -- Day before: from 26 to 12 hours out, at the first daytime moment.
        if e.starts_at < now() + interval '26 hours' and e.starts_at > now() + interval '12 hours' then
            select array_agg(m.id) into who
            from public.member_profiles m
            where m.id = any (public.event_attendee_ids(e))
              and public.push_reachable(m.id)
              and public.push_topic_on(m.id, 'event_reminders')
              and public.is_daytime_for(m.id);
            if who is not null then
                total := total + public.queue_event_reminder(e, 'day_before', who,
                    'Tomorrow: ' || e.title,
                    case when e.all_day then public.event_when(e) else public.event_clock(e) end
                        || case when e.place <> '' then ' · ' || e.place
                                when has_video then ' · Video call' else '' end,
                    'active', null);
            end if;
        end if;

        -- An hour before.
        if not e.all_day and e.starts_at <= now() + interval '60 minutes' and e.starts_at > now() + interval '20 minutes' then
            select array_agg(m.id) into who
            from public.member_profiles m
            where m.id = any (public.event_attendee_ids(e))
              and public.push_reachable(m.id)
              and public.push_topic_on(m.id, 'event_reminders');
            if who is not null then
                total := total + public.queue_event_reminder(e, 'hour_before', who,
                    'Starting at ' || public.event_clock(e) || ': ' || e.title,
                    case when has_video then 'Tap Join when you''re ready.'
                         when e.place <> '' then e.place
                         else 'See you there.' end,
                    'time-sensitive', case when has_video then 'event_join' end);
            end if;
        end if;
    end loop;
    return total;
end;
$$;

-- "Thursday" within the week, else "Thu 15 Jan", in the event's own zone.
create or replace function public.event_short_day(e public.events)
returns text
language sql stable
set search_path = public
as $$
    select case when e.starts_at < now() + interval '6 days'
                then trim(to_char(e.starts_at at time zone e.time_zone, 'FMDay'))
                else to_char(e.starts_at at time zone e.time_zone, 'Dy FMDD Mon') end;
$$;

-- Who a reminder is for: those going, or for events without RSVP, the whole
-- audience except anyone who said they can't make it. Admins can see every
-- event, so without RSVP they're only reminded of events aimed at them.
create or replace function public.event_attendee_ids(e public.events)
returns uuid[]
language sql stable security definer
set search_path = public
as $$
    select case when e.rsvp_enabled then
        (select coalesce(array_agg(r.member_profile_id), '{}') from public.event_rsvps r
         where r.event_id = e.id and r.response = 'going'
           and public.event_is_for(e.id, r.member_profile_id))
    else
        (select coalesce(array_agg(x), '{}') from unnest(public.event_audience_ids(e.id)) x
         join public.member_profiles m on m.id = x
         where (m.role <> 'admin' or e.for_everyone or exists (
                    select 1 from public.event_audiences a
                    where a.event_id = e.id
                      and (a.member_profile_id = x
                           or exists (select 1 from public.member_cohorts mc
                                      where mc.member_profile_id = x and mc.cohort_id = a.cohort_id))))
           and not exists (select 1 from public.event_rsvps r
                           where r.event_id = e.id and r.member_profile_id = x and r.response = 'not_going'))
    end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Find a time
-- ---------------------------------------------------------------------------

alter table public.time_polls add column ready_notified_at timestamptz;

-- 0018's poll pushes, now under their own Polls switch.
create or replace function public.queue_time_poll_push(p_poll uuid, p_title text, p_body text, only_unanswered boolean)
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    n int;
begin
    insert into public.push_outbox (member_profile_id, topic, title, body, poll_id)
    select m.id, 'polls', public.push_snippet(p_title, 80), public.push_snippet(p_body), p_poll
    from public.member_profiles m
    where m.id = any (public.time_poll_recipients(p_poll, only_unanswered))
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and public.push_topic_on(m.id, 'polls');
    get diagnostics n = row_count;
    return n;
end;
$$;

-- Runs every 5 minutes.
--   Closes tomorrow  the day before closing, from 10 AM their time, to anyone
--                    who hasn't answered (not if Mark nudged in the last 20 hours)
--   Ready to pick    to the admin who made it, once everyone has answered or
--                    the poll has closed
create or replace function public.queue_poll_reminders()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    p public.time_polls;
    who uuid[];
    total int := 0;
    n int;
    asked int;
    answered int;
    best_label text;
    best_count int;
    today_et date := (now() at time zone 'America/New_York')::date;
begin
    for p in select * from public.time_polls where status = 'open' loop
        -- Closes tomorrow.
        if p.closes_on >= today_et and (p.last_nudged_at is null or p.last_nudged_at < now() - interval '20 hours') then
            select array_agg(m.id) into who
            from public.member_profiles m
            where m.id = any (public.time_poll_recipients(p.id, true))
              and public.push_reachable(m.id)
              and public.push_topic_on(m.id, 'polls')
              and public.member_local_now(m.id)::date = p.closes_on - 1
              and extract(hour from public.member_local_now(m.id)) between 10 and 19;
            if who is not null then
                with fresh as (
                    insert into public.push_reminders_sent (kind, subject_id, member_profile_id)
                    select 'poll_closing', p.id, x from unnest(who) x
                    on conflict do nothing
                    returning member_profile_id
                )
                insert into public.push_outbox (member_profile_id, topic, title, body, poll_id)
                select f.member_profile_id, 'polls', public.push_snippet('Closes tomorrow: ' || p.title, 80),
                       'Tap the times that work for you.', p.id
                from fresh f;
                get diagnostics n = row_count;
                total := total + n;
            end if;
        end if;

        -- Ready to pick.
        if p.ready_notified_at is null and p.created_by is not null and not p.is_sample then
            asked := cardinality(public.time_poll_recipients(p.id, false));
            answered := asked - cardinality(public.time_poll_recipients(p.id, true));
            if asked > 0 and (answered = asked or p.closes_on < today_et)
               and public.is_daytime_for(p.created_by) then
                select to_char(o.starts_at at time zone o.time_zone, 'Dy FMDD Mon'), count(v.member_profile_id)
                into best_label, best_count
                from public.time_poll_options o
                left join public.time_poll_votes v on v.option_id = o.id
                where o.poll_id = p.id
                group by o.id, o.starts_at, o.time_zone, o.position
                order by count(v.member_profile_id) desc, o.position
                limit 1;
                update public.time_polls set ready_notified_at = now() where id = p.id;
                if public.push_reachable(p.created_by) and public.push_topic_on(p.created_by, 'polls') then
                    insert into public.push_outbox (member_profile_id, topic, title, body, url)
                    values (p.created_by, 'polls',
                        public.push_snippet('Ready to pick: ' || p.title, 80),
                        answered || ' of ' || asked || ' answered.'
                            || case when coalesce(best_count, 0) > 0
                                    then ' ' || best_label || ' works for ' || best_count || '.' else '' end,
                        'https://admin.the2ci.com/events/polls/' || p.id);
                    total := total + 1;
                end if;
            end if;
        end if;
    end loop;
    return total;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. New members and the daily summary
-- ---------------------------------------------------------------------------

-- "Amber Kraft", "Amber Kraft and Derek Kastner", "Amber Kraft, Derek
-- Kastner, and 3 others".
create or replace function public.name_list(names text[])
returns text
language sql immutable
set search_path = ''
as $$
    select case coalesce(cardinality(names), 0)
        when 0 then ''
        when 1 then names[1]
        when 2 then names[1] || ' and ' || names[2]
        when 3 then names[1] || ', ' || names[2] || ', and ' || names[3]
        else names[1] || ', ' || names[2] || ', and ' || (cardinality(names) - 2) || ' others'
    end;
$$;

-- Runs every 5 minutes. From noon their time, once a day at most, a quiet push
-- naming members who finished joining since the last one.
create or replace function public.queue_new_member_pushes()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    r record;
    since timestamptz := (select (value #>> '{}')::timestamptz from public.app_settings where key = 'push_playbook_since');
    total int := 0;
begin
    for r in
        select m.id, m.is_sample,
               greatest(coalesce(s.last_new_members_at, since), coalesce(m.onboarding_completed_at, since), since) as floor_at
        from public.member_profiles m
        left join public.member_push_settings s on s.member_profile_id = m.id
        where m.is_active and m.onboarding_completed_at is not null
          and (s.last_new_members_at is null or s.last_new_members_at < now() - interval '20 hours')
          and public.push_reachable(m.id)
          and public.push_topic_on(m.id, 'new_members')
          and extract(hour from public.member_local_now(m.id)) between 12 and 19
    loop
        declare
            names text[];
            first_id uuid;
        begin
            select array_agg(j.name order by j.onboarding_completed_at), (array_agg(j.id order by j.onboarding_completed_at))[1]
            into names, first_id
            from public.member_profiles j
            where j.is_active and j.id <> r.id and j.is_sample = r.is_sample
              and j.onboarding_completed_at > r.floor_at;
            if names is null then continue; end if;

            insert into public.member_push_settings (member_profile_id, last_new_members_at) values (r.id, now())
            on conflict (member_profile_id) do update set last_new_members_at = now();
            insert into public.push_outbox (member_profile_id, topic, title, body, member_id, interruption_level)
            values (r.id, 'new_members',
                public.push_snippet(public.name_list(names) || ' joined 2CI', 80),
                case when cardinality(names) = 1 then 'Say hello.' else 'Say hello in the directory.' end,
                case when cardinality(names) = 1 then first_id end,
                'passive');
            total := total + 1;
        end;
    end loop;
    return total;
end;
$$;

-- Runs every 5 minutes. Members who chose the summary get one quiet push at
-- their time, naming who posted in the main feed since the last one. Nothing
-- new, no push.
create or replace function public.queue_post_summaries()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    r record;
    total int := 0;
begin
    for r in
        select s.member_profile_id as id, s.last_summary_at, m.is_sample
        from public.member_push_settings s
        join public.member_profiles m on m.id = s.member_profile_id
        where s.post_delivery = 'summary'
          and m.is_active
          and public.member_local_now(m.id)::time >= s.summary_time
          and (s.last_summary_at is null
               or (s.last_summary_at at time zone public.member_time_zone(m.id))::date < public.member_local_now(m.id)::date)
    loop
        declare
            names text[];
            titles text[];
            ids uuid[];
        begin
            update public.member_push_settings set last_summary_at = now() where member_profile_id = r.id;

            select array_agg(a.name order by a.first_at), array_agg(a.title order by a.first_at), array_agg(a.post_id order by a.first_at)
            into names, titles, ids
            from (
                select au.name, min(p.created_at) as first_at,
                       (array_agg(p.title order by p.created_at))[1] as title,
                       (array_agg(p.id order by p.created_at))[1] as post_id
                from public.feed_posts p
                join public.member_profiles au on au.id = p.author_profile_id
                where p.cohort_id is null
                  and p.type::text <> 'announcement'
                  and p.author_profile_id <> r.id
                  and au.is_sample = r.is_sample
                  and p.created_at > coalesce(r.last_summary_at, now() - interval '1 day')
                group by au.id, au.name
            ) a;
            if names is null or not public.push_reachable(r.id) or not public.push_topic_on(r.id, 'new_posts') then
                continue;
            end if;

            insert into public.push_outbox (member_profile_id, topic, title, body, post_id, interruption_level)
            values (r.id, 'new_posts', 'New on 2CI',
                public.push_snippet(case when cardinality(names) = 1 then names[1] || ': ' || titles[1]
                                         else public.name_list(names) || ' posted.' end),
                case when cardinality(ids) = 1 then ids[1] end,
                'passive');
            total := total + 1;
        end;
    end loop;
    return total;
end;
$$;

-- Every 5 minutes: summaries, reminders, poll pushes, new members.
create or replace function public.run_scheduled_pushes()
returns void
language plpgsql security definer
set search_path = public
as $$
begin
    perform public.queue_post_summaries();
    perform public.queue_event_reminders();
    perform public.queue_poll_reminders();
    perform public.queue_new_member_pushes();
end;
$$;

do $$
begin
    if to_regnamespace('cron') is not null then
        perform cron.unschedule('2ci-scheduled-pushes') where exists (select 1 from cron.job where jobname = '2ci-scheduled-pushes');
        perform cron.schedule('2ci-scheduled-pushes', '*/5 * * * *', 'select public.run_scheduled_pushes()');
    end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 7. Push opens, counted per day and type
-- ---------------------------------------------------------------------------

create table public.push_open_counts (
    opened_on date not null,
    topic text not null,
    opens int not null default 0,
    primary key (opened_on, topic)
);

alter table public.push_open_counts enable row level security;
revoke all on public.push_open_counts from anon, authenticated;
grant select on public.push_open_counts to authenticated;
create policy push_open_counts_admin on public.push_open_counts for select to authenticated
    using (public.is_admin());

create or replace function public.record_push_open(p_topic text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
    if public.current_profile_id() is null then return; end if;
    if p_topic not in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                       'event_reminders', 'polls', 'new_members') then
        return;
    end if;
    insert into public.push_open_counts (opened_on, topic, opens)
    values ((now() at time zone 'America/New_York')::date, p_topic, 1)
    on conflict (opened_on, topic) do update set opens = least(public.push_open_counts.opens + 1, 100000);
end;
$$;

-- For the portal's Overview: pushes sent and opened per type over the last
-- p_days New York days. Sample-network pushes aren't counted.
create or replace function public.push_stats(p_days int default 28)
returns table (topic text, sent bigint, opened bigint)
language sql stable security definer
set search_path = public
as $$
    with since as (select (now() at time zone 'America/New_York')::date - (p_days - 1) as d),
    s as (
        select o.topic, count(*) as n
        from public.push_outbox o
        join public.member_profiles m on m.id = o.member_profile_id and not m.is_sample
        where o.sent_at is not null
          and (o.sent_at at time zone 'America/New_York')::date >= (select d from since)
        group by o.topic
    ),
    op as (
        select c.topic, sum(c.opens) as n from public.push_open_counts c
        where c.opened_on >= (select d from since) group by c.topic
    )
    select coalesce(s.topic, op.topic), coalesce(s.n, 0), coalesce(op.n, 0)::bigint
    from s full join op on op.topic = s.topic;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

do $$
declare
    fn text;
begin
    foreach fn in array array[
        'public.set_my_time_zone(text)',
        'public.set_my_post_delivery(text, time)',
        'public.record_push_open(text)'
    ] loop
        execute format('revoke execute on function %s from public, anon', fn);
        execute format('grant execute on function %s to authenticated', fn);
    end loop;

    foreach fn in array array[
        'public.member_time_zone(uuid)',
        'public.member_local_now(uuid)',
        'public.is_daytime_for(uuid)',
        'public.push_topic_on(uuid, text)',
        'public.push_reachable(uuid)',
        'public.queue_push(uuid[], uuid, text, text, text, uuid, uuid)',
        'public.queue_event_reminder(public.events, text, uuid[], text, text, text, text)',
        'public.queue_event_reminders()',
        'public.event_attendee_ids(public.events)',
        'public.queue_time_poll_push(uuid, text, text, boolean)',
        'public.queue_poll_reminders()',
        'public.queue_new_member_pushes()',
        'public.queue_post_summaries()',
        'public.run_scheduled_pushes()',
        'public.push_stats(int)'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
        execute format('grant execute on function %s to service_role', fn);
    end loop;
end
$$;
