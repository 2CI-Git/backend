-- Behaviour checks for 0019 (the push playbook, batch 1).
\set ON_ERROR_STOP on

delete from push_outbox;
update member_profiles set is_active = true where name in ('Alice', 'Bob', 'Erin', 'Dana');
insert into device_tokens (token, member_profile_id, environment)
select lpad(to_hex(row_number() over () + 100), 64, 'd'), id, 'sandbox' from member_profiles
where name in ('Alice', 'Bob', 'Erin', 'Dana')
on conflict do nothing;

-- ---------------- Time zones ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
begin
    update member_profiles set state = '' where id = alice;
    assert member_time_zone(alice) = 'America/New_York', 'no state, no phone: Eastern';
    assert member_time_zone(bob) = 'America/Denver', 'Colorado: Mountain';
    insert into member_push_settings (member_profile_id, time_zone) values (bob, 'America/Los_Angeles');
    assert member_time_zone(bob) = 'America/Los_Angeles', 'the phone wins';
    delete from member_push_settings where member_profile_id = bob;
    raise notice 'time zones: ok';
end $$;

begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Alice'), true);
set local role authenticated;
do $$
begin
    perform set_my_time_zone('America/Chicago');
    assert (select time_zone from member_push_settings) = 'America/Chicago', 'Alice saved her zone';
    begin
        perform set_my_time_zone('Mars/Olympus');
        assert false, 'unknown zones are refused';
    exception when invalid_parameter_value then null;
    end;
    perform set_my_post_delivery('summary', '07:30');
    assert (select post_delivery = 'summary' and summary_time = '07:30' from member_push_settings), 'summary chosen';
    perform record_push_open('events');
    perform record_push_open('nonsense');
    begin
        insert into member_push_settings (member_profile_id, post_delivery) values (current_profile_id(), 'live');
        assert false, 'no direct writes';
    exception when insufficient_privilege then null;
    end;
    assert (select count(*) from push_open_counts) = 0, 'members cannot read open counts';
end $$;
commit;

-- Everyone in a zone where it's midday right now, so the daytime rules pass.
do $$
declare
    noon text := (select name from pg_timezone_names
                  where name like 'Etc/GMT%' and extract(hour from now() at time zone name) = 13 limit 1);
begin
    insert into member_push_settings (member_profile_id, time_zone)
    select id, noon from member_profiles where name in ('Alice', 'Bob', 'Erin', 'Dana')
    on conflict (member_profile_id) do update set time_zone = excluded.time_zone;
    assert (select opens from push_open_counts where topic = 'events') = 1, 'one open counted, the unknown topic ignored';
end $$;

-- ---------------- Posts, summary choice, replies, mutes ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
    erin uuid := (select id from member_profiles where name = 'Erin');
    post uuid;
begin
    insert into feed_posts (author_profile_id, type, title, body) values (erin, 'update', 'Q1 planning?', 'How?') returning id into post;
    assert exists (select 1 from push_outbox where post_id = post and member_profile_id = bob and topic = 'new_posts'), 'Bob hears live';
    assert not exists (select 1 from push_outbox where post_id = post and member_profile_id = alice), 'Alice chose the summary';

    delete from push_outbox;
    insert into feed_replies (post_id, author_profile_id, body) values (post, bob, 'Good one');
    assert (select count(*) from push_outbox where topic = 'replies') = 1
       and exists (select 1 from push_outbox where member_profile_id = erin), 'first reply: the author only';
    delete from push_outbox;
    insert into feed_replies (post_id, author_profile_id, body) values (post, alice, 'Same here');
    assert exists (select 1 from push_outbox where member_profile_id = erin and topic = 'replies'), 'author hears';
    assert exists (select 1 from push_outbox where member_profile_id = bob and topic = 'replies'), 'earlier replier hears';
    assert not exists (select 1 from push_outbox where member_profile_id = alice), 'not the replier';

    insert into conversation_mutes (member_profile_id, post_id) values (bob, post);
    delete from push_outbox;
    insert into feed_replies (post_id, author_profile_id, body) values (post, erin, 'Thanks');
    assert not exists (select 1 from push_outbox where member_profile_id = bob), 'Bob muted it';
    assert exists (select 1 from push_outbox where member_profile_id = alice), 'Alice still hears';

    -- The summary: Alice's day starts now.
    delete from push_outbox;
    update member_push_settings set summary_time = '00:00', last_summary_at = now() - interval '1 day' where member_profile_id = alice;
    perform queue_post_summaries();
    assert (select count(*) from push_outbox where member_profile_id = alice and topic = 'new_posts' and title = 'New on 2CI'
            and interruption_level = 'passive') = 1, 'one quiet summary';
    assert (select body from push_outbox where member_profile_id = alice) like '%Erin posted.', 'names who posted: '
        || (select body from push_outbox where member_profile_id = alice);
    delete from push_outbox;
    perform queue_post_summaries();
    assert not exists (select 1 from push_outbox), 'once a day';
    raise notice 'posts, replies, mutes, summary: ok';
