-- Menga Deck: verifica in due passaggi obbligatoria per i moderatori.
-- Da incollare una volta in Supabase → SQL Editor → New query → Run.
--
-- PRIMA attiva la verifica dall'app: Account → "Verifica in due passaggi".
-- Se un moderatore non l'ha ancora attivata lo script si ferma da solo e non
-- cambia nulla. Si può rieseguire senza problemi.
--
-- Dopo, chi ha solo la password non può più leggere segnalazioni, email e
-- statistiche né cancellare utenti: serve anche il codice a 6 cifre.
--
-- Non rieseguire una vecchia copia di moderation.sql: toglierebbe il controllo
-- del codice. Quella nel progetto è già aggiornata.
--
-- Se perdi il telefono e non hai conservato la chiave, da qui puoi togliere la
-- verifica e riattivarla subito dall'app (metti la tua email):
--   delete from auth.mfa_factors where user_id =
--     (select id from auth.users where lower(email) = lower('LA-TUA-EMAIL@esempio.it'));

begin;

do $$
begin
  if not exists (select 1 from public.app_admins) then
    raise exception 'Non c''è nessun moderatore: esegui prima moderation.sql.';
  end if;
  if exists (
    select 1 from public.app_admins a
    where not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = a.user_id and f.status::text = 'verified'
    )
  ) then
    raise exception 'Prima attiva la verifica in due passaggi nell''app (Account). Non ho cambiato nulla.';
  end if;
end $$;

-- Vero se l'account è un moderatore. Serve solo all'app per mostrare la
-- richiesta del codice: non apre nessun dato.
create or replace function public.is_app_moderator()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid());
$$;
revoke execute on function public.is_app_moderator() from public, anon;
grant execute on function public.is_app_moderator() to authenticated;

-- Vero se chi chiama è un moderatore E ha inserito il codice a 6 cifre della
-- verifica in due passaggi (sessione "aal2"). Tutte le funzioni admin_*
-- controllano questa.
create or replace function public.is_app_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.app_admins where user_id = auth.uid());
$$;
revoke execute on function public.is_app_admin() from public, anon;
grant execute on function public.is_app_admin() to authenticated;

commit;

-- Controllo finale: deve mostrare "attiva".
select case when pg_get_functiondef('public.is_app_admin()'::regprocedure) like '%aal2%'
            then 'attiva' else 'NON attiva' end as verifica_moderatori;
