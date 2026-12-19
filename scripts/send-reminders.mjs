// =============================================================================
// Envoyeur automatique de rappels de deadlines 7robot (J-14, J-7, J-3, J-1)
// Exécuté chaque matin par GitHub Actions (zéro dépendance externe)
// =============================================================================

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BREVO_API_KEY = process.env.BREVO_API_KEY;
const SENDER_EMAIL = process.env.SENDER_EMAIL || '7robot.n7@gmail.com';
const SENDER_NAME = process.env.SENDER_NAME || '7robot — Suivi CDFR';
const SITE_URL = process.env.SITE_URL || 'https://7robot.github.io/suivi-cdfr/';

const REMINDER_DAYS = new Set([14, 7, 3, 1]);

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !BREVO_API_KEY) {
  console.error(
    'Variables manquantes : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BREVO_API_KEY.'
  );
  process.exit(1);
}

function extractNames(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[,/]|\bet\b/i)
    .map((s) => s.replaceAll('?', '').trim())
    .filter((s) => s.length > 1);
}

function getDaysUntilParis(dateStr) {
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

function formatDateFr(dateStr) {
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

function delayLabel(days) {
  if (days === 1) return 'demain (J-1)';
  if (days === 3) return 'dans 3 jours (J-3)';
  if (days === 7) return 'dans 1 semaine (J-7)';
  if (days === 14) return 'dans 2 semaines (J-14)';
  return `dans ${days} jours`;
}

async function fetchSupabase(table) {
  const isNewSecretKey = SUPABASE_SERVICE_ROLE_KEY.startsWith('sb_secret_');
  const headers = isNewSecretKey
    ? { apikey: SUPABASE_SERVICE_ROLE_KEY }
    : {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*`, {
    headers,
  });
  if (!res.ok) {
    throw new Error(`Erreur Supabase (${table}): ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function sendBrevoEmail({ toEmail, toName, subject, html }) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': BREVO_API_KEY,
      'Content-Type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: { name: SENDER_NAME, email: SENDER_EMAIL },
      to: [{ email: toEmail, name: toName }],
      subject,
      htmlContent: html,
    }),
  });
  if (!res.ok) {
    throw new Error(`Erreur Brevo (${toEmail}): ${res.status} ${await res.text()}`);
  }
}

async function main() {
  const [tasks, members] = await Promise.all([
    fetchSupabase('cdfr_tasks'),
    fetchSupabase('cdfr_members'),
  ]);

  const activeMembersByName = new Map();
  for (const m of members) {
    if (m.mail_reminders === false) continue;
    if (!m.email || !m.first_name) continue;
    activeMembersByName.set(m.first_name.trim().toLowerCase(), m);
  }

  // Regrouper les tâches à rappeler par membre
  const remindersByMember = new Map();

  for (const t of tasks) {
    if (t.status === 'Terminé' || !t.deadline) continue;
    const days = getDaysUntilParis(t.deadline);
    if (!REMINDER_DAYS.has(days)) continue;

    const responsibles = extractNames(t.responsibles);
    for (const name of responsibles) {
      const member = activeMembersByName.get(name.toLowerCase());
      if (!member) continue;
      if (!remindersByMember.has(member.id)) {
        remindersByMember.set(member.id, { member, items: [] });
      }
      remindersByMember.get(member.id).items.push({ task: t, days });
    }
  }

  if (remindersByMember.size === 0) {
    console.log('Aucun rappel de deadline à envoyer aujourd’hui.');
    return;
  }

  for (const { member, items } of remindersByMember.values()) {
    items.sort((a, b) => a.days - b.days);
    const minDays = items[0].days;
    const subject =
      items.length === 1
        ? `[7robot CDFR] Rappel : « ${items[0].task.title} » — échéance ${delayLabel(minDays)}`
        : `[7robot CDFR] Rappel : ${items.length} deadlines proches (dès ${delayLabel(minDays)})`;

    const listHtml = items
      .map(
        ({ task, days }) => `
        <li style="margin-bottom:10px;">
          <strong>${task.title}</strong> — <span style="color:#d97706;font-weight:700;">${delayLabel(days)}</span>
          (le ${formatDateFr(task.deadline)})<br/>
          <span style="color:#475569;font-size:13px;">
            Statut actuel : ${task.status}${task.referent_2a ? ` · Référent 2A : ${task.referent_2a}` : ''}
          </span>
        </li>`
      )
      .join('');

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">
        <h2 style="color:#2563eb;">7robot — Rappel de deadline CDFR</h2>
        <p>Salut <strong>${member.first_name}</strong>,</p>
        <p>Petit rappel automatique pour tes tâches dont la date limite approche :</p>
        <ul style="padding-left:18px;">${listHtml}</ul>
        <p style="margin-top:20px;">
          <a href="${SITE_URL}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">
            Ouvrir le suivi 7robot
          </a>
        </p>
        <p style="font-size:12px;color:#64748b;margin-top:24px;">
          Tu peux demander au Bureau de désactiver ces rappels automatiques sur ta fiche si besoin.
        </p>
      </div>
    `;

    await sendBrevoEmail({
      toEmail: member.email,
      toName: `${member.first_name} ${member.last_name || ''}`.trim(),
      subject,
      html,
    });
    console.log(`Mail envoyé à ${member.first_name} (${member.email}) — ${items.length} tâche(s).`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
