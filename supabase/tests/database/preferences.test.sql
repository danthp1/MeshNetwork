begin;
set local search_path = public, extensions;
select no_plan();
insert into auth.users(id, email) values
('66666666-0000-0000-0000-000000000001', 'preferences-a@example.test'),
('66666666-0000-0000-0000-000000000002', 'preferences-b@example.test');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*) from user_preferences), 1::bigint, 'User sees only their preferences');
select is((select theme_mode from user_preferences), 'dark', 'Signup creates dark default');
select is((select accent_color from user_preferences), 'lavender', 'Signup creates default accent');
select lives_ok($$update user_preferences set theme_mode = 'light', accent_color = 'blue'$$, 'User can save appearance');
select is((select theme_mode from user_preferences), 'light', 'Light mode is persisted');
select is((select accent_color from user_preferences), 'blue', 'Accent color is persisted');
select throws_ok($$update user_preferences set theme_mode = 'invalid'$$, '23514', null, 'Theme values are validated');
select throws_ok($$update user_preferences set accent_color = 'invalid'$$, '23514', null, 'Accent values are validated');
select throws_ok($$insert into user_preferences(user_id) values ('66666666-0000-0000-0000-000000000002')$$, '42501', null, 'Cannot write another user preferences');
select throws_ok($$update user_preferences set user_id = '66666666-0000-0000-0000-000000000002'$$, '42501', null, 'Cannot reassign preference ownership');
select set_config('request.jwt.claims', '{"sub":"66666666-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select theme_mode from user_preferences), 'dark', 'Second user retains independent defaults');
select is((select count(*) from user_preferences where user_id = '66666666-0000-0000-0000-000000000001'), 0::bigint, 'Other preference rows remain invisible');
set local role anon;
select throws_ok('select * from user_preferences', '42501', null, 'Anonymous clients have no preference access');
select * from finish();
rollback;
