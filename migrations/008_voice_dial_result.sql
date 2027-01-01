alter table voice_calls add column if not exists dial_status text;
alter table voice_calls add column if not exists sip_response_code text;
alter table voice_calls add column if not exists dial_bridged boolean;
alter table voice_calls add column if not exists sip_call_id text;
