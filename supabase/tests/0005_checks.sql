-- Behaviour checks for 0005 (push and announcements). Runs after the 0003 and
-- 0004 checks: Alice is an active member in cohort 2, Bob is deactivated,
-- Dana is a linked admin, and Erin has signed in.
\set ON_ERROR_STOP on
\set alice '00000000-0000-0000-0000-00000000000a'
\set bob   '00000000-0000-0000-0000-00000000000b'
\set dana  '00000000-0000-0000-0000-00000000000d'
\set erin  '00000000-0000-0000-0000-0000000000e0'

-- Erin joins Alice's cohort so cohort posts have someone to reach.
update member_profiles set cohort_id = (select cohort_id from member_profiles where name = 'Alice'), is_active = true where name = 'Erin';
delete from feed_posts;
delete from push_outbox;

-- ---------------- Phones register ----------------
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
select register_device('AAAA0000000000000000000000000000000000000000000000000000000000aa', 'sandbox');
do $$ begin
    assert (select count(*) from device_tokens) = 1, 'alice sees her token';
    assert (select token from device_tokens) = 'aaaa0000000000000000000000000000000000000000000000000000000000aa', 'token lowercased';
    begin perform 1 from push_outbox; assert false, 'member read outbox';
    exception when insufficient_privilege then null; end;
    begin perform claim_push_batch(10); assert false, 'member claimed pushes';
    exception when insufficient_privilege then null; end;
    begin perform publish_announcement(gen_random_uuid()); assert false, 'member published';
    exception when insufficient_privilege then null; end;
    begin insert into device_tokens (token, member_profile_id, environment) values ('bb', current_profile_id(), 'sandbox'); assert false, 'direct token insert';
    exception when insufficient_privilege then null; end;
    raise notice 'alice registers: ok';
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', :'erin', true), set_config('request.jwt.claims', '{"email":"erin@example.com"}', true);
set local role authenticated;
select register_device('eeee0000000000000000000000000000000000000000000000000000000000ee', 'production');
commit;

begin;
select set_config('request.jwt.claim.sub', :'dana', true), set_config('request.jwt.claims', '{"email":"dana@example.com"}', true);
set local role authenticated;
select register_device('dddd0000000000000000000000000000000000000000000000000000000000dd', 'production');
commit;

begin;
select set_config('request.jwt.claim.sub', :'bob', true), set_config('request.jwt.claims', '{"email":"bob@example.com"}', true);
set local role authenticated;
do $$ begin
    begin perform register_device('bbbb0000000000000000000000000000000000000000000000000000000000bb', 'production'); assert false, 'deactivated registered';
    exception when insufficient_privilege then null; end;
    raise notice 'deactivated cannot register: ok';
end $$;
commit;

-- ---------------- Announcements from the portal ----------------
do $$
declare
    dana_id uuid := (select id from member_profiles where name = 'Dana');
    cohort2 uuid := (select cohort_id from member_profiles where name = 'Alice');
    a uuid; post uuid; again uuid;
begin
    insert into announcements (title, body, created_by) values ('Welcome to 2CI', 'The app is live.', dana_id) returning id into a;
    post := publish_announcement(a);
    assert (select type::text from feed_posts where id = post) = 'announcement' and (select cohort_id from feed_posts where id = post) is null, 'posted to everyone';
    assert (select status from announcements where id = a) = 'sent', 'marked sent';
    again := publish_announcement(a);
    assert again = post and (select count(*) from feed_posts) = 1, 'publishing twice is a no-op';
    assert (select string_agg(m.name, ',' order by m.name) from push_outbox o join member_profiles m on m.id = o.member_profile_id where o.topic = 'announcements') = 'Alice,Dana,Erin',
        'announcement pushes to active members with a phone, the sender included (0007)';
    assert (select title from push_outbox limit 1) = 'Welcome to 2CI', 'push title';

    -- Alice switches announcements off.
    insert into notification_preferences (member_profile_id, type, push_enabled) select id, 'announcements', false from member_profiles where name = 'Alice';
    delete from push_outbox;
    insert into announcements (title, body, created_by, cohort_id) values ('Cohort 2 dinner', 'Thursday at 7.', dana_id, cohort2) returning id into a;
    post := publish_announcement(a);
    assert (select cohort_id from feed_posts where id = post) = cohort2, 'cohort announcement lands in the cohort space';
    assert (select string_agg(m.name, ',' order by m.name) from push_outbox o join member_profiles m on m.id = o.member_profile_id) = 'Dana,Erin', 'cohort only plus the sender, preference respected';
    delete from notification_preferences;

    -- Scheduled: due ones go out on the next run; future ones wait.
    delete from push_outbox;
    insert into announcements (title, body, created_by, status, send_at) values
        ('Due', 'b', dana_id, 'scheduled', now() - interval '1 minute'),
        ('Later', 'b', dana_id, 'scheduled', now() + interval '1 day');
    perform run_push_jobs();
    assert (select status from announcements where title = 'Due') = 'sent', 'due announcement published';
    assert (select status from announcements where title = 'Later') = 'scheduled', 'future announcement waits';
    begin insert into announcements (title, body, created_by, status) values ('x', 'b', dana_id, 'scheduled'); assert false, 'scheduled with no time';
    exception when check_violation then null; end;
    raise notice 'announcements: ok';
