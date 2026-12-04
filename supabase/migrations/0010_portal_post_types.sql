-- 0010: The portal composer writes any kind of post, not only announcements.
--
-- Each row in `announcements` is now a portal post with a type. When it
-- publishes, the feed post takes that type, and the existing push rules decide
-- who hears about it (0008): an announcement notifies everyone with
-- announcements on; any other post in the main feed notifies members with
-- "New posts" on; a cohort post notifies the cohort. Existing rows stay
-- announcements.
--
-- Also: each cohort can carry one emoji, set in the portal and shown beside
-- the cohort in the app (it replaces the cactus the app hardcoded for
-- Scottsdale). Blank means no emoji. Cohort 2 keeps its cactus.

alter table public.announcements
    add column post_type public.feed_post_type not null default 'announcement';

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
    values (a.created_by, a.post_type, btrim(a.title), btrim(a.body), a.cohort_id)
    returning id into new_post;

    update public.announcements
    set status = 'sent', sent_at = now(), post_id = new_post
    where id = p_id;

    return new_post;
end;
$$;

alter table public.cohorts
    add column emoji text not null default ''
    constraint cohorts_emoji_short check (char_length(emoji) <= 16);

update public.cohorts set emoji = '🌵' where number = 2 and not is_sample;
