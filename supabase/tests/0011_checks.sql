-- Behaviour checks for 0011 (events, RSVPs, monthly cohort calls, 1:1s).
-- Alice and Erin are in cohort 2, Bob is Council in cohort 3 (Denver area),
-- Dana is the admin.
\set ON_ERROR_STOP on

update member_profiles set is_active = true where name = 'Bob';
delete from push_outbox;
insert into device_tokens (token, member_profile_id, environment)
select lpad(to_hex(row_number() over ()), 64, 'c'), id, 'sandbox' from member_profiles
where name in ('Alice', 'Bob', 'Erin', 'Dana')
on conflict do nothing;

-- ---------------- Audiences ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
    erin uuid := (select id from member_profiles where name = 'Erin');
    dana uuid := (select id from member_profiles where name = 'Dana');
    everyone uuid; denver uuid; c2 uuid; council uuid; just_erin uuid; draft uuid;
begin
    insert into events (title, starts_at, status, kind) values ('Open Circle', now() + interval '10 days', 'published', 'open_circle') returning id into everyone;
    insert into events (title, starts_at, status, for_everyone, kind, place, time_zone)
        values ('Denver dinner', now() + interval '12 days', 'draft', false, 'dinner', 'Guard and Grace', 'America/Denver') returning id into denver;
    insert into event_audiences (event_id, area) values (denver, 'Denver');
    insert into events (title, starts_at, status, for_everyone) values ('Cohort 2 only', now() + interval '5 days', 'published', false) returning id into c2;
    insert into event_audiences (event_id, cohort_id) values (c2, '00000000-0000-0000-0000-0000000000c2');
    insert into events (title, starts_at, status, for_everyone) values ('Council', now() + interval '6 days', 'published', false) returning id into council;
    insert into event_audiences (event_id, council) values (council, true);
    insert into events (title, starts_at, status, for_everyone) values ('Just Erin', now() + interval '7 days', 'published', false) returning id into just_erin;
    insert into event_audiences (event_id, member_profile_id) values (just_erin, erin);
    insert into events (title, starts_at, status) values ('Still a draft', now() + interval '8 days', 'draft') returning id into draft;

    assert event_is_for(everyone, alice) and event_is_for(everyone, bob), 'everyone';
    assert not event_is_for(denver, bob), 'a draft is for nobody';
    update events set status = 'published' where id = denver;
    assert event_is_for(denver, bob) and not event_is_for(denver, alice), 'by area';
    assert event_is_for(c2, alice) and event_is_for(c2, erin) and not event_is_for(c2, bob), 'by cohort';
    assert event_is_for(council, bob) and not event_is_for(council, alice), 'Council';
    assert event_is_for(just_erin, erin) and not event_is_for(just_erin, alice), 'named member';
    assert event_is_for(c2, dana) and event_is_for(just_erin, dana), 'admins see every published event';
    assert not event_is_for(draft, dana), 'not drafts';

    -- Pushes: published on insert, and a draft going live.
    assert (select count(*) from push_outbox where topic = 'events' and event_id = everyone) = 4, 'Open Circle to all four phones';
    assert (select title from push_outbox where event_id = denver and member_profile_id = bob) = 'New event: Denver dinner', 'draft going live pushes';
    assert not exists (select 1 from push_outbox where event_id = denver and member_profile_id = alice), 'not outside the audience';
    assert (select body from push_outbox where event_id = denver and member_profile_id = bob) like '% MT · Guard and Grace', 'local time and place: '
        || (select body from push_outbox where event_id = denver and member_profile_id = bob);

    -- Moved and cancelled.
    delete from push_outbox;
    update events set starts_at = starts_at + interval '1 day' where id = c2;
    assert (select count(*) from push_outbox where event_id = c2 and title = 'New time: Cohort 2 only') = 3, 'move: Alice, Erin, Dana';
    update events set status = 'cancelled' where id = c2;
    assert (select count(*) from push_outbox where event_id = c2 and title = 'Cancelled: Cohort 2 only') = 3, 'cancel';
    update events set title = 'Renamed' where id = everyone;
    assert (select count(*) from push_outbox where event_id = everyone) = 0, 'a rename alone is quiet';

    -- Members can switch event pushes off.
    insert into notification_preferences (member_profile_id, type, push_enabled) values (alice, 'events', false);
    delete from push_outbox;
    insert into events (title, starts_at, status) values ('Another', now() + interval '20 days', 'published');
    assert not exists (select 1 from push_outbox where member_profile_id = alice), 'Alice switched events off';
    delete from notification_preferences where member_profile_id = alice and type = 'events';
    raise notice 'audiences and pushes: ok';
