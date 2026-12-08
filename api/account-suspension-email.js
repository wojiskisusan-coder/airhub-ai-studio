import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let cachedJwks = null;
let cachedJwksExpiresAt = 0;

function readProjectId() {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed.projectId === 'string' ? parsed.projectId : '';
  } catch {
    return '';
  }
}

function fromBase64Url(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function fetchSecureTokenCerts(forceRefresh) {
  if (!forceRefresh && cachedJwks && Date.now() < cachedJwksExpiresAt) {
    return cachedJwks;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google JWKS (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const ttlSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 300;
  const certs = await resp.json();
  cachedJwks = new Map(Object.entries(certs));
  cachedJwksExpiresAt = Date.now() + ttlSec * 1000;
  return cachedJwks;
}

async function verifyBearerToken(authHeader) {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Missing Authorization Bearer token' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Malformed JWT' };
  }

  let header;
  let payload;
  try {
    header = JSON.parse(fromBase64Url(parts[0]).toString('utf8'));
    payload = JSON.parse(fromBase64Url(parts[1]).toString('utf8'));
  } catch {
    return { ok: false, status: 401, error: 'Invalid JWT encoding' };
  }

  const projectId = readProjectId();
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    header.alg !== 'RS256' ||
    !header.kid ||
    !projectId ||
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== 'string' ||
    !payload.sub
  ) {
    return { ok: false, status: 403, error: 'Token project or subject mismatch' };
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { ok: false, status: 401, error: 'Authentication token expired' };
  }

  try {
    let certs = await fetchSecureTokenCerts(false);
    let certPem = certs.get(header.kid);
    if (!certPem) {
      certs = await fetchSecureTokenCerts(true);
      certPem = certs.get(header.kid);
    }
    if (!certPem) {
      return { ok: false, status: 401, error: 'Unknown signing key' };
    }
    const validSig = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${parts[0]}.${parts[1]}`),
      certPem,
      fromBase64Url(parts[2])
    );
    if (!validSig) {
      return { ok: false, status: 401, error: 'Invalid JWT signature' };
    }
  } catch (err) {
    console.error('[suspension-email] Token verification failed:', err);
    return { ok: false, status: 503, error: 'Token verification temporarily unavailable' };
  }

  return {
    ok: true,
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: Boolean(payload.email_verified),
    isAnonymous: payload.firebase?.sign_in_provider === 'anonymous',
  };
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.end(JSON.stringify(data));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const auth = await verifyBearerToken(req.headers.authorization);
  if (!auth.ok) {
    sendJson(res, auth.status, { error: auth.error });
    return;
  }

  if (auth.isAnonymous || !auth.email || !auth.emailVerified) {
    sendJson(res, 200, { ok: true, sent: false, reason: 'no_verified_email' });
    return;
  }

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const mailFrom = (process.env.MAIL_FROM || 'AirHub Security <onboarding@resend.dev>').trim();

  if (!resendApiKey) {
    sendJson(res, 200, { ok: true, sent: false, reason: 'email_provider_not_configured' });
    return;
  }

  let displayName = 'AirHub Member';
  try {
    if (req.body && typeof req.body === 'object' && typeof req.body.displayName === 'string') {
      displayName = req.body.displayName.trim().slice(0, 60) || displayName;
    } else {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      if (chunks.length > 0) {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (typeof parsed.displayName === 'string' && parsed.displayName.trim()) {
          displayName = parsed.displayName.trim().slice(0, 60);
        }
      }
    }
  } catch {
    // ignore malformed optional body
  }

  try {
    const emailResp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: mailFrom,
        to: [auth.email],
        subject: 'Action Required: Your AirHub account has been suspended',
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0f172a;">
            <h2 style="margin: 0 0 12px; font-size: 20px;">Your AirHub account is suspended</h2>
            <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.6;">Hi ${displayName.replace(/[<>&"']/g, '')},</p>
            <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.6;">
              To prevent automated spam and protect verified members, all AirHub accounts must submit a mobile number for Super Admin approval within 3 days of creation.
            </p>
            <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6;">
              Because your account did not verify a phone number within 3 days, messaging and calling have been temporarily suspended. Sign in to AirHub and submit your mobile number for administrator approval to restore full access.
            </p>
            <p style="margin: 0; font-size: 12px; color: #64748b;">AirHub Account Security</p>
          </div>
        `,
        text: `Hi ${displayName},\n\nYour AirHub account has been temporarily suspended because no mobile number was approved within 3 days.\n\nSign in to AirHub and submit your mobile number for Super Admin approval to restore full messaging and calling access.\n\nAirHub Account Security`,
      }),
    });

    if (!emailResp.ok) {
      const detail = await emailResp.text().catch(() => '');
      console.error('[suspension-email] Resend returned error:', emailResp.status, detail);
      sendJson(res, 200, { ok: true, sent: false, reason: 'email_dispatch_failed' });
      return;
    }

    sendJson(res, 200, { ok: true, sent: true });
  } catch (err) {
    console.error('[suspension-email] Dispatch error:', err);
    sendJson(res, 200, { ok: true, sent: false, reason: 'email_dispatch_error' });
  }
}
