// =============================================================================
// Supabase Edge Function : send-deadline-mail
// Modes supportés (réservés au Bureau) :
//   - { mode: 'test', memberId }      : mail de test simple
//   - { mode: 'recap-one', memberId } : récapitulatif des tâches assignées à 1 membre
//   - { mode: 'recap-all' }           : récapitulatif personnalisé à tous les membres
//                                       de l'annuaire ayant un mail + tâches actives
// =============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
};

const POLE_LABELS: Record<string, string> = {
  'robot-principal': 'Robot Principal',
  pamis: 'PAMIs',
  'zone-de-calcul': 'Zone de Calcul',
  bureau: 'Bureau',
};

function extractNames(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/[,/]|\bet\b/i)
    .map((s) => s.replaceAll('?', '').trim())
    .filter((s) => s.length > 1);
}

function formatDateFr(dateStr: string | null | undefined): string {
  if (!dateStr) return 'Sans deadline';
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

function daysUntilParis(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const nowParis = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' })
  );
  const today = new Date(
    nowParis.getFullYear(),
    nowParis.getMonth(),
    nowParis.getDate()
  );
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function formatRemaining(days: number | null): string {
  if (days === null) return '';
  if (days < 0) return `&#9888;&#65039; ${Math.abs(days)}j de retard`;
  if (days === 0) return "&#128293; Aujourd'hui";
  if (days === 1) return '&#9203; Demain (J-1)';
  return `J-${days}`;
}

function escapeHtml(str: string | null | undefined): string {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildRecapEmailHtml(member: any, tasks: any[]): { subject: string; html: string } {
  // Trier par deadline croissante
  const sorted = [...tasks].sort((a, b) => {
    const da = a.deadline || '9999-12-31';
    const db = b.deadline || '9999-12-31';
    if (da !== db) return da.localeCompare(db);
    return String(a.title || '').localeCompare(String(b.title || ''), 'fr');
  });

  // Identifier les tâches "les plus proches" (en gros) :
  // - toutes celles dont la deadline est égale à la date la plus proche, OU <= 14 jours
  const earliestDeadline = sorted.find((t) => t.deadline)?.deadline || null;
  const highlighted: any[] = [];
  const others: any[] = [];

  for (const t of sorted) {
    const days = daysUntilParis(t.deadline);
    const isUrgent =
      (earliestDeadline && t.deadline === earliestDeadline) ||
      (days !== null && days <= 14);
    if (isUrgent) highlighted.push(t);
    else others.push(t);
  }

  // Si aucune tâche n'a de deadline, mettre la 1re en avant
  if (highlighted.length === 0 && others.length > 0) {
    highlighted.push(others.shift()!);
  }

  const highlightedHtml = highlighted
    .map((t) => {
      const days = daysUntilParis(t.deadline);
      const isOverdue = days !== null && days < 0;
      const accent = isOverdue ? '#dc2626' : '#d97706';
      const bg = isOverdue ? '#fef2f2' : '#fffbeb';
      const poleLabel = POLE_LABELS[t.pole] || t.pole;
      const rem = formatRemaining(days);
      return `
        <div style="background:${bg};border:2px solid ${accent};border-radius:12px;padding:16px 18px;margin-bottom:12px;">
          <div style="font-size:12px;font-weight:700;color:${accent};text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px;">
            ${escapeHtml(poleLabel)} · ${escapeHtml(t.theme || '')}
          </div>
          <div style="font-size:20px;font-weight:800;color:#0f172a;margin-bottom:8px;">
            ${escapeHtml(t.title)}
          </div>
          <div style="font-size:15px;font-weight:700;color:${accent};">
            &#128197; Deadline : ${formatDateFr(t.deadline)}${rem ? ` — ${rem}` : ''}
          </div>
          <div style="font-size:13px;color:#475569;margin-top:6px;">
            Statut : <strong>${escapeHtml(t.status)}</strong>${t.referent_2a ? ` · Référent 2A : ${escapeHtml(t.referent_2a)}` : ''}
          </div>
          ${t.remarks ? `<div style="font-size:13px;color:#64748b;font-style:italic;margin-top:6px;">&#128172; ${escapeHtml(t.remarks)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  const othersHtml =
    others.length > 0
      ? `
        <h3 style="font-size:14px;color:#475569;margin:22px 0 10px 0;text-transform:uppercase;letter-spacing:0.04em;">
          Autres tâches à suivre (${others.length})
        </h3>
        <table style="width:100%;border-collapse:collapse;font-size:13px;color:#334155;">
          ${others
            .map((t) => {
              const poleLabel = POLE_LABELS[t.pole] || t.pole;
              return `
                <tr style="border-bottom:1px solid #e2e8f0;">
                  <td style="padding:8px 4px;">
                    <strong>${escapeHtml(t.title)}</strong>
                    <div style="font-size:11px;color:#64748b;">${escapeHtml(poleLabel)} · ${escapeHtml(t.theme || '')} · ${escapeHtml(t.status)}</div>
                  </td>
                  <td style="padding:8px 4px;text-align:right;white-space:nowrap;font-family:monospace;font-weight:600;color:#2563eb;">
                    ${formatDateFr(t.deadline)}
                  </td>
                </tr>
              `;
            })
            .join('')}
        </table>
      `
      : '';

  const subject =
    highlighted.length > 0 && highlighted[0].deadline
      ? `[7robot CDFR] Tes tâches (${sorted.length}) — prochaine deadline le ${formatDateFr(highlighted[0].deadline)}`
      : `[7robot CDFR] Récapitulatif de tes ${sorted.length} tâche(s)`;

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:0 auto;color:#0f172a;padding:12px;">
      <h2 style="color:#2563eb;margin:0 0 8px 0;">&#129302; 7robot — Tes tâches CDFR</h2>
      <p style="margin:0 0 18px 0;color:#334155;">
        Salut <strong>${escapeHtml(member.first_name)}</strong>, voici le point sur tes tâches en cours avec tes prochaines deadlines en priorité :
      </p>

      <h3 style="font-size:14px;color:#b45309;margin:0 0 10px 0;text-transform:uppercase;letter-spacing:0.04em;">
        &#128293; Prochaine(s) échéance(s)
      </h3>
      ${highlightedHtml}

      ${othersHtml}

      <p style="margin-top:24px;">
        <a href="https://7robot.github.io/suivi-cdfr/" style="display:inline-block;padding:11px 18px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">
          Ouvrir le suivi 7robot
        </a>
      </p>
      <p style="font-size:12px;color:#64748b;margin-top:20px;">
        Pense à mettre à jour tes statuts ou cocher tes tâches terminées sur le site !
      </p>
    </div>
  `;

  return { subject, html };
}

async function sendViaBrevo(
  brevoKey: string,
  senderEmail: string,
  toEmail: string,
  toName: string,
  subject: string,
  html: string
) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': brevoKey,
      'Content-Type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: '7robot — Suivi CDFR', email: senderEmail },
      to: [{ email: toEmail, name: toName }],
      subject,
      htmlContent: html,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erreur Brevo (${toEmail}) : ${errText}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Non authentifié.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const brevoKey = Deno.env.get('BREVO_API_KEY');
    const senderEmail = Deno.env.get('SENDER_EMAIL') || '7robot.n7@gmail.com';

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userErr,
    } = await userClient.auth.getUser();

    if (userErr || user?.email !== 'bureau@7robot.fr') {
      return new Response(
        JSON.stringify({ error: 'Accès réservé au Bureau.' }),
        {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    if (!brevoKey) {
      return new Response(
        JSON.stringify({
          error:
            'Secret BREVO_API_KEY manquant dans Supabase (Edge Functions > Secrets).',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const body = await req.json();
    const mode = body.mode || 'test';
    const memberId = body.memberId;

    // Charger les tâches actives pour les modes récap
    const loadActiveTasks = async () => {
      const { data: allTasks, error: tErr } = await userClient
        .from('cdfr_tasks')
        .select('*');
      if (tErr) throw new Error(tErr.message);
      return (allTasks || []).filter(
        (t: any) => t.status !== 'Terminé' && t.pole !== 'bureau'
      );
    };

    const tasksForMember = (allActive: any[], firstName: string) => {
      const target = firstName.trim().toLowerCase();
      return allActive.filter((t) =>
        extractNames(t.responsibles).some((n) => n.toLowerCase() === target)
      );
    };

    // ==================== MODE: RECAP-ALL ====================
    if (mode === 'recap-all') {
      const [{ data: members, error: mErr }, activeTasks] = await Promise.all([
        userClient.from('cdfr_members').select('*'),
        loadActiveTasks(),
      ]);
      if (mErr) throw new Error(mErr.message);

      const sent: string[] = [];
      const skipped: string[] = [];

      for (const m of members || []) {
        if (!m.email || m.mail_reminders === false) {
          skipped.push(m.first_name);
          continue;
        }
        const myTasks = tasksForMember(activeTasks, m.first_name);
        if (myTasks.length === 0) {
          skipped.push(m.first_name);
          continue;
        }
        const { subject, html } = buildRecapEmailHtml(m, myTasks);
        await sendViaBrevo(
          brevoKey,
          senderEmail,
          m.email,
          `${m.first_name} ${m.last_name || ''}`.trim(),
          subject,
          html
        );
        sent.push(`${m.first_name} (${myTasks.length})`);
      }

      return new Response(
        JSON.stringify({ ok: true, sentCount: sent.length, sent, skipped }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // ==================== MODE: TEST OU RECAP-ONE ====================
    const { data: member, error: memErr } = await userClient
      .from('cdfr_members')
      .select('*')
      .eq('id', memberId)
      .single();

    if (memErr || !member) {
      return new Response(JSON.stringify({ error: 'Membre introuvable.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!member.email) {
      return new Response(
        JSON.stringify({
          error: 'Aucune adresse mail renseignée pour ce membre.',
        }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    if (mode === 'recap-one') {
      const activeTasks = await loadActiveTasks();
      const myTasks = tasksForMember(activeTasks, member.first_name);
      if (myTasks.length === 0) {
        return new Response(
          JSON.stringify({
            error: `${member.first_name} n'a aucune tâche active assignée.`,
          }),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
      const { subject, html } = buildRecapEmailHtml(member, myTasks);
      await sendViaBrevo(
        brevoKey,
        senderEmail,
        member.email,
        `${member.first_name} ${member.last_name || ''}`.trim(),
        subject,
        html
      );
      return new Response(
        JSON.stringify({ ok: true, to: member.email, count: myTasks.length }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Mode 'test' par défaut
    const testHtml = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">
        <h2 style="color:#2563eb;">&#129302; 7robot — Mail de test (Suivi CDFR)</h2>
        <p>Salut <strong>${escapeHtml(member.first_name)}</strong>,</p>
        <p>Ceci est un <strong>mail de test</strong> envoyé depuis l'annuaire 7robot pour vérifier que tu reçois bien les rappels de deadlines.</p>
        <p style="margin-top:20px;">
          <a href="https://7robot.github.io/suivi-cdfr/" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">
            Ouvrir le suivi 7robot
          </a>
        </p>
      </div>
    `;

    await sendViaBrevo(
      brevoKey,
      senderEmail,
      member.email,
      `${member.first_name} ${member.last_name || ''}`.trim(),
      '[7robot CDFR] Test des rappels de deadlines',
      testHtml
    );

    return new Response(JSON.stringify({ ok: true, to: member.email }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
