create table if not exists voice_calls (
  id text primary key,
  call_sid text not null unique,
  xai_call_id text,
  phone text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer,
  outcome text not null default 'dialing',
  booked boolean not null default false,
  language text,
  detail text
);

create index if not exists voice_calls_phone_idx on voice_calls (phone, started_at desc);
create index if not exists voice_calls_started_idx on voice_calls (started_at desc);
create index if not exists voice_calls_xai_idx on voice_calls (xai_call_id);

create table if not exists voice_daily_usage (
  phone text not null,
  day date not null,
  call_count integer not null default 0,
  primary key (phone, day)
);