end $$;

-- ---------------- What a member can read and do ----------------
begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Alice'), true);
set local role authenticated;
do $$
declare
    c2 uuid := (select id from events where title = 'Cohort 2 only');
    everyone uuid := (select id from events where title = 'Renamed');
    denver uuid := (select id from events where title = 'Denver dinner');
begin
    assert (select count(*) from events where title = 'Denver dinner') = 0, 'Alice cannot see the Denver dinner';
    assert (select count(*) from events where title = 'Still a draft') = 0, 'or drafts';
    assert (select count(*) from events where title = 'Cohort 2 only') = 1, 'sees her cohort event, even cancelled';
    insert into event_rsvps (event_id, member_profile_id, response) values (everyone, current_profile_id(), 'going');
    update event_rsvps set response = 'not_going' where event_id = everyone;
    assert (select response from event_rsvps where event_id = everyone and member_profile_id = current_profile_id()) = 'not_going', 'changes her answer';
    begin
        insert into event_rsvps (event_id, member_profile_id, response) values (denver, current_profile_id(), 'going');
        assert false, 'RSVP to an event she cannot see';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into event_rsvps (event_id, member_profile_id, response) values (c2, current_profile_id(), 'going');
        assert false, 'RSVP to a cancelled event';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into event_rsvps (event_id, member_profile_id, response)
        values (everyone, (select id from member_profiles where name = 'Erin'), 'going');
        assert false, 'RSVP for someone else';
    exception when insufficient_privilege then null;
    end;
    begin
        insert into events (title, starts_at, status) values ('x', now(), 'published');
        assert false, 'members cannot add events';
    exception when insufficient_privilege then null;
    end;
    assert (select count(*) from app_settings) = 1, 'only the booking link is readable';
    raise notice 'member access: ok';
end $$;
commit;

-- Erin sees Alice's answer on an event they share.
begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Erin'), true);
set local role authenticated;
do $$ begin
    assert (select count(*) from event_rsvps r join events e on e.id = r.event_id where e.title = 'Renamed') = 1, 'Erin sees who answered';
    raise notice 'who is going: ok';
end $$;
commit;

-- ---------------- Monthly cohort calls ----------------
do $$
declare
    s uuid;
    first_call public.events;
    n int;
begin
    assert nth_weekday('2027-01-01', 2, 2) = '2027-01-12', '2nd Tuesday of Jan 2027';
    assert nth_weekday('2027-03-01', -1, 5) = '2027-03-26', 'last Friday of Mar 2027';
    assert nth_weekday('2027-02-01', 1, 1) = '2027-02-01', '1st Monday of Feb 2027';

    delete from push_outbox;
    insert into event_series (cohort_id, title, week_of_month, weekday, local_time, time_zone, video_url)
    values ('00000000-0000-0000-0000-0000000000c2', 'Cohort 2 monthly call', 2, 2, '12:00', 'America/New_York', 'https://zoom.us/j/1')
    returning id into s;
    perform sync_event_series(s);
    n := (select count(*) from events where series_id = s);
    assert n between 6 and 7, 'about six months of calls: ' || n;
    assert not exists (select 1 from push_outbox), 'making calls is quiet';
    assert (select bool_and(extract(dow from starts_at at time zone 'America/New_York') = 2
                            and to_char(starts_at at time zone 'America/New_York', 'HH24:MI') = '12:00')
            from events where series_id = s), 'every call is a Tuesday at noon Eastern';
    assert (select bool_and(event_is_for(id, (select id from member_profiles where name = 'Erin'))
                            and not event_is_for(id, (select id from member_profiles where name = 'Bob')))
            from events where series_id = s), 'calls are for the cohort only';

    -- Mark moves one month: the cohort hears, and a re-sync keeps his change.
    select * into first_call from events where series_id = s order by starts_at limit 1;
    update events set starts_at = starts_at + interval '2 days', ends_at = ends_at + interval '2 days', series_override = true where id = first_call.id;
    assert (select count(*) from push_outbox where event_id = first_call.id and title like 'New time:%') = 3, 'move pushes to Alice, Erin, Dana';
    delete from push_outbox;
    update event_series set local_time = '13:00' where id = s;
    perform sync_event_series(s);
    assert not exists (select 1 from push_outbox), 'changing the pattern is quiet';
    assert (select starts_at from events where id = first_call.id) = first_call.starts_at + interval '2 days', 'override kept';
    assert (select count(*) from events where series_id = s and not series_override
            and to_char(starts_at at time zone 'America/New_York', 'HH24:MI') <> '13:00') = 0, 'others moved to 1 PM';

    -- Stopping the series clears future calls Mark didn't touch.
    update event_series set is_active = false where id = s;
    perform sync_event_series(s);
    assert (select count(*) from events where series_id = s) = 1, 'only the hand-moved call remains';
    raise notice 'monthly calls: ok';
