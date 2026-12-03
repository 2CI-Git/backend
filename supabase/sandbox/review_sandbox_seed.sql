-- Sample network for Apple's App Review (needs migration 0008).
--
-- Fictional people and companies; phone numbers are in the 555-01xx range
-- reserved for fiction. Safe to re-run: it clears the sample network (keeping
-- the reviewer's profile, so their login stays linked) and loads it fresh,
-- with dates relative to today. Re-run it before each App Store submission.
-- It touches only rows marked is_sample.

begin;

delete from public.feed_posts where author_profile_id in (select id from public.member_profiles where is_sample);
delete from public.member_profiles where is_sample and id <> '5a000000-0000-0000-0000-0000000000aa';

insert into public.cohorts (id, number, name, city, starts_on, ends_on, status, is_sample) values
    ('5a000000-0000-0000-0000-0000000000c1', 2, 'Austin Feb 2026', 'Austin', '2026-02-10', '2026-02-12', 'completed', true)
on conflict (id) do nothing;

insert into public.member_profiles
    (id, role, name, title, company, city, state, cohort_id, function, profile_headline, email,
     is_active, onboarding_completed_at, latitude, longitude, is_sample)
values
    ('5a000000-0000-0000-0000-000000000001', 'member', 'Priya Raman', 'VP of Operations', 'Halverson Logistics',
     'Charlotte', 'NC', '5a000000-0000-0000-0000-0000000000c1', 'Operations',
     'Turning a 40-person ops team into a 140-person one without losing what made it work.',
     'priya.raman@sample.the2ci.com', true, now() - interval '40 days', 35.2271, -80.8431, true),
    ('5a000000-0000-0000-0000-000000000002', 'member', 'Marcus Bell', 'Director of Product', 'Brightwater Health',
     'Nashville', 'TN', '5a000000-0000-0000-0000-0000000000c1', 'Product',
     'Six months into running product for a patient app. Still learning which meetings matter.',
     'marcus.bell@sample.the2ci.com', true, now() - interval '38 days', 36.1627, -86.7816, true),
    ('5a000000-0000-0000-0000-000000000003', 'member', 'Elena Torres', 'VP of People', 'Corvid Software',
     'Denver', 'CO', '5a000000-0000-0000-0000-0000000000c1', 'People',
     'Building our people function from a spreadsheet and good intentions.',
     'elena.torres@sample.the2ci.com', true, now() - interval '36 days', 39.7392, -104.9903, true),
    ('5a000000-0000-0000-0000-000000000004', 'member', 'James Okafor', 'VP of Sales', 'Northline Industrial',
     'Scottsdale', 'AZ', '5a000000-0000-0000-0000-0000000000c1', 'Sales',
     'Promoted over the people I used to sell alongside. Ask me how that''s going.',
     'james.okafor@sample.the2ci.com', true, now() - interval '35 days', 33.4942, -111.9261, true),
    ('5a000000-0000-0000-0000-000000000005', 'member', 'Hannah Kim', 'Director of Engineering', 'Fieldnote',
     'Austin', 'TX', '5a000000-0000-0000-0000-0000000000c1', 'Engineering',
     'New to leading leaders. Happy to trade notes on hiring senior engineers.',
     'hannah.kim@sample.the2ci.com', true, now() - interval '33 days', 30.2672, -97.7431, true),
    ('5a000000-0000-0000-0000-000000000006', 'council', 'David Lindqvist', 'Chief Operating Officer', 'Lindqvist & Sons Millwork',
     'Grand Rapids', 'MI', null, 'Operations',
     'Third generation in the family business. On the Council to give back what 2CI gave me.',
     'david.lindqvist@sample.the2ci.com', true, now() - interval '60 days', 42.9634, -85.6681, true),
    ('5a000000-0000-0000-0000-000000000007', 'member', 'Rachel Adeyemi', 'VP of Finance', 'Summit Ridge Partners',
     'Atlanta', 'GA', '5a000000-0000-0000-0000-0000000000c1', 'Finance',
     'Finance leader learning to be heard outside finance.',
     'rachel.adeyemi@sample.the2ci.com', true, now() - interval '30 days', 33.7490, -84.3880, true),
    -- The reviewer's own profile. Onboarding is left open so the reviewer
    -- walks through the welcome wizard.
    ('5a000000-0000-0000-0000-0000000000aa', 'member', 'App Reviewer', 'Director of Operations', 'Example Co.',
     'Austin', 'TX', '5a000000-0000-0000-0000-0000000000c1', 'Operations', '',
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
join public.affinity_labels l on l.name = p.label and l.family = 'challenge';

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
join public.goals g on g.name = p.goal;

-- Posts go in directly. Any pushes they queue (to the reviewer's phone, once
-- registered) are cleared before commit, at the end of this file.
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
     '5a000000-0000-0000-0000-0000000000c1', now() - interval '1 day');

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

delete from public.push_outbox
where post_id in (select p.id from public.feed_posts p join public.member_profiles m on m.id = p.author_profile_id where m.is_sample)
   or member_profile_id in (select id from public.member_profiles where is_sample);

commit;
