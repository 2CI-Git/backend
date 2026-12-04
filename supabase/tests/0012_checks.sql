-- Behaviour checks for 0012 (extra emails).
\set ON_ERROR_STOP on

delete from member_emails;

-- ---------------- Alice adds emails ----------------
begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Alice'), true);
set local role authenticated;
do $$
declare
    first uuid;
    again uuid;
begin
    first := add_my_email('  Alice.Work@Example.org ');
    assert (select email from member_emails where id = first) = 'alice.work@example.org', 'trimmed and lowercased';
    assert (select confirmed_at is null and confirm_sent_at is null from member_emails where id = first), 'waits for the link';
    again := add_my_email('alice.work@example.org');
    assert again = first, 'adding it again is a resend, not a new row';

    begin
        perform add_my_email('alice@example.com');
        assert false, 'own main email refused';
    exception when unique_violation then null;
    end;
    begin
        perform add_my_email('bob@example.com');
        assert false, 'someone else''s main email refused';
    exception when unique_violation then null;
    end;
    begin
        perform add_my_email('not an email');
        assert false, 'junk refused';
    exception when invalid_parameter_value then null;
    end;
    perform add_my_email('a2@example.org');
    perform add_my_email('a3@example.org');
    begin
        perform add_my_email('a4@example.org');
        assert false, 'at most 3';
    exception when invalid_parameter_value then null;
    end;

    begin
        insert into member_emails (member_profile_id, email) values (public.current_profile_id(), 'sneaky@example.org');
        assert false, 'no direct inserts';
    exception when insufficient_privilege then null;
    end;
    begin
        update member_emails set confirmed_at = now() where id = first;
        assert false, 'members cannot confirm their own';
    exception when insufficient_privilege then null;
    end;

    assert (select count(*) from member_emails) = 3, 'Alice sees her own pending emails';
    delete from member_emails where email = 'a3@example.org';
    assert (select count(*) from member_emails) = 2, 'and can remove one';
end $$;
commit;

-- The portal confirms one (service role, as after the link is tapped).
update member_emails set confirmed_at = now(), confirm_token_hash = null where email = 'alice.work@example.org';

-- ---------------- What Erin sees ----------------
begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Erin'), true);
set local role authenticated;
do $$
begin
    assert (select count(*) from member_emails) = 1, 'only confirmed extras show to others';
    assert (select email from member_emails) = 'alice.work@example.org', 'Alice''s confirmed work email';
    delete from member_emails where email = 'alice.work@example.org';
    assert (select count(*) from member_emails) = 1, 'Erin cannot remove Alice''s';
    begin
        perform add_my_email('alice.work@example.org');
        assert false, 'taken by Alice';
    exception when unique_violation then null;
    end;
end $$;
commit;

-- ---------------- Main emails stay unique ----------------
do $$
begin
    begin
        insert into member_emails (member_profile_id, email)
        values ((select id from member_profiles where name = 'Dana'), 'erin@example.com');
        assert false, 'an admin can''t add someone''s main email either';
    exception when unique_violation then null;
    end;
    raise notice 'extra emails: ok';
end $$;

delete from member_emails;
