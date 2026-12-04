-- Behaviour checks for 0013 (referrals).
\set ON_ERROR_STOP on

delete from referral_events;
delete from referral_links;

-- Another "Alice" so the slug has to step aside.
insert into member_profiles (id, role, name, email, is_active)
values ('00000000-0000-0000-0000-0000000000f1', 'member', 'Alice Zhang', 'alice.z@example.com', true)
on conflict (id) do nothing;
insert into referral_links (member_profile_id, slug) values ('00000000-0000-0000-0000-0000000000f1', 'alice');

begin;
select set_config('request.jwt.claim.sub', (select user_id::text from member_profiles where name = 'Alice'), true);
set local role authenticated;
do $$
declare
    first text;
    again text;
begin
    first := my_referral_slug();
    assert first = 'alice2', 'one-word name steps to a number: ' || first;
    again := my_referral_slug();
    assert again = first, 'same slug every time';
    assert (select count(*) from referral_links) = 1, 'a member sees only their own link';

    perform record_referral_share('messages');
    perform record_referral_share('email');
    begin
        perform record_referral_share('carrier pigeon');
        assert false, 'unknown channel refused';
    exception when invalid_parameter_value then null;
    end;
    begin
        perform count(*) from referral_events;
        assert false, 'members cannot read share counts';
    exception when insufficient_privilege then null;
    end;
end $$;
commit;

do $$
begin
    assert (select count(*) from referral_events where kind = 'shared') = 2, 'two shares logged';
    assert referral_slug_for('00000000-0000-0000-0000-0000000000f1') <> 'alice', 'taken slugs are skipped';
    raise notice 'referrals: ok';
end $$;

delete from referral_events;
delete from referral_links;
delete from member_profiles where id = '00000000-0000-0000-0000-0000000000f1';
