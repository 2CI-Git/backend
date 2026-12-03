-- Behaviour checks for 0003, run as real member sessions (role authenticated
-- with JWT claims), because the SQL editor's superuser bypasses RLS.
\set ON_ERROR_STOP on
\set alice '00000000-0000-0000-0000-00000000000a'
\set bob   '00000000-0000-0000-0000-00000000000b'

-- Data fixes as a superuser.
do $$
begin
    assert (select string_agg(number || ':' || name || ':' || starts_on || ':' || ends_on || ':' || status, ' | ' order by number) from cohorts)
        = '1:Charlotte Nov 2025:2025-11-17:2025-11-19:completed | 2:Scottsdale Feb 2026:2026-02-18:2026-02-20:completed | 3:Denver May 2026:2026-05-18:2026-05-20:completed | 4:Nashville Sep 2026:2026-09-09:2026-09-11:completed | 5:Charlotte Feb 2027:2027-02-02:2027-02-04:upcoming', 'cohorts';
    assert (select count(*) from affinity_labels where family = 'challenge') = 6, 'six challenges';
    assert (select count(*) from member_affinity_labels) = 0, 'test picks removed';
    assert (select count(*) from goals) = 8, 'eight goals';
    assert (select count(*) from member_phones) = 4, 'phones copied (blank skipped)';
    assert (select phone_number from member_phones where member_profile_id = '00000000-0000-0000-0000-0000000000a1') = '555-0101', 'phone value';
    assert not exists (select 1 from information_schema.columns where table_name = 'member_profiles' and column_name = 'phone_number'), 'phone column dropped';
    assert (select city || ',' || state from member_profiles where name = 'Alice') = 'Seattle,WA', 'city split';
    assert (select count(*) from notification_preferences) = 0, 'test prefs removed';
    raise notice 'data fixes: ok';
end $$;

-- A new login links itself to its pre-seeded profile (case-insensitive email).
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e0', 'ERIN@example.com');
do $$ begin
    assert (select user_id from member_profiles where name = 'Erin') = '00000000-0000-0000-0000-0000000000e0', 'trigger linked Erin';
    raise notice 'link trigger: ok';
end $$;

-- ---------------- Alice: member, cohort 2 ----------------
begin;
select set_config('request.jwt.claim.sub', :'alice', true),
       set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
