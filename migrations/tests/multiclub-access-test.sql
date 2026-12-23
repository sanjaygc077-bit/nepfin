\set ON_ERROR_STOP 1
create or replace function t_run(p_role text, p_uid text, p_club uuid, p_sql text) returns text language plpgsql as $$
declare n bigint; res text;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '{}' else json_build_object('sub',p_uid)::text end, true);
  perform set_config('request.headers', case when p_club is null then '{}' else json_build_object('x-club-id',p_club)::text end, true);
  execute format('set local role %I', p_role);
  begin
    if p_sql ~* '^\s*select' or p_sql ~* 'returning' then execute p_sql into res; get diagnostics n = row_count;
    else execute p_sql; get diagnostics n = row_count; end if;
    res := coalesce(res, 'rows=' || n);
  exception when others then res := 'ERR: ' || sqlerrm;
  end;
  reset role;
  return res;
end $$;
create or replace function t_check(label text, got text, want text) returns void language plpgsql as $$
begin
  if got like want then raise notice 'PASS  %', label;
  else raise warning 'FAIL  % : got [%] want [%]', label, got, want; end if;
end $$;

-- users: S = sanjay (owner+super), B = other club owner, C coach, D admin, E admin2, U unconfirmed
insert into auth.users (id,email) values
 ('00000000-0000-0000-0000-00000000000b','b@x.com'),
 ('00000000-0000-0000-0000-00000000000c','c@x.com'),
 ('00000000-0000-0000-0000-00000000000d','d@x.com'),
 ('00000000-0000-0000-0000-00000000000e','e@x.com');
insert into auth.users (id,email,email_confirmed_at) values ('00000000-0000-0000-0000-0000000000f0','u@x.com',null);

do $$
declare S text:='00000000-0000-0000-0000-00000000000a'; B text:='00000000-0000-0000-0000-00000000000b';
 C text:='00000000-0000-0000-0000-00000000000c'; D text:='00000000-0000-0000-0000-00000000000d';
 E text:='00000000-0000-0000-0000-00000000000e'; U text:='00000000-0000-0000-0000-0000000000f0';
 nep uuid := (select id from clubs where slug='nepcali'); tfc uuid; r text; pid uuid;
