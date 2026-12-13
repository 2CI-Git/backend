-- 0020: The push playbook, batch 3 (Mark, 13 Dec 2026).
--
-- What changes:
--   1. "What you missed": a member who hasn't been in the app for a while
--      gets one quiet push naming who posted since their last visit, plus
--      their next event if one is coming up. At most once a month, never to
--      admins, never when nothing was posted, and only between noon and 8 PM
--      their time. Mark sets the number of days in the portal (default 14,
--      0 turns it off). Members can switch it off in Settings.
--   2. The portal's push counts only count pushes that reached a phone.
--      Before this, a push that failed for good (a dead phone token, say)
--      counted as sent.

-- ---------------------------------------------------------------------------
-- 1. What you missed
-- ---------------------------------------------------------------------------

alter table public.notification_preferences drop constraint notification_preferences_type_valid;
alter table public.notification_preferences add constraint notification_preferences_type_valid
    check (type in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                    'event_reminders', 'polls', 'new_members', 'what_you_missed'));
alter table public.push_outbox drop constraint push_outbox_topic_check;
alter table public.push_outbox add constraint push_outbox_topic_check
    check (topic in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                     'event_reminders', 'polls', 'new_members', 'what_you_missed'));

insert into public.app_settings (key, value) values ('what_you_missed_days', '14'::jsonb)
on conflict (key) do nothing;

alter table public.member_push_settings add column last_missed_at timestamptz;

-- Runs every 5 minutes. Names who posted (main feed and the member's own
-- cohorts) since the member's last real visit, e.g. "Since you were last in:
-- Amber, Derek, and 2 others posted. Dallas dinner is Thursday."
create or replace function public.queue_what_you_missed()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    n_days int := coalesce((select (value #>> '{}')::int from public.app_settings where key = 'what_you_missed_days'), 0);
    since timestamptz := (select (value #>> '{}')::timestamptz from public.app_settings where key = 'push_playbook_since');
    r record;
    total int := 0;
begin
    if n_days <= 0 then return 0; end if;

    for r in
        select m.id, m.is_sample,
               greatest(coalesce(m.last_active_at, m.onboarding_completed_at), since) as seen_at
        from public.member_profiles m
        left join public.member_push_settings s on s.member_profile_id = m.id
        where m.is_active
          and m.role <> 'admin'
          and m.onboarding_completed_at is not null
          and coalesce(m.last_active_at, m.onboarding_completed_at) < now() - make_interval(days => n_days)
          and (s.last_missed_at is null or s.last_missed_at < now() - interval '30 days')
          and public.push_reachable(m.id)
          and public.push_topic_on(m.id, 'what_you_missed')
          and extract(hour from public.member_local_now(m.id)) between 12 and 19
    loop
        declare
            names text[];
            ids uuid[];
            next_event public.events;
            body text;
        begin
            select array_agg(a.name order by a.n desc, a.last_at desc), array_agg(a.post_id order by a.n desc, a.last_at desc)
            into names, ids
            from (
                select au.name, count(*) as n, max(p.created_at) as last_at,
                       (array_agg(p.id order by p.created_at desc))[1] as post_id
                from public.feed_posts p
                join public.member_profiles au on au.id = p.author_profile_id
                where p.author_profile_id <> r.id
                  and au.is_sample = r.is_sample
                  and p.created_at > r.seen_at
                  and (p.cohort_id is null
                       or exists (select 1 from public.member_cohorts mc
                                  where mc.member_profile_id = r.id and mc.cohort_id = p.cohort_id))
                group by au.id, au.name
            ) a;
            if names is null then continue; end if;

            -- Their next event in the coming two weeks, unless they said
            -- they can't make it.
            select e.* into next_event
            from public.events e
            where e.status = 'published'
              and e.starts_at > now() and e.starts_at < now() + interval '14 days'
              and public.event_is_for(e.id, r.id)
              and not exists (select 1 from public.event_rsvps x
                              where x.event_id = e.id and x.member_profile_id = r.id and x.response = 'not_going')
            order by e.starts_at
            limit 1;

            body := 'Since you were last in: ' || public.name_list(names) || ' posted.';
            if next_event.id is not null then
                body := body || ' ' || next_event.title || ' is ' || public.event_short_day(next_event) || '.';
            end if;

            insert into public.member_push_settings (member_profile_id, last_missed_at) values (r.id, now())
            on conflict (member_profile_id) do update set last_missed_at = now();
            insert into public.push_outbox (member_profile_id, topic, title, body, post_id, interruption_level)
            values (r.id, 'what_you_missed', 'What you missed',
                public.push_snippet(body, 178),
                case when cardinality(ids) = 1 then ids[1] end,
                'passive');
            total := total + 1;
        end;
    end loop;
    return total;
end;
$$;

-- Every 5 minutes: summaries, reminders, poll pushes, new members, catch-ups.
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
    perform public.queue_what_you_missed();
end;
$$;

create or replace function public.record_push_open(p_topic text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
    if public.current_profile_id() is null then return; end if;
    if p_topic not in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                       'event_reminders', 'polls', 'new_members', 'what_you_missed') then
        return;
    end if;
    insert into public.push_open_counts (opened_on, topic, opens)
    values ((now() at time zone 'America/New_York')::date, p_topic, 1)
    on conflict (opened_on, topic) do update set opens = least(public.push_open_counts.opens + 1, 100000);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Count only pushes that reached a phone
-- ---------------------------------------------------------------------------

-- Set by the portal when it finishes with a push: true if at least one of the
-- member's phones took it. Null on pushes finished before this migration.
alter table public.push_outbox add column delivered boolean;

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
          -- Older rows have no flag: count them only if nothing went wrong.
          and coalesce(o.delivered, o.last_error is null)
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

revoke execute on function public.record_push_open(text) from public, anon;
grant execute on function public.record_push_open(text) to authenticated;

do $$
declare
    fn text;
begin
    foreach fn in array array[
        'public.queue_what_you_missed()',
        'public.run_scheduled_pushes()',
        'public.push_stats(int)'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
        execute format('grant execute on function %s to service_role', fn);
    end loop;
end
$$;