do $$
declare n int; challenge_ids uuid[]; goal_ids uuid[];
begin
    -- profile saves, including the fields 0002 forgot
    update member_profiles set title = 'VP Ops', profile_headline = 'Hi', linkedin_url = 'x', state = 'WA', avatar_url = 'a', county = 'King County', latitude = 47.6, longitude = -122.3
    where id = current_profile_id();
    get diagnostics n = row_count; assert n = 1, 'alice saves profile';

    begin update member_profiles set role = 'admin' where id = current_profile_id(); assert false, 'role write allowed';
    exception when insufficient_privilege then null; end;
    begin update member_profiles set area = 'Hack' where id = current_profile_id(); assert false, 'area write allowed';
    exception when insufficient_privilege then null; end;

    update member_profiles set title = 'x' where name = 'Bob';
    get diagnostics n = row_count; assert n = 0, 'alice edits bob';

    -- avatars: own folder yes, someone else's no
    insert into storage.objects (bucket_id, name) values ('avatars', current_profile_id() || '/avatar.jpg');
    begin insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000b1/avatar.jpg'); assert false, 'foreign avatar';
    exception when insufficient_privilege then null; end;

    -- picks: 2 challenges, 3 goals
    select array_agg(id order by sort_order) into challenge_ids from affinity_labels;
    select array_agg(id order by sort_order) into goal_ids from goals;
    insert into member_affinity_labels (member_profile_id, affinity_label_id) values (current_profile_id(), challenge_ids[1]), (current_profile_id(), challenge_ids[2]);
    begin insert into member_affinity_labels (member_profile_id, affinity_label_id) values (current_profile_id(), challenge_ids[3]); assert false, '3rd challenge';
    exception when check_violation then null; end;
    insert into member_goals (member_profile_id, goal_id) values (current_profile_id(), goal_ids[1]), (current_profile_id(), goal_ids[2]), (current_profile_id(), goal_ids[3]);
    begin insert into member_goals (member_profile_id, goal_id) values (current_profile_id(), goal_ids[4]); assert false, '4th goal';
    exception when check_violation then null; end;
    delete from member_goals where member_profile_id = current_profile_id() and goal_id = goal_ids[3];
    get diagnostics n = row_count; assert n = 1, 'remove goal';
    begin insert into member_goals (member_profile_id, goal_id) values ('00000000-0000-0000-0000-0000000000b1', goal_ids[1]); assert false, 'goal for bob';
    exception when insufficient_privilege then null; end;

    -- phones: hide mine; I still see my own
    update member_phones set hide_phone = true where member_profile_id = current_profile_id();
    get diagnostics n = row_count; assert n = 1, 'hide phone';
    assert (select count(*) from member_phones) = 4, 'alice sees own + 3 visible';

    -- feed
    insert into feed_posts (author_profile_id, type, title, body) values (current_profile_id(), 'update', 'Main', 'b');
    insert into feed_posts (author_profile_id, type, title, body, cohort_id) values (current_profile_id(), 'update', 'Cohort 2 only', 'b', current_cohort_id());
    begin insert into feed_posts (author_profile_id, type, title, body, cohort_id) values (current_profile_id(), 'update', 'x', 'b', '00000000-0000-0000-0000-0000000000c3'); assert false, 'post to other cohort';
    exception when insufficient_privilege then null; end;
    begin insert into feed_posts (author_profile_id, type, title, body) values (current_profile_id(), 'announcement', 'x', 'b'); assert false, 'member announcement';
    exception when insufficient_privilege then null; end;
    begin insert into feed_posts (author_profile_id, type, title, body) values ('00000000-0000-0000-0000-0000000000b1', 'update', 'x', 'b'); assert false, 'post as bob';
    exception when insufficient_privilege then null; end;
    insert into feed_replies (post_id, author_profile_id, body) select id, current_profile_id(), 'r' from feed_posts where title = 'Main';
    update feed_posts set title = 'Main edited' where title = 'Main';
    get diagnostics n = row_count; assert n = 1, 'edit own post';

    -- prefs: no row = on; member writes one row
    insert into notification_preferences (member_profile_id, type, push_enabled) values (current_profile_id(), 'cohort_posts', false);
    begin insert into notification_preferences (member_profile_id, type) values (current_profile_id(), 'travel_flags'); assert false, 'old pref type';
    exception when check_violation then null; end;

    -- the app's upserts (PostgREST merge-duplicates = on conflict do update of every sent column)
    insert into notification_preferences (member_profile_id, type, push_enabled) values (current_profile_id(), 'cohort_posts', true)
    on conflict (member_profile_id, type) do update set member_profile_id = excluded.member_profile_id, type = excluded.type, push_enabled = excluded.push_enabled;
    assert (select push_enabled from notification_preferences where type = 'cohort_posts'), 'pref upsert';
    insert into member_phones (member_profile_id, phone_number, hide_phone) values (current_profile_id(), '555-0199', true)
    on conflict (member_profile_id) do update set member_profile_id = excluded.member_profile_id, phone_number = excluded.phone_number, hide_phone = excluded.hide_phone;
    assert (select phone_number from member_phones where member_profile_id = current_profile_id()) = '555-0199', 'phone upsert';
    begin
        insert into member_phones (member_profile_id, phone_number) values ('00000000-0000-0000-0000-0000000000f1', 'x')
        on conflict (member_profile_id) do update set phone_number = excluded.phone_number;
        assert false, 'upsert onto frank phone';
    exception when insufficient_privilege then null; end;
    assert (select phone_number from member_phones where member_profile_id = '00000000-0000-0000-0000-0000000000f1') = '555-0106', 'frank phone untouched';

    perform record_activity('visit');
    assert (select last_active_at is not null from member_profiles where id = current_profile_id()), 'last active';
    assert (select count(*) from my_permissions()) = 7, 'member has 7 permissions';
    assert claim_my_profile() = '00000000-0000-0000-0000-0000000000a1', 'claim returns own';
    raise notice 'alice (member): ok';
