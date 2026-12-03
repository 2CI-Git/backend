-- 0007: announcements also reach the person who sent them.
--
-- Mark (3 Dec 2026): "I'm the only one who posts, but I want to see them too."
-- Ordinary posts and replies still skip their author. Announcements now go to
-- the sender as well, even for a cohort announcement in a cohort they're not
-- in. The usual rules still apply: they need the app on a phone, an active
-- profile, and announcements switched on.

-- A null author now skips nobody (before, `m.id <> null` matched no one).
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
            perform public.queue_push(recipients || new.author_profile_id, null, 'announcements',
                new.title, new.body, new.id, new.cohort_id);
        else
            perform public.queue_push(recipients, new.author_profile_id, 'cohort_posts',
                coalesce(author_name, 'Someone') || ' in Cohort ' || cohort_number, new.title, new.id, new.cohort_id);
        end if;
    elsif new.type::text = 'announcement' then
        select array_agg(id) into recipients from public.member_profiles;
        perform public.queue_push(recipients, null, 'announcements',
            new.title, new.body, new.id, null);
    end if;
    return null;
end;
$$;
