create table if not exists public.kb_app_state (
  id text primary key check (id = 'main'),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.kb_app_state enable row level security;
revoke all on public.kb_app_state from anon, authenticated;
grant all on public.kb_app_state to service_role;
