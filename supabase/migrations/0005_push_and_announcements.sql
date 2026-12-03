-- 0005_push_and_announcements.sql
--
-- Push notifications for v1, and announcements Mark writes in the portal.
--
--   1. Device tokens: each phone registers itself after sign-in.
--   2. Push outbox: database triggers queue a push when something happens
--      that a member asked to hear about (v1 scope):
--        - an announcement to everyone      -> every active member (announcements)
--        - any post in a cohort space       -> that cohort (cohort_posts, or
--                                              announcements for an announcement)
--        - a reply to your post             -> you (replies)
--      A member's switches in Settings are respected; no row means on. Nobody
--      is pushed about their own post or reply.
--   3. Announcements: drafts and scheduled announcements from the portal.
--      Publishing one creates a normal feed post (type announcement, to
--      everyone or one cohort), which queues the pushes like any other post.
--   4. A once-a-minute job publishes scheduled announcements that are due and
--      asks the portal to send queued pushes. The portal holds the Apple key.
--
-- The job reads two Vault secrets, set once by hand (never in this file):
--   push_drain_url     https://admin.the2ci.com/api/push/drain
--   push_drain_secret  a long random string, also set in Vercel
-- Until both exist the job does nothing, so applying this early is safe.
--
-- No member data changes. Runs once, in one transaction.

begin;

-- pg_cron and pg_net are Supabase extensions. The local test database
-- doesn't have them, so create them only where they exist.
do $$
begin
    if exists (select 1 from pg_available_extensions where name = 'pg_net') then
        create extension if not exists pg_net with schema extensions;
    end if;
    if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
        create extension if not exists pg_cron;
    end if;
end
$$;

-- ---------------------------------------------------------------------------
-- 1. Device tokens
-- ---------------------------------------------------------------------------

create table public.device_tokens (
    token text primary key check (token ~ '^[0-9a-f]{32,200}$'),
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    environment text not null check (environment in ('sandbox', 'production')),
    created_at timestamptz not null default now(),
    last_seen_at timestamptz not null default now()
);

create index device_tokens_member_idx on public.device_tokens (member_profile_id);

alter table public.device_tokens enable row level security;

create policy device_tokens_select_own on public.device_tokens
for select to authenticated
using (member_profile_id = public.current_profile_id());

revoke all on public.device_tokens from anon, authenticated;
grant select on public.device_tokens to authenticated;