begin
  -- anon, no header = original club (old app keeps working)
  perform t_check('anon no header sees Nepcali players', t_run('anon',null,null,'select count(*) from players'), '42');
  perform t_check('anon sees no payment rows', t_run('anon',null,null,'select count(*) from payments'), '0');
  perform t_check('anon money totals', t_run('anon',null,null,'select collected::text from money_summary()'), '1300%');
  perform t_check('anon settings id=1 still readable', t_run('anon',null,null,'select count(*) from club_settings where id=1'), '1');
  perform t_check('anon cannot insert player', t_run('anon',null,nep,'insert into players(name) values (''x'')'), 'ERR%');
  perform t_check('anon role is null', t_run('anon',null,nep,'select coalesce(my_club_role(),''none'')'), 'none');

  -- sign up a new club
  perform t_check('unconfirmed cannot create club', t_run('authenticated',U,null,'select create_club(''Bad FC'',''badfc'')::text'), 'ERR%Confirm%');
  perform t_check('anon cannot create club', t_run('anon',null,null,'select create_club(''Bad FC'',''badfc'')::text'), 'ERR%');
  perform t_check('bad slug rejected', t_run('authenticated',B,null,'select create_club(''Bad FC'',''Bad FC!'')::text'), 'ERR%');
  perform t_check('taken slug rejected', t_run('authenticated',B,null,'select create_club(''Bad FC'',''nepcali'')::text'), 'ERR%taken%');
  r := t_run('authenticated',B,null,'select create_club(''Test FC'',''testfc'')::text');
  tfc := r::uuid;
  perform t_check('B is owner of Test FC', t_run('authenticated',B,tfc,'select my_club_role()'), 'owner');
  perform t_check('B role in Nepcali is null', t_run('authenticated',B,nep,'select coalesce(my_club_role(),''none'')'), 'none');

  -- isolation
  perform t_check('Test FC starts empty', t_run('anon',null,tfc,'select count(*) from players'), '0');
  perform t_check('B adds player to Test FC', t_run('authenticated',B,tfc,'insert into players(name) values (''B1'') returning club_id::text'), tfc::text);
  perform t_check('anon on Test FC sees 1', t_run('anon',null,tfc,'select count(*) from players'), '1');
  perform t_check('anon on Nepcali still 42', t_run('anon',null,nep,'select count(*) from players'), '42');
  perform t_check('B cannot add to Nepcali (header)', t_run('authenticated',B,nep,'insert into players(name) values (''hack'')'), 'ERR%');
  perform t_check('B cannot add to Nepcali (explicit club_id)', t_run('authenticated',B,tfc,format('insert into players(name,club_id) values (''hack'',%L)',nep)), 'ERR%');
  perform t_check('B cannot update Nepcali players', t_run('authenticated',B,nep,'update players set name=''hack'''), 'rows=0');
  perform t_check('B cannot delete Nepcali players', t_run('authenticated',B,nep,'delete from players'), 'rows=0');
  perform t_check('B cannot move own row to Nepcali', t_run('authenticated',B,tfc,format('update players set club_id=%L',nep)), 'ERR%');
  perform t_check('B cannot read Nepcali payments', t_run('authenticated',B,nep,'select count(*) from payments'), '0');
  perform t_check('B adds own payment', t_run('authenticated',B,tfc,'insert into payments(amount,paid) values (10,true)'), 'rows=1');
  perform t_check('Nepcali totals unchanged', t_run('anon',null,nep,'select collected::text from money_summary()'), '1300%');
  perform t_check('Test FC totals', t_run('anon',null,tfc,'select collected::text from money_summary()'), '10%');
  perform t_check('B cannot see Nepcali team', t_run('authenticated',B,nep,'select count(*) from club_team()'), 'ERR%');
  perform t_check('B cannot edit Nepcali profile', t_run('authenticated',B,nep,'select update_club_profile(''{"name":"Hacked"}'')::text'), 'ERR%');
  perform t_check('B cannot write Nepcali settings', t_run('authenticated',B,nep,'update club_settings set data=''{}'''), 'rows=0');
  perform t_check('Test FC has its own settings', t_run('anon',null,tfc,'select count(*) from club_settings'), '1');

  -- RSVP
  perform t_check('anon RSVP on Nepcali poll', t_run('anon',null,nep,'insert into poll_responses(poll_id,name) values (''22222222-0000-0000-0000-000000000001'',''Fan'')'), 'rows=1');
  perform t_check('anon RSVP cross-club rejected', t_run('anon',null,tfc,'insert into poll_responses(poll_id,name) values (''22222222-0000-0000-0000-000000000001'',''Fan'')'), 'ERR%');

  -- super admin
  perform t_check('S is owner of Nepcali', t_run('authenticated',S,nep,'select my_club_role()'), 'owner');
  perform t_check('S is superadmin on Test FC', t_run('authenticated',S,tfc,'select my_club_role()'), 'superadmin');
  perform t_check('S sees Test FC payments', t_run('authenticated',S,tfc,'select count(*) from payments'), '1');
  perform t_check('S lists clubs', t_run('authenticated',S,null,'select count(*) from platform_clubs()'), '2');
  perform t_check('B cannot list clubs', t_run('authenticated',B,null,'select count(*) from platform_clubs()'), 'ERR%');

  -- team: invites + roles in Nepcali
  perform t_check('S invites C as coach', t_run('authenticated',S,nep,'select invite_member(''C@X.com'',''coach'')'), repeat('_',32));
  perform t_check('S invites D as admin', t_run('authenticated',S,nep,'select invite_member(''d@x.com'',''admin'')'), repeat('_',32));
  perform t_check('cannot invite as owner', t_run('authenticated',S,nep,'select invite_member(''z@x.com'',''owner'')'), 'ERR%');
  perform t_check('C before accepting: no role', t_run('authenticated',C,nep,'select coalesce(my_club_role(),''none'')'), 'none');
  perform t_check('C without the link gets nothing', t_run('authenticated',C,nep,'select accept_invite(''guess'')'), 'ERR%');
  perform t_check('null code gets nothing', t_run('authenticated',C,nep,'select accept_invite(null)'), 'ERR%');
  perform t_check('B cannot use C''s link', t_run('authenticated',B,nep,format('select accept_invite(%L)',(select code from club_invites where email='c@x.com'))), 'ERR%');
  perform t_check('C cannot read invite codes', t_run('authenticated',C,nep,'select count(*) from club_invites'), '0');
  perform t_check('C accepts', t_run('authenticated',C,nep,format('select accept_invite(%L)',(select code from club_invites where email='c@x.com'))), '%');
  perform t_check('D accepts', t_run('authenticated',D,nep,format('select accept_invite(%L)',(select code from club_invites where email='d@x.com'))), '%');
  perform t_check('C is coach', t_run('authenticated',C,nep,'select my_club_role()'), 'coach');
  perform t_check('coach adds player', t_run('authenticated',C,nep,'insert into players(name) values (''C1'')'), 'rows=1');
  perform t_check('coach cannot read payments', t_run('authenticated',C,nep,'select count(*) from payments'), '0');
  perform t_check('coach cannot add payment', t_run('authenticated',C,nep,'insert into payments(amount) values (1)'), 'ERR%');
  perform t_check('coach cannot see team', t_run('authenticated',C,nep,'select count(*) from club_team()'), 'ERR%');
  perform t_check('coach cannot invite', t_run('authenticated',C,nep,'select invite_member(''q@x.com'',''coach'')'), 'ERR%');
  perform t_check('admin D reads payments', t_run('authenticated',D,nep,'select count(*) from payments'), '32');
  perform t_check('admin D invites admin E', t_run('authenticated',D,nep,'select invite_member(''e@x.com'',''admin'')'), repeat('_',32));
  perform t_check('E accepts', t_run('authenticated',E,nep,format('select accept_invite(%L)',(select code from club_invites where email='e@x.com'))), '%');
  perform t_check('team list has 4 members', t_run('authenticated',D,nep,'select count(*) from club_team() where kind=''member'''), '4');
  perform t_check('admin D cannot remove admin E', t_run('authenticated',D,nep,format('select remove_member(%L)::text',E)), 'ERR%owner%');
  perform t_check('admin D cannot demote admin E', t_run('authenticated',D,nep,format('select set_member_role(%L,''coach'')::text',E)), 'ERR%');
  perform t_check('admin D cannot remove owner', t_run('authenticated',D,nep,format('select remove_member(%L)::text',S)), 'ERR%');
  perform t_check('admin D promotes coach C to player', t_run('authenticated',D,nep,format('select set_member_role(%L,''player'')::text',C)), '');
  perform t_check('C now player, cannot edit', t_run('authenticated',C,nep,'insert into players(name) values (''C2'')'), 'ERR%');
  perform t_check('admin D removes player C', t_run('authenticated',D,nep,format('select remove_member(%L)::text',C)), '');
  perform t_check('owner removes admin E', t_run('authenticated',S,nep,format('select remove_member(%L)::text',E)), '');
  perform t_check('E no longer edits', t_run('authenticated',E,nep,'insert into players(name) values (''E1'')'), 'ERR%');
  perform t_check('owner cannot be removed even by self', t_run('authenticated',S,nep,format('select remove_member(%L)::text',S)), 'ERR%');
  perform t_check('someone not on the team cannot hand over the club', t_run('authenticated',B,nep,format('select transfer_ownership(%L)::text',D)), 'ERR%Only the owner%');
  perform t_check('Nepcali still belongs to S', (select user_id::text from club_members where club_id=nep and role='owner'), S);
  perform t_check('admin D cannot transfer ownership', t_run('authenticated',D,nep,format('select transfer_ownership(%L)::text',D)), 'ERR%');
  perform t_check('owner hands over to D', t_run('authenticated',S,nep,format('select transfer_ownership(%L)::text',D)), '');
  perform t_check('D is owner', t_run('authenticated',D,nep,'select my_club_role()'), 'owner');
  perform t_check('D hands it back', t_run('authenticated',D,nep,format('select transfer_ownership(%L)::text',S)), '');
  perform t_check('D admin of Nepcali cannot touch Test FC', t_run('authenticated',D,tfc,'insert into players(name) values (''x'')'), 'ERR%');
  perform t_check('invite then cancel', t_run('authenticated',S,nep,'select invite_member(''z@x.com'',''player'')'), repeat('_',32));
  perform t_check('cancel invite', t_run('authenticated',S,nep,'select cancel_invite(''z@x.com'')::text'), '');

  -- profile
  perform t_check('owner edits profile', t_run('authenticated',B,tfc,'select update_club_profile(''{"motto":"Go","theme":{"primary":"#112233","accent":"#445566"},"sponsors":[{"name":"S","url":"https://s.com"}]}'')::text'), '');
  perform t_check('js: sponsor link rejected', t_run('authenticated',B,tfc,'select update_club_profile(''{"sponsors":[{"name":"S","url":"javascript:alert(1)"}]}'')::text'), 'ERR%');
  perform t_check('bad colour rejected', t_run('authenticated',B,tfc,'select update_club_profile(''{"theme":{"primary":"red"}}'')::text'), 'ERR%');
  perform t_check('cannot change plan via profile', t_run('authenticated',B,tfc,'select update_club_profile(''{"plan":"pro","status":"active"}'')::text'), '');
  perform t_check('plan unchanged', t_run('anon',null,tfc,'select plan from clubs where slug=''testfc'''), 'free');
  perform t_check('cannot update clubs table directly', t_run('authenticated',B,tfc,'update clubs set plan=''pro'''), 'rows=0');

  -- storage
  perform t_check('B uploads to own folder', t_run('authenticated',B,tfc,format('insert into storage.objects(bucket_id,name) values (''snaps'',''clubs/%s/a.jpg'')',tfc)), 'rows=1');
  perform t_check('B cannot upload to Nepcali folder', t_run('authenticated',B,tfc,format('insert into storage.objects(bucket_id,name) values (''snaps'',''clubs/%s/a.jpg'')',nep)), 'ERR%');
  perform t_check('B cannot upload to root', t_run('authenticated',B,tfc,'insert into storage.objects(bucket_id,name) values (''snaps'',''x.jpg'')'), 'ERR%');
  perform t_check('B cannot delete Nepcali old photo', t_run('authenticated',B,tfc,'delete from storage.objects where name=''1.jpg'''), 'rows=0');
  perform t_check('Nepcali admin D can delete old photo', t_run('authenticated',D,nep,'delete from storage.objects where name=''2.jpg'''), 'rows=1');
  perform t_check('Nepcali admin D uploads to Nepcali folder', t_run('authenticated',D,nep,format('insert into storage.objects(bucket_id,name) values (''snaps'',''clubs/%s/b.jpg'')',nep)), 'rows=1');

  -- read-only club
  perform t_check('platform sets Test FC read-only', t_run('authenticated',S,null,format('select platform_set_club_status(%L,''read_only'')::text',tfc)), '');
  perform t_check('read-only: owner cannot add', t_run('authenticated',B,tfc,'insert into players(name) values (''B2'')'), 'ERR%');
  perform t_check('read-only: public still reads', t_run('anon',null,tfc,'select count(*) from players'), '1');

  -- visits are per club
  perform t_check('log visit Test FC', t_run('anon',null,tfc,'select log_visit(''abc'')::text'), '1');
  perform t_check('Test FC visitors', t_run('anon',null,tfc,'select unique_visitors::text from visit_stats()'), '1');
  perform t_check('Nepcali visitors', t_run('anon',null,nep,'select unique_visitors::text from visit_stats()'), '249');
  perform t_check('anon cannot read visitors', t_run('anon',null,nep,'select count(*) from visitors'), '0');

  -- garbage header falls back safely
  perform set_config('request.headers','{"x-club-id":"not-a-uuid"}',true);
  perform t_check('bad header -> original club', (select request_club_id()::text), nep::text);
end $$;
