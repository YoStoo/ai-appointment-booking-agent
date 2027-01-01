create table if not exists processed_messages (
  message_sid text primary key,
  created_at timestamptz not null default now()
);

create table if not exists phone_daily_usage (
  phone text not null,
  day date not null,
  inbound_count integer not null default 0,
  outbound_count integer not null default 0,
  primary key (phone, day)
);