end $$;

-- ---------------- Events ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
    erin uuid := (select id from member_profiles where name = 'Erin');
    dana uuid := (select id from member_profiles where name = 'Dana');
    dinner uuid; tomorrow uuid; call uuid; quiet uuid;
begin
    delete from push_outbox;
    insert into events (title, starts_at, status, kind, place, time_zone)
    values ('Dallas dinner', now() + interval '60 hours', 'published', 'dinner', 'Mesa', 'America/Chicago') returning id into dinner;
    assert (select count(*) from push_outbox where event_id = dinner and category = 'event_rsvp') = 4, 'new event pushes carry RSVP buttons';
    update events set published_at = now() - interval '5 days', created_at = now() - interval '5 days' where id = dinner;
    insert into event_rsvps (event_id, member_profile_id, response) values (dinner, alice, 'going');

    insert into events (title, starts_at, status, place) values ('Lunch', now() + interval '20 hours', 'published', 'Cafe') returning id into tomorrow;
    insert into event_rsvps (event_id, member_profile_id, response) values (tomorrow, alice, 'going'), (tomorrow, bob, 'not_going');

    insert into events (title, starts_at, status, video_url, rsvp_enabled) values ('Video call', now() + interval '45 minutes', 'published', 'https://zoom.us/j/1', false) returning id into call;
    insert into event_rsvps (event_id, member_profile_id, response) values (call, bob, 'not_going');

    delete from push_outbox;
    perform queue_event_reminders();
    assert (select count(*) from push_outbox where event_id = dinner and topic = 'event_reminders') = 2
       and exists (select 1 from push_outbox where event_id = dinner and member_profile_id = bob and body like 'Are you coming%')
       and exists (select 1 from push_outbox where event_id = dinner and member_profile_id = erin), 'are you coming: Bob and Erin, not Alice (going) or Dana (admin)';
    assert (select count(*) from push_outbox where event_id = tomorrow) = 1
       and (select title from push_outbox where event_id = tomorrow and member_profile_id = alice) = 'Tomorrow: Lunch', 'day before: those going';
    assert exists (select 1 from push_outbox where event_id = call and member_profile_id = alice
                   and interruption_level = 'time-sensitive' and category = 'event_join' and url = 'https://zoom.us/j/1'), 'hour before, with Join';
    assert not exists (select 1 from push_outbox where event_id = call and member_profile_id = bob), 'not those who can''t make it';
    assert exists (select 1 from push_outbox where event_id = call and member_profile_id = dana), 'admins for events for everyone';

    delete from push_outbox;
    perform queue_event_reminders();
    assert not exists (select 1 from push_outbox), 'nothing twice';

    -- Moving an event that starts within the hour is time sensitive.
    update events set starts_at = starts_at + interval '10 minutes' where id = call;
    assert (select bool_and(interruption_level = 'time-sensitive') from push_outbox where event_id = call and title like 'New time%'), 'urgent move';
    delete from push_outbox;
    update events set starts_at = starts_at + interval '1 day' where id = dinner;
    assert (select bool_and(interruption_level = 'active') from push_outbox where event_id = dinner), 'a move days out is normal';

    -- Switch off reminders.
    insert into notification_preferences (member_profile_id, type, push_enabled) values (erin, 'event_reminders', false);
    insert into events (title, starts_at, status, rsvp_enabled) values ('Soon', now() + interval '40 minutes', 'published', false) returning id into quiet;
    delete from push_outbox;
    perform queue_event_reminders();
    assert not exists (select 1 from push_outbox where member_profile_id = erin and topic = 'event_reminders'), 'Erin switched reminders off';
    delete from notification_preferences where member_profile_id = erin and type = 'event_reminders';
    raise notice 'events: ok';
