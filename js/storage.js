// =============================================================================
// Couche de persistance sécurisée — Supabase Auth + RLS (Option B)
// =============================================================================
// Aucune donnée confidentielle et aucun mot de passe ne sont stockés dans le code.
import { APP_CONFIG } from './config.js';

const isSupabaseEnabled = Boolean(
  APP_CONFIG.supabaseUrl && APP_CONFIG.supabaseAnonKey
);

let supabaseClient = null;

async function getSupabase() {
  if (!isSupabaseEnabled) return null;
  if (supabaseClient) return supabaseClient;
  const { createClient } = await import(
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm'
  );
  supabaseClient = createClient(
    APP_CONFIG.supabaseUrl,
    APP_CONFIG.supabaseAnonKey
  );
  return supabaseClient;
}

function normalizeTaskFromDb(row) {
  return {
    id: row.id,
    pole: row.pole,
    theme: row.theme || 'Méca',
    title: row.title || '',
    responsibles: row.responsibles || '',
    referent2A: row.referent_2a || '',
    deliverable: row.deliverable || '',
    deadline: row.deadline || '',
    priority: row.priority || 'Moyenne',
    status: row.status || 'À faire',
    remarks: row.remarks || '',
  };
}

function toDbTask(task) {
  return {
    id: task.id,
    pole: task.pole,
    theme: task.theme,
    title: task.title,
    responsibles: task.responsibles,
    referent_2a: task.referent2A,
    deliverable: task.deliverable,
    deadline: task.deadline || null,
    priority: task.priority,
    status: task.status,
    remarks: task.remarks,
  };
}

export const Storage = {
  isCloudMode() {
    return isSupabaseEnabled;
  },

  async getSessionRole() {
    if (!isSupabaseEnabled) return null;
    const sb = await getSupabase();
    const { data } = await sb.auth.getSession();
    const email = data?.session?.user?.email;
    if (!email) return null;
    if (email === APP_CONFIG.supabaseAccounts.bureau) return 'bureau';
    if (email === APP_CONFIG.supabaseAccounts.membre) return 'membre';
    return null;
  },

  async login(role, password) {
    if (role !== 'membre' && role !== 'bureau') {
      throw new Error('Rôle invalide.');
    }
    if (!isSupabaseEnabled) {
      throw new Error(
        'Supabase n\'est pas encore configuré dans js/config.js (voir README.md).'
      );
    }
    const sb = await getSupabase();
    const email = APP_CONFIG.supabaseAccounts[role];
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error("Code d'accès incorrect.");
    }
    return role;
  },

  async logout() {
    if (!isSupabaseEnabled) return;
    const sb = await getSupabase();
    await sb.auth.signOut();
  },

  async loadTasks() {
    if (!isSupabaseEnabled) return [];
    const sb = await getSupabase();
    const { data, error } = await sb
      .from('cdfr_tasks')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []).map(normalizeTaskFromDb);
  },

  async loadSettings() {
    if (!isSupabaseEnabled) {
      return {
        competitionDate: APP_CONFIG.defaultCompetitionDate,
        memberStatuses: {},
      };
    }
    const sb = await getSupabase();
    const { data } = await sb
      .from('cdfr_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();
    return {
      competitionDate:
        data?.competition_date || APP_CONFIG.defaultCompetitionDate,
      memberStatuses: data?.member_statuses || {},
    };
  },

  async saveSettings(settings, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut modifier les paramètres globaux.');
    }
    const sb = await getSupabase();
    const payload = {
      id: 1,
      competition_date:
        settings.competitionDate || APP_CONFIG.defaultCompetitionDate,
      member_statuses: settings.memberStatuses || {},
    };
    const { error } = await sb.from('cdfr_settings').upsert(payload);
    if (error) throw error;
  },

  async createTask(task, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut créer une nouvelle tâche.');
    }
    const sb = await getSupabase();
    const { error } = await sb.from('cdfr_tasks').insert(toDbTask(task));
    if (error) throw error;
    return task;
  },

  async updateTask(taskId, patch, role) {
    if (role !== 'membre' && role !== 'bureau') {
      throw new Error('Connectez-vous pour modifier une tâche.');
    }

    // Un membre ne peut modifier QUE status & remarks (doublé côté serveur par RLS + trigger)
    const safePatch =
      role === 'bureau'
        ? patch
        : {
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.remarks !== undefined ? { remarks: patch.remarks } : {}),
          };

    const sb = await getSupabase();
    const dbPatch = {};
    if (safePatch.pole !== undefined) dbPatch.pole = safePatch.pole;
    if (safePatch.theme !== undefined) dbPatch.theme = safePatch.theme;
    if (safePatch.title !== undefined) dbPatch.title = safePatch.title;
    if (safePatch.responsibles !== undefined)
      dbPatch.responsibles = safePatch.responsibles;
    if (safePatch.referent2A !== undefined)
      dbPatch.referent_2a = safePatch.referent2A;
    if (safePatch.deliverable !== undefined)
      dbPatch.deliverable = safePatch.deliverable;
    if (safePatch.deadline !== undefined)
      dbPatch.deadline = safePatch.deadline || null;
    if (safePatch.priority !== undefined) dbPatch.priority = safePatch.priority;
    if (safePatch.status !== undefined) dbPatch.status = safePatch.status;
    if (safePatch.remarks !== undefined) dbPatch.remarks = safePatch.remarks;

    const { error } = await sb
      .from('cdfr_tasks')
      .update(dbPatch)
      .eq('id', taskId);
    if (error) throw error;
  },

  async deleteTask(taskId, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut supprimer une tâche.');
    }
    const sb = await getSupabase();
    const { error } = await sb.from('cdfr_tasks').delete().eq('id', taskId);
    if (error) throw error;
  },

  async replaceAllTasks(tasks, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut importer des données.');
    }
    const sb = await getSupabase();
    const { error: delErr } = await sb
      .from('cdfr_tasks')
      .delete()
      .neq('id', '');
    if (delErr) throw delErr;
    if (tasks.length > 0) {
      const { error: insErr } = await sb
        .from('cdfr_tasks')
        .insert(tasks.map(toDbTask));
      if (insErr) throw insErr;
    }
  },
};
