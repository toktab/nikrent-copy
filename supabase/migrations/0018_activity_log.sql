-- ═══════════════════════════════════════════════════════════════════════════
-- Activity log: who did what to which drawing, when, and from which machine.
--
-- The ⋯ menu's ლოგები page reads this. The app writes one row per action
-- (src/lib/activityLog.ts) - pieces added and deleted, moves, side changes,
-- ყველას შევსება, ავტომატურად თავიდან დასმა, exports with their settings.
--
-- The row's author, their name and the IP address are filled in HERE, by a
-- trigger, never taken from the browser: a browser cannot know its own public
-- address, and a log whose "who" the client could write would prove nothing.
--
-- The IP is read from the request headers PostgREST passes through. Behind
-- Supabase's proxy that is the visitor's address; it is good for telling the
-- office PC from someone's phone, not tamper-proof evidence.
--
-- `ip_names` lets an admin call an address "Badri's PC" once, and every log
-- line from it shows that name.
--
-- Append-only: nobody can edit a log line, only admins can read or delete them.
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.activity_log (
  id           bigint generated always as identity primary key,
  -- when it happened in the browser (entries are sent in small batches)
  occurred_at  timestamptz not null default now(),
  -- when it reached the server
  created_at   timestamptz not null default now(),
  user_id      uuid default auth.uid() references auth.users (id) on delete set null,
  user_email   text not null default '',
  user_name    text not null default '',
  ip           text not null default '',
  -- machine-readable action name, e.g. 'deleteSelected', 'export_pdf'
  action       text not null,
  -- the Georgian words shown on the page, e.g. 'წაშლა'
  label        text not null default '',
  summary      text not null default '',
  -- { lines: string[], count?: number, settings?: object }
  details      jsonb not null default '{}'::jsonb,
  doc_id       text,
  doc_name     text
);

create index if not exists activity_log_occurred_idx on public.activity_log (occurred_at desc);
create index if not exists activity_log_user_idx on public.activity_log (user_id, occurred_at desc);

-- The requesting address, as PostgREST hands the headers over. Cloudflare's
-- header first (set by the proxy itself), then the usual forwarding headers.
create or replace function public.request_ip()
returns text
language plpgsql
stable
as $$
declare
  h json;
  v text;
begin
  begin
    h := current_setting('request.headers', true)::json;
  exception when others then
    return '';
  end;
  if h is null then
    return '';
  end if;
  v := coalesce(
    nullif(h ->> 'cf-connecting-ip', ''),
    nullif(h ->> 'x-real-ip', ''),
    nullif(trim(split_part(h ->> 'x-forwarded-for', ',', 1)), '')
  );
  return coalesce(v, '');
end;
$$;

-- Stamps author, name and IP on every new row, overriding whatever was sent.
create or replace function public.activity_log_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p record;
begin
  new.user_id := auth.uid();
  new.created_at := now();
  new.ip := public.request_ip();
  -- A clock that is far off would sort the line among the wrong ones.
  if new.occurred_at is null or abs(extract(epoch from (new.occurred_at - now()))) > 86400 then
    new.occurred_at := now();
  end if;
  select email, full_name into p from public.profiles where id = auth.uid();
  new.user_email := coalesce(p.email, '');
  new.user_name := coalesce(p.full_name, '');
  return new;
end;
$$;

drop trigger if exists activity_log_stamp on public.activity_log;
create trigger activity_log_stamp
  before insert on public.activity_log
  for each row execute function public.activity_log_stamp();

alter table public.activity_log enable row level security;

-- Anyone signed in writes their own lines (the trigger makes them their own).
drop policy if exists activity_log_insert on public.activity_log;
create policy activity_log_insert on public.activity_log
  for insert to authenticated with check (user_id = auth.uid());

-- Only admins read: the log holds every person's addresses and movements.
drop policy if exists activity_log_admin_read on public.activity_log;
create policy activity_log_admin_read on public.activity_log
  for select to authenticated using (public.is_admin());

drop policy if exists activity_log_admin_delete on public.activity_log;
create policy activity_log_admin_delete on public.activity_log
  for delete to authenticated using (public.is_admin());

-- No update policy at all: a log line cannot be rewritten.
grant select, insert, delete on public.activity_log to authenticated;
grant select, insert, update, delete on public.activity_log to service_role;

-- ── names for addresses ──────────────────────────────────────────────────
create table if not exists public.ip_names (
  ip          text primary key,
  name        text not null,
  updated_by  uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.ip_names enable row level security;

drop policy if exists ip_names_admin_all on public.ip_names;
create policy ip_names_admin_all on public.ip_names
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.ip_names to authenticated;
grant select, insert, update, delete on public.ip_names to service_role;

-- So the page can say "this is you" next to the reader's own address.
create or replace function public.my_ip()
returns text
language sql
stable
as $$ select public.request_ip(); $$;

grant execute on function public.my_ip() to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- PostgREST caches the schema; tell it about the new tables now.
notify pgrst, 'reload schema';
