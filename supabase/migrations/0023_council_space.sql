-- 0023: The Council's own space (Mark, 14 Dec 2026).
--
-- Council members get a private space like a cohort's: they see each other,
-- post to each other, and get pushed about each other's posts. Admins can
-- look in and post, as they can in every cohort space.
--
-- How: the Council is one row in cohorts with kind = 'council' and no number.
-- Who is in it follows the role: everyone whose role is 'council'. Nobody is
-- added to member_cohorts for it, so app builds from before this (which list
-- spaces from member_cohorts) never see it, and the portal's cohort pickers
-- leave it out. Its posts are feed_posts with cohort_id = the Council row, so
-- they stay out of everyone's main feed, old builds included.
--
-- Pushes: a Council post reaches every Council member but its author, under a
-- new setting of its own, council_posts ("Council posts"). An announcement
-- posted to the Council reaches the Council and the sender, like a cohort one.

-- ---------------------------------------------------------------------------
-- 1. The Council row
-- ---------------------------------------------------------------------------

alter table public.cohorts
    add column kind text not null default 'cohort'
        constraint cohorts_kind_valid check (kind in ('cohort', 'council'));

alter table public.cohorts alter column number drop not null;
alter table public.cohorts add constraint cohorts_number_by_kind
    check ((kind = 'cohort') = (number is not null));

-- One Council per world (real, and the sample network if it ever gets one).
create unique index cohorts_one_council on public.cohorts (is_sample) where kind = 'council';

insert into public.cohorts (name, kind, status, is_sample)
values ('Council', 'council', 'active', false)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Who is in a space
-- ---------------------------------------------------------------------------

-- Is this member in this space? A cohort: they're in member_cohorts for it.
-- The Council: their role is council.
create or replace function public.member_in_space(p_profile uuid, p_cohort uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1 from public.member_cohorts mc
        where mc.member_profile_id = p_profile and mc.cohort_id = p_cohort
    ) or exists (
        select 1 from public.cohorts c
        join public.member_profiles m on m.id = p_profile
        where c.id = p_cohort and c.kind = 'council'
          and m.role = 'council' and m.is_sample = c.is_sample
    );
$$;

revoke execute on function public.member_in_space(uuid, uuid) from public, anon, authenticated;

-- Is the signed-in member in this space? Used by the feed_posts policies
-- (0014), so Council members can read and post in the Council space.
create or replace function public.in_my_cohort(p_cohort uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1 from public.member_profiles m
        where m.user_id = auth.uid() and m.is_active
          and public.member_in_space(m.id, p_cohort)
    );
$$;

revoke execute on function public.in_my_cohort(uuid) from public, anon;
grant execute on function public.in_my_cohort(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Pushes
-- ---------------------------------------------------------------------------

alter table public.notification_preferences drop constraint notification_preferences_type_valid;
alter table public.notification_preferences add constraint notification_preferences_type_valid
    check (type in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                    'event_reminders', 'polls', 'new_members', 'what_you_missed', 'council_posts'));
alter table public.push_outbox drop constraint push_outbox_topic_check;
alter table public.push_outbox add constraint push_outbox_topic_check
    check (topic in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                     'event_reminders', 'polls', 'new_members', 'what_you_missed', 'council_posts'));

-- Same as 0014, plus the Council: its posts go to every Council member (in
-- the author's world) under council_posts.
create or replace function public.queue_post_push()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    author_name text;
    author_sample boolean;
    space public.cohorts;
    recipients uuid[];
begin
    select name, is_sample into author_name, author_sample
    from public.member_profiles where id = new.author_profile_id;
    author_sample := coalesce(author_sample, false);

    if new.cohort_id is not null then
        select * into space from public.cohorts where id = new.cohort_id;
        if space.kind = 'council' then
            select array_agg(m.id) into recipients
            from public.member_profiles m
            where m.role = 'council' and m.is_active and m.is_sample = author_sample;
        else
            select array_agg(m.id) into recipients
            from public.member_cohorts mc
            join public.member_profiles m on m.id = mc.member_profile_id
            where mc.cohort_id = new.cohort_id and m.is_sample = author_sample;
        end if;
        if new.type::text = 'announcement' then
            perform public.queue_push(recipients || new.author_profile_id, null, 'announcements',
                new.title, new.body, new.id, new.cohort_id);
        elsif space.kind = 'council' then
            perform public.queue_push(recipients, new.author_profile_id, 'council_posts',
                coalesce(author_name, 'Someone') || ' in the Council', new.title, new.id, new.cohort_id);
        else
            perform public.queue_push(recipients, new.author_profile_id, 'cohort_posts',
                coalesce(author_name, 'Someone') || ' in Cohort ' || space.number, new.title, new.id, new.cohort_id);
        end if;
    else
        select array_agg(id) into recipients from public.member_profiles where is_sample = author_sample;
        if new.type::text = 'announcement' then
            perform public.queue_push(recipients, null, 'announcements',
                new.title, new.body, new.id, null);
        else
            perform public.queue_push(recipients, new.author_profile_id, 'new_posts',
                coalesce(author_name, 'Someone') || ' posted', new.title, new.id, null);
        end if;
    end if;
    return null;
end;
$$;

-- Same as 0020; push opens from Council pushes count too.
create or replace function public.record_push_open(p_topic text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
    if public.current_profile_id() is null then return; end if;
    if p_topic not in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                       'event_reminders', 'polls', 'new_members', 'what_you_missed', 'council_posts') then
        return;
    end if;
    insert into public.push_open_counts (opened_on, topic, opens)
    values ((now() at time zone 'America/New_York')::date, p_topic, 1)
    on conflict (opened_on, topic) do update set opens = least(public.push_open_counts.opens + 1, 100000);
end;
$$;

-- Same as 0020; "What you missed" also names people who posted in the
-- Council space, for Council members.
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
                  and (p.cohort_id is null or public.member_in_space(r.id, p.cohort_id))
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

-- Same as 0019, but a reply in a cohort or Council space only reaches people
-- who can still read it (still in that space, or an admin). Someone who
-- leaves the Council stops hearing about its conversations.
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
    ) t
    where post.cohort_id is null
       or public.member_in_space(x, post.cohort_id)
       or exists (select 1 from public.member_profiles m where m.id = x and m.role = 'admin');
    perform public.queue_push(people, new.author_profile_id, 'replies',
        coalesce(replier, 'Someone') || ' replied to “' || public.push_snippet(post.title, 60) || '”',
        new.body, post.id, post.cohort_id);
    return null;
end;
$$;
