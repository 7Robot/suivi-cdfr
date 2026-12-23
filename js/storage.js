// =============================================================================
// Couche de persistance sécurisée — Supabase Auth + RLS (Option B)
// =============================================================================
// Aucune donnée confidentielle et aucun mot de passe ne sont stockés dans le code.
import { APP_CONFIG } from './config.js';

const isSupabaseEnabled = Boolean(
  APP_CONFIG.supabaseUrl && APP_CONFIG.supabaseAnonKey
);

let supabaseClient = null;
let realtimeChannel = null;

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

function normalizeStatus(raw) {
  if (!raw || raw === 'À faire') return 'À commencer';
  if (raw === 'En attente') return 'En cours';
  return raw;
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
    startDate: row.start_date || '',
    deadline: row.deadline || '',
    dependsOn: Array.isArray(row.depends_on) ? row.depends_on : [],
    priority: row.priority || 'Moyenne',
    status: normalizeStatus(row.status),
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
    start_date: task.startDate || null,
    deadline: task.deadline || null,
    depends_on: Array.isArray(task.dependsOn) ? task.dependsOn : [],
    priority: task.priority,
    status: task.status,
    remarks: task.remarks,
  };
}

function normalizeEventFromDb(row) {
  return {
    id: row.id,
    title: row.title || '',
    startDate: row.start_date || '',
    endDate: row.end_date || row.start_date || '',
    category: row.category || 'competition',
    location: row.location || '',
    description: row.description || '',
    bureauOnly: Boolean(row.bureau_only),
  };
}

function toDbEvent(ev) {
  return {
    id: ev.id,
    title: ev.title,
    start_date: ev.startDate,
    end_date: ev.endDate || ev.startDate,
    category: ev.category || 'competition',
    location: ev.location || '',
    description: ev.description || '',
    bureau_only: Boolean(ev.bureauOnly || ev.category === 'bureau'),
  };
}

function normalizeMemberFromDb(row) {
  return {
    id: row.id,
    firstName: row.first_name || '',
    lastName: row.last_name || '',
    discord: row.discord || '',
    email: row.email || '',
    git: row.git || '',
    mailReminders: row.mail_reminders !== false,
  };
}

