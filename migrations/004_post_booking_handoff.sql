alter table bookings add column if not exists progress_at timestamptz not null default now();

create table if not exists phone_handoffs (
  phone text not null,
  day date not null,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (phone, day)
);
