-- Behaviour checks for 0010 (portal posts of any type). Dana is the admin.
\set ON_ERROR_STOP on

do $$
declare
    dana_id uuid := (select id from member_profiles where name = 'Dana');
    a uuid; post uuid;
begin
    delete from push_outbox;
    delete from notification_preferences;
    insert into announcements (title, body, created_by, post_type) values ('What are you reading?', 'One book, one line why.', dana_id, 'prompt') returning id into a;
    post := publish_announcement(a);
    assert (select type::text from feed_posts where id = post) = 'prompt', 'post takes the chosen type';
    assert not exists (select 1 from push_outbox where topic = 'announcements'), 'a regular post is not an announcement push';
    assert exists (select 1 from push_outbox where topic = 'new_posts'), 'it notifies members with New posts on';
    assert not exists (select 1 from push_outbox where member_profile_id = dana_id), 'never the author';

    insert into announcements (title, body, created_by) values ('Old default', 'Still an announcement.', dana_id) returning id into a;
    post := publish_announcement(a);
    assert (select type::text from feed_posts where id = post) = 'announcement', 'default stays announcement';
    delete from push_outbox;
end $$;

do $$
begin
    assert (select emoji from cohorts where number = 1 limit 1) = '', 'cohorts start with no emoji';
    update cohorts set emoji = '🎸' where number = 1;
    assert (select emoji from cohorts where number = 1 limit 1) = '🎸', 'emoji saves';
    begin
        update cohorts set emoji = repeat('x', 17) where number = 1;
        raise exception 'long emoji should fail';
    exception when check_violation then null;
    end;
    update cohorts set emoji = '' where number = 1;
end $$;
