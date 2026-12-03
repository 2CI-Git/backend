-- Behaviour checks for 0008 (App Review sandbox and deletion requests). Runs after the earlier
-- checks: Alice (cohort 2), Erin, and Dana (admin) have phones registered.
\set ON_ERROR_STOP on
\set alice    '00000000-0000-0000-0000-00000000000a'
\set dana     '00000000-0000-0000-0000-00000000000d'
\set reviewer '00000000-0000-0000-0000-0000000000ae'

\i :dir/../sandbox/review_sandbox_seed.sql

-- The reviewer's login links to their sample profile by email.
insert into auth.users (id, email) values (:'reviewer', 'AppReview@the2ci.com');
do $$ begin
    assert (select user_id from member_profiles where email = 'appreview@the2ci.com') = '00000000-0000-0000-0000-0000000000ae', 'reviewer linked';
    assert (select count(*) from member_profiles where is_sample) = 8, 'eight sample profiles';
    assert (select count(*) from feed_posts p join member_profiles m on m.id = p.author_profile_id where m.is_sample) = 5, 'five sample posts';
    assert (select count(*) from push_outbox o join member_profiles m on m.id = o.member_profile_id where m.is_sample) = 0, 'seeding pushed nothing';
    raise notice 'seed: ok';
end $$;

-- Re-running the seed refreshes it and keeps the reviewer linked.
\i :dir/../sandbox/review_sandbox_seed.sql
do $$ begin
    assert (select user_id from member_profiles where email = 'appreview@the2ci.com') = '00000000-0000-0000-0000-0000000000ae', 'still linked after refresh';
    assert (select count(*) from member_profiles where is_sample) = 8, 'still eight';
    assert (select count(*) from feed_replies r join member_profiles m on m.id = r.author_profile_id where m.is_sample) = 5, 'five sample replies';
    raise notice 'seed refresh: ok';
end $$;

-- ---------------- The reviewer sees only the sample network ----------------
delete from push_outbox;
begin;
select set_config('request.jwt.claim.sub', :'reviewer', true), set_config('request.jwt.claims', '{"email":"appreview@the2ci.com"}', true);
set local role authenticated;
select register_device('abab0000000000000000000000000000000000000000000000000000000000ab', 'production');
do $$ begin
    assert (select count(*) from member_profiles) = 8, 'reviewer sees the 8 sample profiles only';
    assert not exists (select 1 from member_profiles where not is_sample), 'no real profiles';
    assert (select string_agg(name, ',') from cohorts) = 'Austin Feb 2026', 'sample cohort only';
    assert (select count(*) from feed_posts) = 5, 'sample posts only';
    assert (select count(*) from member_phones) = 6, 'sample phones only (7, one hidden)';
    assert not exists (select 1 from member_affinity_labels a join member_profiles m on m.id = a.member_profile_id where not m.is_sample), 'labels';
    -- Can't reach real posts even by id.
    begin
        insert into feed_replies (post_id, author_profile_id, body)
        select id, current_profile_id(), 'x' from feed_posts where title = 'Main feed question';
        assert not exists (select 1 from feed_replies where body = 'x'), 'reply to a real post';
    end;
    -- Can post and reply in the sample network.
    insert into feed_posts (author_profile_id, type, title, body, cohort_id)
    values (current_profile_id(), 'update', 'Reviewer cohort post', 'b', current_cohort_id());
    insert into feed_replies (post_id, author_profile_id, body)
    select id, current_profile_id(), 'Reviewer reply' from feed_posts where title like 'How did you handle%';
    perform record_activity('visit');
    raise notice 'reviewer world: ok';
end $$;
commit;

do $$ begin
    assert not exists (select 1 from push_outbox o join member_profiles m on m.id = o.member_profile_id where not m.is_sample),
        'reviewer posts and replies reach no real phone';
    assert not exists (select 1 from feed_replies r join feed_posts p on p.id = r.post_id join member_profiles m on m.id = p.author_profile_id
        where r.body = 'x'), 'no reply landed on a real post';
end $$;

-- ---------------- Real members never see it ----------------
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
do $$ begin
    assert not exists (select 1 from member_profiles where is_sample), 'alice sees no sample profiles';
    assert not exists (select 1 from cohorts where is_sample), 'no sample cohort';
    assert not exists (select 1 from feed_posts where title like 'Reviewer%' or title like 'How did you handle%'), 'no sample posts';
    assert not exists (select 1 from feed_replies where body = 'Reviewer reply'), 'no sample replies';
    assert (select count(*) from member_phones where member_profile_id::text like '5a000000%') = 0, 'no sample phones';
    insert into member_feedback (body, source, screen) values ('Please delete my account.', 'account_deletion', 'Settings');
    assert (select count(*) from member_feedback where source = 'account_deletion') = 1, 'deletion request saved';
    begin update member_profiles set is_sample = true where id = current_profile_id(); assert false, 'member set is_sample';
    exception when insufficient_privilege then null; end;
    raise notice 'alice world: ok';
end $$;
commit;

-- Admins too, and the reviewer's activity stays out of the admin's reads.
begin;
select set_config('request.jwt.claim.sub', :'dana', true), set_config('request.jwt.claims', '{"email":"dana@example.com"}', true);
set local role authenticated;
do $$ begin
    assert not exists (select 1 from member_profiles where is_sample), 'admin sees no sample profiles';
    assert not exists (select 1 from member_daily_activity a where a.member_profile_id::text like '5a000000%'), 'no sample activity';
    assert not exists (select 1 from member_activity a where a.member_profile_id::text like '5a000000%'), 'no sample last-active';
    raise notice 'admin world: ok';
end $$;
commit;

-- Members can switch new-post pushes off.
delete from push_outbox;
insert into notification_preferences (member_profile_id, type, push_enabled) select id, 'new_posts', false from member_profiles where name = 'Erin';
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
insert into feed_posts (author_profile_id, type, title, body) values (current_profile_id(), 'resource', 'A good read', 'b');
commit;
do $$ begin
    assert (select string_agg(m.name, ',') from push_outbox o join member_profiles m on m.id = o.member_profile_id) = 'Dana', 'new post respects the switch, skips author and reviewer';
    raise notice 'new post pushes: ok';
end $$;
delete from notification_preferences;

-- Refreshing the seed with the reviewer's phone registered queues nothing.
delete from push_outbox;
\i :dir/../sandbox/review_sandbox_seed.sql
do $$ begin
    assert (select count(*) from push_outbox) = 0, 'refresh pushed nothing';
    assert (select count(*) from device_tokens d join member_profiles m on m.id = d.member_profile_id where m.is_sample) = 1, 'reviewer phone kept';
end $$;

-- A real announcement skips the reviewer's phone.
delete from push_outbox;
do $$
declare dana_id uuid := (select id from member_profiles where name = 'Dana'); a uuid;
begin
    insert into announcements (title, body, created_by) values ('Real news', 'b', dana_id) returning id into a;
    perform publish_announcement(a);
    assert (select count(*) from push_outbox) > 0, 'announcement queued';
    assert not exists (select 1 from push_outbox o join member_profiles m on m.id = o.member_profile_id where m.is_sample), 'reviewer not notified';
    raise notice 'announcement isolation: ok';
end $$;
