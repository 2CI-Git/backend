-- Behaviour checks for 0025 (did the reminder work).
\set ON_ERROR_STOP on
begin;

delete from push_outbox;
delete from push_reminders_sent;
delete from one_on_ones;
update member_profiles set is_active = true where name in ('Alice', 'Bob', 'Erin', 'Dana');

create function pg_temp.outcome(k text) returns text language sql as
$$ select reminded || '/' || acted || '/' || still_open from reminder_outcomes(90) where reminder = k $$;

do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
    erin uuid := (select id from member_profiles where name = 'Erin');
    dana uuid := (select id from member_profiles where name = 'Dana');  -- admin
    ago timestamptz := now() - interval '20 days';
    ev uuid;
    gone uuid;
    poll uuid;
    msg text;
begin
    assert (select count(*) = 3 and sum(reminded) = 0 from reminder_outcomes()), 'three rows of zeros to start';

    -- 1:1s. Alice booked on day 3. Bob on day 16, too late. Erin's nudge is 2 days old.
    insert into push_outbox (member_profile_id, topic, title, body, created_at, sent_at, delivered) values
        (alice, 'one_on_ones', 't', 'b', ago, ago, true),
        (bob, 'one_on_ones', 't', 'b', ago, ago, true),
        (erin, 'one_on_ones', 't', 'b', now() - interval '2 days', now() - interval '2 days', true),
        (dana, 'one_on_ones', 't', 'b', ago, ago, true),                    -- admins aren't counted
        (erin, 'one_on_ones', 't', 'b', ago, ago, false),                   -- never reached a phone
        (erin, 'one_on_ones', 't', 'b', now(), null, null),                 -- not sent yet
        (erin, 'one_on_ones', 't', 'b', now() - interval '100 days', now() - interval '100 days', true);
    insert into one_on_ones (calendly_uri, member_profile_id, starts_at, ends_at, status, booked_at) values
        ('a0', alice, now(), now(), 'active', ago - interval '1 day'),
        ('a1', alice, now(), now(), 'canceled', ago + interval '3 days'),
        ('b1', bob, now(), now(), 'active', ago + interval '16 days'),
        ('e1', erin, now(), now(), 'active', null);                         -- not synced since 0025
    msg := pg_temp.outcome('one_on_ones');
    assert msg = '3/1/1', '1:1s: ' || msg;

    -- A second nudge before booking takes the credit; the first doesn't.
    insert into push_outbox (member_profile_id, topic, title, body, created_at, sent_at, delivered)
    values (alice, 'one_on_ones', 't', 'b', ago + interval '1 day', ago + interval '1 day', true);
    msg := pg_temp.outcome('one_on_ones');
    assert msg = '4/1/1', 'one booking, one credit: ' || msg;

    -- The sample network is left out.
    update member_profiles set is_sample = true where id = bob;
    msg := pg_temp.outcome('one_on_ones');
    assert msg = '3/1/1', 'sample left out: ' || msg;
    update member_profiles set is_sample = false where id = bob;

    -- Events. The real reminder job queues them, so its shape is what's tested.
    insert into events (title, starts_at, status, published_at) values
        ('Dinner', now() + interval '2 days', 'published', now() - interval '9 days') returning id into ev;
    insert into events (title, starts_at, status, published_at) values
        ('Called off', now() + interval '2 days', 'published', now() - interval '9 days') returning id into gone;
    delete from push_outbox;
    perform queue_event_reminder(e, 'coming', array[alice, bob, erin], 't', 'b', 'active', 'event_rsvp') from events e where e.id in (ev, gone);
    perform queue_event_reminder(e, 'day_before', array[alice], 't', 'b', 'active', null) from events e where e.id = ev;
    perform queue_event_reminder(e, 'hour_before', array[alice], 't', 'b', 'time-sensitive', 'event_join') from events e where e.id = ev;
    update push_outbox set sent_at = now(), delivered = true;
    perform set_config('twoci.quiet_events', 'on', true);
    update events set status = 'cancelled' where id = gone;
    insert into event_rsvps (event_id, member_profile_id, response, created_at) values
        (ev, alice, 'not_going', now() + interval '1 hour'),
        (ev, bob, 'going', now() - interval '1 day');                       -- before the reminder
    msg := pg_temp.outcome('events');
    assert msg = '3/1/2', 'events: ' || msg;
    update events set starts_at = now() - interval '1 minute' where id = ev;
    msg := pg_temp.outcome('events');
    assert msg = '3/0/0', 'over, and an answer after the start is no use: ' || msg;

    -- Polls, through the portal's own functions.
    delete from push_outbox;
    delete from push_reminders_sent;
    update time_polls set status = 'cancelled';
    insert into time_polls (purpose, title, closes_on, created_by)
    values ('new', 'Lunch', (now() at time zone 'America/New_York')::date + 1, dana) returning id into poll;
    insert into time_poll_audiences (poll_id, member_profile_id) values (poll, alice), (poll, bob), (poll, erin);
    perform open_time_poll(poll);
    assert not exists (select 1 from push_outbox where is_nudge), 'the first ask is not a nudge';
    update push_outbox set sent_at = now(), delivered = true;
    msg := pg_temp.outcome('polls');
    assert msg = '0/0/0', 'the first ask is not a reminder: ' || msg;
    perform nudge_time_poll(poll);
    assert (select count(*) from push_outbox where is_nudge) = 3, 'nudges are marked';
    -- Alice also gets "closes tomorrow": still one person reminded.
    insert into push_reminders_sent (kind, subject_id, member_profile_id) values ('poll_closing', poll, alice);
    insert into push_outbox (member_profile_id, topic, title, body, poll_id) values (alice, 'polls', 't', 'b', poll);
    update push_outbox set sent_at = now(), delivered = true;
    insert into time_poll_answers (poll_id, member_profile_id, none_work) values (poll, alice, true);
    msg := pg_temp.outcome('polls');
    assert msg = '3/1/2', 'polls: ' || msg;
    -- "Closes tomorrow" counts on its own too.
    delete from push_outbox where is_nudge;
    msg := pg_temp.outcome('polls');
    assert msg = '1/1/0', 'closes tomorrow: ' || msg;
    raise notice 'reminder outcomes: ok';
end $$;

set local role authenticated;
do $$
begin
    perform reminder_outcomes();
    assert false, 'members cannot read outcomes';
exception when insufficient_privilege then null;
end $$;
rollback;
