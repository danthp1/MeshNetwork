begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

select has_table('public'::name, table_name::name, 'Table exists: ' || table_name)
from unnest(array[
    'profiles', 'projects', 'datasets', 'buildings', 'model_assets',
    'radio_profiles', 'sites', 'scenarios', 'scenario_sites',
    'planning_runs', 'run_nodes', 'run_links', 'link_measurements'
]) as table_name;

insert into auth.users(id, email, raw_user_meta_data) values
('aaaaaaaa-0000-0000-0000-000000000001', 'alice@example.test', '{"display_name":"Alice"}'),
('aaaaaaaa-0000-0000-0000-000000000002', 'bob@example.test', '{"display_name":"Bob"}');
select is((select display_name from profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'Alice', 'Signup creates a profile');

insert into projects(id, owner_id, name) values
('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Alice project'),
('22222222-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000002', 'Bob project');
insert into datasets(id, project_id, name, source_type, license, attribution) values
('dddddddd-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'OSM A', 'osm', 'ODbL-1.0', 'OpenStreetMap contributors'),
('dddddddd-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'OSM B', 'osm', 'ODbL-1.0', 'OpenStreetMap contributors');
insert into buildings(id, project_id, dataset_id, osm_type, osm_id, footprint) values
('bbbbbbbb-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', 'way', 1, st_multi(st_geomfromtext('POLYGON((8 50,8.001 50,8.001 50.001,8 50.001,8 50))', 4326))),
('bbbbbbbb-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000002', 'way', 2, st_multi(st_geomfromtext('POLYGON((8 50,8.001 50,8.001 50.001,8 50.001,8 50))', 4326)));
select is((select height_source from buildings where id = 'bbbbbbbb-0000-0000-0000-000000000001'), 'unknown', 'Missing height remains unknown');
select ok((select height_m is null from buildings where id = 'bbbbbbbb-0000-0000-0000-000000000001'), 'Missing height is not silently estimated');

insert into radio_profiles(id, project_id, name, frequency_hz, bandwidth_hz, spreading_factor, coding_rate_denominator, tx_power_dbm, receiver_sensitivity_dbm) values
('cccccccc-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'Test radio A', 868100000, 125000, 7, 5, 14, -123),
('cccccccc-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'Test radio B', 868100000, 125000, 7, 5, 14, -123);
insert into sites(id, project_id, building_id, name, location) values
('eeeeeeee-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Site A1', st_setsrid(st_makepoint(8, 50), 4326)),
('eeeeeeee-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', null, 'Site A2', st_setsrid(st_makepoint(8.01, 50), 4326)),
('eeeeeeee-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'Site B', st_setsrid(st_makepoint(8, 50), 4326));
insert into scenarios(id, project_id, radio_profile_id, name) values
('ffffffff-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Scenario A'),
('ffffffff-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000002', 'Scenario B');
insert into planning_runs(id, project_id, scenario_id, algorithm_identifier, algorithm_version, input_snapshot, input_sha256) values
('99999999-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'ffffffff-0000-0000-0000-000000000001', 'lora_graph_v1', 'test', '{}', repeat('a', 64)),
('99999999-0000-0000-0000-000000000002', '22222222-0000-0000-0000-000000000002', 'ffffffff-0000-0000-0000-000000000002', 'lora_graph_v1', 'test', '{}', repeat('b', 64));
insert into run_nodes(id, project_id, run_id, source_site_id, name, location) values
('88888888-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'Node A1', st_setsrid(st_makepoint(8, 50), 4326)),
('88888888-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000002', 'Node A2', st_setsrid(st_makepoint(8.01, 50), 4326)),
('88888888-0000-0000-0000-000000000003', '22222222-0000-0000-0000-000000000002', '99999999-0000-0000-0000-000000000002', 'eeeeeeee-0000-0000-0000-000000000003', 'Node B', st_setsrid(st_makepoint(8, 50), 4326));
insert into storage.objects(bucket_id, name) values
('project-assets', '11111111-0000-0000-0000-000000000001/test.glb'),
('project-assets', '22222222-0000-0000-0000-000000000002/test.glb');

select throws_ok($$insert into sites(project_id, building_id, name, location) values ('11111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'Wrong building', st_setsrid(st_makepoint(8, 50), 4326))$$, '23503', null, 'Composite FK blocks a building from another project');
select throws_ok($$insert into scenario_sites(project_id, scenario_id, site_id) values ('11111111-0000-0000-0000-000000000001', 'ffffffff-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000003')$$, '23503', null, 'Scenario cannot use another project site');
select throws_ok($$update radio_profiles set spreading_factor = 13 where id = 'cccccccc-0000-0000-0000-000000000001'$$, '23514', null, 'Invalid spreading factor is rejected');
select throws_ok($$insert into run_links(project_id, run_id, source_node_id, target_node_id, path, distance_m, assessment) values ('11111111-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', '88888888-0000-0000-0000-000000000001', '88888888-0000-0000-0000-000000000003', st_geomfromtext('LINESTRING(8 50,8.01 50)',4326), 100, 'feasible')$$, '23503', null, 'Result endpoints must belong to the same run and project');
select throws_ok($$insert into run_links(project_id, run_id, source_node_id, target_node_id, path, distance_m, assessment, is_selected) values ('11111111-0000-0000-0000-000000000001', '99999999-0000-0000-0000-000000000001', '88888888-0000-0000-0000-000000000001', '88888888-0000-0000-0000-000000000002', st_geomfromtext('LINESTRING(8 50,8.01 50)',4326), 100, 'uncertain', true)$$, '23514', null, 'An uncertain link cannot be selected as feasible');
select throws_ok($$update planning_runs set status = 'succeeded' where id = '99999999-0000-0000-0000-000000000001'$$, '23514', null, 'A terminal run must have a finish timestamp');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*) from projects), 1::bigint, 'Alice sees only her own project');
select is((select count(*) from profiles), 1::bigint, 'Alice sees only her own profile');
select is((select count(*) from buildings), 1::bigint, 'Imported building data is project-isolated');
select is((select count(*) from planning_runs), 1::bigint, 'Runs are project-isolated');
select is((select count(*) from run_nodes), 2::bigint, 'Historical output is project-isolated');
select ok(private.owns_project('11111111-0000-0000-0000-000000000001'), 'Ownership helper recognizes Alice');
select ok(not private.owns_project('22222222-0000-0000-0000-000000000002'), 'Ownership helper rejects Bob project');
select is((select count(*) from storage.objects where bucket_id = 'project-assets'), 1::bigint, 'Private object paths are project-isolated');
select ok(not private.owns_storage_path('malformed/path.glb'), 'Malformed storage path is denied without a UUID cast error');
select lives_ok($$update profiles set display_name = 'Alice updated' where id = 'aaaaaaaa-0000-0000-0000-000000000001'$$, 'User can update their display name');
select lives_ok($$insert into sites(project_id, name, location) values ('11111111-0000-0000-0000-000000000001', 'New site', st_setsrid(st_makepoint(8.02,50),4326))$$, 'Owner can create planning inputs');
select throws_ok($$insert into sites(project_id, name, location) values ('22222222-0000-0000-0000-000000000002', 'Forbidden', st_setsrid(st_makepoint(8.02,50),4326))$$, '42501', null, 'Owner cannot create inputs in another project');
select throws_ok($$insert into projects(owner_id, name) values ('aaaaaaaa-0000-0000-0000-000000000002', 'Forged owner')$$, '42501', null, 'User cannot forge project ownership');
select throws_ok($$update projects set owner_id = 'aaaaaaaa-0000-0000-0000-000000000002'$$, '42501', null, 'Project ownership cannot be reassigned by a browser');
select throws_ok($$delete from projects$$, '42501', null, 'Browser cannot skip project asset cleanup');
select throws_ok($$update planning_runs set status = 'running', started_at = now()$$, '42501', null, 'Browser cannot forge run status');
select throws_ok($$delete from run_nodes$$, '42501', null, 'Browser cannot delete calculated results');
select throws_ok($$insert into planning_runs(project_id, algorithm_identifier, algorithm_version, input_snapshot, input_sha256) values ('11111111-0000-0000-0000-000000000001','fake','fake','{}',repeat('a',64))$$, '42501', null, 'Only a trusted backend can request runs');
select throws_ok($$update buildings set height_m = 100$$, '42501', null, 'Browser cannot rewrite imported source data');
select throws_ok($$insert into storage.objects(bucket_id, name) values ('project-assets','11111111-0000-0000-0000-000000000001/forged.glb')$$, '42501', null, 'Browser cannot bypass backend asset lifecycle');

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*) from sites), 1::bigint, 'Bob sees only his own site');
select is((select name from projects), 'Bob project', 'Switching user changes project access');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$select * from projects$$, '42501', null, 'Anonymous clients have no project access');
select throws_ok($$select * from buildings$$, '42501', null, 'Anonymous clients have no building access');
select is((select count(*) from storage.objects where bucket_id = 'project-assets'), 0::bigint, 'Private assets are not anonymously readable');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok($$update planning_runs set status = 'running', started_at = now() where id = '99999999-0000-0000-0000-000000000001'$$, 'Worker can claim a run');
select lives_ok($$update planning_runs set status = 'succeeded', finished_at = now() where id = '99999999-0000-0000-0000-000000000001'$$, 'Worker can complete a run');
select lives_ok($$delete from sites where id = 'eeeeeeee-0000-0000-0000-000000000001'$$, 'Live site can be deleted independently of historical output');
select is((select count(*) from run_nodes where run_id = '99999999-0000-0000-0000-000000000001'), 2::bigint, 'Historical nodes survive site deletion');
select lives_ok($$delete from projects where id = '11111111-0000-0000-0000-000000000001'$$, 'Project deletion cascades through the data model');
select is((select count(*) from planning_runs where project_id = '11111111-0000-0000-0000-000000000001'), 0::bigint, 'Project deletion removes its runs');

select * from finish();
rollback;
