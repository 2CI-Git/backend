-- Behaviour checks for 0020 (What you missed, and delivered counts).
\set ON_ERROR_STOP on

do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
    erin uuid := (select id from member_profiles where name = 'Erin');
    dana uuid := (select id from member_profiles where name = 'Dana');
    -- A zone where it's 2 PM now, so the noon-to-8 PM window is open.
    off int := 14 - extract(hour from now() at time zone 'UTC')::int;
    zone text := 'Etc/GMT' || case when off > 0 then '-' || off else '+' || (-off) end;
    dinner uuid;
    one_post uuid;
begin
    update events set status = 'cancelled' where status = 'published';
    update feed_posts set created_at = now() - interval '100 days';
    insert into member_push_settings (member_profile_id, time_zone)
    select id, zone from member_profiles where name in ('Alice', 'Bob', 'Erin', 'Dana')
    on conflict (member_profile_id) do update set time_zone = excluded.time_zone, last_missed_at = null;
    update app_settings set value = to_jsonb(now() - interval '60 days') where key = 'push_playbook_since';

    update member_profiles set last_active_at = now() - interval '20 days' where id in (alice, dana);
    update member_profiles set last_active_at = now() - interval '2 days' where id in (bob, erin);

    insert into feed_posts (author_profile_id, type, title, body) values (erin, 'update', 'Hiring a COO', 'Tips?');
    insert into feed_posts (author_profile_id, type, title, body) values (dana, 'update', 'Welcome', 'Hi all');
    -- Bob's cohort post is in a cohort Alice isn't in.
    insert into feed_posts (author_profile_id, type, title, body, cohort_id)
    values (bob, 'update', 'Cohort 3 only', 'Hi', (select cohort_id from member_cohorts where member_profile_id = bob limit 1));
    insert into events (title, starts_at, status, place, time_zone)
    values ('Dallas dinner', now() + interval '4 days', 'published', 'Mesa', 'America/Chicago') returning id into dinner;
    delete from push_outbox;

    perform queue_what_you_missed();
    assert (select count(*) from push_outbox) = 1, 'only Alice is due (Dana is an admin, Bob and Erin were in lately): '
        || (select string_agg(member_profile_id::text, ',') from push_outbox);
    assert (select title = 'What you missed' and topic = 'what_you_missed' and interruption_level = 'passive' and post_id is null
            from push_outbox where member_profile_id = alice), 'quiet, titled, opens the feed';
    assert (select body from push_outbox where member_profile_id = alice)
        = 'Since you were last in: Dana and Erin posted. Dallas dinner is '
          || trim(to_char((now() + interval '4 days') at time zone 'America/Chicago', 'FMDay')) || '.',
        'names people and the next event: ' || (select body from push_outbox where member_profile_id = alice);

    delete from push_outbox;
    perform queue_what_you_missed();
    assert not exists (select 1 from push_outbox), 'once a month at most';

    -- Can't make it: no event line. One post: opens that post.
    update member_push_settings set last_missed_at = now() - interval '31 days' where member_profile_id = alice;
    insert into event_rsvps (event_id, member_profile_id, response) values (dinner, alice, 'not_going');
    delete from feed_posts where author_profile_id = dana and title = 'Welcome';
    select id into one_post from feed_posts where author_profile_id = erin and title = 'Hiring a COO';
    perform queue_what_you_missed();
    assert (select body = 'Since you were last in: Erin posted.' and post_id = one_post
            from push_outbox where member_profile_id = alice), 'no event she declined; one post opens it: '
        || (select body from push_outbox where member_profile_id = alice);

    -- Nothing posted, no push.
    delete from push_outbox;
    update member_push_settings set last_missed_at = null where member_profile_id = alice;
    update member_profiles set last_active_at = now() - interval '15 days' where id = alice;
    update feed_posts set created_at = now() - interval '16 days' where author_profile_id in (erin, bob, dana);
    perform queue_what_you_missed();
    assert not exists (select 1 from push_outbox), 'nothing new, nothing sent';

    -- Switched off, or the portal set 0.
    update feed_posts set created_at = now() where author_profile_id = erin;
    insert into notification_preferences (member_profile_id, type, push_enabled) values (alice, 'what_you_missed', false);
    perform queue_what_you_missed();
    assert not exists (select 1 from push_outbox), 'her switch is off';
    delete from notification_preferences where member_profile_id = alice and type = 'what_you_missed';
    update app_settings set value = '0'::jsonb where key = 'what_you_missed_days';
    perform queue_what_you_missed();
    assert not exists (select 1 from push_outbox), '0 days turns it off';
    update app_settings set value = '14'::jsonb where key = 'what_you_missed_days';
    perform queue_what_you_missed();
    assert exists (select 1 from push_outbox where member_profile_id = alice), 'back on';
    update events set status = 'cancelled' where id = dinner;
    raise notice 'what you missed: ok';
end $$;

-- ---------------- Only pushes that reached a phone count ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
begin
    delete from push_outbox;
    insert into push_outbox (member_profile_id, topic, title, body, sent_at, delivered, last_error) values
        (alice, 'replies', 't', 'b', now(), true, null),
        (alice, 'replies', 't', 'b', now(), true, 'BadDeviceToken'),   -- one of two phones failed
        (alice, 'replies', 't', 'b', now(), false, 'InvalidProviderToken'),
        (alice, 'replies', 't', 'b', now(), null, null),                -- before 0020, fine
        (alice, 'replies', 't', 'b', now(), null, 'Unregistered');      -- before 0020, failed
    assert (select sent from push_stats(28) where topic = 'replies') = 3, 'delivered counted: '
        || (select sent from push_stats(28) where topic = 'replies');
    delete from push_outbox;
    raise notice 'delivered counts: ok';
end $$;
