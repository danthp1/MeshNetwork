begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select has_table('public','client_planning_runs','Private client snapshots exist');
select ok((select relrowsecurity from pg_class where oid='client_planning_runs'::regclass),'RLS enabled');
insert into auth.users(id,email) values
('99999999-0000-0000-0000-000000000001','client-owner@example.test'),
('99999999-0000-0000-0000-000000000002','client-foreign@example.test');
insert into projects(id,owner_id,name) values
('99999999-1111-1111-1111-111111111111','99999999-0000-0000-0000-000000000002','Foreign project');
select set_config('test.client.input',jsonb_build_object('kind','client_radio','budget_db',130.52059991327963,'model_sha256','0358ecab9d37ab75fb66acec6efddcf016364950100971483c3a7f7923437189')::text,true);
select set_config('test.client.result',jsonb_build_object('source','client_prediction','field_validated',false,'coefficients',(select jsonb_agg(0) from generate_series(1,4800)),'masks',(select jsonb_agg(0) from generate_series(1,4800)),'derived',(select jsonb_agg(0) from generate_series(1,4800)))::text,true);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"99999999-0000-0000-0000-000000000001","role":"authenticated"}',true);
select is(save_client_planning_run('99999999-2222-2222-2222-222222222222',auth.uid(),null,'Client model',current_setting('test.client.input')::jsonb,current_setting('test.client.result')::jsonb)->>'verification_status','client_unverified','Saved explicitly unverified');
select is((select count(*) from client_planning_runs),1::bigint,'Owner reads own result');
select ok((select length(input_sha256)=64 and length(result_sha256)=64 and result_snapshot->'field_validated'='false'::jsonb from client_planning_runs),'Server hashes stored snapshots, no field claim');
select lives_ok($$select save_client_planning_run('99999999-2222-2222-2222-222222222222',auth.uid(),null,'Client model',current_setting('test.client.input')::jsonb,current_setting('test.client.result')::jsonb)$$,'Same operation can safely retry');
select is((select count(*) from client_planning_runs),1::bigint,'Retry does not duplicate');
select throws_ok($$select save_client_planning_run('99999999-2222-2222-2222-222222222222',auth.uid(),null,'Different name',current_setting('test.client.input')::jsonb,current_setting('test.client.result')::jsonb)$$,'23505',null,'Same operation cannot overwrite');
select throws_ok($$update client_planning_runs set verification_status='verified'$$,'42501',null,'Client cannot promote verification');
select throws_ok($$insert into client_planning_runs(id,owner_id,project_id,name,kind,input_snapshot,result_snapshot,input_sha256,result_sha256) values(gen_random_uuid(),auth.uid(),'99999999-1111-1111-1111-111111111111','Forged','client_radio','{}','{}',repeat('0',64),repeat('0',64))$$,'42501',null,'Direct writes denied');
select throws_ok($$select save_client_planning_run(gen_random_uuid(),'99999999-0000-0000-0000-000000000002',null,'Spoof',current_setting('test.client.input')::jsonb,current_setting('test.client.result')::jsonb)$$,'42501',null,'Expected-owner mismatch denies session races');
select throws_ok($$select save_client_planning_run(gen_random_uuid(),auth.uid(),'99999999-1111-1111-1111-111111111111','Foreign',current_setting('test.client.input')::jsonb,current_setting('test.client.result')::jsonb)$$,'42501',null,'Cannot save into another project');
select throws_ok($$select save_client_planning_run(gen_random_uuid(),auth.uid(),null,'Wrong model',current_setting('test.client.input')::jsonb||jsonb_build_object('model_sha256',repeat('0',64)),current_setting('test.client.result')::jsonb)$$,'22023',null,'Wrong frozen model rejected');
select throws_ok($$select save_client_planning_run(gen_random_uuid(),auth.uid(),null,'Wrong budget',current_setting('test.client.input')::jsonb||jsonb_build_object('budget_db',200),current_setting('test.client.result')::jsonb)$$,'22023',null,'Unsupported budget rejected');
select throws_ok($$select save_client_planning_run(gen_random_uuid(),auth.uid(),null,'Fake field',current_setting('test.client.input')::jsonb,current_setting('test.client.result')::jsonb||jsonb_build_object('field_validated',true))$$,'22023',null,'No field validation claim accepted');
select set_config('request.jwt.claims','{"sub":"99999999-0000-0000-0000-000000000002","role":"authenticated"}',true);
select is((select count(*) from client_planning_runs),0::bigint,'Foreign user reads no result');
select throws_ok($$select save_client_planning_run('99999999-2222-2222-2222-222222222222',auth.uid(),null,'Client model',current_setting('test.client.input')::jsonb,current_setting('test.client.result')::jsonb)$$,'42501',null,'Foreign operation cannot be reused');
set local role anon;
select throws_ok('select * from client_planning_runs','42501',null,'Anonymous reads denied');
select throws_ok($$select save_client_planning_run(gen_random_uuid(),null,null,'Anonymous','{}','{}')$$,'42501',null,'Anonymous saves denied');
select * from finish();
rollback;
