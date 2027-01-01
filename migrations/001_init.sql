create table if not exists conversations (
  id text primary key,
  phone text not null,
  business_phone text,
  status text not null default 'open',
  lead jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists conversations_phone_idx on conversations (phone);
create index if not exists conversations_updated_idx on conversations (updated_at desc);

create table if not exists messages (
  id bigserial primary key,
  conversation_id text not null references conversations (id),
  direction text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_idx on messages (conversation_id, created_at);

create table if not exists bookings (
  id text primary key,
  conversation_id text not null,
  customer_name text,
  customer_phone text not null,
  issue text,
  location text,
  urgency text,
  slot_start timestamptz not null,
  slot_label text not null,
  summary text,
  created_at timestamptz not null default now()
);

create index if not exists bookings_created_idx on bookings (created_at desc);

create table if not exists processed_calls (
  call_sid text primary key,
  created_at timestamptz not null default now()
);

create table if not exists app_settings (
  key text primary key,
  value text not null
);