-- A phone registers itself. If someone else signed in on this phone before,
-- the token moves to whoever is signed in now.
create or replace function public.register_device(p_token text, p_environment text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    me uuid := public.current_profile_id();
begin
    if me is null or not public.is_active_member() then
        raise exception 'Only active members can register for notifications' using errcode = 'insufficient_privilege';
    end if;
    insert into public.device_tokens (token, member_profile_id, environment)
    values (lower(p_token), me, p_environment)
    on conflict (token) do update
        set member_profile_id = excluded.member_profile_id,
            environment = excluded.environment,
            last_seen_at = now();
end;
$$;

-- On sign-out, the phone stops getting this member's pushes.
create or replace function public.unregister_device(p_token text)
returns void
language sql security definer
set search_path = public
as $$
    delete from public.device_tokens
    where token = lower(p_token) and member_profile_id = public.current_profile_id();
$$;

-- ---------------------------------------------------------------------------
-- 2. Push outbox
-- ---------------------------------------------------------------------------

create table public.push_outbox (
    id bigint generated always as identity primary key,
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    topic text not null check (topic in ('replies', 'cohort_posts', 'announcements')),
    title text not null,
    body text not null,
    post_id uuid references public.feed_posts (id) on delete cascade,
    cohort_id uuid references public.cohorts (id) on delete set null,
    created_at timestamptz not null default now(),
    claimed_at timestamptz,
    attempts int not null default 0,
    sent_at timestamptz,
    last_error text
);

create index push_outbox_pending_idx on public.push_outbox (id) where sent_at is null;

-- Server only: no member can read or write the queue.
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;

-- Short text for a lock screen.
create or replace function public.push_snippet(t text, n int default 160)
returns text
language sql immutable
set search_path = ''
as $$
    select case when length(s) > n then rtrim(left(s, n - 1)) || '…' else s end
    from (select regexp_replace(btrim(coalesce(t, '')), '\s+', ' ', 'g') as s) x;
$$;

-- Queue pushes for `recipients`, skipping the author, anyone who switched the
-- topic off, inactive members, and anyone with no phone registered.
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
      and m.id <> author
      and m.is_active
      and exists (select 1 from public.device_tokens d where d.member_profile_id = m.id)
      and not exists (
          select 1 from public.notification_preferences np
          where np.member_profile_id = m.id and np.type = p_topic and not np.push_enabled
      );
$$;

create or replace function public.queue_post_push()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    author_name text;
    cohort_number int;
    recipients uuid[];
begin
    select name into author_name from public.member_profiles where id = new.author_profile_id;

    if new.cohort_id is not null then
        select number into cohort_number from public.cohorts where id = new.cohort_id;
        select array_agg(id) into recipients from public.member_profiles where cohort_id = new.cohort_id;
        if new.type::text = 'announcement' then
            perform public.queue_push(recipients, new.author_profile_id, 'announcements',
                new.title, new.body, new.id, new.cohort_id);
        else
            perform public.queue_push(recipients, new.author_profile_id, 'cohort_posts',
                coalesce(author_name, 'Someone') || ' in Cohort ' || cohort_number, new.title, new.id, new.cohort_id);
        end if;
    elsif new.type::text = 'announcement' then
        select array_agg(id) into recipients from public.member_profiles;
        perform public.queue_push(recipients, new.author_profile_id, 'announcements',
            new.title, new.body, new.id, null);
    end if;
    return null;
end;
$$;

create trigger feed_posts_queue_push after insert on public.feed_posts
for each row execute function public.queue_post_push();

create or replace function public.queue_reply_push()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    post public.feed_posts;
    replier text;
begin
    select * into post from public.feed_posts where id = new.post_id;
    select name into replier from public.member_profiles where id = new.author_profile_id;
    perform public.queue_push(array[post.author_profile_id], new.author_profile_id, 'replies',
        coalesce(replier, 'Someone') || ' replied to “' || public.push_snippet(post.title, 60) || '”',
        new.body, post.id, post.cohort_id);
    return null;
end;
$$;

create trigger feed_replies_queue_push after insert on public.feed_replies
for each row execute function public.queue_reply_push();

-- The portal's sender claims a batch, sends it, and marks each row. A row a
-- sender claimed but never finished is retried after two minutes, up to five
-- tries.
create or replace function public.claim_push_batch(batch_size int default 100)
returns setof public.push_outbox
language sql security definer
set search_path = public
as $$
    update public.push_outbox o
    set claimed_at = now(), attempts = o.attempts + 1
    where o.id in (
        select id from public.push_outbox
        where sent_at is null
          and attempts < 5
          and (claimed_at is null or claimed_at < now() - interval '2 minutes')
        order by id
        limit batch_size
        for update skip locked
    )
    returning o.*;
$$;

-- ---------------------------------------------------------------------------
-- 3. Announcements written in the portal
-- ---------------------------------------------------------------------------

create table public.announcements (
    id uuid primary key default gen_random_uuid(),
    title text not null check (length(btrim(title)) between 1 and 120),
    body text not null check (length(btrim(body)) between 1 and 4000),
    cohort_id uuid references public.cohorts (id) on delete restrict,
    status text not null default 'draft' check (status in ('draft', 'scheduled', 'sent')),
    send_at timestamptz,
    sent_at timestamptz,
    post_id uuid references public.feed_posts (id) on delete set null,
    created_by uuid not null references public.member_profiles (id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (status <> 'scheduled' or send_at is not null)
);

create index announcements_due_idx on public.announcements (send_at) where status = 'scheduled';

alter table public.announcements enable row level security;

create policy announcements_admin on public.announcements
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

revoke all on public.announcements from anon, authenticated;
grant select, insert, update, delete on public.announcements to authenticated;

create trigger announcements_updated_at before update on public.announcements
for each row execute function public.set_updated_at();

-- Posts one announcement to the feed (everyone, or its cohort's space). Safe
-- to call twice: a sent announcement is left alone. Returns the post id.
create or replace function public.publish_announcement(p_id uuid)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
    a public.announcements;
    new_post uuid;
begin
    select * into a from public.announcements where id = p_id for update;
    if not found then
        raise exception 'No announcement %', p_id using errcode = 'no_data_found';
    end if;
    if a.status = 'sent' then
        return a.post_id;
    end if;

    insert into public.feed_posts (author_profile_id, type, title, body, cohort_id)
    values (a.created_by, 'announcement', btrim(a.title), btrim(a.body), a.cohort_id)
    returning id into new_post;

    update public.announcements
    set status = 'sent', sent_at = now(), post_id = new_post
    where id = p_id;

    return new_post;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The once-a-minute job
-- ---------------------------------------------------------------------------

-- Asks the portal to send whatever is queued. Does nothing until both Vault
-- secrets exist, or where pg_net isn't installed (local tests).
create or replace function public.kick_push_sender()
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
    if not exists (select 1 from public.push_outbox where sent_at is null and attempts < 5) then
        return;
    end if;

    execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_drain_url'$q$ into drain_url;
    execute $q$select decrypted_secret from vault.decrypted_secrets where name = 'push_drain_secret'$q$ into drain_secret;
    if drain_url is null or drain_secret is null then
        return;
    end if;

    execute $q$select net.http_post(url := $1, body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || $2),
        timeout_milliseconds := 10000)$q$
    using drain_url, drain_secret;
end;
$$;

create or replace function public.run_push_jobs()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    due uuid;
begin
    for due in
        select id from public.announcements
        where status = 'scheduled' and send_at <= now()
        order by send_at
    loop
        perform public.publish_announcement(due);
    end loop;
    perform public.kick_push_sender();
end;
$$;

-- Send right away too, not only on the minute: once per statement that
-- queued anything. (pg_net sends after the transaction commits.)
create or replace function public.kick_push_sender_trigger()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
    perform public.kick_push_sender();
    return null;
end;
$$;

create trigger push_outbox_kick after insert on public.push_outbox
for each statement execute function public.kick_push_sender_trigger();

do $$
begin
    if to_regnamespace('cron') is not null then
        perform cron.unschedule('2ci-push-jobs') where exists (select 1 from cron.job where jobname = '2ci-push-jobs');
        perform cron.schedule('2ci-push-jobs', '* * * * *', 'select public.run_push_jobs()');
    end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

do $$
declare
    fn text;
begin
    foreach fn in array array[
        'public.register_device(text, text)',
        'public.unregister_device(text)'
    ] loop
        execute format('revoke execute on function %s from public, anon', fn);
        execute format('grant execute on function %s to authenticated', fn);
    end loop;

    -- Server only: the portal (service_role) and the cron job (postgres).
    foreach fn in array array[
        'public.claim_push_batch(int)',
        'public.publish_announcement(uuid)',
        'public.run_push_jobs()',
        'public.kick_push_sender()',
        'public.queue_push(uuid[], uuid, text, text, text, uuid, uuid)'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
        execute format('grant execute on function %s to service_role', fn);
    end loop;

    foreach fn in array array[
        'public.queue_post_push()',
        'public.queue_reply_push()',
        'public.kick_push_sender_trigger()'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
    end loop;
end
$$;

commit;
