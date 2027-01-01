do $$
begin
  if not exists (
    select 1
    from bookings
    group by conversation_id
    having count(*) > 1
  ) then
    create unique index if not exists bookings_conversation_uidx on bookings (conversation_id);
  end if;
end $$;
