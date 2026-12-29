-- Menga Deck: protezioni in più contro gli abusi.
-- Da incollare una volta in Supabase → SQL Editor → New query → Run,
-- DOPO tutti gli altri file. Si può rieseguire senza problemi: non cancella
-- e non modifica i dati che ci sono già.
--
-- Sono tutti controlli automatici ("trigger") separati dagli altri file:
-- restano attivi anche se un giorno si riesegue friends.sql, limits.sql, ecc.
-- I valori sono molto sopra quello che manda l'app.

-- ---------------------------------------------------------------------------
-- 1. La data la mette il server
--
-- I limiti di limits.sql (30 messaggi al minuto, ecc.) contano le righe
-- recenti: chi mandava una data vecchia non veniva contato. I nomi iniziano
-- con "a_" perché i trigger partono in ordine alfabetico, prima di "limit_".

create or replace function public.security_server_time()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists a_security_time on public.messages;
create trigger a_security_time before insert on public.messages
  for each row execute function public.security_server_time();

drop trigger if exists a_security_time on public.friendships;
create trigger a_security_time before insert on public.friendships
  for each row execute function public.security_server_time();

drop trigger if exists a_security_time on public.group_games;
create trigger a_security_time before insert on public.group_games
  for each row execute function public.security_server_time();

-- ---------------------------------------------------------------------------
-- 2. Utenti bloccati: niente messaggi né richieste, qualunque sia la versione
--    delle regole di accesso in uso.

create or replace function public.security_block_messages()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if public.is_blocked(new.sender, new.receiver) then
    raise exception 'Non puoi scrivere a questa persona.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists a_security_block on public.messages;
create trigger a_security_block before insert on public.messages
  for each row execute function public.security_block_messages();

create or replace function public.security_block_friendships()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if public.is_blocked(new.requester, new.addressee) then
    raise exception 'Non puoi mandare richieste a questa persona.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists a_security_block on public.friendships;
create trigger a_security_block before insert or update on public.friendships
  for each row execute function public.security_block_friendships();

-- ---------------------------------------------------------------------------
-- 3. "Segnala un problema": peso e quantità
--
-- - dettagli tecnici oltre 20 KB: si tolgono, la segnalazione arriva lo stesso;
-- - senza accesso: al massimo 100 segnalazioni e 20 schermate al giorno in tutto
--   (il limite per dispositivo si aggirava cambiando codice);
-- - schermate salvate: al massimo circa 100 MB in tutto, poi arriva solo il testo.

create or replace function public.security_feedback()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if octet_length(new.diag::text) > 20000 then
    new.diag := jsonb_build_object('nota', 'dettagli tecnici troppo grandi: tolti');
  end if;
  if new.user_id is null then
    if (select count(*) from public.app_feedback
        where user_id is null and created_at > now() - interval '1 day') >= 100 then
      raise exception 'Troppe segnalazioni oggi: riprova domani' using errcode = 'P0001';
    end if;
    if new.screenshot is not null
       and (select count(*) from public.app_feedback
            where user_id is null and screenshot is not null
              and created_at > now() - interval '1 day') >= 20 then
      new.screenshot := null;
    end if;
  end if;
  if new.screenshot is not null
     and (select coalesce(sum(pg_column_size(screenshot)), 0) from public.app_feedback) > 100000000 then
    new.screenshot := null;
  end if;
  return new;
end;
$$;
drop trigger if exists a_security_feedback on public.app_feedback;
create trigger a_security_feedback before insert on public.app_feedback
  for each row execute function public.security_feedback();

-- ---------------------------------------------------------------------------
-- 4. Partite e tornei dei gruppi: peso

-- Giocatori di una partita (al massimo 8): un caso vero sta sotto i 2 KB.
alter table public.group_games drop constraint if exists group_games_players_size;
alter table public.group_games add constraint group_games_players_size
  check (octet_length(players::text) <= 10000) not valid;

-- Tornei di un gruppo: al massimo 5 MB in tutto. Chi è già oltre può ancora
-- salvare, ma non far crescere i dati.
create or replace function public.security_tournaments()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  size integer := octet_length(new.data::text);
begin
  if tg_op = 'UPDATE' and size <= octet_length(old.data::text) then
    return new;
  end if;
  if size + (select coalesce(sum(octet_length(data::text)), 0) from public.tournaments
             where group_id = new.group_id and id <> new.id) > 5000000 then
    raise exception 'I tornei di questo gruppo occupano troppo spazio: cancellane qualcuno vecchio.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists a_security_tournaments on public.tournaments;
create trigger a_security_tournaments before insert or update of data on public.tournaments
  for each row execute function public.security_tournaments();

-- ---------------------------------------------------------------------------
-- 5. Statistiche di utilizzo: al massimo 20.000 sessioni nuove al giorno in
--    tutto. Oltre, non vengono contate; l'app funziona lo stesso.

create or replace function public.security_usage()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if (select count(*) from public.usage_sessions
      where started_at > now() - interval '1 day') >= 20000 then
    return null;
  end if;
  return new;
end;
$$;
drop trigger if exists a_security_usage on public.usage_sessions;
create trigger a_security_usage before insert on public.usage_sessions
  for each row execute function public.security_usage();

-- ---------------------------------------------------------------------------
-- Controllo finale: deve mostrare 8 protezioni attive.
select count(*) as protezioni_attive
from pg_trigger
where not tgisinternal and tgenabled <> 'D' and tgname like 'a\_security\_%';
