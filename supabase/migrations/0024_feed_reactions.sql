-- 0024: Reactions on feed posts and replies (asked for by Mark, 20 Dec 2026).
--
-- Run this AFTER 0023_council_space.sql.
--
-- Mark's decisions:
--   1. A fixed set of five: 👏 clap, 💡 idea, 🙌 raise, ❤️ heart, 😂 laugh.
--      A member can add any or all of them to a post or a reply, and take
--      them back. Members see who reacted, not just a count.
--   2. Reactions work on posts and on replies, in the main feed and in
--      cohort and Council spaces. Whoever can read a post can react to it
--      and see its reactions.
--   3. The author hears about it in one bundled push ("Dana Smith and
--      2 others reacted to your post"), not one push per reaction. At most
--      one every 3 hours, in the member's daytime only, with its own switch
--      in Settings ("Reactions").
--
-- PostgREST note: feed_reactions has its own single-column primary key, so it
-- is never treated as a join table between feed_posts, feed_replies, and
-- member_profiles. Existing embeds (and builds already on phones) are not
-- made ambiguous by it.

do $$
begin
    if to_regprocedure('public.member_in_space(uuid, uuid)') is null then
        raise exception 'Run 0023_council_space.sql before 0024_feed_reactions.sql.';
    end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

create table public.feed_reactions (
    id uuid primary key default gen_random_uuid(),
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    -- Exactly one of these is set.
    post_id uuid references public.feed_posts (id) on delete cascade,
    reply_id uuid references public.feed_replies (id) on delete cascade,
    kind text not null check (kind in ('clap', 'idea', 'raise', 'heart', 'laugh')),
    -- The app's write helpers read created_at back to confirm a save.
    created_at timestamptz not null default now(),
    constraint feed_reactions_one_target check ((post_id is null) <> (reply_id is null))
);

-- One of each kind per member per post or reply.
create unique index feed_reactions_post_unique on public.feed_reactions (post_id, member_profile_id, kind)
    where post_id is not null;
create unique index feed_reactions_reply_unique on public.feed_reactions (reply_id, member_profile_id, kind)
    where reply_id is not null;
create index feed_reactions_member_idx on public.feed_reactions (member_profile_id);
create index feed_reactions_created_idx on public.feed_reactions (created_at);

-- ---------------------------------------------------------------------------
-- 2. Who can see and add them
-- ---------------------------------------------------------------------------
-- The subqueries run with the caller's rights, so they only find posts and
-- replies the caller can already read (cohort privacy, the sample network).

alter table public.feed_reactions enable row level security;
revoke all on public.feed_reactions from anon, authenticated;
grant select, insert, delete on public.feed_reactions to authenticated;

create policy feed_reactions_read on public.feed_reactions for select to authenticated
using (
    (post_id is not null and exists (select 1 from public.feed_posts p where p.id = feed_reactions.post_id))
    or (reply_id is not null and exists (select 1 from public.feed_replies r where r.id = feed_reactions.reply_id))
);

create policy feed_reactions_insert on public.feed_reactions for insert to authenticated
with check (
    member_profile_id = public.current_profile_id()
    and public.is_active_member()
    and public.has_permission('feed.reply')
    and (
        (post_id is not null and exists (select 1 from public.feed_posts p where p.id = feed_reactions.post_id))
        or (reply_id is not null and exists (select 1 from public.feed_replies r where r.id = feed_reactions.reply_id))
    )
);

-- Members take back their own reactions. A deleted post or reply takes its
-- reactions with it.
create policy feed_reactions_delete on public.feed_reactions for delete to authenticated
using (member_profile_id = public.current_profile_id());

-- The app's one call: add or take back one reaction. Runs with the caller's
-- rights, so the policies above apply. Adding one that's already there, or
-- taking back one that isn't, is not an error.
create or replace function public.set_reaction(p_post uuid, p_reply uuid, p_kind text, p_on boolean)
returns void
language plpgsql security invoker
set search_path = public
as $$
begin
    if p_on then
        insert into public.feed_reactions (member_profile_id, post_id, reply_id, kind)
        values (public.current_profile_id(), p_post, p_reply, p_kind)
        on conflict do nothing;
    else
        delete from public.feed_reactions
        where member_profile_id = public.current_profile_id()
          and kind = p_kind
          and post_id is not distinct from p_post
          and reply_id is not distinct from p_reply;
    end if;
end;
$$;

revoke execute on function public.set_reaction(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.set_reaction(uuid, uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The bundled push
-- ---------------------------------------------------------------------------

alter table public.notification_preferences drop constraint notification_preferences_type_valid;
alter table public.notification_preferences add constraint notification_preferences_type_valid
    check (type in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                    'event_reminders', 'polls', 'new_members', 'what_you_missed', 'council_posts',
                    'reactions'));
alter table public.push_outbox drop constraint push_outbox_topic_check;
alter table public.push_outbox add constraint push_outbox_topic_check
    check (topic in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                     'event_reminders', 'polls', 'new_members', 'what_you_missed', 'council_posts',
                     'reactions'));

alter table public.member_push_settings add column last_reactions_at timestamptz;

-- Nothing from before this migration is pushed.
insert into public.app_settings (key, value) values ('reactions_since', to_jsonb(now()))
on conflict (key) do nothing;

-- 'clap' -> 👏, in the app's order.
create or replace function public.reaction_emoji(p_kind text)
returns text
language sql immutable
set search_path = ''
as $$
    select case p_kind
        when 'clap' then '👏'
        when 'idea' then '💡'
        when 'raise' then '🙌'
        when 'heart' then '❤️'
        when 'laugh' then '😂'
        else ''
    end;
$$;

-- Runs every 5 minutes. For each author with new reactions from others:
-- waits until nobody has reacted for 10 minutes (or the first one is an hour
-- old), so a burst becomes one push. At most one every 3 hours, 8 AM to 8 PM
-- in the author's own time. Reactions more than a day old are never pushed,
-- so turning the switch back on doesn't bring up old ones.
create or replace function public.queue_reaction_pushes()
returns int
language plpgsql security definer
set search_path = public
as $$
declare
    r record;
    since timestamptz := coalesce(
        (select (value #>> '{}')::timestamptz from public.app_settings where key = 'reactions_since'), now());
    total int := 0;
begin
    for r in
        select m.id, m.is_sample, s.last_reactions_at
        from public.member_profiles m
        left join public.member_push_settings s on s.member_profile_id = m.id
        where m.is_active
          and (s.last_reactions_at is null or s.last_reactions_at < now() - interval '3 hours')
          and public.push_reachable(m.id)
          and public.push_topic_on(m.id, 'reactions')
          and public.is_daytime_for(m.id)
    loop
        declare
            names text[];
            emojis text;
            post_ids uuid[];
            on_posts int;
            on_replies int;
            newest timestamptz;
            oldest timestamptz;
            one_post public.feed_posts;
            what text;
            title text;
            body text;
        begin
            with t as (
                select x.kind, x.created_at, who.id as who_id, who.name,
                       coalesce(x.post_id, rp.post_id) as in_post,
                       x.reply_id is not null as on_reply,
                       coalesce(x.post_id, x.reply_id) as target
                from public.feed_reactions x
                left join public.feed_posts p on p.id = x.post_id
                left join public.feed_replies rp on rp.id = x.reply_id
                join public.member_profiles who on who.id = x.member_profile_id
                where coalesce(p.author_profile_id, rp.author_profile_id) = r.id
                  and x.member_profile_id <> r.id
                  and who.is_active and who.is_sample = r.is_sample
                  and x.created_at > greatest(coalesce(r.last_reactions_at, since), since, now() - interval '1 day')
            )
            select
                (select array_agg(a.name order by a.first_at)
                 from (select t.name, min(t.created_at) as first_at from t group by t.who_id, t.name) a),
                (select string_agg(public.reaction_emoji(k.kind), ' ' order by k.ord)
                 from (select distinct t.kind,
                              array_position(array['clap', 'idea', 'raise', 'heart', 'laugh'], t.kind) as ord
                       from t) k),
                (select array_agg(distinct t.in_post) from t),
                (select count(distinct t.target) from t where not t.on_reply),
                (select count(distinct t.target) from t where t.on_reply),
                (select max(t.created_at) from t),
                (select min(t.created_at) from t)
            into names, emojis, post_ids, on_posts, on_replies, newest, oldest;

            if names is null then continue; end if;
            -- Still coming in: wait, unless the first one has waited an hour.
            if newest > now() - interval '10 minutes' and oldest > now() - interval '1 hour' then
                continue;
            end if;

            what := case
                when on_posts > 0 and on_replies > 0 then
                    'your ' || case when on_posts = 1 then 'post' else 'posts' end
                    || ' and ' || case when on_replies = 1 then 'reply' else 'replies' end
                when on_posts > 1 then 'your posts'
                when on_posts = 1 then 'your post'
                when on_replies > 1 then 'your replies'
                else 'your reply'
            end;
            title := public.name_list(names) || ' reacted to ' || what;

            if cardinality(post_ids) = 1 then
                select * into one_post from public.feed_posts where id = post_ids[1];
                body := emojis || ' · “' || public.push_snippet(one_post.title, 70) || '”';
            else
                body := emojis || ' across ' || cardinality(post_ids) || ' conversations';
            end if;

            insert into public.member_push_settings (member_profile_id, last_reactions_at) values (r.id, now())
            on conflict (member_profile_id) do update set last_reactions_at = now();
            insert into public.push_outbox (member_profile_id, topic, title, body, post_id, cohort_id, interruption_level)
            values (r.id, 'reactions', public.push_snippet(title, 80), public.push_snippet(body),
                    one_post.id, one_post.cohort_id, 'passive');
            total := total + 1;
        end;
    end loop;
    return total;
end;
$$;

-- Same as 0020, plus reactions.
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
    perform public.queue_reaction_pushes();
end;
$$;

-- Same as 0023; opens of reaction pushes count too.
create or replace function public.record_push_open(p_topic text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
    if public.current_profile_id() is null then return; end if;
    if p_topic not in ('new_posts', 'replies', 'cohort_posts', 'announcements', 'events', 'one_on_ones',
                       'event_reminders', 'polls', 'new_members', 'what_you_missed', 'council_posts',
                       'reactions') then
        return;
    end if;
    insert into public.push_open_counts (opened_on, topic, opens)
    values ((now() at time zone 'America/New_York')::date, p_topic, 1)
    on conflict (opened_on, topic) do update set opens = least(public.push_open_counts.opens + 1, 100000);
end;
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
        'public.queue_reaction_pushes()',
        'public.run_scheduled_pushes()'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
        execute format('grant execute on function %s to service_role', fn);
    end loop;
end
$$;
