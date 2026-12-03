-- 0003_v1_app_schema.sql
--
-- Everything the v1 iOS app needs to save data, per the signed-off v1 scope
-- (3 December 2026). Written to run once, in one transaction, against the live
-- project "the2ci app" (rpdnwkpenataotqiejxq). If any statement fails, nothing
-- is applied.
--
-- Sections:
--    0. Capture hand-applied drift so this repo matches what is live
--    1. Helper functions (current profile, cohort, active member, admin)
--    2. Permissions in one place (role_permissions + has_permission)
--    3. Bug fix: avatar uploads were always refused
--    4. Bug fix: members could not save newer profile fields
--    5. Cohorts keyed by number, with correct dates for 1 to 5
--    6. Challenges (label family) and goals, with pick limits 2 and 3
--    7. Phone numbers with "hide my phone", enforced by RLS
--    8. Location columns (area is derived later, never typed by members)
--    9. Private cohort posts, announcements, and tighter feed access
--   10. Notification preferences trimmed to the three v1 push types
--   11. Last-active tracking for weekly active members
--   12. Linking a login to its pre-seeded profile
--   13. updated_at maintained by the database
--
-- Changes to member data in this migration (all reviewed with Mark first):
--   - cohort names, dates, and status for cohorts 1 to 5
--   - the 4 test labels (Design, AI, Seattle, Product) and Ryan's 4 picks of
--     them are deleted and replaced by the six challenges
--   - Ryan's 4 test notification preference rows are deleted
--   - phone numbers move from member_profiles to member_phones (copied, then
--     the old column is dropped)
--   - one city value "Seattle, WA" with a blank state is split into
--     city "Seattle", state "WA"
--
-- Admin write policies (profiles, cohorts, labels, goals) and the invite
-- function are owned by the admin portal work, in migrations numbered 0100+.

begin;

-- ---------------------------------------------------------------------------
-- 0. Drift: things applied by hand in the dashboard that no migration records
-- ---------------------------------------------------------------------------
-- Every statement here is a no-op on the live project. It exists so a fresh
-- database built from this repo matches production.

alter table public.member_profiles alter column user_id drop not null;

alter table public.member_profiles
    add column if not exists profile_headline text not null default '',
    add column if not exists phone_number text not null default '',
    add column if not exists linkedin_url text not null default '',
    add column if not exists github_url text not null default '',
    add column if not exists instagram_url text not null default '',
    add column if not exists state text not null default '',
    add column if not exists avatar_url text not null default '';

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'member_profiles_email_unique'
        and conrelid = 'public.member_profiles'::regclass
    ) then
        alter table public.member_profiles
            add constraint member_profiles_email_unique unique (email);
    end if;
end
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880,
        array['image/jpeg', 'image/png', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 1. Helpers
-- ---------------------------------------------------------------------------
-- security definer so policies can call them without recursing through the
-- member_profiles policies. search_path pinned per Supabase guidance.

create or replace function public.current_profile_id()
returns uuid
language sql stable security definer
set search_path = public
as $$
    select id from public.member_profiles
    where user_id = auth.uid() and is_active;
$$;

create or replace function public.current_cohort_id()
returns uuid
language sql stable security definer
set search_path = public
as $$
    select cohort_id from public.member_profiles
    where user_id = auth.uid() and is_active;
$$;

-- True only for a signed-in login linked to an active profile. Deactivating a
-- member in the portal therefore cuts their access immediately, even if their
-- session is still valid.
create or replace function public.is_active_member()
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1 from public.member_profiles
        where user_id = auth.uid() and is_active
    );
$$;

-- Same as 0002, plus is_active: a deactivated admin is not an admin.
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1 from public.member_profiles
        where user_id = auth.uid() and role = 'admin' and is_active
    );
$$;

-- ---------------------------------------------------------------------------
-- 2. Permissions in one place
-- ---------------------------------------------------------------------------
-- Council is a distinct role that can do what Members do in v1. Each action
-- checks a permission, never a role, so Council (or Member) can diverge later
-- by changing rows here, with no code or policy changes.

