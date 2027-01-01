insert into conversations (id, phone, business_phone, status, lead)
values
  ('cv-sample-1', '+15555550101', '+15555550100', 'booked', '{"name":"Jordan Hale","issue":"Roof leak","location":"412 Oak Street"}'::jsonb),
  ('cv-sample-2', '+15555550102', '+15555550100', 'open', '{"name":"Sam Rivera","issue":"Gutter estimate","location":"88 Pine Avenue"}'::jsonb)
on conflict (id) do nothing;

insert into messages (conversation_id, direction, body)
select 'cv-sample-1', 'inbound', 'The roof is leaking at 412 Oak Street'
where not exists (select 1 from messages where conversation_id = 'cv-sample-1');

insert into bookings (
  id, conversation_id, customer_name, customer_phone, issue, location, urgency, slot_start, slot_label, summary, is_test
)
values (
  'bk-sample-1',
  'cv-sample-1',
  'Jordan Hale',
  '+15555550101',
  'Roof leak',
  '412 Oak Street',
  'Soon',
  '2027-01-06T15:00:00.000Z',
  'Wed, Jan 6, 10:00 AM',
  'Jordan Hale booked Roof leak at 412 Oak Street.',
  true
)
on conflict (id) do nothing;
