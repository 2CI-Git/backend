-- Behaviour checks for 0023 (the Council's own space).
\set ON_ERROR_STOP on

do $$
declare
    council uuid := (select id from cohorts where kind = 'council' and not is_sample);
    bob uuid := (select id from member_profiles where name = 'Bob');      -- council
    erin uuid := (select id from member_profiles where name = 'Erin');    -- member
    alice uuid := (select id from member_profiles where name = 'Alice');  -- member
begin
    assert council is not null, 'the Council row exists';
    assert (select number is null and name = 'Council' from cohorts where id = council), 'no number';
    assert not exists (select 1 from member_cohorts where cohort_id = council), 'nobody is placed in it';
    assert member_in_space(bob, council), 'Bob (council) is in it';
    assert not member_in_space(alice, council), 'Alice (member) is not';
    begin
        insert into cohorts (name, kind, status) values ('Council 2', 'council', 'active');
        assert false, 'only one Council';
    exception when unique_violation then null;
    end;
    begin
        insert into cohorts (name, kind, status) values ('Cohort with no number', 'cohort', 'planned');
        assert false, 'cohorts still need a number';
    exception when check_violation then null;
    end;

    -- Erin joins the Council for the push checks; both have phones.
    update member_profiles set role = 'council' where id = erin;
    insert into device_tokens (token, member_profile_id, environment)
    values ('ee00000000000000000000000000000000000000000000000000000000000ee', erin, 'sandbox'),
           ('bb00000000000000000000000000000000000000000000000000000000000bb', bob, 'sandbox')
    on conflict do nothing;
    delete from push_outbox;
end $$;

-- Bob, a Council member, reads and posts in the Council space.
begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Bob'), true);
set local role authenticated;
do $$
declare council uuid := (select id from cohorts where kind = 'council');
begin
    assert council is not null, 'members can see the Council row';
    assert in_my_cohort(council), 'Bob is in the Council space';
    insert into feed_posts (author_profile_id, type, title, body, cohort_id)
    values (current_profile_id(), 'update', '0023 council post', 'Just us', council);
    assert exists (select 1 from feed_posts where title = '0023 council post'), 'Bob reads it';
end $$;
commit;

do $$
declare
    bob uuid := (select id from member_profiles where name = 'Bob');
    erin uuid := (select id from member_profiles where name = 'Erin');
begin
    assert (select count(*) from push_outbox) = 1, 'one push: ' || (select string_agg(topic || ':' || title, ', ') from push_outbox);
    assert (select member_profile_id = erin and topic = 'council_posts' and title = 'Bob in the Council'
            from push_outbox), 'Erin hears, under Council posts';
    delete from push_outbox;

    -- Erin switches Council posts off.
    insert into notification_preferences (member_profile_id, type, push_enabled) values (erin, 'council_posts', false);
    insert into feed_posts (author_profile_id, type, title, body, cohort_id)
    values (bob, 'update', '0023 second', 'x', (select id from cohorts where kind = 'council'));
    assert (select count(*) from push_outbox) = 0, 'switched off';
    delete from notification_preferences where member_profile_id = erin and type = 'council_posts';

    -- Erin replies, then leaves the Council: Bob's next reply doesn't reach her.
    insert into feed_replies (post_id, author_profile_id, body)
    select id, erin, 'Agreed' from feed_posts where title = '0023 council post';
    assert (select count(*) from push_outbox where member_profile_id = bob and topic = 'replies') = 1, 'Bob hears Erin''s reply';
    update member_profiles set role = 'member' where id = erin;
    delete from push_outbox;
    insert into feed_replies (post_id, author_profile_id, body)
    select id, bob, 'Thanks' from feed_posts where title = '0023 council post';
    assert (select count(*) from push_outbox) = 0, 'ex-Council member hears nothing';
end $$;

-- Alice, a member, can't see or post in it.
begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Alice'), true);
set local role authenticated;
do $$
declare council uuid := (select id from cohorts where kind = 'council');
begin
    assert not in_my_cohort(council), 'Alice is not in it';
    assert not exists (select 1 from feed_posts where title like '0023 %'), 'Alice can''t read Council posts';
    assert not exists (select 1 from feed_replies r join feed_posts p on p.id = r.post_id where p.title like '0023 %'), 'or their replies';
    begin
        insert into feed_posts (author_profile_id, type, title, body, cohort_id)
        values (current_profile_id(), 'update', '0023 sneak', 'x', council);
        assert false, 'Alice can''t post there';
    exception when insufficient_privilege then null;
    end;
end $$;
commit;

do $$
begin
    delete from feed_posts where title like '0023 %';
    delete from device_tokens where token in ('ee00000000000000000000000000000000000000000000000000000000000ee',
                                              'bb00000000000000000000000000000000000000000000000000000000000bb');
    delete from push_outbox;
end $$;