end $$;

-- ---------------- Find a time ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
    dana uuid := (select id from member_profiles where name = 'Dana');
    poll uuid;
    tomorrow date := (now() at time zone (select time_zone from member_push_settings where member_profile_id = alice))::date + 1;
    left_to_answer uuid[];
    m uuid;
begin
    delete from push_outbox;
    insert into time_polls (purpose, title, closes_on, for_everyone, created_by)
    values ('new', 'Dallas dinner', tomorrow, true, dana) returning id into poll;
    insert into time_poll_options (id, poll_id, position, starts_at) values
      ('00000000-0000-0000-0000-00000000f1a1', poll, 0, now() + interval '20 days'),
      ('00000000-0000-0000-0000-00000000f1a2', poll, 1, now() + interval '21 days');
    perform open_time_poll(poll);
    assert (select bool_and(topic = 'polls') from push_outbox where poll_id = poll), 'polls have their own switch';

    delete from push_outbox;
    perform queue_poll_reminders();
    assert exists (select 1 from push_outbox where poll_id = poll and member_profile_id = alice and title = 'Closes tomorrow: Dallas dinner'), 'closes tomorrow';
    assert not exists (select 1 from push_outbox where member_profile_id = dana and poll_id = poll), 'not the admin who made it';
    assert not exists (select 1 from push_outbox where url like 'https://admin.the2ci.com/%'), 'not ready yet';
    delete from push_outbox;
    perform queue_poll_reminders();
    assert not exists (select 1 from push_outbox where poll_id = poll), 'reminded once';

    -- Everyone answers: Dana hears it's ready.
    left_to_answer := time_poll_recipients(poll, true);
    foreach m in array left_to_answer loop
        insert into time_poll_answers (poll_id, member_profile_id) values (poll, m);
        insert into time_poll_votes (option_id, member_profile_id) values ('00000000-0000-0000-0000-00000000f1a2', m);
    end loop;
    perform queue_poll_reminders();
    assert (select title from push_outbox where member_profile_id = dana and topic = 'polls') = 'Ready to pick: Dallas dinner', 'ready to pick';
    assert (select body from push_outbox where member_profile_id = dana and topic = 'polls')
        like cardinality(left_to_answer) || ' of ' || cardinality(left_to_answer) || ' answered.%works for%', 'counts and the best time: '
        || (select body from push_outbox where member_profile_id = dana and topic = 'polls');
    delete from push_outbox;
    perform queue_poll_reminders();
    assert not exists (select 1 from push_outbox), 'ready once';
    update time_polls set status = 'cancelled' where id = poll;
    raise notice 'polls: ok';
end $$;

-- ---------------- New members ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    erin uuid := (select id from member_profiles where name = 'Erin');
    dana uuid := (select id from member_profiles where name = 'Dana');
begin
    delete from push_outbox;
    update member_profiles set onboarding_completed_at = now() - interval '30 days' where id in (alice, dana);
    update member_profiles set onboarding_completed_at = now() where id = erin;
    perform queue_new_member_pushes();
    assert exists (select 1 from push_outbox where member_profile_id = alice and topic = 'new_members'
                   and title = 'Erin joined 2CI' and member_id = erin and interruption_level = 'passive'), 'Alice hears Erin joined';
    assert not exists (select 1 from push_outbox where member_profile_id = erin and topic = 'new_members'), 'not Erin herself';
    delete from push_outbox;
    perform queue_new_member_pushes();
    assert not exists (select 1 from push_outbox), 'once a day at most';
    assert name_list(array['A', 'B', 'C', 'D', 'E']) = 'A, B, and 3 others', 'name list';
    raise notice 'new members: ok';
end $$;

-- ---------------- Open counts for the portal ----------------
do $$
begin
    update push_outbox set sent_at = now();
    assert (select opened from push_stats(28) where topic = 'events') = 1, 'opens counted';
    assert (select sum(sent) from push_stats(28)) = (select count(*) from push_outbox o join member_profiles m on m.id = o.member_profile_id where not m.is_sample), 'sent counted';
    raise notice 'push stats: ok';
end $$;
