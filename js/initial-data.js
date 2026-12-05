// Constantes de structure CDFR (aucune donnée confidentielle dans le dépôt public)
// Les tâches réelles sont stockées uniquement dans Supabase (accès protégé par login).

export const POLES = [
  { id: 'robot-principal', label: 'Robot Principal', shortLabel: 'Robot Principal', icon: '🤖', bureauOnly: false },
  { id: 'pamis', label: 'PAMIs (Petits Robots Autonomes)', shortLabel: 'PAMIs', icon: '⚡', bureauOnly: false },
  { id: 'zone-de-calcul', label: 'Zone de Calcul', shortLabel: 'Zone de Calcul', icon: '🧠', bureauOnly: false },
  { id: 'bureau', label: 'Bureau (privé)', shortLabel: 'Bureau', icon: '🔑', bureauOnly: true },
];

export const TECH_THEMES = ['Méca', 'Élec', 'Code'];
export const BUREAU_THEMES = [
  'Tréso / Sponsors',
  'Achats / Logistique',
  'Com / Goodies',
  'Admin / Inscriptions',
];
export const THEMES = [...TECH_THEMES, ...BUREAU_THEMES];

export const PRIORITIES = ['Basse', 'Moyenne', 'Haute', 'Urgente'];
export const STATUSES = ['À faire', 'En cours', 'En attente', 'Terminé'];

// Volontairement vide sur GitHub public : les tâches vivent dans Supabase (ou import JSON privé)
export const INITIAL_TASKS = [];
