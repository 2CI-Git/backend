-- Reproduces the live project's state as of 3 Dec 2026 (after 0001 and 0002),
-- including hand-applied drift, with fake people. Used only for local tests.
alter table public.member_profiles alter column user_id drop not null;
alter table public.member_profiles
    add column profile_headline text not null default '',
    add column phone_number text not null default '',
    add column linkedin_url text not null default '',
    add column github_url text not null default '',
    add column instagram_url text not null default '',
    add column state text not null default '',
    add column avatar_url text not null default '';
alter table public.member_profiles add constraint member_profiles_email_unique unique (email);
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('avatars','avatars',true,5242880,array['image/jpeg','image/png','image/heic','image/heif']);
-- The buggy live policy: foldername() of member_profiles.name.
create policy "Members can upload their own avatar" on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and exists (select 1 from public.member_profiles
  where member_profiles.id::text = (storage.foldername(member_profiles.name))[1] and member_profiles.user_id = auth.uid()));
create policy "Members can update their own avatar" on storage.objects for update to authenticated
using (bucket_id = 'avatars') with check (bucket_id = 'avatars');
create policy "Authenticated users can read avatars" on storage.objects for select to authenticated using (bucket_id = 'avatars');

insert into public.cohorts (id, name, city, starts_on, ends_on, status) values
 ('00000000-0000-0000-0000-0000000000c1','Charlotte 2025','Charlotte',null,null,'completed'),
 ('00000000-0000-0000-0000-0000000000c2','Scottsdale Feb 2026','Scottsdale','2026-01-01','2026-12-31','completed'),
 ('00000000-0000-0000-0000-0000000000c3','Denver May 2026','Denver',null,null,'completed'),
 ('00000000-0000-0000-0000-0000000000c4','Nashville Sep 2026','Nashville','2026-09-09','2026-09-11','completed'),
 ('00000000-0000-0000-0000-0000000000c5','Charlotte Dec 2026','Charlotte','2026-12-14','2026-12-16','upcoming');

insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-00000000000a','alice@example.com'),   -- member, cohort 2
 ('00000000-0000-0000-0000-00000000000b','bob@example.com'),     -- council, cohort 3
 ('00000000-0000-0000-0000-00000000000d','dana@example.com');    -- admin, no profile link yet

insert into public.member_profiles (id, user_id, role, name, email, cohort_id, city, state, phone_number, onboarding_completed_at) values
 ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000a','member','Alice','alice@example.com','00000000-0000-0000-0000-0000000000c2','Seattle, WA','','555-0101', now()),
 ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000b','council','Bob','bob@example.com','00000000-0000-0000-0000-0000000000c3','Denver','CO','555-0102', null),
 ('00000000-0000-0000-0000-0000000000d1',null,'admin','Dana','Dana@Example.com',null,'Denver','CO','555-0104', null),
 ('00000000-0000-0000-0000-0000000000e1',null,'member','Erin','erin@example.com','00000000-0000-0000-0000-0000000000c3','Austin','TX','', null),
 ('00000000-0000-0000-0000-0000000000f1',null,'member','Frank','frank@example.com','00000000-0000-0000-0000-0000000000c5','Chicago','IL','555-0106', null);

insert into public.affinity_labels (name) values ('Design'),('AI'),('Seattle'),('Product');
insert into public.member_affinity_labels select '00000000-0000-0000-0000-0000000000a1', id from public.affinity_labels;
insert into public.feed_posts (id, author_profile_id, type, title, body) values
 ('00000000-0000-0000-0000-000000000a01','00000000-0000-0000-0000-0000000000a1','update','Test','Test post');
insert into public.feed_replies (post_id, author_profile_id, body) values
 ('00000000-0000-0000-0000-000000000a01','00000000-0000-0000-0000-0000000000a1','Test reply');
insert into public.notification_preferences (member_profile_id, type)
select '00000000-0000-0000-0000-0000000000a1', t::public.notification_type
from unnest(array['feed_activity','direct_messages','travel_flags','coaching_nudges']) t;