function toDbMember(m) {
  return {
    id: m.id,
    first_name: m.firstName,
    last_name: m.lastName || '',
    discord: m.discord || '',
    email: m.email || '',
    git: m.git || '',
    mail_reminders: m.mailReminders !== false,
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
    const cleanPassword = String(password || '').trim();
    const { error } = await sb.auth.signInWithPassword({
      email,
      password: cleanPassword,
    });
    if (error) {
      const msg = (error.message || '').toLowerCase();
      if (msg.includes('invalid login credentials')) {
        throw new Error("Code d'accès incorrect.");
      }
      throw new Error(`Erreur de connexion Supabase : ${error.message}`);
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

    // Un membre ne peut modifier QUE status (hors 'Terminé') & remarks
    if (role !== 'bureau' && patch.status === 'Terminé') {
      throw new Error('Seul le Bureau peut valider une tâche comme terminée.');
    }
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
    if (safePatch.startDate !== undefined)
      dbPatch.start_date = safePatch.startDate || null;
    if (safePatch.deadline !== undefined)
      dbPatch.deadline = safePatch.deadline || null;
    if (safePatch.dependsOn !== undefined)
      dbPatch.depends_on = Array.isArray(safePatch.dependsOn)
        ? safePatch.dependsOn
        : [];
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

  async loadEvents() {
    if (!isSupabaseEnabled) return [];
    const sb = await getSupabase();
    const { data, error } = await sb
      .from('cdfr_events')
      .select('*')
      .order('start_date', { ascending: true });
    if (error) {
      // Si la table cdfr_events n'est pas encore créée, ne bloque pas le site
      console.warn('cdfr_events non disponible:', error.message);
      return [];
    }
    return (data || []).map(normalizeEventFromDb);
  },

  async createEvent(ev, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut créer un événement.');
    }
    const sb = await getSupabase();
    const { error } = await sb.from('cdfr_events').insert(toDbEvent(ev));
    if (error) throw error;
    return ev;
  },

  async updateEvent(eventId, ev, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut modifier un événement.');
    }
    const sb = await getSupabase();
    const { error } = await sb
      .from('cdfr_events')
      .update(toDbEvent({ ...ev, id: eventId }))
      .eq('id', eventId);
    if (error) throw error;
  },

  async deleteEvent(eventId, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut supprimer un événement.');
    }
    const sb = await getSupabase();
    const { error } = await sb.from('cdfr_events').delete().eq('id', eventId);
    if (error) throw error;
  },

  async loadMembers(role) {
    if (!isSupabaseEnabled || role !== 'bureau') return [];
    const sb = await getSupabase();
    const { data, error } = await sb
      .from('cdfr_members')
      .select('*')
      .order('first_name', { ascending: true });
    if (error) {
      console.warn('cdfr_members non disponible:', error.message);
      return [];
    }
    return (data || []).map(normalizeMemberFromDb);
  },

  async createMember(member, role) {
    if (role !== 'bureau') {
      throw new Error("Seul le Bureau peut modifier l'annuaire.");
    }
    const sb = await getSupabase();
    const { error } = await sb.from('cdfr_members').insert(toDbMember(member));
    if (error) throw error;
    return member;
  },

  async updateMember(memberId, member, role) {
    if (role !== 'bureau') {
      throw new Error("Seul le Bureau peut modifier l'annuaire.");
    }
    const sb = await getSupabase();
    const { error } = await sb
      .from('cdfr_members')
      .update(toDbMember({ ...member, id: memberId }))
      .eq('id', memberId);
    if (error) throw error;
  },

  async deleteMember(memberId, role) {
    if (role !== 'bureau') {
      throw new Error("Seul le Bureau peut supprimer un membre de l'annuaire.");
    }
    const sb = await getSupabase();
    const { error } = await sb.from('cdfr_members').delete().eq('id', memberId);
    if (error) throw error;
  },

  async invokeMailFunction(body, role) {
    if (role !== 'bureau') {
      throw new Error('Seul le Bureau peut envoyer des mails.');
    }
    const sb = await getSupabase();
    let {
      data: { session },
    } = await sb.auth.getSession();

    // Rafraîchir automatiquement le token s'il est expiré ou proche d'expirer
    if (
      !session?.access_token ||
      (session.expires_at && session.expires_at * 1000 < Date.now() + 60_000)
    ) {
      const refreshed = await sb.auth.refreshSession();
      session = refreshed.data?.session || session;
    }

    if (!session?.access_token) {
      throw new Error(
        'Session Bureau expirée. Déconnectez-vous puis reconnectez-vous en Bureau.'
      );
    }

    const callFn = async (token) => {
      const res = await fetch(
        `${APP_CONFIG.supabaseUrl}/functions/v1/send-deadline-mail`,
        {
          method: 'POST',
          headers: {
            apikey: APP_CONFIG.supabaseAnonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        }
      );
      const parsed = await res.json().catch(() => ({}));
      return { res, parsed };
    };

    let { res, parsed } = await callFn(session.access_token);

    // Si la session côté serveur a été révoquée/expirée (401/403), tenter un refresh et réessayer 1 fois
    if (res.status === 401 || res.status === 403) {
      const refreshed = await sb.auth.refreshSession();
      const newTok = refreshed.data?.session?.access_token;
      if (newTok && newTok !== session.access_token) {
        ({ res, parsed } = await callFn(newTok));
      }
    }

    if (!res.ok || parsed?.error) {
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          'Session Bureau expirée : clique sur Bureau ▾ → Déconnexion puis reconnecte-toi.'
        );
      }
      throw new Error(
        `Envoi impossible : ${parsed?.error || `HTTP ${res.status}`}`
      );
    }
    return parsed;
  },

  async sendTestEmail(member, role) {
    if (!member.email) {
      throw new Error(`Aucune adresse mail renseignée pour ${member.firstName}.`);
    }
    return this.invokeMailFunction({ mode: 'test', memberId: member.id }, role);
  },

  async sendMemberRecapEmail(member, role) {
    if (!member.email) {
      throw new Error(`Aucune adresse mail renseignée pour ${member.firstName}.`);
    }
    return this.invokeMailFunction(
      { mode: 'recap-one', memberId: member.id },
      role
    );
  },

  async sendAllRecapEmails(role) {
    return this.invokeMailFunction({ mode: 'recap-all' }, role);
  },

  async subscribeRealtime(role, onChange) {
    if (!isSupabaseEnabled || !role) return;
    const sb = await getSupabase();
    if (realtimeChannel) {
      await sb.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }

    const tables = ['cdfr_tasks', 'cdfr_events', 'cdfr_settings'];
    if (role === 'bureau') tables.push('cdfr_members');

    let channel = sb.channel('7robot-cdfr-live');
    tables.forEach((table) => {
      channel = channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        () => onChange(table)
      );
    });
    channel.subscribe();
    realtimeChannel = channel;
  },

  async unsubscribeRealtime() {
    if (!realtimeChannel || !supabaseClient) return;
    await supabaseClient.removeChannel(realtimeChannel);
    realtimeChannel = null;
  },
};
