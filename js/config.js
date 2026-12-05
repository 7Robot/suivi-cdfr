// =============================================================================
// Configuration du site 7robot — Suivi CDFR (Option B : GitHub Pages + Supabase)
// =============================================================================
// Aucun mot de passe et aucune tâche ne sont stockés dans ce dépôt public.
// L'authentification et la confidentialité sont assurées côté serveur par Supabase.
//
// Renseignez `supabaseUrl` et `supabaseAnonKey` ci-dessous après avoir créé
// votre projet gratuit sur https://supabase.com et exécuté `supabase-setup.sql`.

export const APP_CONFIG = {
  clubName: '7robot',
  season: '2026-2027',
  defaultCompetitionDate: '2027-05-12',

  // --- Supabase (obligatoire pour le déploiement public sécurisé) ---
  // La clé "anon public" est prévue pour être publique : la sécurité repose
  // entièrement sur les règles RLS côté Supabase (aucune lecture sans login).
  supabaseUrl: 'https://vvkwrecchytfbnnfsdwi.supabase.co',
  supabaseAnonKey: 'sb_publishable_-catvDZuBl2vAuvAsqG4cQ_pp8b5K9E',

  // Emails des 2 comptes créés dans Supabase Authentication > Users
  supabaseAccounts: {
    membre: 'membre@7robot.fr',
    bureau: 'bureau@7robot.fr',
  },
};