end $$;

-- ---------------- 1:1s and the nudge ----------------
do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    erin uuid := (select id from member_profiles where name = 'Erin');
    n int;
begin
    delete from push_outbox;
    update member_profiles set onboarding_completed_at = now() - interval '200 days' where name in ('Alice', 'Erin', 'Bob');
    update app_settings set value = to_jsonb((current_date - 365)::text) where key = 'one_on_one_nudge_since';

    -- Erin had one 30 days ago; Alice none.
    insert into one_on_ones (calendly_uri, member_profile_id, starts_at, ends_at, status)
    values ('https://api.calendly.com/scheduled_events/e1', erin, now() - interval '30 days', now() - interval '29 days', 'active');
    n := queue_one_on_one_nudges();
    assert exists (select 1 from push_outbox where member_profile_id = alice and topic = 'one_on_ones'
                   and url = 'https://calendly.com/mark-zvgg/2ci-coaching-session'), 'Alice nudged, with the link';
    assert not exists (select 1 from push_outbox where member_profile_id = erin), 'Erin had one recently';
    assert not exists (select 1 from push_outbox o join member_profiles m on m.id = o.member_profile_id where m.role = 'admin'), 'never admins';

    -- Once per stretch.
    delete from push_outbox;
    n := queue_one_on_one_nudges();
    assert n = 0, 'no second nudge the next day';

    -- A booked future 1:1 means no nudge; 0 days turns it off.
    delete from one_on_one_nudges;
    insert into one_on_ones (calendly_uri, member_profile_id, starts_at, ends_at, status)
    values ('https://api.calendly.com/scheduled_events/a1', alice, now() + interval '3 days', now() + interval '3 days 1 hour', 'active');
    n := queue_one_on_one_nudges();
    assert not exists (select 1 from push_outbox where member_profile_id = alice), 'Alice has one booked';
    update app_settings set value = '0' where key = 'one_on_one_nudge_days';
    delete from one_on_one_nudges; delete from one_on_ones;
    assert queue_one_on_one_nudges() = 0, '0 days turns nudges off';
    update app_settings set value = '90' where key = 'one_on_one_nudge_days';
    delete from push_outbox;
    raise notice '1:1 nudges: ok';
end $$;

-- Members see only their own 1:1s.
insert into one_on_ones (calendly_uri, member_profile_id, starts_at, ends_at, status)
select 'https://api.calendly.com/scheduled_events/' || name, id, now() + interval '2 days', now() + interval '2 days 1 hour', 'active'
from member_profiles where name in ('Alice', 'Erin');
begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Alice'), true);
set local role authenticated;
do $$ begin
    assert (select count(*) from one_on_ones) = 1, 'only her own';
    perform request_one_on_one_sync();
    raise notice 'own 1:1s: ok';
end $$;
commit;
delete from one_on_ones;
delete from events;
delete from event_series;
