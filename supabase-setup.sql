-- =============================================================================
-- Script de configuration Supabase SÉCURISÉ pour 7robot — Suivi CDFR
-- =============================================================================
-- 1. Créez un projet gratuit sur https://supabase.com
-- 2. Dans Authentication > Users, créez 2 utilisateurs (cochez "Auto Confirm User") :
--      - membre@7robot.fr  (mot de passe choisi par le club)
--      - bureau@7robot.fr  (mot de passe réservé au Bureau)
-- 3. Copiez-collez ce script dans SQL Editor et cliquez sur "Run".
-- 4. Pour charger vos 23 tâches initiales, exécutez le fichier local
--    `supabase-seed-private.sql` (non publié sur GitHub) dans SQL Editor.
-- 5. Copiez votre Project URL et votre clé "anon public" dans js/config.js.

create table if not exists public.cdfr_tasks (
  id text primary key,
  pole text not null check (pole in ('robot-principal', 'pamis', 'zone-de-calcul', 'bureau')),
  theme text not null default 'Méca',
  title text not null,
  responsibles text not null default '',
  referent_2a text not null default '',
  deliverable text not null default '',
  start_date date,
  deadline date,
  depends_on text[] not null default '{}',
  priority text not null default 'Moyenne',
  status text not null default 'À commencer',
  remarks text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.cdfr_settings (
  id int primary key default 1 check (id = 1),
  competition_date date not null default '2027-05-05',
  member_statuses jsonb not null default '{}'::jsonb
);

insert into public.cdfr_settings (id, competition_date)
values (1, '2027-05-05')
on conflict (id) do nothing;

-- ==================== SÉCURITÉ STRICTE (ROW LEVEL SECURITY) ====================
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.cdfr_tasks to authenticated, service_role;
grant select, insert, update, delete on public.cdfr_settings to authenticated, service_role;

alter table public.cdfr_tasks enable row level security;
alter table public.cdfr_settings enable row level security;

-- Supprimer d'éventuelles anciennes politiques publiques
drop policy if exists "Lecture publique des tâches" on public.cdfr_tasks;
drop policy if exists "Lecture publique des paramètres" on public.cdfr_settings;
drop policy if exists "Club: lecture réservée aux membres et bureau" on public.cdfr_tasks;
drop policy if exists "Club: lecture paramètres réservée" on public.cdfr_settings;
drop policy if exists "Bureau: accès complet tâches" on public.cdfr_tasks;
drop policy if exists "Bureau: accès complet paramètres" on public.cdfr_settings;
drop policy if exists "Membre: mise à jour autorisée" on public.cdfr_tasks;

-- AUCUNE lecture sans connexion :
-- - Les Membres ne peuvent lire QUE les pôles techniques (jamais pole = 'bureau')
-- - Le Bureau a accès complet via la politique dédiée ci-dessous
create policy "Club: lecture réservée aux membres et bureau"
  on public.cdfr_tasks for select
  using (
    (auth.jwt() ->> 'email') = 'bureau@7robot.fr'
    or ((auth.jwt() ->> 'email') = 'membre@7robot.fr' and pole <> 'bureau')
  );

create policy "Club: lecture paramètres réservée"
  on public.cdfr_settings for select
  using ((auth.jwt() ->> 'email') in ('membre@7robot.fr', 'bureau@7robot.fr'));

-- Le Bureau a tous les droits sur les tâches et paramètres
create policy "Bureau: accès complet tâches"
  on public.cdfr_tasks for all
  using ((auth.jwt() ->> 'email') = 'bureau@7robot.fr')
  with check ((auth.jwt() ->> 'email') = 'bureau@7robot.fr');

create policy "Bureau: accès complet paramètres"
  on public.cdfr_settings for all
  using ((auth.jwt() ->> 'email') = 'bureau@7robot.fr')
  with check ((auth.jwt() ->> 'email') = 'bureau@7robot.fr');

-- Les Membres peuvent mettre à jour une tâche technique (jamais le pôle bureau)...
create policy "Membre: mise à jour autorisée"
  on public.cdfr_tasks for update
  using ((auth.jwt() ->> 'email') = 'membre@7robot.fr' and pole <> 'bureau')
  with check ((auth.jwt() ->> 'email') = 'membre@7robot.fr' and pole <> 'bureau');

-- ...MAIS un trigger côté serveur garantit qu'un Membre ne peut JAMAIS
-- modifier la deadline ni les autres champs réservés au Bureau !
create or replace function public.enforce_member_update_limits()
returns trigger
language plpgsql
security definer
as $$
begin
  if (auth.jwt() ->> 'email') = 'membre@7robot.fr' then
    if NEW.pole is distinct from OLD.pole
      or NEW.theme is distinct from OLD.theme
      or NEW.title is distinct from OLD.title
      or NEW.responsibles is distinct from OLD.responsibles
      or NEW.referent_2a is distinct from OLD.referent_2a
      or NEW.deliverable is distinct from OLD.deliverable
      or NEW.start_date is distinct from OLD.start_date
      or NEW.deadline is distinct from OLD.deadline
      or NEW.depends_on is distinct from OLD.depends_on
      or NEW.priority is distinct from OLD.priority
    then
      raise exception 'Seul le Bureau peut modifier les deadlines et les informations structurelles.';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_enforce_member_update_limits on public.cdfr_tasks;
create trigger trg_enforce_member_update_limits
  before update on public.cdfr_tasks
  for each row
  execute function public.enforce_member_update_limits();

-- ==================== ÉVÉNEMENTS DU CALENDRIER ====================
create table if not exists public.cdfr_events (
  id text primary key,
  title text not null,
  start_date date not null,
  end_date date,
  category text not null default 'competition',
  location text not null default '',
  description text not null default '',
  bureau_only boolean not null default false,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.cdfr_events to authenticated, service_role;
alter table public.cdfr_events enable row level security;

drop policy if exists "Club: lecture événements" on public.cdfr_events;
drop policy if exists "Bureau: accès complet événements" on public.cdfr_events;

create policy "Club: lecture événements"
  on public.cdfr_events for select
  using (
    (auth.jwt() ->> 'email') = 'bureau@7robot.fr'
    or ((auth.jwt() ->> 'email') = 'membre@7robot.fr' and bureau_only = false)
  );

create policy "Bureau: accès complet événements"
  on public.cdfr_events for all
  using ((auth.jwt() ->> 'email') = 'bureau@7robot.fr')
  with check ((auth.jwt() ->> 'email') = 'bureau@7robot.fr');

-- ==================== ANNUAIRE DES MEMBRES (BUREAU UNIQUEMENT) ====================
create table if not exists public.cdfr_members (
  id text primary key,
  first_name text not null,
  last_name text not null default '',
  discord text not null default '',
  email text not null default '',
  git text not null default '',
  mail_reminders boolean not null default true,
  created_at timestamptz not null default now()
);

grant select, insert, update, delete on public.cdfr_members to authenticated, service_role;
alter table public.cdfr_members enable row level security;

drop policy if exists "Bureau: accès complet annuaire" on public.cdfr_members;

create policy "Bureau: accès complet annuaire"
  on public.cdfr_members for all
  using ((auth.jwt() ->> 'email') = 'bureau@7robot.fr')
  with check ((auth.jwt() ->> 'email') = 'bureau@7robot.fr');

-- ==================== TEMPS RÉEL (SUPABASE REALTIME) ====================
alter publication supabase_realtime add table public.cdfr_tasks;
alter publication supabase_realtime add table public.cdfr_events;
alter publication supabase_realtime add table public.cdfr_settings;
alter publication supabase_realtime add table public.cdfr_members;
