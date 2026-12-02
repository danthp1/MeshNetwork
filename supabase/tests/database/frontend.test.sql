begin;
set local search_path = public, extensions;
select no_plan();
insert into auth.users(id, email) values
('55555555-0000-0000-0000-000000000001', 'frontend-a@example.test'),
('55555555-0000-0000-0000-000000000002', 'frontend-b@example.test');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok('select public.create_example_scenarios()', 'Authenticated user can create private examples');
select is((select count(*) from projects), 1::bigint, 'One private example project');
select is((select count(*) from scenarios), 3::bigint, 'Three example scenarios');
select is((select count(*) from scenario_sites), 15::bigint, 'Five sites per scenario');
select lives_ok('select public.create_example_scenarios()', 'Repeated initialization is idempotent');
select is((select count(*) from scenarios), 3::bigint, 'Examples are not duplicated');
select ok((select bool_and(settings ->> 'example' = 'true') from scenarios), 'Examples are explicitly labeled synthetic');
select is((select count(*) from planning_runs), 0::bigint, 'No fake calculated results are seeded');
select ok((select public.get_scenario_detail(id) -> 'sites' -> 0 -> 'location' ->> 'type' = 'Point' from scenarios limit 1), 'Detail returns browser-readable GeoJSON');
select set_config('request.jwt.claims', '{"sub":"55555555-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*) from scenarios), 0::bigint, 'Another user cannot read examples');
select is(public.get_scenario_detail('ffffffff-0000-0000-0000-000000000099'), null::jsonb, 'Missing or inaccessible scenarios return no data');
set local role anon;
select throws_ok('select public.create_example_scenarios()', '42501', null, 'Anonymous users cannot initialize examples');
select throws_ok($$select public.get_scenario_detail('ffffffff-0000-0000-0000-000000000099')$$, '42501', null, 'Anonymous users cannot read details');
select * from finish();
rollback;
