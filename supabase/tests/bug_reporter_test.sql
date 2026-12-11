-- Run against a database with the migration applied:  psql -v ON_ERROR_STOP=1 -f bug_reporter_test.sql
-- Everything happens in a transaction that is rolled back.
begin;

-- Developers: token format, hash-only storage, authentication, revocation.
do $$
declare
  v_token text := public.bug_reporter_create_developer('Test Dev', 'dev@example.com');
  v_hash text := encode(extensions.digest(v_token, 'sha256'), 'hex');
  v_dev jsonb;
begin
  assert v_token ~ '^brdev_[A-Za-z0-9_-]{43}$', 'token format: ' || v_token;
  assert not exists (select 1 from bug_reporter.developers where token_hash = v_token), 'plaintext token stored';
  v_dev := public.bug_reporter_authenticate_developer(v_hash);
  assert v_dev->>'name' = 'Test Dev', 'authenticate by hash';
  assert public.bug_reporter_authenticate_developer(repeat('0', 64)) is null, 'unknown hash must fail';

  perform public.bug_reporter_upsert_ai_key((v_dev->>'id')::uuid, 'c', 'i', 't', 'abcd');
  perform public.bug_reporter_upsert_ai_key((v_dev->>'id')::uuid, 'c2', 'i2', 't2', 'wxyz');
  assert public.bug_reporter_get_ai_key((v_dev->>'id')::uuid)->>'last4' = 'wxyz', 'upsert replaces the key';

  update bug_reporter.developers set revoked_at = now() where id = (v_dev->>'id')::uuid;
  assert public.bug_reporter_authenticate_developer(v_hash) is null, 'revoked developer must fail';
  assert public.bug_reporter_get_ai_key((v_dev->>'id')::uuid) is null, 'revoked developer key must be hidden';

  update bug_reporter.developers set revoked_at = null where id = (v_dev->>'id')::uuid;
  perform public.bug_reporter_delete_ai_key((v_dev->>'id')::uuid);
  assert public.bug_reporter_get_ai_key((v_dev->>'id')::uuid) is null, 'delete removes the key';
end
$$;

-- Projects: shape returned to the service, channel constraint.
insert into bug_reporter.projects (id, name, github_repo, allowed_origins, channels, default_channel, issue_type_channels, verify_command)
values ('test-app', 'Test App', 'saritadf/test-app', '{https://test.app}', '{"bugs": "C0AAAAAAAAA"}', 'bugs', '{"Functionality": "bugs"}', 'npm run build');

do $$
declare
  v_project jsonb := public.bug_reporter_get_project('test-app');
begin
  assert v_project->>'githubRepo' = 'saritadf/test-app', 'project repo';
  assert v_project->'allowedOrigins' = '["https://test.app"]'::jsonb, 'allowed origins';
  assert v_project->'channels'->>'bugs' = 'C0AAAAAAAAA', 'channels';
  assert v_project->'writablePaths' = '["src/", "data/"]'::jsonb, 'default writable paths';
  assert public.bug_reporter_get_project('missing') is null, 'unknown project is null';
  begin
    insert into bug_reporter.projects (id, name, github_repo, channels, default_channel)
    values ('bad-app', 'Bad', 'a/b', '{"bugs": "C0AAAAAAAAA"}', 'design');
    raise exception 'default_channel outside channels must be rejected';
  exception when check_violation then null;
  end;
end
$$;

-- Rate limit: fixed window.
do $$
begin
  assert public.bug_reporter_consume_rate_limit('k', 2, 600), 'hit 1';
  assert public.bug_reporter_consume_rate_limit('k', 2, 600), 'hit 2';
  assert not public.bug_reporter_consume_rate_limit('k', 2, 600), 'hit 3 over limit';
  update bug_reporter.rate_limits set window_start = now() - interval '11 minutes' where key = 'k';
  assert public.bug_reporter_consume_rate_limit('k', 2, 600), 'new window resets';
end
$$;

-- Privileges: anon/authenticated cannot touch the schema or call the functions.
set local role anon;
do $$
begin
  begin
    perform public.bug_reporter_get_project('test-app');
    raise exception 'anon must not execute service functions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from bug_reporter.projects;
    raise exception 'anon must not read the private schema';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;

set local role service_role;
select public.bug_reporter_get_project('test-app') is not null as service_role_can_call;
reset role;

rollback;
\echo 'bug_reporter SQL tests passed'