end $$;

-- ---------------- Cohort posts and replies from the app ----------------
delete from push_outbox;
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
insert into feed_posts (author_profile_id, type, title, body, cohort_id)
values (current_profile_id(), 'update', 'Anyone in Seattle next week?', 'b', current_cohort_id());
insert into feed_posts (author_profile_id, type, title, body)
values (current_profile_id(), 'update', 'Main feed question', 'b');
commit;
do $$ begin
    assert (select topic || '|' || title || '|' || body from push_outbox where topic = 'cohort_posts') = 'cohort_posts|Alice in Cohort 2|Anyone in Seattle next week?', 'cohort push text';
    -- 0008: a main-feed post notifies everyone but its author.
    assert (select string_agg(m.name || ':' || o.title || ':' || o.body, ',' order by m.name) from push_outbox o join member_profiles m on m.id = o.member_profile_id where o.topic = 'new_posts')
        = 'Dana:Alice posted:Main feed question,Erin:Alice posted:Main feed question', 'new post pushes to everyone else (0008)';
    assert (select count(*) from push_outbox) = 3, 'one cohort push, two new-post pushes';
end $$;

delete from push_outbox;
begin;
select set_config('request.jwt.claim.sub', :'erin', true), set_config('request.jwt.claims', '{"email":"erin@example.com"}', true);
set local role authenticated;
insert into feed_replies (post_id, author_profile_id, body)
select id, current_profile_id(), 'I will be!' from feed_posts where title = 'Main feed question';
commit;
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
insert into feed_replies (post_id, author_profile_id, body)
select id, current_profile_id(), 'Great' from feed_posts where title = 'Main feed question';
commit;
do $$ begin
    -- 0019: Alice's own reply reaches Erin, who replied before her, but not Alice.
    assert (select count(*) from push_outbox) = 2, 'own reply does not push to its author';
    assert (select m.name || '|' || o.topic || '|' || o.title || '|' || o.body from push_outbox o join member_profiles m on m.id = o.member_profile_id where m.name = 'Alice')
        = 'Alice|replies|Erin replied to “Main feed question”|I will be!', 'reply push to post author';
    assert exists (select 1 from push_outbox o join member_profiles m on m.id = o.member_profile_id where m.name = 'Erin' and o.body = 'Great'), 'and to the earlier replier (0019)';
    raise notice 'cohort posts and replies: ok';
end $$;

-- ---------------- The sender claims a batch ----------------
begin;
set local role service_role;
do $$
declare n int;
begin
    select count(*) into n from claim_push_batch(10);
    assert n = 2, 'claims pending (0019: two reply pushes)';
    select count(*) into n from claim_push_batch(10);
    assert n = 0, 'claimed rows are not handed out twice';
    raise notice 'claim batch: ok';
end $$;
commit;

-- ---------------- Sign-out unregisters; tokens move between members ----------------
begin;
select set_config('request.jwt.claim.sub', :'erin', true), set_config('request.jwt.claims', '{"email":"erin@example.com"}', true);
set local role authenticated;
select register_device('aaaa0000000000000000000000000000000000000000000000000000000000aa', 'sandbox');
select unregister_device('eeee0000000000000000000000000000000000000000000000000000000000ee');
do $$ begin
    assert (select string_agg(token, ',') from device_tokens) = 'aaaa0000000000000000000000000000000000000000000000000000000000aa', 'erin now owns the shared phone, her old one is gone';
    raise notice 'tokens: ok';
end $$;
commit;

-- ---------------- anon ----------------
begin;
set local role anon;
do $$ begin
    begin perform register_device('aa', 'sandbox'); assert false, 'anon registered';
    exception when insufficient_privilege then null; end;
    begin perform 1 from announcements; assert false, 'anon read announcements';
    exception when insufficient_privilege then null; end;
    raise notice 'anon push: ok';
end $$;
commit;
