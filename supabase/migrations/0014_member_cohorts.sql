-- 0014: members in more than one cohort.
--
-- Some Council members sit in several cohorts. They're a full member of
-- each: its private space, its pushes, and its monthly calls and events.
-- member_cohorts holds every cohort a member is in. member_profiles.cohort_id
-- stays as their first (lowest-numbered) cohort, so older app builds keep
-- working; the portal sets both through set_member_cohorts().

create table public.member_cohorts (
    member_profile_id uuid not null references public.member_profiles (id) on delete cascade,
    cohort_id uuid not null references public.cohorts (id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (member_profile_id, cohort_id)
);

create index member_cohorts_cohort_idx on public.member_cohorts (cohort_id);

insert into public.member_cohorts (member_profile_id, cohort_id)
select id, cohort_id from public.member_profiles where cohort_id is not null
on conflict do nothing;

alter table public.member_cohorts enable row level security;
revoke all on public.member_cohorts from anon, authenticated;
grant select on public.member_cohorts to authenticated;

-- Everyone in the network can see who is in which cohort (profiles list them).
create policy member_cohorts_read on public.member_cohorts for select to authenticated
    using (public.is_active_member());
create policy sample_world on public.member_cohorts as restrictive for select to authenticated
    using (public.in_viewers_world(member_profile_id));

-- Changing cohort_id directly (older portal, hand-run SQL) moves the member:
-- out of the old cohort, into the new one.
create or replace function public.sync_home_cohort()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
    if tg_op = 'UPDATE' and old.cohort_id is not null and old.cohort_id is distinct from new.cohort_id then
        delete from public.member_cohorts where member_profile_id = new.id and cohort_id = old.cohort_id;
    end if;
    if new.cohort_id is not null then
        insert into public.member_cohorts (member_profile_id, cohort_id) values (new.id, new.cohort_id)
        on conflict do nothing;
    end if;
    return null;
end;
$$;

create trigger member_profiles_home_cohort after insert or update of cohort_id on public.member_profiles
    for each row execute function public.sync_home_cohort();

-- The portal's cohort picker. Replaces the member's cohorts with exactly
-- these, and keeps cohort_id on the first.
create or replace function public.set_member_cohorts(p_profile uuid, p_cohorts uuid[])
returns void
language plpgsql security definer
set search_path = public
as $$
declare
    wanted uuid[] := coalesce(p_cohorts, '{}');
    home uuid;
begin
    select id into home from public.cohorts where id = any (wanted) order by number limit 1;
    update public.member_profiles set cohort_id = home where id = p_profile and cohort_id is distinct from home;
    delete from public.member_cohorts where member_profile_id = p_profile and not (cohort_id = any (wanted));
    insert into public.member_cohorts (member_profile_id, cohort_id)
    select p_profile, c.id from public.cohorts c where c.id = any (wanted)
    on conflict do nothing;
end;
$$;

-- Is the signed-in member in this cohort?
create or replace function public.in_my_cohort(p_cohort uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1 from public.member_cohorts mc
        join public.member_profiles m on m.id = mc.member_profile_id
        where m.user_id = auth.uid() and m.is_active and mc.cohort_id = p_cohort
    );
$$;

revoke execute on function public.sync_home_cohort() from public, anon, authenticated;
revoke execute on function public.set_member_cohorts(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.in_my_cohort(uuid) from public, anon;
grant execute on function public.in_my_cohort(uuid) to authenticated;

-- Cohort spaces: read and post in every cohort you're in.
alter policy "Members can read posts they have access to" on public.feed_posts
    using (
        case
            when cohort_id is null then public.has_permission('feed.read')
            else (public.in_my_cohort(cohort_id) and public.has_permission('cohort.read'))
                 or public.has_permission('cohort.read_all')
        end
    );

alter policy "Members can create their own posts" on public.feed_posts
    with check (
        author_profile_id = public.current_profile_id()
        and (type::text <> 'announcement' or public.has_permission('feed.announce'))
        and case
            when cohort_id is null then public.has_permission('feed.post')
            else (public.in_my_cohort(cohort_id) and public.has_permission('cohort.post'))
                 or public.has_permission('cohort.post_all')
        end
    );

-- Cohort pushes go to everyone in the cohort.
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
        select array_agg(m.id) into recipients
        from public.member_cohorts mc
        join public.member_profiles m on m.id = mc.member_profile_id
        where mc.cohort_id = new.cohort_id and m.is_sample = author_sample;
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

-- Events for a cohort reach everyone in it, including its monthly calls.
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
                    and (exists (select 1 from public.member_cohorts mc
                                 where mc.member_profile_id = m.id and mc.cohort_id = a.cohort_id)
                         or (a.area is not null and a.area <> '' and a.area = m.area)
                         or (a.council and m.role = 'council')
                         or a.member_profile_id = m.id)
              )
          )
    );
$$;
