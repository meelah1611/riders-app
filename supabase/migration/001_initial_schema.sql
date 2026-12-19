-- RIDERS initial schema. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  phone text,
  active_mode text not null default 'renter' check (active_mode in ('renter','owner')),
  created_at timestamptz not null default now()
);

create table if not exists public.motorcycles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  make text,
  model text,
  year int,
  island text not null,
  atoll text,
  description text,
  hourly_price numeric(10,2),
  half_day_price numeric(10,2),
  daily_price numeric(10,2),
  status text not null default 'pending' check (status in ('pending','approved','rejected','suspended')),
  created_at timestamptz not null default now(),
  constraint motorcycle_has_price check (
    coalesce(hourly_price,0) > 0 or coalesce(half_day_price,0) > 0 or coalesce(daily_price,0) > 0
  )
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  motorcycle_id uuid not null references public.motorcycles(id),
  renter_id uuid not null references public.profiles(id),
  owner_id uuid not null references public.profiles(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  duration_type text not null check (duration_type in ('hourly','half_day','daily')),
  rental_amount numeric(10,2) not null check (rental_amount >= 0),
  commission_amount numeric(10,2) not null default 0 check (commission_amount >= 0),
  status text not null default 'pending' check (status in ('pending','accepted','awaiting_payment','confirmed','active','completed','rejected','cancelled','expired')),
  payment_method text check (payment_method in ('cash','online')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','pending','paid','failed','refunded')),
  created_at timestamptz not null default now(),
  constraint booking_valid_dates check (ends_at > starts_at),
  constraint renter_not_owner check (renter_id <> owner_id)
);

alter table public.profiles enable row level security;
alter table public.motorcycles enable row level security;
alter table public.bookings enable row level security;

create policy "profiles read own" on public.profiles
for select to authenticated using (id = auth.uid());
create policy "profiles insert own" on public.profiles
for insert to authenticated with check (id = auth.uid());
create policy "profiles update own" on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "approved motorcycles visible" on public.motorcycles
for select to anon, authenticated using (status = 'approved' or owner_id = auth.uid());
create policy "owners create own motorcycles" on public.motorcycles
for insert to authenticated with check (owner_id = auth.uid() and status = 'pending');
create policy "owners update own pending motorcycles" on public.motorcycles
for update to authenticated using (owner_id = auth.uid() and status in ('pending','rejected'))
with check (owner_id = auth.uid() and status in ('pending','rejected'));

create policy "booking participants read" on public.bookings
for select to authenticated using (renter_id = auth.uid() or owner_id = auth.uid());
create policy "renter creates booking request" on public.bookings
for insert to authenticated with check (
  renter_id = auth.uid()
  and exists (
    select 1 from public.motorcycles m
    where m.id = motorcycle_id and m.status = 'approved'
      and m.owner_id = owner_id and m.owner_id <> auth.uid()
  )
);
-- Booking approval/status changes should be moved to a validated server function
-- before production. Do not grant clients unrestricted booking updates.

-- Create profile rows automatically for new authenticated users.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name',''));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();
