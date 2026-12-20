-- Behaviour checks for 0024 (reactions). For a scratch copy of the database
-- with 0001-0024 applied, never production: it adds people and posts, then
-- rolls everything back.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000000a', 'a@example.com'),
    ('00000000-0000-0000-0000-00000000000b', 'b@example.com'),
    ('00000000-0000-0000-0000-00000000000c', 'c@example.com');
insert into member_profiles (id, user_id, name, email) values
    ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'Amber Kraft', 'a@example.com'),
    ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'Dana Smith', 'b@example.com'),
    ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'Chris Lee', 'c@example.com');
insert into device_tokens (token, member_profile_id, environment)
values (repeat('ab', 32), '10000000-0000-0000-0000-00000000000a', 'production');
insert into feed_posts (id, author_profile_id, type, title, body) values
    ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', 'update', 'Hiring a first VP of Sales', '.'),
    ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000b', 'update', 'Dana''s post', '.');
insert into feed_replies (id, post_id, author_profile_id, body)
values ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000a', 'A reply');
update app_settings set value = to_jsonb(now() - interval '1 day') where key = 'reactions_since';

-- As Dana: two reactions on Amber's post (one twice), one on Amber's reply.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select set_reaction('20000000-0000-0000-0000-000000000001', null, 'idea', true);
select set_reaction('20000000-0000-0000-0000-000000000001', null, 'idea', true);
select set_reaction('20000000-0000-0000-0000-000000000001', null, 'clap', true);
select set_reaction(null, '30000000-0000-0000-0000-000000000001', 'heart', true);
do $$
begin
    assert (select count(*) from feed_reactions) = 3, 'a repeat is not a second reaction';
    begin
        insert into feed_reactions (member_profile_id, post_id, kind)
        values ('10000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-000000000001', 'laugh');
        assert false, 'cannot react as someone else';
    exception when insufficient_privilege then null;
    end;
    begin
        perform set_reaction('20000000-0000-0000-0000-000000000001', null, 'thumbs', true);
        assert false, 'only the five kinds';
    exception when check_violation then null;
    end;
end
$$;

-- As Chris: add and take back; can't remove Dana's.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select set_reaction('20000000-0000-0000-0000-000000000001', null, 'clap', true);
select set_reaction('20000000-0000-0000-0000-000000000001', null, 'laugh', true);
select set_reaction('20000000-0000-0000-0000-000000000001', null, 'laugh', false);
delete from feed_reactions where member_profile_id = '10000000-0000-0000-0000-00000000000b';
reset role;

do $$
begin
    assert (select count(*) from feed_reactions) = 4, 'Chris has one, Dana still has three';
    -- Too fresh: a burst waits 10 minutes to settle.
    assert queue_reaction_pushes() = 0, 'waits while reactions are coming in';
    update feed_reactions set created_at = now() - interval '15 minutes';
    -- Only in Amber's daytime, so this check holds 8 AM to 8 PM Eastern.
    if is_daytime_for('10000000-0000-0000-0000-00000000000a') then
        assert queue_reaction_pushes() = 1, 'one bundled push';
        assert (select title from push_outbox where topic = 'reactions')
            = 'Dana Smith and Chris Lee reacted to your post and reply', 'names and what';
        assert queue_reaction_pushes() = 0, 'not again within 3 hours';
    end if;
end
$$;

rollback;