create table public.role_permissions (
    role public.member_role not null,
    permission text not null,
    primary key (role, permission)
);

alter table public.role_permissions enable row level security;

create policy "Active members can read role permissions"
on public.role_permissions for select
to authenticated
using (public.is_active_member());

insert into public.role_permissions (role, permission)
select r.role, p.permission
from (values ('member'::public.member_role), ('council'), ('admin')) as r(role)
cross join (values
    ('directory.read'),   -- browse the directory and profiles
    ('feed.read'),        -- read the main feed
    ('feed.post'),        -- post to the main feed
    ('feed.reply'),       -- reply to a post you can read
    ('cohort.read'),      -- read your own cohort's private posts
    ('cohort.post'),      -- post in your own cohort's private space
    ('profile.edit')      -- edit your own profile
) as p(permission);

insert into public.role_permissions (role, permission) values
    ('admin', 'feed.announce'),   -- post an announcement (pushes to everyone)
    ('admin', 'feed.moderate'),   -- delete anyone's post or reply
    ('admin', 'cohort.read_all'), -- read every cohort's private posts
    ('admin', 'cohort.post_all'); -- post in any cohort's private space

create or replace function public.has_permission(requested text)
returns boolean
language sql stable security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.member_profiles mp
        join public.role_permissions rp on rp.role = mp.role
        where mp.user_id = auth.uid()
        and mp.is_active
        and rp.permission = requested
    );
$$;

-- What the app calls once after sign-in to decide which controls to show.
create or replace function public.my_permissions()
returns setof text
language sql stable security definer
set search_path = public
as $$
    select rp.permission
    from public.member_profiles mp
    join public.role_permissions rp on rp.role = mp.role
    where mp.user_id = auth.uid() and mp.is_active
    order by 1;
$$;

-- ---------------------------------------------------------------------------
-- 3. Bug fix: avatar uploads
-- ---------------------------------------------------------------------------
-- The live policies compared the folder of member_profiles.name (a person's
-- name) instead of the uploaded object's path, so every upload was refused.
-- Objects live at avatars/<member_profile_id>/<file>.

drop policy if exists "Members can upload their own avatar" on storage.objects;
drop policy if exists "Members can update their own avatar" on storage.objects;
drop policy if exists "Members can delete their own avatar" on storage.objects;
drop policy if exists "Authenticated users can read avatars" on storage.objects;

create policy "Authenticated users can read avatars"
on storage.objects for select
to authenticated
using (bucket_id = 'avatars');

create policy "Members can upload their own avatar"
on storage.objects for insert
to authenticated
with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = public.current_profile_id()::text
);

create policy "Members can update their own avatar"
on storage.objects for update
to authenticated
using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = public.current_profile_id()::text
)
with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = public.current_profile_id()::text
);

create policy "Members can delete their own avatar"
on storage.objects for delete
to authenticated
using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = public.current_profile_id()::text
);

-- ---------------------------------------------------------------------------
-- 8 (early). Location columns, so section 4 can grant them
-- ---------------------------------------------------------------------------
-- Members see one city field, picked from Apple's place search. The app also
-- stores the county and coordinates Apple returns. `area` (the metro area used
-- by the directory filter) is filled by the database in a later migration from
-- the Census metro-area list; members cannot write it.

alter table public.member_profiles
    add column county text not null default '',
    add column area text not null default '',
    add column latitude double precision,
    add column longitude double precision,
    add column last_active_at timestamptz;

update public.member_profiles
set city = 'Seattle', state = 'WA'
where city = 'Seattle, WA' and state = '';

-- ---------------------------------------------------------------------------
-- 4. Bug fix: which profile columns a member may save
-- ---------------------------------------------------------------------------
-- 0002 granted update on the original columns only, so headline, LinkedIn,
-- state, and photo silently failed to save. Re-grant the full member-editable
-- set. Still excluded: role, is_active, cohort_id, email, user_id, area,
-- last_active_at.

revoke update on public.member_profiles from authenticated;

