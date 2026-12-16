begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();
select has_table('public','field_test_sessions','Private field sessions exist');
select has_table('public','field_test_samples','Field observations exist');
select has_table('public','field_test_track_points','Field routes exist');
select ok((select relrowsecurity from pg_class where oid='public.field_test_samples'::regclass),'Sample RLS enabled');
insert into auth.users(id,email) values
('77777777-0000-0000-0000-000000000001','field-owner@example.test'),
('77777777-0000-0000-0000-000000000002','field-walker@example.test'),
('77777777-0000-0000-0000-000000000003','field-outsider@example.test');
insert into projects(id,owner_id,name) values
('77777777-1111-1111-1111-111111111111','77777777-0000-0000-0000-000000000001','Field test fixture');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"77777777-0000-0000-0000-000000000001","role":"authenticated"}',true);
do $$ begin
  perform set_config('test.field.id',(create_field_test_session('77777777-1111-1111-1111-111111111111',52.51,13.4,123,'live')->>'id'),true);
  perform set_config('test.field.invite',create_field_test_invite(current_setting('test.field.id')::uuid),true);
end $$;
select is((select count(*) from field_test_sessions),1::bigint,'Owner sees session');
select throws_ok($$update field_test_sessions set latitude=53$$,'42501',null,'Sender location cannot be changed');
select set_config('request.jwt.claims','{"sub":"77777777-0000-0000-0000-000000000003","role":"authenticated"}',true);
select is((select count(*) from field_test_sessions),0::bigint,'Outsider sees no session');
select throws_ok($$select create_field_test_session('77777777-1111-1111-1111-111111111111',52.51,13.4,123,'live')$$,'42501',null,'Foreign project cannot be used');
select set_config('request.jwt.claims','{"sub":"77777777-0000-0000-0000-000000000002","role":"authenticated"}',true);
select lives_ok($$select join_field_test_session(current_setting('test.field.invite'))$$,'Invited walker joins');
select lives_ok($$insert into field_test_samples(id,session_id,segment_id,sender_node_id,packet_id,sequence,observed_at,source)
values('77777777-2222-2222-2222-222222222222',current_setting('test.field.id')::uuid,gen_random_uuid(),123,0,1,now(),'ble')$$,'Walker records observations');
select ok((select server_order>0 from field_test_samples),'Server assigns sync cursor');
select ok((select latitude is null and radio_time is null from field_test_samples),'Missing position/time preserved');
select throws_ok($$update field_test_samples set rssi_dbm=-20$$,'42501',null,'Observations immutable');
select throws_ok($$select finish_field_test_session(current_setting('test.field.id')::uuid)$$,'42501',null,'Walker cannot end owner session');
select set_config('request.jwt.claims','{"sub":"77777777-0000-0000-0000-000000000003","role":"authenticated"}',true);
select is((select count(*) from field_test_samples),0::bigint,'Outsider sees no observations');
select throws_ok($$select join_field_test_session(current_setting('test.field.invite'))$$,'42501',null,'Second walker rejected');
select set_config('request.jwt.claims','{"sub":"77777777-0000-0000-0000-000000000001","role":"authenticated"}',true);
select is((select count(*) from field_test_samples),1::bigint,'Owner sees walker observations');
select is(finish_field_test_session(current_setting('test.field.id')::uuid)->>'status','completed','Owner ends session');
select throws_ok($$update field_test_sessions set status='running'$$,'23514',null,'Completed session cannot be reopened');
do $$ declare result jsonb; begin
  result=create_field_test_with_invite('77777777-1111-1111-1111-111111111111',52.51,13.4,123);
  perform set_config('test.short.id',result->'session'->>'id',true);
  perform set_config('test.short.code',result->>'code',true);
end $$;
select is(length(current_setting('test.short.code')),9,'Friendly share code has 8 characters and a separator');
select ok((create_field_test_with_invite(null,52.51,13.4,123)->'session'->>'project_id') is not null,'Private project created automatically when none selected');
select set_config('request.jwt.claims','{"sub":"77777777-0000-0000-0000-000000000002","role":"authenticated"}',true);
select is(join_field_test_by_code(current_setting('test.short.code'))->'session'->>'id',current_setting('test.short.id'),'Short code joins the correct session');
select set_config('request.jwt.claims','{"sub":"77777777-0000-0000-0000-000000000003","role":"authenticated"}',true);
select is(join_field_test_by_code(current_setting('test.short.code'))->>'error','walker_assigned','Short code cannot add another walker');
do $$ begin for i in 1..19 loop perform join_field_test_by_code('ZZZZ-ZZZZ'); end loop; end $$;
select is(join_field_test_by_code('ZZZZ-ZZZZ')->>'error','rate_limited','Failed attempts remain counted');
set local role anon;
select throws_ok('select * from field_test_samples','42501',null,'Anonymous client has no access');
select * from finish();
rollback;
