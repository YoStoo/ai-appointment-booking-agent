create table if not exists demo_chat_daily (
  client_key text primary key,
  window_started_at timestamptz not null default now(),
  message_count integer not null default 0
);
