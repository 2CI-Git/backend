-- Behaviour checks for 0009 (metro areas). Alice is an active member;
-- :alice is her login id.
\set ON_ERROR_STOP on
\set alice '00000000-0000-0000-0000-00000000000a'

do $$ begin
    assert metro_area_for('WA', 'King County', 'Kirkland') = 'Seattle', 'county wins';
    assert metro_area_for('TX', '', 'Fort Worth') = 'Dallas–Fort Worth', 'principal city without a county';
    assert metro_area_for('tx', '', 'fort worth') = 'Dallas–Fort Worth', 'case does not matter';
    assert metro_area_for('TN', '', 'Nashville') = 'Nashville', 'cleaned Census city name';
    assert metro_area_for('MD', 'Baltimore city', '') = 'Baltimore', 'independent city as county';
    assert metro_area_for('WA', '', 'Kirkland') = '', 'suburb with no county stays empty';
    assert metro_area_for('IA', 'Cerro Gordo County', 'Mason City') = '', 'micropolitan areas do not count';
    assert metro_area_for('', '', '') = '', 'blank';
    assert (select count(*) from metro_areas where name like 'Portland%') = 2
       and (select count(distinct name) from metro_areas where name like 'Portland%') = 2, 'shared names get a state';
end $$;

-- ---------------- A member picks a city in the app ----------------
begin;
select set_config('request.jwt.claim.sub', :'alice', true), set_config('request.jwt.claims', '{"email":"alice@example.com"}', true);
set local role authenticated;
update member_profiles set city = 'Kirkland', state = 'WA', county = 'King County' where id = current_profile_id();
-- Moving within the same county keeps it.
update member_profiles set city = 'Bellevue' where id = current_profile_id();
do $$ begin
    assert (select area from member_profiles where id = current_profile_id()) = 'Seattle', 'area filled from the county';
    begin update member_profiles set area = 'Narnia' where id = current_profile_id(); assert false, 'members wrote area';
    exception when insufficient_privilege then null; end;
    assert (select count(*) from metro_areas) > 300, 'members can read metro names';
end $$;
commit;

-- ---------------- The portal changes the city and clears the county ----------------
update member_profiles set city = 'Austin', state = 'TX', county = '' where email = 'alice@example.com';
do $$ begin
    assert (select area from member_profiles where email = 'alice@example.com') = 'Austin', 'city decides';
end $$;
update member_profiles set county = '', city = '', state = '' where email = 'alice@example.com';
do $$ begin
    assert (select area from member_profiles where email = 'alice@example.com') = '', 'no city, no area';
end $$;
