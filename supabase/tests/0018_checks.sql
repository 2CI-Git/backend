-- Behaviour checks for 0018 (Find a time polls).
\set ON_ERROR_STOP on

do $$
declare
    c2 uuid := '00000000-0000-0000-0000-0000000000c2';
    poll uuid := '00000000-0000-0000-0000-00000000f001';
begin
    insert into time_polls (id, cohort_id, purpose, title, closes_on)
    values (poll, c2, 'pattern', 'Cohort 2 monthly call', current_date + 7);
    insert into time_poll_audiences (poll_id, cohort_id) values (poll, c2);
    insert into time_poll_options (id, poll_id, position, starts_at, week_of_month, weekday, local_time) values
      ('00000000-0000-0000-0000-00000000f0a1', poll, 0, now() + interval '20 days', 2, 2, '12:00'),
      ('00000000-0000-0000-0000-00000000f0a2', poll, 1, now() + interval '25 days', 1, 4, '08:00'),
      ('00000000-0000-0000-0000-00000000f0a3', poll, 2, now() + interval '30 days', -1, 3, '16:00');
    perform open_time_poll(poll);
    assert (select starts_at > now() and extract(dow from starts_at at time zone 'America/New_York') = 2
            and (starts_at at time zone 'America/New_York')::time = '12:00'
            from time_poll_options where id = '00000000-0000-0000-0000-00000000f0a1'), 'first call worked out from the pattern';
end $$;

-- Alice (cohort 2) sees it and answers.
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
set local role authenticated;
do $$
declare
    poll uuid := '00000000-0000-0000-0000-00000000f001';
begin
    assert (select count(*) from time_polls) = 1, 'Alice sees her cohort''s poll';
    assert (select count(*) from time_poll_options) = 3, 'and its options';
    perform answer_time_poll(poll, array['00000000-0000-0000-0000-00000000f0a1', '00000000-0000-0000-0000-00000000f0a3']::uuid[]);
    assert (select count(*) from time_poll_votes) = 2, 'two votes';
    assert not (select none_work from time_poll_answers), 'answered';
    perform answer_time_poll(poll, array['00000000-0000-0000-0000-00000000f0a1']::uuid[]);
    assert (select count(*) from time_poll_votes) = 1, 'answer replaced';
    perform answer_time_poll(poll, '{}');
    assert (select count(*) from time_poll_votes) = 0 and (select none_work from time_poll_answers), 'none of these work';
    perform answer_time_poll(poll, array['00000000-0000-0000-0000-00000000f0a2']::uuid[]);
    begin
        perform answer_time_poll(poll, array[gen_random_uuid()]);
        assert false, 'a time from elsewhere is refused';
    exception when raise_exception then null;
    end;
    begin
        insert into time_poll_votes (option_id, member_profile_id) values ('00000000-0000-0000-0000-00000000f0a3', current_profile_id());
        assert false, 'no direct votes';
    exception when insufficient_privilege then null;
    end;
    begin
        perform pick_time_poll(poll, '00000000-0000-0000-0000-00000000f0a1');
        assert false, 'members cannot pick';
    exception when insufficient_privilege then null;
    end;
end $$;
commit;

-- Bob (cohort 3) doesn't see it and can't answer.
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
set local role authenticated;
do $$
begin
    assert (select count(*) from time_polls) = 0, 'Bob does not see cohort 2''s poll';
    assert (select count(*) from time_poll_votes) = 0, 'or its votes';
    begin
        perform answer_time_poll('00000000-0000-0000-0000-00000000f001', '{}');
        assert false, 'Bob cannot answer';
    exception when raise_exception then null;
    end;
end $$;
commit;

do $$
declare
    c2 uuid := '00000000-0000-0000-0000-0000000000c2';
    poll uuid := '00000000-0000-0000-0000-00000000f001';
    s event_series;
    call_id uuid;
    move_poll uuid := '00000000-0000-0000-0000-00000000f002';
    new_start timestamptz := date_trunc('minute', now() + interval '40 days');
begin
    assert (select count(*) from time_poll_votes v join time_poll_options o on o.id = v.option_id
            where o.id = '00000000-0000-0000-0000-00000000f0a2') = 1, 'vote counted';
    -- Pattern pick starts the cohort's series.
    perform pick_time_poll(poll, '00000000-0000-0000-0000-00000000f0a1');
    select * into s from event_series where cohort_id = c2 and is_active;
    assert s.week_of_month = 2 and s.weekday = 2 and s.local_time = '12:00', 'series set from the winner';
    assert (select status from time_polls where id = poll) = 'picked', 'poll picked';
    assert exists (select 1 from events where series_id = s.id and starts_at > now()), 'calls made';
    begin
        perform answer_time_poll(poll, '{}');
        assert false, 'closed after picking';
    exception when raise_exception then null;
    end;

    -- Move poll moves one call and marks it changed by hand.
    select id into call_id from events where series_id = s.id and starts_at > now() order by starts_at limit 1;
    insert into time_polls (id, cohort_id, purpose, event_id, title, closes_on)
    values (move_poll, c2, 'move', call_id, 'Move January''s call', current_date + 3);
    insert into time_poll_audiences (poll_id, cohort_id) values (move_poll, c2);
    insert into time_poll_options (id, poll_id, starts_at) values ('00000000-0000-0000-0000-00000000f0b1', move_poll, new_start);
    perform pick_time_poll(move_poll, '00000000-0000-0000-0000-00000000f0b1');
    assert (select starts_at from events where id = call_id) = new_start, 'call moved';
    assert (select series_override from events where id = call_id), 'kept when the series is remade';
    assert (select ends_at - starts_at from events where id = call_id) = interval '60 minutes', 'same length';

    delete from time_polls where id in (poll, move_poll);

    -- A new-event poll for named people (a Dallas dinner) makes the event.
    insert into time_polls (id, purpose, title, kind, place, duration_minutes, closes_on)
    values ('00000000-0000-0000-0000-00000000f003', 'new', 'Dinner with Mark', 'dinner', 'Nick & Sam''s', 120, current_date + 5);
    insert into time_poll_audiences (poll_id, member_profile_id) values ('00000000-0000-0000-0000-00000000f003', '00000000-0000-0000-0000-0000000000b1');
    insert into time_poll_options (id, poll_id, starts_at, time_zone) values ('00000000-0000-0000-0000-00000000f0c1', '00000000-0000-0000-0000-00000000f003', new_start, 'America/Chicago');
    assert time_poll_asks('00000000-0000-0000-0000-00000000f003', '00000000-0000-0000-0000-0000000000b1'), 'Bob is asked';
    assert not time_poll_asks('00000000-0000-0000-0000-00000000f003', '00000000-0000-0000-0000-0000000000a1'), 'Alice is not';
    call_id := pick_time_poll('00000000-0000-0000-0000-00000000f003', '00000000-0000-0000-0000-00000000f0c1');
    assert (select status = 'published' and kind = 'dinner' and place = 'Nick & Sam''s' and ends_at - starts_at = interval '2 hours'
            from events where id = call_id), 'event made from the poll';
    assert event_is_for(call_id, '00000000-0000-0000-0000-0000000000b1'), 'for Bob';
    assert not event_is_for(call_id, '00000000-0000-0000-0000-0000000000a1'), 'not for Alice';
    assert (select event_id from time_polls where id = '00000000-0000-0000-0000-00000000f003') = call_id, 'poll points at it';
    delete from events where id = call_id;
    delete from time_polls where id = '00000000-0000-0000-0000-00000000f003';
    delete from events where series_id = s.id;
    delete from event_series where cohort_id = c2;
    raise notice 'time polls: ok';
end $$;
