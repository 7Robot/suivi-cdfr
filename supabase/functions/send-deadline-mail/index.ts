// =============================================================================
// Supabase Edge Function : send-deadline-mail
// Permet au Bureau d'envoyer un mail de test à un membre depuis l'Annuaire.
// Déploiement :
//   supabase functions deploy send-deadline-mail
// Secrets à définir dans Supabase (Edge Functions > Secrets) :
//   BREVO_API_KEY = <votre clé API Brevo>
//   SENDER_EMAIL  = 7robot.n7@gmail.com
// =============================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
};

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
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const brevoKey = Deno.env.get('BREVO_API_KEY');
    const senderEmail = Deno.env.get('SENDER_EMAIL') || '7robot.n7@gmail.com';

    // Vérifier que l'utilisateur connecté est bien le Bureau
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

    const { memberId } = await req.json();
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { data: member, error: memErr } = await adminClient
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
        JSON.stringify({ error: 'Aucune adresse mail renseignée pour ce membre.' }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">
        <h2 style="color:#2563eb;">🤖 7robot — Mail de test (Suivi CDFR)</h2>
        <p>Salut <strong>${member.first_name}</strong>,</p>
        <p>Ceci est un <strong>mail de test</strong> envoyé depuis l'annuaire 7robot pour vérifier que tu reçois bien les rappels de deadlines.</p>
        <p>Quand tes rappels sont activés, tu recevras un rappel automatique à <strong>J-14, J-7, J-3 et J-1</strong> avant tes deadlines.</p>
        <p style="margin-top:20px;">
          <a href="https://7robot.github.io/suivi-cdfr/" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">
            Ouvrir le suivi 7robot
          </a>
        </p>
      </div>
    `;

    const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoKey,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: '7robot — Suivi CDFR', email: senderEmail },
        to: [
          {
            email: member.email,
            name: `${member.first_name} ${member.last_name || ''}`.trim(),
          },
        ],
        subject: `[7robot CDFR] Test des rappels de deadlines`,
        htmlContent: html,
      }),
    });

    if (!brevoRes.ok) {
      const errText = await brevoRes.text();
      return new Response(
        JSON.stringify({ error: `Erreur Brevo : ${errText}` }),
        {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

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
