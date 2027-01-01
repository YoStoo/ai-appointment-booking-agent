create table if not exists demo_chat_usage (
  scope text not null,
  scope_key text not null,
  day date not null,
  message_count integer not null default 0,
  primary key (scope, scope_key, day)
);
