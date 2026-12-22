-- Run after multiclub-access-test.sql (uses its t_run / t_check helpers) and ../schema-open-scores.sql.
\set ON_ERROR_STOP 1
do $$
declare nep uuid := (select id from clubs where is_original); oth uuid; cup uuid; old uuid; m uuid; mo uuid; mx uuid; c uuid;
 S text := (select owner_id::text from clubs where is_original); q text;
begin
  insert into clubs(slug,name) values ('open-scores-other','Other') returning id into oth;
  insert into tournaments(club_id,name,created_at) values (nep,'old cup','2098-01-01') returning id into old;
  insert into tournaments(club_id,name,created_at) values (nep,'new cup','2099-01-01') returning id into cup;
  insert into tournaments(club_id,name) values (oth,'other cup') returning id into c;
  insert into matches(club_id,tournament_id,home_team,away_team) values (nep,old,'A','B') returning id into mo;
  insert into matches(club_id,tournament_id,home_team,away_team) values (nep,cup,'A','B') returning id into m;
  insert into matches(club_id,tournament_id,home_team,away_team) values (oth,c,'A','B') returning id into mx;
  q := format('select enter_score(%L,''h'',3)', m);
  perform t_check('off by default', t_run('anon',null,nep,q), 'ERR: Sign in%');
  perform t_check('visitor cannot switch on', t_run('anon',null,nep,'select set_open_scores(true)'), 'ERR: permission denied%');
  perform t_check('stranger cannot switch on', t_run('authenticated','00000000-0000-0000-0000-0000000000f0',nep,'select set_open_scores(true)'), 'ERR: Only the club owner%');
  perform t_run('authenticated',S,nep,'select set_open_scores(true)');
  perform t_check('owner switched on', (select open_scores::text from clubs where id=nep), 'true');
  perform t_check('other club stays off', (select open_scores::text from clubs where id=oth), 'false');
  perform t_run('anon',null,nep,q);
  perform t_check('visitor score saved', (select home_goals||'-'||coalesce(away_goals::text,'x') from matches where id=m), '3-x');
  perform t_check('over 99 refused', t_run('anon',null,nep,format('select enter_score(%L,''a'',100)',m)), 'ERR: Scores go%');
  perform t_check('negative refused', t_run('anon',null,nep,format('select enter_score(%L,''a'',-1)',m)), 'ERR: Scores go%');
  perform t_check('bad side refused', t_run('anon',null,nep,format('select enter_score(%L,''z'',1)',m)), 'ERR: Scores go%');
  perform t_check('older cup refused', t_run('anon',null,nep,format('select enter_score(%L,''h'',1)',mo)), 'ERR: That match%');
  perform t_check('other club match refused', t_run('anon',null,nep,format('select enter_score(%L,''h'',1)',mx)), 'ERR: That match%');
  perform t_check('other club refused', t_run('anon',null,oth,format('select enter_score(%L,''h'',1)',mx)), 'ERR: Sign in%');
  perform t_run('anon',null,nep,format('update matches set home_goals=9 where id=%L',m));
  perform t_check('direct match edit still refused', (select home_goals::text from matches where id=m), '3');
  perform t_run('anon',null,nep,format('update tournaments set squads=''{"A":[]}'' where id=%L',cup));
  perform t_check('squads still refused', (select squads::text from tournaments where id=cup), '{}');
  perform t_check('goal scorers still refused', t_run('anon',null,nep,format('insert into goals(match_id,team,scorer) values (%L,''A'',''x'')',m)), 'ERR%');
  perform t_check('history still refused', t_run('anon',null,nep,'insert into tournament_history(name) values (''x'')'), 'ERR%');
  perform t_run('anon',null,nep,format('select enter_score(%L,''h'',null)',m));
  perform t_check('score can be cleared', (select coalesce(home_goals::text,'x') from matches where id=m), 'x');
end $$;