grant update (
    name,
    title,
    company,
    city,
    state,
    county,
    latitude,
    longitude,
    function,
    challenge,
    profile_headline,
    linkedin_url,
    github_url,
    instagram_url,
    avatar_url,
    onboarding_completed_at,
    updated_at
) on public.member_profiles to authenticated;

-- The 0001 select policy let any login read the directory, including a
-- deactivated member's. Require an active member on the reading side too.
drop policy "Authenticated users can read active member profiles" on public.member_profiles;

create policy "Active members can read active member profiles"
on public.member_profiles for select
to authenticated
using (is_active and public.is_active_member());

drop policy "Members can update their own profile" on public.member_profiles;

create policy "Members can update their own profile"
on public.member_profiles for update
to authenticated
using (user_id = auth.uid() and public.has_permission('profile.edit'))
with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 5. Cohorts keyed by number
-- ---------------------------------------------------------------------------
-- Charlotte repeats, so cohorts are identified by number. Dates stay nullable,
-- so cohorts 6 and 7 can be added from the portal later with no migration.

alter table public.cohorts add column number integer;

update public.cohorts set number = 1, name = 'Charlotte Nov 2025', city = 'Charlotte',
    starts_on = '2025-11-17', ends_on = '2025-11-19', status = 'completed'
where name = 'Charlotte 2025';

update public.cohorts set number = 2, name = 'Scottsdale Feb 2026', city = 'Scottsdale',
    starts_on = '2026-02-18', ends_on = '2026-02-20', status = 'completed'
where name = 'Scottsdale Feb 2026';

update public.cohorts set number = 3, name = 'Denver May 2026', city = 'Denver',
    starts_on = '2026-05-18', ends_on = '2026-05-20', status = 'completed'
where name = 'Denver May 2026';

update public.cohorts set number = 4, name = 'Nashville Sep 2026', city = 'Nashville',
    starts_on = '2026-09-09', ends_on = '2026-09-11', status = 'completed'
where name = 'Nashville Sep 2026';

update public.cohorts set number = 5, name = 'Charlotte Feb 2027', city = 'Charlotte',
    starts_on = '2027-02-02', ends_on = '2027-02-04', status = 'upcoming'
where name = 'Charlotte Dec 2026';

-- Fails (and rolls back everything) if any cohort above was not matched.
alter table public.cohorts
    alter column number set not null,
    add constraint cohorts_number_key unique (number),
    add constraint cohorts_number_positive check (number > 0),
    add constraint cohorts_dates_in_order check (ends_on is null or starts_on is null or ends_on >= starts_on),
    add constraint cohorts_status_valid check (status in ('planned', 'upcoming', 'active', 'completed'));

drop policy "Authenticated users can read cohorts" on public.cohorts;

create policy "Active members can read cohorts"
on public.cohorts for select
to authenticated
using (public.is_active_member());

