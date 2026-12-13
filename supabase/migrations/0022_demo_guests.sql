-- Demo guests: friends and family Mark lets into the sample network.
--
-- A demo guest is a sample profile (is_sample) with their own name and email
-- and a login, added from the portal's Overview page. They sign in with an
-- emailed code like anyone else and see only the fictional network, never
-- real members. The nightly reset now keeps every sample login (App Reviewer
-- and demo guests) and clears only what they posted, replied, and RSVPed. It
-- deletes and re-creates only the seven made-up people.
--
-- Needs migration 0021.

alter table public.member_profiles add column if not exists is_demo_guest boolean not null default false;

create or replace function public.reset_sample_network(p_source text default 'nightly', p_run_by uuid default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
    reviewer constant uuid := '5a000000-0000-0000-0000-0000000000aa';
    c1 constant uuid := '5a000000-0000-0000-0000-0000000000c1';
    ran timestamptz := now();
    made_up constant uuid[] := array[
        '5a000000-0000-0000-0000-000000000001', '5a000000-0000-0000-0000-000000000002',
        '5a000000-0000-0000-0000-000000000003', '5a000000-0000-0000-0000-000000000004',
        '5a000000-0000-0000-0000-000000000005', '5a000000-0000-0000-0000-000000000006',
        '5a000000-0000-0000-0000-000000000007']::uuid[];
begin
    -- Clear. Only the seven made-up people are deleted and re-created, which
    -- cascades to their phones, labels, goals, replies, RSVPs, poll answers,
    -- and queued pushes. Sample logins (App Reviewer and demo guests) keep
    -- their profiles; what they posted, replied, and RSVPed is cleared.
    delete from public.time_polls where is_sample;
    delete from public.feed_posts where author_profile_id in (select id from public.member_profiles where is_sample);
    delete from public.feed_replies where author_profile_id in (select id from public.member_profiles where is_sample);
    delete from public.event_rsvps where member_profile_id in (select id from public.member_profiles where is_sample);
    perform set_config('twoci.quiet_events', 'on', true);
    delete from public.events where is_sample;
    delete from public.member_profiles where is_sample and id = any (made_up);

    insert into public.cohorts (id, number, name, city, starts_on, ends_on, status, is_sample) values
        (c1, 2, 'Austin Feb 2026', 'Austin', '2026-02-10', '2026-02-12', 'completed', true)
    on conflict (id) do nothing;

    insert into public.member_profiles
        (id, role, name, title, company, city, state, cohort_id, function, profile_headline, email,
         is_active, onboarding_completed_at, latitude, longitude, is_sample)
    values
        ('5a000000-0000-0000-0000-000000000001', 'member', 'Priya Raman', 'VP of Operations', 'Halverson Logistics',
         'Charlotte', 'NC', c1, 'Operations',
         'Turning a 40-person ops team into a 140-person one without losing what made it work.',
         'priya.raman@sample.the2ci.com', true, now() - interval '40 days', 35.2271, -80.8431, true),
        ('5a000000-0000-0000-0000-000000000002', 'member', 'Marcus Bell', 'Director of Product', 'Brightwater Health',
         'Nashville', 'TN', c1, 'Product',
         'Six months into running product for a patient app. Still learning which meetings matter.',
         'marcus.bell@sample.the2ci.com', true, now() - interval '38 days', 36.1627, -86.7816, true),
        ('5a000000-0000-0000-0000-000000000003', 'member', 'Elena Torres', 'VP of People', 'Corvid Software',
         'Denver', 'CO', c1, 'People',
         'Building our people function from a spreadsheet and good intentions.',
         'elena.torres@sample.the2ci.com', true, now() - interval '36 days', 39.7392, -104.9903, true),
        ('5a000000-0000-0000-0000-000000000004', 'member', 'James Okafor', 'VP of Sales', 'Northline Industrial',
         'Scottsdale', 'AZ', c1, 'Sales',
         'Promoted over the people I used to sell alongside. Ask me how that''s going.',
         'james.okafor@sample.the2ci.com', true, now() - interval '35 days', 33.4942, -111.9261, true),
        ('5a000000-0000-0000-0000-000000000005', 'member', 'Hannah Kim', 'Director of Engineering', 'Fieldnote',
         'Austin', 'TX', c1, 'Engineering',
         'New to leading leaders. Happy to trade notes on hiring senior engineers.',
         'hannah.kim@sample.the2ci.com', true, now() - interval '33 days', 30.2672, -97.7431, true),
        ('5a000000-0000-0000-0000-000000000006', 'council', 'David Lindqvist', 'Chief Operating Officer', 'Lindqvist & Sons Millwork',
         'Grand Rapids', 'MI', null, 'Operations',
         'Third generation in the family business. On the Council to give back what 2CI gave me.',
         'david.lindqvist@sample.the2ci.com', true, now() - interval '60 days', 42.9634, -85.6681, true),
        ('5a000000-0000-0000-0000-000000000007', 'member', 'Rachel Adeyemi', 'VP of Finance', 'Summit Ridge Partners',
         'Atlanta', 'GA', c1, 'Finance',
         'Finance leader learning to be heard outside finance.',
         'rachel.adeyemi@sample.the2ci.com', true, now() - interval '30 days', 33.7490, -84.3880, true),
        -- Only created if missing; an existing reviewer profile is left alone.
        (reviewer, 'member', 'App Reviewer', 'Director of Operations', 'Example Co.',
         'Austin', 'TX', c1, 'Operations', '',
         'appreview@the2ci.com', true, null, 30.2672, -97.7431, true)
    on conflict (id) do nothing;

    insert into public.member_phones (member_profile_id, phone_number, hide_phone) values
        ('5a000000-0000-0000-0000-000000000001', '(704) 555-0142', false),
        ('5a000000-0000-0000-0000-000000000002', '(615) 555-0118', false),
        ('5a000000-0000-0000-0000-000000000003', '(303) 555-0176', true),
        ('5a000000-0000-0000-0000-000000000004', '(480) 555-0133', false),
        ('5a000000-0000-0000-0000-000000000005', '(512) 555-0161', false),
        ('5a000000-0000-0000-0000-000000000006', '(616) 555-0109', false),
        ('5a000000-0000-0000-0000-000000000007', '(404) 555-0190', false)
    on conflict (member_profile_id) do nothing;

    insert into public.member_affinity_labels (member_profile_id, affinity_label_id)
    select p.id::uuid, l.id from (values
        ('5a000000-0000-0000-0000-000000000001', 'Scaling a team fast'),
        ('5a000000-0000-0000-0000-000000000002', 'Influence without authority'),
        ('5a000000-0000-0000-0000-000000000002', 'Newly in the seat'),
        ('5a000000-0000-0000-0000-000000000003', 'Building a function from scratch'),
        ('5a000000-0000-0000-0000-000000000004', 'Managing former peers'),
        ('5a000000-0000-0000-0000-000000000005', 'Newly in the seat'),
        ('5a000000-0000-0000-0000-000000000005', 'Scaling a team fast'),
        ('5a000000-0000-0000-0000-000000000006', 'Family business'),
        ('5a000000-0000-0000-0000-000000000007', 'Influence without authority')
    ) p(id, label)
    join public.affinity_labels l on l.name = p.label and l.family = 'challenge'
    on conflict do nothing;

    insert into public.member_goals (member_profile_id, goal_id)
    select p.id::uuid, g.id from (values
        ('5a000000-0000-0000-0000-000000000001', 'Build a stronger bench under me'),
        ('5a000000-0000-0000-0000-000000000001', 'Get more strategic and less reactive'),
        ('5a000000-0000-0000-0000-000000000002', 'Grow my influence across the org'),
        ('5a000000-0000-0000-0000-000000000003', 'Take on a bigger scope or function'),
        ('5a000000-0000-0000-0000-000000000004', 'Get better at the political side of the job'),
        ('5a000000-0000-0000-0000-000000000004', 'Build a stronger bench under me'),
        ('5a000000-0000-0000-0000-000000000005', 'Build a network outside my company'),
        ('5a000000-0000-0000-0000-000000000006', 'Build a stronger bench under me'),
        ('5a000000-0000-0000-0000-000000000007', 'Move into the C-suite'),
        ('5a000000-0000-0000-0000-000000000007', 'Grow my influence across the org')
    ) p(id, goal)
    join public.goals g on g.name = p.goal
    on conflict do nothing;

    insert into public.feed_posts (id, author_profile_id, type, title, body, cohort_id, created_at) values
        ('5a000000-0000-0000-0000-0000000000f1', '5a000000-0000-0000-0000-000000000006', 'announcement',
         'Spring gathering: save the date',
         'We''re planning a two-day gathering for the whole network in late April. Details and the venue are coming soon. Hold the dates if you can.',
         null, now() - interval '9 days'),
        ('5a000000-0000-0000-0000-0000000000f2', '5a000000-0000-0000-0000-000000000004', 'prompt',
         'How did you handle your first month managing former peers?',
         'I was promoted over three people I used to sit next to. Two have been great. One has gone quiet in every meeting. What worked for you in the first few weeks?',
         null, now() - interval '6 days'),
        ('5a000000-0000-0000-0000-0000000000f3', '5a000000-0000-0000-0000-000000000003', 'resource',
         'A one-page template for your first 90 days',
         'Sharing the one-pager I used when I took this role: what I''m learning, who I''m meeting, and the two things I''ll have shipped by day 90. Happy to send the doc to anyone who wants it.',
         null, now() - interval '4 days'),
        ('5a000000-0000-0000-0000-0000000000f4', '5a000000-0000-0000-0000-000000000001', 'milestone',
         'We just opened our second distribution center',
         'Eighteen months of planning, and a team that grew from 40 to 140 along the way. The bench-building conversations from our cohort made a real difference.',
         null, now() - interval '2 days'),
        ('5a000000-0000-0000-0000-0000000000f5', '5a000000-0000-0000-0000-000000000005', 'update',
         'Anyone in Austin next week?',
         'I''m hosting a small dinner on Thursday for anyone from the network who''s in town. Reply here and I''ll send details.',
         c1, now() - interval '1 day');

    insert into public.feed_replies (post_id, author_profile_id, body, created_at) values
        ('5a000000-0000-0000-0000-0000000000f2', '5a000000-0000-0000-0000-000000000006',
         'Have a one-on-one with the quiet one this week and ask what they need from you. Usually it''s about being seen, not about the job.',
         now() - interval '5 days'),
        ('5a000000-0000-0000-0000-0000000000f2', '5a000000-0000-0000-0000-000000000007',
         'Same situation last year. Giving them a visible piece of the plan helped more than anything I said.',
         now() - interval '5 days' + interval '3 hours'),
        ('5a000000-0000-0000-0000-0000000000f3', '5a000000-0000-0000-0000-000000000002',
         'Would love a copy. I''m about to do this for my team.',
         now() - interval '3 days'),
        ('5a000000-0000-0000-0000-0000000000f4', '5a000000-0000-0000-0000-000000000004',
         'Congratulations, Priya. Well earned.',
         now() - interval '1 day' - interval '20 hours'),
        ('5a000000-0000-0000-0000-0000000000f5', '5a000000-0000-0000-0000-000000000007',
         'I''ll be there Wednesday through Friday. Count me in.',
         now() - interval '18 hours');

    insert into public.events
        (id, kind, title, details, starts_at, ends_at, time_zone, all_day, place, address, video_url,
         for_everyone, rsvp_enabled, status, is_sample, published_at)
    values
        ('5a000000-0000-0000-0000-0000000000e1', 'cohort_call', 'Cohort 2 monthly call',
         'Bring one thing that''s working and one that isn''t.',
         ((current_date + 5)::timestamp + time '12:00') at time zone 'America/New_York',
         ((current_date + 5)::timestamp + time '13:00') at time zone 'America/New_York',
         'America/New_York', false, '', '', 'https://example.com/sample-call',
         false, true, 'published', true, now()),
        ('5a000000-0000-0000-0000-0000000000e2', 'dinner', 'Austin dinner',
         'A long table, no agenda. Partners welcome.',
         ((current_date + 12)::timestamp + time '18:30') at time zone 'America/Chicago',
         ((current_date + 12)::timestamp + time '21:00') at time zone 'America/Chicago',
         'America/Chicago', false, 'Sample Steakhouse', '100 Congress Ave, Austin, TX', '',
         true, true, 'published', true, now()),
        ('5a000000-0000-0000-0000-0000000000e3', 'open_circle', 'Open Circle: What I''d tell my first-year VP self',
         'Three members, ten minutes each, then open conversation.',
         ((current_date + 19)::timestamp + time '12:00') at time zone 'America/New_York',
         ((current_date + 19)::timestamp + time '13:00') at time zone 'America/New_York',
         'America/New_York', false, '', '', 'https://example.com/sample-open-circle',
         true, true, 'published', true, now());

    insert into public.event_audiences (event_id, cohort_id) values
        ('5a000000-0000-0000-0000-0000000000e1', c1);

    insert into public.event_rsvps (event_id, member_profile_id, response) values
        ('5a000000-0000-0000-0000-0000000000e1', '5a000000-0000-0000-0000-000000000001', 'going'),
        ('5a000000-0000-0000-0000-0000000000e1', '5a000000-0000-0000-0000-000000000002', 'going'),
        ('5a000000-0000-0000-0000-0000000000e1', '5a000000-0000-0000-0000-000000000005', 'going'),
        ('5a000000-0000-0000-0000-0000000000e2', '5a000000-0000-0000-0000-000000000005', 'going'),
        ('5a000000-0000-0000-0000-0000000000e2', '5a000000-0000-0000-0000-000000000004', 'not_going'),
        ('5a000000-0000-0000-0000-0000000000e3', '5a000000-0000-0000-0000-000000000003', 'going'),
        ('5a000000-0000-0000-0000-0000000000e3', '5a000000-0000-0000-0000-000000000006', 'going');
    perform set_config('twoci.quiet_events', 'off', true);

    -- No pushes from a reset: drop anything the new sample rows queued, and
    -- anything still waiting for the sample login.
    delete from public.push_outbox
    where event_id in (select id from public.events where is_sample)
       or post_id in (select p.id from public.feed_posts p join public.member_profiles m on m.id = p.author_profile_id where m.is_sample)
       or member_profile_id in (select id from public.member_profiles where is_sample);

    insert into public.sample_resets (ran_at, source, run_by)
    values (ran, case when p_source = 'portal' then 'portal' else 'nightly' end, p_run_by);
    return ran;
end;
$$;

revoke execute on function public.reset_sample_network(text, uuid) from public, anon, authenticated;
grant execute on function public.reset_sample_network(text, uuid) to service_role;
