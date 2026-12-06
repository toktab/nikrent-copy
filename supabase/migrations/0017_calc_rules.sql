-- ═══════════════════════════════════════════════════════════════════════════
-- The დათვლა window's general rules, for the whole company (the user,
-- 2026-12-06): the m² one piece of a part counts for, and how many parts one
-- place on the plan stands for, by kind and height. One row, id 1, holding
-- them as JSON: { "area": { "<material id>": m² }, "each": { "<kind>:<n>": n } }.
--
-- Everyone signed in reads them (every count uses them); admins and editors
-- change them, like the weights (0016).
--
-- Safe to re-run.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.calc_rules (
  id          int primary key check (id = 1),
  rules       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

alter table public.calc_rules enable row level security;

drop policy if exists calc_rules_select on public.calc_rules;
create policy calc_rules_select on public.calc_rules
  for select to authenticated using (true);

drop policy if exists calc_rules_write on public.calc_rules;
create policy calc_rules_write on public.calc_rules
  for all to authenticated using (public.can_edit()) with check (public.can_edit());

drop trigger if exists calc_rules_touch_updated_at on public.calc_rules;
create trigger calc_rules_touch_updated_at
  before update on public.calc_rules
  for each row execute function public.touch_updated_at();

grant select, insert, update, delete on public.calc_rules to authenticated;
grant select, insert, update, delete on public.calc_rules to service_role;

notify pgrst, 'reload schema';
