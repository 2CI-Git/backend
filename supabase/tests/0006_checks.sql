-- Behaviour checks for 0006 (activity metrics). Runs after the 0005 checks:
-- Alice is an active member, Bob is deactivated, Dana is a linked admin.
\set ON_ERROR_STOP on
\set alice '00000000-0000-0000-0000-00000000000a'
\set bob   '00000000-0000-0000-0000-00000000000b'
\set dana  '00000000-0000-0000-0000-00000000000d'

delete from member_daily_activity;
delete from member_activity;
update member_profiles set last_active_at = null;

-- ---------------- A member records activity ----------------
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
do $$ begin
    perform touch_last_active();
    assert (select last_active_at is null from member_profiles where id = current_profile_id()), 'opening alone does not count';
    perform record_activity('post_opened');
    perform record_activity('post_opened');
    perform record_activity('profile_viewed');
    assert (select last_active_at is null from member_profiles where id = current_profile_id()), 'reading without a visit does not set last active';
    perform record_activity('visit');
    perform record_activity('visit');
    assert (select last_active_at is not null from member_profiles where id = current_profile_id()), 'a visit sets last active';
    begin perform record_activity('scrolled'); assert false, 'unknown kind accepted';
    exception when invalid_parameter_value then null; end;
    assert (select count(*) from member_daily_activity) = 0, 'members cannot read activity';
    begin insert into member_daily_activity (member_profile_id, active_on, kind) values (current_profile_id(), current_date, 'visit'); assert false, 'direct insert';
    exception when insufficient_privilege then null; end;
    raise notice 'alice records: ok';
end $$;
commit;

-- ---------------- Deactivated members record nothing ----------------
begin;
select set_config('request.jwt.claim.sub', :'bob', true), set_config('request.jwt.claims', '{"email":"bob@example.com"}', true);
set local role authenticated;
select record_activity('visit');
commit;

-- ---------------- Admin reads counts ----------------
begin;
select set_config('request.jwt.claim.sub', :'dana', true), set_config('request.jwt.claims', '{"email":"dana@example.com"}', true);
set local role authenticated;
do $$ begin
    assert (select string_agg(kind || '=' || count, ',' order by kind) from member_daily_activity)
        = 'post_opened=2,profile_viewed=1,visit=2', 'counts per kind, one member, one day';
    assert (select count(*) from member_activity) = 1, 'one active day for weekly actives';
    raise notice 'admin reads activity: ok';
end $$;
commit;

-- ---------------- Cap and anon ----------------
update member_daily_activity set count = 1000 where kind = 'visit';
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
select record_activity('visit');
commit;
do $$ begin
    assert (select count from member_daily_activity where kind = 'visit') = 1000, 'daily count is capped';
end $$;

begin;
set local role anon;
do $$ begin
    begin perform record_activity('visit'); assert false, 'anon recorded';
    exception when insufficient_privilege then null; end;
    begin perform 1 from member_daily_activity; assert false, 'anon read';
    exception when insufficient_privilege then null; end;
    raise notice 'anon activity: ok';
end $$;
commit;
