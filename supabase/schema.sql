-- ================================================================
-- BREATH. — Supabase schema, security policies, and helper functions
-- Run this once in your Supabase project's SQL Editor
-- (Dashboard → SQL Editor → New query → paste all of this → Run)
-- ================================================================

-- ============ TABLES ============

create table services (
  id text primary key,
  name text not null,
  description text,
  price numeric not null,
  duration int not null,
  active boolean not null default true
);

create table blocked_hours (
  id text primary key,
  date date,                  -- null = recurring daily block (e.g. lunch)
  all_day boolean not null default false,
  hour int,                   -- specific hour blocked (e.g. 12 = 12:00), null if all_day
  recurring_hour int,         -- for recurring daily blocks with no fixed date
  reason text
);

create table bookings (
  id text primary key,
  code text unique not null,
  name text not null,
  phone text not null,
  services jsonb not null,       -- array of service names, e.g. ["Haircut","Beard"]
  total_price numeric not null,
  total_duration int not null,
  date date not null,
  time text not null,
  notes text,
  status text not null default 'confirmed', -- confirmed | pending | completed | cancelled
  created_at timestamptz not null default now()
);

-- ============ ROW LEVEL SECURITY ============
-- Core rule: the public (anonymous website visitors) can only ever
-- CREATE a booking — never read the full list. Only an authenticated
-- admin (logged in via Supabase Auth) can read, edit, or delete bookings.

alter table services enable row level security;
alter table blocked_hours enable row level security;
alter table bookings enable row level security;

-- Services: anyone can see ACTIVE services (needed for the public site).
-- A logged-in admin can see and manage everything, including disabled ones.
create policy "public read active services" on services
  for select using (active = true or auth.role() = 'authenticated');
create policy "admin manage services" on services
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

-- Blocked hours: public needs to read these to know which slots are closed.
-- Only admin can create/edit/delete blocks.
create policy "public read blocked hours" on blocked_hours
  for select using (true);
create policy "admin manage blocked hours" on blocked_hours
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

-- Bookings: public can INSERT (create a booking) only — no read access at all.
-- Admin (authenticated) has full read/write/delete access.
create policy "public can create bookings" on bookings
  for insert with check (true);
create policy "admin manage bookings" on bookings
  for all using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

-- ============ CUSTOMER LOOKUP / CANCEL (safe, narrow functions) ============
-- Since customers have no SELECT access to `bookings`, cancelling or looking
-- up a booking goes through these functions instead. Each one only ever
-- returns/touches rows that match the phone number or code the customer
-- typed in — never the full table.

create or replace function get_taken_times(p_date date)
returns setof text
language sql
security definer
set search_path = public
as $$
  select time from bookings where date = p_date and status <> 'cancelled';
$$;

grant execute on function get_taken_times(date) to anon, authenticated;

create or replace function lookup_bookings_by_phone(p_phone text)
returns setof bookings
language sql
security definer
set search_path = public
as $$
  select * from bookings where phone = p_phone and status <> 'cancelled';
$$;

create or replace function lookup_bookings_by_code(p_code text)
returns setof bookings
language sql
security definer
set search_path = public
as $$
  select * from bookings where code = p_code and status <> 'cancelled';
$$;

create or replace function cancel_booking_public(p_id text, p_phone text, p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update bookings
  set status = 'cancelled'
  where id = p_id and (phone = p_phone or code = p_code);
end;
$$;

grant execute on function lookup_bookings_by_phone(text) to anon, authenticated;
grant execute on function lookup_bookings_by_code(text) to anon, authenticated;
grant execute on function cancel_booking_public(text, text, text) to anon, authenticated;

-- ============ SEED DATA ============

insert into services (id, name, description, price, duration, active) values
('svc1','Haircut','Precision cut, tailored to your face shape and style.',20,30,true),
('svc2','Hair + Beard','Full grooming — cut and beard sculpt in one session.',30,45,true),
('svc3','Beard','Shape, line-up and hot towel beard finish.',10,20,true),
('svc4','Nails','Groomed, trimmed and buffed — quiet finishing detail.',15,20,true),
('svc5','Spa','Facial treatment and scalp massage for total reset.',40,45,true);

insert into blocked_hours (id, date, all_day, hour, recurring_hour, reason) values
('blk_lunch', null, false, null, 12, 'Lunch Break');

-- ================================================================
-- Done. Next step: create your admin login —
-- Dashboard → Authentication → Users → Add user → enter an email
-- and password. Use that email/password to log into /admin on the site.
-- ================================================================
