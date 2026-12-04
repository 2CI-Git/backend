-- Behaviour checks for 0014 (members in more than one cohort).
\set ON_ERROR_STOP on

do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    c2 uuid := '00000000-0000-0000-0000-0000000000c2';
    c3 uuid := '00000000-0000-0000-0000-0000000000c3';
begin
    assert (select array_agg(cohort_id) from member_cohorts where member_profile_id = alice) = array[c2], 'backfilled from cohort_id';
    perform set_member_cohorts(alice, array[c3, c2]);
    assert (select count(*) from member_cohorts where member_profile_id = alice) = 2, 'two cohorts';
    assert (select cohort_id from member_profiles where id = alice) = c2, 'home cohort is the lowest-numbered';
    insert into feed_posts (author_profile_id, type, title, body, cohort_id)
    values ((select id from member_profiles where name = 'Dana'), 'update', '0014 cohort 3 post', 'b', c3);
    insert into events (title, starts_at, status, for_everyone) values ('0014 cohort 3 call', now() + interval '3 days', 'published', false);
    insert into event_audiences (event_id, cohort_id) select id, c3 from events where title = '0014 cohort 3 call';
end $$;

begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Alice'), true);
set local role authenticated;
do $$
begin
    assert in_my_cohort('00000000-0000-0000-0000-0000000000c3'), 'Alice is in cohort 3';
    assert exists (select 1 from feed_posts where title = '0014 cohort 3 post'), 'reads cohort 3 space';
    insert into feed_posts (author_profile_id, type, title, body, cohort_id)
    values (current_profile_id(), 'update', '0014 from Alice', 'b', '00000000-0000-0000-0000-0000000000c3');
    assert exists (select 1 from events where title = '0014 cohort 3 call'), 'sees cohort 3 events';
    assert (select count(*) from member_cohorts where member_profile_id = current_profile_id()) = 2, 'sees her cohorts';
    begin
        insert into member_cohorts (member_profile_id, cohort_id) values (current_profile_id(), '00000000-0000-0000-0000-0000000000c1');
        assert false, 'members cannot add themselves to a cohort';
    exception when insufficient_privilege then null;
    end;
    begin
        perform set_member_cohorts(current_profile_id(), array['00000000-0000-0000-0000-0000000000c1'::uuid]);
        assert false, 'members cannot call set_member_cohorts';
    exception when insufficient_privilege then null;
    end;
end $$;
commit;

do $$
declare
    alice uuid := (select id from member_profiles where name = 'Alice');
    c2 uuid := '00000000-0000-0000-0000-0000000000c2';
    c3 uuid := '00000000-0000-0000-0000-0000000000c3';
begin
    assert event_is_for((select id from events where title = '0014 cohort 3 call'), alice), 'cohort 3 call is for Alice';
    perform set_member_cohorts(alice, array[c3]);
    assert (select cohort_id from member_profiles where id = alice) = c3, 'home follows';
    assert (select array_agg(cohort_id) from member_cohorts where member_profile_id = alice) = array[c3], 'left cohort 2';
    -- A plain cohort_id change moves them.
    update member_profiles set cohort_id = c2 where id = alice;
    assert (select array_agg(cohort_id) from member_cohorts where member_profile_id = alice) = array[c2], 'moved back to cohort 2';
    perform set_member_cohorts(alice, '{}');
    assert (select cohort_id from member_profiles where id = alice) is null and not exists (select 1 from member_cohorts where member_profile_id = alice), 'no cohort';
    perform set_member_cohorts(alice, array[c2]);
    delete from feed_posts where title like '0014 %';
    delete from events where title like '0014 %';
    raise notice 'member cohorts: ok';
end $$;
