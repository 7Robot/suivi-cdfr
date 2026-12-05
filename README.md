# 7robot — Suivi CDFR (Coupe de France de Robotique)

Site web privé d'organisation de la Coupe de France de Robotique pour le club **7robot** (`Robot Principal`, `PAMIs`, `Zone de Calcul`).

## Sécurité & Confidentialité (Option B : GitHub Pages + Supabase)

- **Connexion obligatoire** : aucun mode visiteur. Tant qu'un utilisateur n'est pas connecté, le site affiche uniquement l'écran de connexion (`7robot — Accès réservé au club`).
- **Zéro donnée sensible dans le dépôt** : ni les tâches, ni les mots de passe, ni le fichier Excel ne sont présents sur GitHub.
- **Sécurité côté serveur (Supabase RLS)** :
  - Lecture interdite sans authentification.
  - **Membre** (`membre@7robot.fr`) : lecture complète + modification des **statuts** et **remarques** uniquement (un trigger PostgreSQL bloque toute modification de deadline ou autre champ).
  - **Bureau** (`bureau@7robot.fr`) : accès complet (deadlines, création/suppression de tâches, statuts de présence des membres, date de la CDFR, import/export).

## Mise en place (5 minutes)

### 1. Configurer Supabase (gratuit)
1. Créez un projet gratuit sur [supabase.com](https://supabase.com).
2. Dans **Authentication → Users → Add user**, créez les 2 comptes *(cochez « Auto Confirm User »)* :
   - `membre@7robot.fr` (avec le mot de passe Membre du club)
   - `bureau@7robot.fr` (avec le mot de passe Bureau du club)
3. Dans **SQL Editor**, exécutez le contenu de `supabase-setup.sql` (crée les tables et verrouille les droits RLS).
4. Pour importer vos tâches initiales depuis votre poste, exécutez le fichier local `supabase-seed-private.sql` dans **SQL Editor** *(ce fichier est ignoré par Git et ne sera jamais publié sur GitHub)*.
5. Dans `js/config.js`, renseignez `supabaseUrl` et `supabaseAnonKey` (trouvables dans **Project Settings → API**).

### 2. Publier sur GitHub Pages (organisation 7robot)
1. Poussez ce dépôt sur GitHub (ex. `7robot/suivi-cdfr`).
2. Allez dans **Settings → Pages**.
3. Sous **Build and deployment**, choisissez **Deploy from a branch** → branche `main` → dossier `/ (root)` → **Save**.
4. Le site est accessible à `https://7robot.github.io/<nom-du-repo>/` (protégé par l'écran de connexion).
