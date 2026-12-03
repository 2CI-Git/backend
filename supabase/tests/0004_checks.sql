-- Behaviour checks for 0004 (member feedback). Runs after 0003_checks.sql, so
-- Alice is an active member, Bob is deactivated, and Dana is a linked admin.
\set ON_ERROR_STOP on
\set alice '00000000-0000-0000-0000-00000000000a'
\set bob   '00000000-0000-0000-0000-00000000000b'
\set dana  '00000000-0000-0000-0000-00000000000d'

do $$ begin
    assert (select proconfig from pg_proc where oid = 'public.set_updated_at()'::regprocedure) = array['search_path=""'], 'set_updated_at search_path pinned';
    raise notice 'advisor fix: ok';
end $$;

-- ---------------- Alice sends feedback ----------------
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
do $$
declare row public.member_feedback; n int;
begin
    insert into member_feedback (body, source, screen, app_version, os_version, device)
    values ('The directory filter is great', 'shake', 'Directory', '1.0 (4)', 'iOS 18.2', 'iPhone')
    returning * into row;
    assert row.member_profile_id = current_profile_id(), 'named as alice';
    assert row.status = 'new', 'starts new';

    insert into member_feedback (body) values ('From the menu');
    assert (select count(*) from member_feedback) = 2, 'alice reads only her own';

    begin insert into member_feedback (body, status) values ('x', 'done'); assert false, 'member set status';
    exception when insufficient_privilege then null; end;
    begin insert into member_feedback (member_profile_id, body) values ('00000000-0000-0000-0000-0000000000e1', 'x'); assert false, 'posed as erin';
    exception when insufficient_privilege then null; end;
    begin insert into member_feedback (body) values ('   '); assert false, 'blank body';
    exception when check_violation then null; end;
    begin insert into member_feedback (body, source) values ('x', 'email'); assert false, 'bad source';
    exception when check_violation then null; end;
    update member_feedback set status = 'done';
    get diagnostics n = row_count; assert n = 0, 'member updated status';
    begin delete from member_feedback; assert false, 'member deleted';
    exception when insufficient_privilege then null; end;
    raise notice 'alice feedback: ok';
end $$;
commit;

-- ---------------- Deactivated Bob can't send ----------------
begin;
select set_config('request.jwt.claim.sub', :'bob', true), set_config('request.jwt.claims', '{"email":"bob@example.com"}', true);
set local role authenticated;
do $$ begin
    begin insert into member_feedback (body) values ('let me in'); assert false, 'deactivated sent feedback';
    exception when insufficient_privilege then null; end;
    raise notice 'deactivated feedback: ok';
end $$;
commit;

-- ---------------- Dana (admin) reads all and sets status ----------------
begin;
select set_config('request.jwt.claim.sub', :'dana', true), set_config('request.jwt.claims', '{"email":"dana@example.com"}', true);
set local role authenticated;
do $$
declare n int; stamp timestamptz;
begin
    assert (select count(*) from member_feedback) = 2, 'admin reads all';
    select updated_at into stamp from member_feedback where source = 'shake';
    update member_feedback set status = 'seen' where source = 'shake';
    get diagnostics n = row_count; assert n = 1, 'admin sets status';
    begin update member_feedback set status = 'archived'; assert false, 'bad status';
    exception when check_violation then null; end;
    begin update member_feedback set body = 'edited'; assert false, 'admin edited body';
    exception when insufficient_privilege then null; end;
    raise notice 'admin feedback: ok';
end $$;
commit;

-- ---------------- anon sees nothing ----------------
begin;
set local role anon;
do $$ begin
    begin perform 1 from member_feedback; assert false, 'anon read feedback';
    exception when insufficient_privilege then null; end;
    raise notice 'anon feedback: ok';
end $$;
commit;