end $$;
commit;

-- ---------------- Bob: council, cohort 3 ----------------
begin;
select set_config('request.jwt.claim.sub', :'bob', true),
       set_config('request.jwt.claims', '{"email":"bob@example.com"}', true);
set local role authenticated;
do $$
declare n int;
begin
    assert not exists (select 1 from feed_posts where title = 'Cohort 2 only'), 'bob cannot see cohort 2 post';
    assert exists (select 1 from feed_posts where title = 'Main edited'), 'bob sees main feed';
    assert (select count(*) from feed_replies) = 2, 'bob sees replies on visible posts';
    assert not exists (select 1 from member_phones where member_profile_id = '00000000-0000-0000-0000-0000000000a1'), 'alice phone hidden from bob';
    assert exists (select 1 from member_phones where member_profile_id = '00000000-0000-0000-0000-0000000000f1'), 'frank phone visible';
    begin insert into feed_replies (post_id, author_profile_id, body) select id, current_profile_id(), 'r' from feed_posts where title = 'Cohort 2 only';
    exception when others then null; end;
    assert (select count(*) from feed_replies where body = 'r' and author_profile_id = current_profile_id()) = 0, 'no reply to hidden post';
    delete from feed_posts where title = 'Main edited'; get diagnostics n = row_count; assert n = 0, 'bob deletes alice post';
    assert (select count(*) from member_goals) = 2, 'bob reads alice goals';
    assert (select count(*) from notification_preferences) = 0, 'bob cannot read alice prefs';
    begin perform 1 from member_activity; exception when others then null; end;
    assert (select count(*) from member_activity) = 0, 'bob cannot read activity';
    insert into feed_posts (author_profile_id, type, title, body, cohort_id) values (current_profile_id(), 'update', 'Cohort 3 only', 'b', current_cohort_id());
    raise notice 'bob (council): ok';
end $$;
commit;

-- ---------------- Dana: admin who signed up before 0003; claims profile ----------------
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true),
       set_config('request.jwt.claims', '{"email":"dana@example.com"}', true);
set local role authenticated;
do $$
declare n int;
begin
    assert not is_admin(), 'unlinked dana is not admin yet';
    assert (select count(*) from member_profiles) = 0, 'unlinked login reads nothing';
    assert claim_my_profile() = '00000000-0000-0000-0000-0000000000d1', 'dana claims';
    assert is_admin(), 'dana admin after claim';
    assert (select count(*) from feed_posts where cohort_id is not null) = 2, 'admin reads all cohort posts';
    assert exists (select 1 from member_phones where member_profile_id = '00000000-0000-0000-0000-0000000000a1'), 'admin sees hidden phone';
    insert into feed_posts (author_profile_id, type, title, body) values (current_profile_id(), 'announcement', 'Hello', 'b');
    delete from feed_posts where title = 'Main edited'; get diagnostics n = row_count; assert n = 1, 'admin moderates';
    assert (select count(*) from member_activity) = 1, 'admin reads activity';
    raise notice 'dana (admin): ok';
end $$;
commit;

-- ---------------- Deactivated member loses access ----------------
update member_profiles set is_active = false where name = 'Bob';
begin;
select set_config('request.jwt.claim.sub', :'bob', true), set_config('request.jwt.claims', '{"email":"bob@example.com"}', true);
set local role authenticated;
do $$ begin
    assert (select count(*) from feed_posts) = 0, 'deactivated reads no posts';
    assert (select count(*) from member_profiles where name <> 'Bob') = 0, 'deactivated reads no directory';
    raise notice 'deactivated: ok';
end $$;
commit;

-- ---------------- anon sees nothing ----------------
begin;
set local role anon;
do $$ begin
    assert (select count(*) from member_profiles) = 0 and (select count(*) from feed_posts) = 0 and (select count(*) from member_phones) = 0, 'anon';
    begin perform has_permission('feed.read'); assert false, 'anon rpc'; exception when insufficient_privilege then null; end;
    raise notice 'anon: ok';
end $$;
commit;
