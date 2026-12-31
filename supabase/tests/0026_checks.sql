-- Behaviour checks for 0026 (Council books a meeting, not coaching).
\set ON_ERROR_STOP on
begin;

update member_profiles set is_active = true where name in ('Alice', 'Bob', 'Dana');

-- Each person reads one link, their own.
create function pg_temp.readable(who text) returns text language plpgsql as $$
declare seen text;
begin
    perform set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = who), true);
    set local role authenticated;
    select string_agg(key, ',') into seen from app_settings;
    reset role;
    return coalesce(seen, 'none');
end $$;

do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    bob uuid := (select id from member_profiles where name = 'Bob');
begin
    assert (select role from member_profiles where id = bob) = 'council', 'Bob is Council in the fixtures';
    assert (select role from member_profiles where id = alice) = 'member', 'Alice is a member';
    assert pg_temp.readable('Alice') = 'one_on_one_booking_url', 'a member: ' || pg_temp.readable('Alice');
    assert pg_temp.readable('Bob') = 'one_on_one_council_url', 'Council: ' || pg_temp.readable('Bob');
    assert pg_temp.readable('Dana') = 'one_on_one_booking_url', 'an admin: ' || pg_temp.readable('Dana');
    update member_profiles set is_active = false where id = bob;
    assert pg_temp.readable('Bob') = 'none', 'a deactivated Council member reads nothing';
    update member_profiles set is_active = true where id = bob;

    -- Nudges open the link for the role.
    delete from push_outbox; delete from one_on_ones; delete from one_on_one_nudges;
    delete from notification_preferences where type = 'one_on_ones';
    update member_profiles set onboarding_completed_at = null where id in (alice, bob);
    update app_settings set value = to_jsonb((current_date - 365)::text) where key = 'one_on_one_nudge_since';
    delete from device_tokens;
    insert into device_tokens (member_profile_id, token, environment) values (alice, repeat('a', 64), 'sandbox'), (bob, repeat('b', 64), 'sandbox');
    assert queue_one_on_one_nudges() = 2, 'both nudged';
    assert (select url from push_outbox where member_profile_id = alice) like '%/2ci-coaching-session', 'Alice: coaching';
    assert (select url from push_outbox where member_profile_id = bob) like '%/introduction', 'Bob: General Meeting';
    assert queue_one_on_one_nudges() = 0, 'once per interval';

    -- No Council link: members still get theirs.
    delete from push_outbox; delete from one_on_one_nudges;
    update app_settings set value = '""' where key = 'one_on_one_council_url';
    assert queue_one_on_one_nudges() = 1, 'only Alice';
    assert not exists (select 1 from push_outbox where member_profile_id = bob), 'no Council link, no nudge';
    raise notice 'council meetings: ok';
end $$;
rollback;