-- ---------------------------------------------------------------------------
-- 6. Challenges and goals
-- ---------------------------------------------------------------------------
-- affinity_labels gains a family. v1 has one family, 'challenge' ("the hard
-- thing right now"). Goals are a separate list because they match differently.
-- Pick limits (Mark, 3 Dec 2026): up to 2 challenges and up to 3 goals.

alter table public.affinity_labels
    add column family text not null default 'challenge',
    add column sort_order integer not null default 0,
    add column is_active boolean not null default true;

delete from public.affinity_labels where name in ('Design', 'AI', 'Seattle', 'Product');

insert into public.affinity_labels (name, family, sort_order) values
    ('Influence without authority', 'challenge', 1),
    ('Newly in the seat', 'challenge', 2),
    ('Managing former peers', 'challenge', 3),
    ('Scaling a team fast', 'challenge', 4),
    ('Family business', 'challenge', 5),
    ('Building a function from scratch', 'challenge', 6);

drop policy "Authenticated users can read affinity labels" on public.affinity_labels;

create policy "Active members can read affinity labels"
on public.affinity_labels for select
to authenticated
using (public.is_active_member());

drop policy "Authenticated users can read member affinity labels" on public.member_affinity_labels;
drop policy "Members can manage their own affinity labels" on public.member_affinity_labels;

create policy "Active members can read member affinity labels"
on public.member_affinity_labels for select
to authenticated
using (public.is_active_member());

create policy "Members can add their own affinity labels"
on public.member_affinity_labels for insert
to authenticated
with check (
    member_profile_id = public.current_profile_id()
    and public.has_permission('profile.edit')
);

create policy "Members can remove their own affinity labels"
on public.member_affinity_labels for delete
to authenticated
using (member_profile_id = public.current_profile_id());

-- Picks are added and removed, never edited in place.
revoke update on public.member_affinity_labels from authenticated;

create table public.goals (
    id uuid primary key default gen_random_uuid(),
    name text not null unique,
    sort_order integer not null default 0,
    is_active boolean not null default true,
    created_at timestamptz not null default now()
);

insert into public.goals (name, sort_order) values
    ('Move into the C-suite', 1),
    ('Build a stronger bench under me', 2),
    ('Get more strategic and less reactive', 3),
    ('Grow my influence across the org', 4),
    ('Take on a bigger scope or function', 5),
    ('Get better at the political side of the job', 6),
    ('Work out whether this is the right seat', 7),
    ('Build a network outside my company', 8);

create table public.member_goals (
    member_profile_id uuid not null references public.member_profiles(id) on delete cascade,
    goal_id uuid not null references public.goals(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (member_profile_id, goal_id)
);

alter table public.goals enable row level security;
alter table public.member_goals enable row level security;

create policy "Active members can read goals"
on public.goals for select
to authenticated
using (public.is_active_member());

create policy "Active members can read member goals"
on public.member_goals for select
to authenticated
using (public.is_active_member());

create policy "Members can add their own goals"
on public.member_goals for insert
to authenticated
with check (
    member_profile_id = public.current_profile_id()
    and public.has_permission('profile.edit')
);

create policy "Members can remove their own goals"
on public.member_goals for delete
to authenticated
using (member_profile_id = public.current_profile_id());

revoke update on public.member_goals from authenticated;

-- Pick limits, enforced for everyone including admins and the portal. The
-- numbers live here in one place; changing them is a one-line migration.
create or replace function public.enforce_pick_limits()
returns trigger
language plpgsql
set search_path = public
as $$
declare
    picked integer;
    pick_limit integer;
    label_family text;
begin
    if tg_table_name = 'member_goals' then
        pick_limit := 3;
        select count(*) into picked
        from public.member_goals
        where member_profile_id = new.member_profile_id;
        label_family := 'goal';
    else
        select family into label_family
        from public.affinity_labels
        where id = new.affinity_label_id;

        pick_limit := case label_family when 'challenge' then 2 else null end;

        select count(*) into picked
        from public.member_affinity_labels mal
        join public.affinity_labels al on al.id = mal.affinity_label_id
        where mal.member_profile_id = new.member_profile_id
        and al.family = label_family;
    end if;

    if pick_limit is not null and picked >= pick_limit then
        raise exception 'A member can pick at most % % entries', pick_limit, label_family
            using errcode = 'check_violation';
    end if;

    return new;
end;
$$;

create trigger member_goals_pick_limit
before insert on public.member_goals
for each row execute function public.enforce_pick_limits();

create trigger member_affinity_labels_pick_limit
before insert on public.member_affinity_labels
for each row execute function public.enforce_pick_limits();

-- ---------------------------------------------------------------------------
-- 7. Phone numbers and "hide my phone"
-- ---------------------------------------------------------------------------
-- Column grants cannot hide a value per row, so phone numbers move to their
-- own table where RLS decides visibility: everyone sees a phone unless its
-- owner hid it; the owner and admins always see it.

create table public.member_phones (
    member_profile_id uuid primary key references public.member_profiles(id) on delete cascade,
    phone_number text not null default '',
    hide_phone boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

insert into public.member_phones (member_profile_id, phone_number)
select id, phone_number
from public.member_profiles
where phone_number <> '';

alter table public.member_profiles drop column phone_number;

alter table public.member_phones enable row level security;

create policy "Members can read visible phone numbers"
on public.member_phones for select
to authenticated
using (
    member_profile_id = public.current_profile_id()
    or public.is_admin()
    or (
        not hide_phone
        and public.is_active_member()
        and exists (
            select 1 from public.member_profiles mp
            where mp.id = member_phones.member_profile_id and mp.is_active
        )
    )
);

create policy "Members can add their own phone"
on public.member_phones for insert
to authenticated
with check (member_profile_id = public.current_profile_id());

create policy "Members can update their own phone"
on public.member_phones for update
to authenticated
using (member_profile_id = public.current_profile_id())
with check (member_profile_id = public.current_profile_id());

revoke update on public.member_phones from authenticated;
-- member_profile_id is included so the app can upsert its own row; the
-- policy's with-check still pins it to the caller's profile.
grant update (member_profile_id, phone_number, hide_phone, updated_at) on public.member_phones to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Feed: private cohort posts, announcements, tighter access
-- ---------------------------------------------------------------------------
-- cohort_id null = the main feed. A cohort post is readable only by that
-- cohort's members and admins. Replies inherit their post's visibility.

alter type public.feed_post_type add value if not exists 'announcement';

alter table public.feed_posts
    add column cohort_id uuid references public.cohorts(id) on delete cascade;

create index feed_posts_cohort_created_idx on public.feed_posts (cohort_id, created_at desc);
create index feed_posts_created_idx on public.feed_posts (created_at desc);
create index feed_replies_post_created_idx on public.feed_replies (post_id, created_at);

drop policy "Authenticated users can read feed posts" on public.feed_posts;
drop policy "Members can create their own feed posts" on public.feed_posts;

create policy "Members can read posts they have access to"
on public.feed_posts for select
to authenticated
using (
    case
        when cohort_id is null then public.has_permission('feed.read')
        else (
            (cohort_id = public.current_cohort_id() and public.has_permission('cohort.read'))
            or public.has_permission('cohort.read_all')
        )
    end
);

-- `type::text` rather than an enum literal: the new 'announcement' value
-- cannot be cast inside the transaction that adds it.
create policy "Members can create their own posts"
on public.feed_posts for insert
to authenticated
with check (
    author_profile_id = public.current_profile_id()
    and (type::text <> 'announcement' or public.has_permission('feed.announce'))
    and case
        when cohort_id is null then public.has_permission('feed.post')
        else (
            (cohort_id = public.current_cohort_id() and public.has_permission('cohort.post'))
            or public.has_permission('cohort.post_all')
        )
    end
);

drop policy "Admins can delete any feed post" on public.feed_posts;

create policy "Moderators can delete any feed post"
on public.feed_posts for delete
to authenticated
using (public.has_permission('feed.moderate'));

drop policy "Authenticated users can read feed replies" on public.feed_replies;
drop policy "Members can create their own feed replies" on public.feed_replies;

-- The subquery runs with the caller's rights, so it only sees posts the
-- caller can read.
create policy "Members can read replies on posts they can read"
on public.feed_replies for select
to authenticated
using (exists (select 1 from public.feed_posts p where p.id = feed_replies.post_id));

create policy "Members can reply to posts they can read"
on public.feed_replies for insert
to authenticated
with check (
    author_profile_id = public.current_profile_id()
    and public.has_permission('feed.reply')
    and exists (select 1 from public.feed_posts p where p.id = feed_replies.post_id)
);

drop policy "Admins can delete any feed reply" on public.feed_replies;

create policy "Moderators can delete any feed reply"
on public.feed_replies for delete
to authenticated
using (public.has_permission('feed.moderate'));

-- ---------------------------------------------------------------------------
-- 10. Notification preferences: three v1 push types
-- ---------------------------------------------------------------------------
-- replies       a reply to your post
-- cohort_posts  a new post in your cohort's private space
-- announcements Mark's announcements
-- No row means on. The app writes a row only when a member changes a toggle.

delete from public.notification_preferences
where type::text in ('feed_activity', 'direct_messages', 'travel_flags', 'coaching_nudges');

alter table public.notification_preferences
    alter column type type text using type::text;

drop type public.notification_type;

alter table public.notification_preferences
    add constraint notification_preferences_type_valid
    check (type in ('replies', 'cohort_posts', 'announcements'));

revoke update on public.notification_preferences from authenticated;
-- member_profile_id and type are included so the app can upsert; the update
-- policy pins the row to the caller and the check constraint pins the type.
grant update (member_profile_id, type, push_enabled, updated_at) on public.notification_preferences to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Last active, for weekly active members
-- ---------------------------------------------------------------------------
-- The app calls touch_last_active() when it opens or returns to the
-- foreground. member_activity keeps one row per member per day, so weekly
-- active members can be charted from launch day, not just counted today.

create table public.member_activity (
    member_profile_id uuid not null references public.member_profiles(id) on delete cascade,
    active_on date not null,
    primary key (member_profile_id, active_on)
);

alter table public.member_activity enable row level security;

create policy "Admins can read member activity"
on public.member_activity for select
to authenticated
using (public.is_admin());

create or replace function public.touch_last_active()
returns void
language plpgsql volatile security definer
set search_path = public
as $$
declare
    profile_id uuid := public.current_profile_id();
begin
    if profile_id is null then
        return;
    end if;

    update public.member_profiles
    set last_active_at = now()
    where id = profile_id;

    insert into public.member_activity (member_profile_id, active_on)
    values (profile_id, (now() at time zone 'America/New_York')::date)
    on conflict do nothing;
end;
$$;

-- ---------------------------------------------------------------------------
-- 12. Linking a login to its pre-seeded profile
-- ---------------------------------------------------------------------------
-- Profiles are pre-seeded with an email and no login. When the portal invites
-- someone, Supabase creates their auth user; this trigger links it to the
-- profile with the same email. claim_my_profile() does the same for a login
-- that already existed before this migration (for example Mark's).

create index member_profiles_email_lower_idx on public.member_profiles (lower(email));

create or replace function public.link_profile_to_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
    update public.member_profiles
    set user_id = new.id
    where user_id is null
    and new.email is not null
    and lower(email) = lower(new.email);

    return new;
end;
$$;

drop trigger if exists on_auth_user_created_link_profile on auth.users;

create trigger on_auth_user_created_link_profile
after insert on auth.users
for each row execute function public.link_profile_to_new_user();

create or replace function public.claim_my_profile()
returns uuid
language plpgsql volatile security definer
set search_path = public
as $$
declare
    login_email text := lower(auth.jwt() ->> 'email');
    profile_id uuid;
begin
    if auth.uid() is null or login_email is null then
        return null;
    end if;

    select id into profile_id from public.member_profiles where user_id = auth.uid();
    if profile_id is not null then
        return profile_id;
    end if;

    update public.member_profiles
    set user_id = auth.uid()
    where user_id is null and lower(email) = login_email
    returning id into profile_id;

    return profile_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 13. updated_at maintained by the database
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

create trigger member_profiles_updated_at before update on public.member_profiles
for each row execute function public.set_updated_at();
create trigger member_phones_updated_at before update on public.member_phones
for each row execute function public.set_updated_at();
create trigger feed_posts_updated_at before update on public.feed_posts
for each row execute function public.set_updated_at();
create trigger feed_replies_updated_at before update on public.feed_replies
for each row execute function public.set_updated_at();
create trigger notification_preferences_updated_at before update on public.notification_preferences
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------
-- Supabase grants execute on new public functions to anon directly, so revoke
-- by name as well as from PUBLIC (see 0002).

do $$
declare
    fn text;
begin
    foreach fn in array array[
        'public.current_profile_id()',
        'public.current_cohort_id()',
        'public.is_active_member()',
        'public.is_admin()',
        'public.has_permission(text)',
        'public.my_permissions()',
        'public.touch_last_active()',
        'public.claim_my_profile()'
    ] loop
        execute format('revoke execute on function %s from public, anon', fn);
        execute format('grant execute on function %s to authenticated', fn);
    end loop;

    foreach fn in array array[
        'public.enforce_pick_limits()',
        'public.link_profile_to_new_user()',
        'public.set_updated_at()'
    ] loop
        execute format('revoke execute on function %s from public, anon, authenticated', fn);
    end loop;
end
$$;

commit;
