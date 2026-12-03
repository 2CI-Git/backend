-- 0008: getting ready for Apple's App Review.
--
-- 1. A sample network for the reviewer (below).
-- 2. A push to the network for each new main-feed post.
-- 3. "Ask to delete my account" in the app's Settings (at the end).
--
-- Mark (3 Dec 2026) chose a sandbox: the reviewer signs in to a small made-up
-- network and never sees real members, and real members (and the portal)
-- never see the sample one. Anything the reviewer posts or replies stays in
-- the sample network and can't notify a real member.
--
-- How: profiles and cohorts get an is_sample flag, and a restrictive policy on
-- every member-facing table keeps each side to its own world. Restrictive
-- policies are ANDed with the existing ones, so nothing that already works
-- changes for real members.
--
-- The reviewer's login is created by hand in Supabase (Authentication > Users >
-- Add user, with a password and "Auto Confirm User"), and the existing link
-- trigger attaches it to the profile below by email.

alter table public.member_profiles add column is_sample boolean not null default false;
alter table public.cohorts add column is_sample boolean not null default false;

-- The sample cohort reuses a real-looking number, so uniqueness applies to
-- real cohorts only.
alter table public.cohorts drop constraint cohorts_number_key;
create unique index cohorts_number_key on public.cohorts (number) where not is_sample;

-- Members can't set is_sample: it isn't in the member column grants (0003).

create or replace function public.viewer_is_sample()
returns boolean
language sql stable security definer
set search_path = public
as $$
    select coalesce(
        (select is_sample from public.member_profiles where user_id = auth.uid() and is_active),
        false
    );
$$;

create or replace function public.in_viewers_world(p_profile uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select coalesce((select is_sample from public.member_profiles where id = p_profile), false)
        = public.viewer_is_sample();
$$;

revoke execute on function public.viewer_is_sample() from public, anon;
revoke execute on function public.in_viewers_world(uuid) from public, anon;
grant execute on function public.viewer_is_sample() to authenticated;
grant execute on function public.in_viewers_world(uuid) to authenticated;

create policy sample_world on public.member_profiles as restrictive for select to authenticated
    using (is_sample = public.viewer_is_sample());
create policy sample_world on public.cohorts as restrictive for select to authenticated
    using (is_sample = public.viewer_is_sample());
create policy sample_world on public.member_phones as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));
create policy sample_world on public.member_affinity_labels as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));
create policy sample_world on public.member_goals as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));
create policy sample_world on public.feed_posts as restrictive for select to authenticated
    using (public.in_viewers_world(author_profile_id));
create policy sample_world on public.feed_replies as restrictive for select to authenticated
    using (public.in_viewers_world(author_profile_id));
create policy sample_world on public.member_feedback as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));
create policy sample_world on public.member_activity as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));
create policy sample_world on public.member_daily_activity as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));

-- Pushes stay in the author's world: Mark's announcements skip the reviewer,
-- and the reviewer's posts can't reach a real phone. Also new (Mark, 3 Dec):
-- a post in the main feed notifies everyone but its author, as "new_posts",
-- which members can switch off. Replies are unchanged.
alter table public.notification_preferences drop constraint notification_preferences_type_valid;
alter table public.notification_preferences add constraint notification_preferences_type_valid
    check (type in ('new_posts', 'replies', 'cohort_posts', 'announcements'));
alter table public.push_outbox drop constraint push_outbox_topic_check;
alter table public.push_outbox add constraint push_outbox_topic_check
    check (topic in ('new_posts', 'replies', 'cohort_posts', 'announcements'));

create or replace function public.queue_post_push()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    author_name text;
    author_sample boolean;
    cohort_number int;
    recipients uuid[];
begin
    select name, is_sample into author_name, author_sample
    from public.member_profiles where id = new.author_profile_id;
    author_sample := coalesce(author_sample, false);

    if new.cohort_id is not null then
        select number into cohort_number from public.cohorts where id = new.cohort_id;
        select array_agg(id) into recipients from public.member_profiles
        where cohort_id = new.cohort_id and is_sample = author_sample;
        if new.type::text = 'announcement' then
            perform public.queue_push(recipients || new.author_profile_id, null, 'announcements',
                new.title, new.body, new.id, new.cohort_id);
        else
            perform public.queue_push(recipients, new.author_profile_id, 'cohort_posts',
                coalesce(author_name, 'Someone') || ' in Cohort ' || cohort_number, new.title, new.id, new.cohort_id);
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

-- ---------------------------------------------------------------------------
-- 3. Account deletion requests
-- ---------------------------------------------------------------------------
-- Apple asks apps with accounts to let people ask for deletion in the app.
-- The request arrives as a feedback note with its own source, so it shows on
-- the portal's Feedback page; an admin removes the account by hand.

alter table public.member_feedback drop constraint member_feedback_source_check;
alter table public.member_feedback add constraint member_feedback_source_check
    check (source in ('menu', 'shake', 'account_deletion'));

-- The sample people and posts are in supabase/sandbox/review_sandbox_seed.sql,
-- kept out of the migration so it can be re-run to refresh the content.
