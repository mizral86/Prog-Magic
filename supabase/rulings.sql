-- Regole e casistiche delle carte tradotte in italiano, salvate per tutti
-- (le scrive solo la funzione translate-rulings, con la chiave di servizio).
-- Da eseguire una volta in Supabase → SQL Editor.

create table if not exists public.rulings_it (
  oracle_id text primary key,
  -- [{date, source, en, it}], con i nomi delle carte come segnaposto ZQX0, ZQX1…
  rulings jsonb not null,
  at timestamptz not null default now()
);
alter table public.rulings_it enable row level security;
-- Nessuna policy: dall'app nessuno legge o scrive direttamente, solo la funzione.

-- Caratteri mandati a Google per mese, per restare nella quota gratuita.
create table if not exists public.translate_usage (
  month text primary key,
  chars integer not null default 0
);
alter table public.translate_usage enable row level security;

-- Prenota p_chars caratteri del mese: true se si resta sotto p_cap.
create or replace function public.translate_take_chars(p_month text, p_chars integer, p_cap integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  used integer;
begin
  insert into translate_usage (month, chars) values (p_month, 0) on conflict (month) do nothing;
  select chars into used from translate_usage where month = p_month for update;
  if used + p_chars > p_cap then
    return false;
  end if;
  update translate_usage set chars = chars + p_chars where month = p_month;
  return true;
end;
$$;
revoke all on function public.translate_take_chars(text, integer, integer) from public, anon, authenticated;
grant execute on function public.translate_take_chars(text, integer, integer) to service_role;
