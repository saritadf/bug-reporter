-- Shared bug reporter service.
-- Private schema (never exposed through the Data API). The service reaches it only through the
-- SECURITY DEFINER functions below, executable by service_role alone.

create schema if not exists bug_reporter;
revoke all on schema bug_reporter from public, anon, authenticated;

-- One row per app that embeds the widget.
create table if not exists bug_reporter.projects (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  name text not null,
  -- "owner/repo" the fixer bot clones and opens pull requests against.
  github_repo text not null check (github_repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  base_branch text not null default 'main',
  -- Browser origins allowed to send reports (exact match), e.g. 'https://gramo.app'.
  allowed_origins text[] not null default '{}',
  -- Channel aliases a button may name: {"bugs": "C0123456789"}.
  channels jsonb not null default '{}'::jsonb check (jsonb_typeof(channels) = 'object'),
  -- Alias used when a report names no channel and its issue type has no mapping.
  default_channel text not null,
  -- Optional issue type -> alias: {"Functionality": "bugs", "Design / UX": "design"}.
  issue_type_channels jsonb not null default '{}'::jsonb check (jsonb_typeof(issue_type_channels) = 'object'),
  -- Paths the fixer bot may edit ('' = whole repo except .git and node_modules).
  writable_paths text[] not null default '{src/,data/}',
  -- Commands the fixer bot runs in the repo; null skips the step.
  install_command text,
  verify_command text,
  created_at timestamptz not null default now(),
  check (channels ? default_channel)
);

-- People who may request AI fixes. Only a SHA-256 hash of their personal token is stored.
create table if not exists bug_reporter.developers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- Each developer's own OpenAI key: AES-256-GCM ciphertext (AAD = developer id), never plaintext.
create table if not exists bug_reporter.ai_keys (
  developer_id uuid primary key references bug_reporter.developers (id) on delete cascade,
  provider text not null default 'openai' check (provider in ('openai')),
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  key_last4 text not null check (char_length(key_last4) = 4),
  updated_at timestamptz not null default now()
);

-- Fixed-window counters for abuse protection of the public report endpoint.
create table if not exists bug_reporter.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);

revoke all on all tables in schema bug_reporter from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Service API (service_role only)
-- ---------------------------------------------------------------------------------------------

create or replace function public.bug_reporter_get_project(p_project_id text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.name, 'githubRepo', p.github_repo, 'baseBranch', p.base_branch,
    'allowedOrigins', to_jsonb(p.allowed_origins), 'channels', p.channels,
    'defaultChannel', p.default_channel, 'issueTypeChannels', p.issue_type_channels,
    'writablePaths', to_jsonb(p.writable_paths),
    'installCommand', p.install_command, 'verifyCommand', p.verify_command
  )
  from bug_reporter.projects p
  where p.id = p_project_id
$$;

create or replace function public.bug_reporter_authenticate_developer(p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_developer bug_reporter.developers;
begin
  update bug_reporter.developers
     set last_used_at = now()
   where token_hash = p_token_hash and revoked_at is null
  returning * into v_developer;
  if v_developer.id is null then
    return null;
  end if;
  return jsonb_build_object('id', v_developer.id, 'name', v_developer.name);
end
$$;

create or replace function public.bug_reporter_get_ai_key(p_developer_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'provider', k.provider, 'ciphertext', k.ciphertext, 'iv', k.iv, 'authTag', k.auth_tag,
    'last4', k.key_last4, 'updatedAt', k.updated_at
  )
  from bug_reporter.ai_keys k
  join bug_reporter.developers d on d.id = k.developer_id and d.revoked_at is null
  where k.developer_id = p_developer_id
$$;

create or replace function public.bug_reporter_upsert_ai_key(
  p_developer_id uuid, p_ciphertext text, p_iv text, p_auth_tag text, p_key_last4 text
)
returns jsonb
language sql security definer set search_path = ''
as $$
  insert into bug_reporter.ai_keys (developer_id, ciphertext, iv, auth_tag, key_last4, updated_at)
  values (p_developer_id, p_ciphertext, p_iv, p_auth_tag, p_key_last4, now())
  on conflict (developer_id) do update
    set ciphertext = excluded.ciphertext, iv = excluded.iv, auth_tag = excluded.auth_tag,
        key_last4 = excluded.key_last4, updated_at = now()
  returning jsonb_build_object('last4', key_last4, 'updatedAt', updated_at)
$$;

create or replace function public.bug_reporter_delete_ai_key(p_developer_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  delete from bug_reporter.ai_keys where developer_id = p_developer_id
$$;

-- Returns true while the caller is within p_limit hits for the current window.
create or replace function public.bug_reporter_consume_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_hits integer;
begin
  insert into bug_reporter.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  delete from bug_reporter.rate_limits where window_start < now() - interval '1 day';
  return v_hits <= p_limit;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Admin (run from the SQL editor). Returns the plaintext token once; only its hash is stored.
-- ---------------------------------------------------------------------------------------------

create or replace function public.bug_reporter_create_developer(p_name text, p_email text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_token text := 'brdev_' || rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
begin
  insert into bug_reporter.developers (name, email, token_hash)
  values (p_name, p_email, encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return v_token;
end
$$;

do $$
declare
  v_function text;
begin
  foreach v_function in array array[
    'bug_reporter_get_project(text)',
    'bug_reporter_authenticate_developer(text)',
    'bug_reporter_get_ai_key(uuid)',
    'bug_reporter_upsert_ai_key(uuid, text, text, text, text)',
    'bug_reporter_delete_ai_key(uuid)',
    'bug_reporter_consume_rate_limit(text, integer, integer)',
    'bug_reporter_create_developer(text, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', v_function);
    execute format('grant execute on function public.%s to service_role', v_function);
  end loop;
end
$$;
