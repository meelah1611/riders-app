// Supabase Edge Function: send-push
// Sends closed-app Firebase Cloud Messaging (FCM HTTP v1) push notifications
// for RIDERS (mv.riders.app) and RIDERS Admin (mv.riders.admin).
//
// Required Supabase Secret:
//   FCM_SERVICE_ACCOUNT_JSON  -> Full JSON contents of your Firebase Service Account key
//
// Automatically provided by Supabase runtime:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return crypto.subtle.importKey(
    'pkcs8',
    bytes.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  const key = await importPrivateKey(sa.private_key);
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  if (!res.ok) throw new Error('OAuth token error: ' + (await res.text()));
  const json = await res.json();
  return json.access_token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      },
    });
  }

  try {
    const rawSa = Deno.env.get('FCM_SERVICE_ACCOUNT_JSON');
    if (!rawSa) {
      return new Response(JSON.stringify({ error: 'Missing FCM_SERVICE_ACCOUNT_JSON secret' }), { status: 500 });
    }
    const sa: ServiceAccount = JSON.parse(rawSa);
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const payload = await req.json();
    let title = payload.title || '';
    let body = payload.body || '';
    let targetApp: 'admin' | 'riders' | 'both' = payload.app_kind || 'admin';
    const targetUserIds = new Set<string>(payload.user_id ? [payload.user_id] : []);

    // Handle Supabase Database Webhook format
    if (payload.table && payload.record) {
      const rec = payload.record;
      const old = payload.old_record || {};
      const ev = payload.type;

      if (payload.table === 'profiles' && ev === 'INSERT') {
        targetApp = 'admin';
        const role = rec.active_mode === 'owner' ? 'Bike Owner' : 'Rider';
        title = `New ${role} Registered`;
        body = `${rec.display_name || 'New user'} is pending verification.`;
      } else if (payload.table === 'profiles' && ev === 'UPDATE' && rec.verification_status !== old.verification_status) {
        targetApp = 'riders';
        targetUserIds.add(rec.id);
        title = `Account ${String(rec.verification_status || 'updated').toUpperCase()}`;
        body = rec.verification_status === 'approved'
          ? 'Your RIDERS account is verified! You now have full access.'
          : `Your verification status is now: ${rec.verification_status}.`;
      } else if (payload.table === 'motorcycles' && ev === 'INSERT') {
        targetApp = 'admin';
        title = 'New Bike Submitted';
        body = `${rec.title || 'Motorcycle'}${rec.plate_number ? ' (' + rec.plate_number + ')' : ''} awaiting approval.`;
      } else if (payload.table === 'motorcycles' && ev === 'UPDATE' && rec.status !== old.status) {
        targetApp = 'riders';
        if (rec.owner_id) targetUserIds.add(rec.owner_id);
        title = `Bike ${String(rec.status || 'updated').toUpperCase()}`;
        body = `${rec.title || 'Your bike'} status is now ${rec.status}.`;
      } else if (payload.table === 'bookings' && ev === 'INSERT') {
        targetApp = 'both';
        if (rec.owner_id) targetUserIds.add(rec.owner_id);
        title = 'New Booking Request';
        body = `Booking #${String(rec.id || '').slice(0, 6).toUpperCase()} has been created.`;
      } else if (payload.table === 'bookings' && ev === 'UPDATE' && rec.status !== old.status) {
        targetApp = 'both';
        if (rec.owner_id) targetUserIds.add(rec.owner_id);
        if (rec.renter_id) targetUserIds.add(rec.renter_id);
        title = 'Booking Updated';
        body = `Booking #${String(rec.id || '').slice(0, 6).toUpperCase()} is now ${rec.status}.`;
      } else if (payload.table === 'booking_messages' && ev === 'INSERT') {
        targetApp = 'riders';
        const { data: bk } = await supabase
          .from('bookings')
          .select('renter_id, owner_id')
          .eq('id', rec.booking_id)
          .maybeSingle();
        if (bk) {
          if (bk.renter_id && bk.renter_id !== rec.sender_id) targetUserIds.add(bk.renter_id);
          if (bk.owner_id && bk.owner_id !== rec.sender_id) targetUserIds.add(bk.owner_id);
        }
        title = 'New Booking Message';
        body = String(rec.message || rec.body || 'Tap to view chat.').slice(0, 120);
      } else {
        return new Response(JSON.stringify({ skipped: true }), { status: 200 });
      }
    }

    if (!title) {
      return new Response(JSON.stringify({ skipped: true, reason: 'No notification content' }), { status: 200 });
    }

    // Query matching FCM tokens
    const tokensSet = new Set<string>();
    if (targetApp === 'admin' || targetApp === 'both') {
      const { data: admTokens } = await supabase
        .from('device_push_tokens')
        .select('token')
        .eq('app_kind', 'admin');
      (admTokens || []).forEach(r => tokensSet.add(r.token));
    }
    if ((targetApp === 'riders' || targetApp === 'both') && targetUserIds.size > 0) {
      const { data: usrTokens } = await supabase
        .from('device_push_tokens')
        .select('token')
        .eq('app_kind', 'riders')
        .in('user_id', Array.from(targetUserIds));
      (usrTokens || []).forEach(r => tokensSet.add(r.token));
    }

    const tokens = Array.from(tokensSet);
    if (!tokens.length) {
      return new Response(JSON.stringify({ sent: 0, reason: 'No registered tokens' }), { status: 200 });
    }

    const accessToken = await getAccessToken(sa);
    const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;

    let sent = 0;
    const staleTokens: string[] = [];

    for (const token of tokens) {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title, body },
            android: {
              priority: 'high',
              notification: { sound: 'default', channel_id: 'default' },
            },
          },
        }),
      });
      if (res.ok) {
        sent++;
      } else {
        const errText = await res.text();
        if (errText.includes('UNREGISTERED') || errText.includes('NOT_FOUND')) {
          staleTokens.push(token);
        }
      }
    }

    if (staleTokens.length) {
      await supabase.from('device_push_tokens').delete().in('token', staleTokens);
    }

    return new Response(JSON.stringify({ sent, total: tokens.length, pruned: staleTokens.length }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
