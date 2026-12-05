// Constantes de structure CDFR (aucune donnée confidentielle dans le dépôt public)
// Les tâches réelles sont stockées uniquement dans Supabase (accès protégé par login).

export const POLES = [
  { id: 'robot-principal', label: 'Robot Principal', shortLabel: 'Robot Principal', icon: '🤖' },
  { id: 'pamis', label: 'PAMIs (Petits Robots Autonomes)', shortLabel: 'PAMIs', icon: '⚡' },
  { id: 'zone-de-calcul', label: 'Zone de Calcul', shortLabel: 'Zone de Calcul', icon: '🧠' },
];

export const THEMES = ['Méca', 'Élec', 'Code'];
export const PRIORITIES = ['Basse', 'Moyenne', 'Haute', 'Urgente'];
export const STATUSES = ['À faire', 'En cours', 'En attente', 'Terminé'];

// Volontairement vide sur GitHub public : les tâches vivent dans Supabase (ou import JSON privé)
export const INITIAL_TASKS = [];
