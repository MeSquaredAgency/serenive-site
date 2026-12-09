/* Serenive Beauty & Spa — the Worker behind the site.

   Static files in /public are served by Cloudflare's asset handling. This script only sees
   requests that no file answers: the two form endpoints, retired files and missing files.

     POST /api/contact     the Visit page's contact form → an email to the spa
     POST /api/newsletter  the sign-up forms → stored in KV, and an email to the spa

   Email goes out through Cloudflare Email Service (the EMAIL binding) from the sending
   subdomain mail.serenive.com.au, with the visitor's address as Reply-To so the team can
   answer from their inbox. Every submission is also written to KV, so nothing is lost if
   sending ever fails.

   Spam handling, in order: same-origin check, a honeypot field people never see, a minimum
   fill time, a Cloudflare Turnstile check, and a per-address hourly limit. Bots caught by the
   honeypot or the timer get a quiet "ok" so they learn nothing.

   Turnstile is on when the Worker has both TURNSTILE_SITE_KEY (a var in wrangler.jsonc) and
   TURNSTILE_SECRET_KEY (a Worker secret). GET /api/form-config tells the page's script which
   site key to render; with either key missing the forms work as before, without the widget.

   Retired files: a tab opened before a deploy can still ask for a photo that has since been
   renamed or removed. src/retired-assets.js maps each old address to its replacement, which
   is served in its place so the old page shows a picture instead of a broken image. */

import { RETIRED_ASSETS } from './retired-assets.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_FILL_MS = 3000;
const HOURLY_LIMIT = 6;
const KEEP_SUBMISSIONS_FOR = 60 * 60 * 24 * 90; // seconds: 90 days
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const ACTIONS = { '/api/contact': 'contact', '/api/newsletter': 'newsletter' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/form-config') {
      return json({ turnstile: turnstileOn(env) ? env.TURNSTILE_SITE_KEY : null }, 200, { 'Cache-Control': 'public, max-age=300' });
    }
    if (url.pathname === '/api/contact' || url.pathname === '/api/newsletter') {
      return handleForm(request, env, url);
    }
    return serveAsset(request, env, url);
  },
};

async function serveAsset(request, env, url) {
  const replacement = RETIRED_ASSETS[url.pathname];
  if (replacement && (request.method === 'GET' || request.method === 'HEAD')) {
    const res = await env.ASSETS.fetch(new Request(new URL(replacement, url), request));
    if (res.ok) {
      // Cache for a day, not a year, so the mapping can still be changed.
      const out = new Response(res.body, res);
      out.headers.set('Cache-Control', 'public, max-age=86400');
      return out;
    }
  }

  const res = await env.ASSETS.fetch(request);
  if (res.status === 404) {
    // Never let a browser keep a "not found" for a file address: if the file is added later,
    // the next visit should see it.
    const out = new Response(res.body, res);
    out.headers.set('Cache-Control', 'no-store');
    return out;
  }
  return res;
}

async function handleForm(request, env, url) {
  if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405, { Allow: 'POST' });

  // Only the site's own pages may post here.
  const origin = request.headers.get('Origin');
  if (!origin || new URL(origin).host !== url.host) return json({ ok: false, error: 'Forbidden' }, 403);

  const fields = await readFields(request);
  if (!fields) return json({ ok: false, error: 'Bad request' }, 400);

  // Bot checks. A filled honeypot, a missing timestamp or an instant submit gets a quiet success.
  // The timestamp is added by the page's script and the forms can only be sent through it, so a
  // post without one never came from a person using the page.
  const stamp = Number(fields.t);
  if (fields.website || !(stamp > 0) || Date.now() - stamp < MIN_FILL_MS) return json({ ok: true });

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  if (turnstileOn(env)) {
    const check = await verifyTurnstile(env, fields['cf-turnstile-response'], ip, ACTIONS[url.pathname], url.hostname);
    if (!check.ok) {
      return json({ ok: false, error: check.retry
        ? 'We couldn’t check the form just now. Please try again in a moment, or call us on 08\u00a08182\u00a04682.'
        : 'Please wait for the security check under the form to finish, then send again. If it won’t finish, call us on 08\u00a08182\u00a04682.' }, check.retry ? 503 : 400);
    }
  }

  if (await overLimit(env.FORMS, ip)) {
    return json({ ok: false, error: 'Too many messages from this connection. Please try again in an hour, or call us.' }, 429);
  }

  const email = String(fields.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ ok: false, error: 'Please check the email address.' }, 400);

  const when = new Date();
  const meta = { at: when.toISOString(), ip, country: request.cf?.country || '', page: request.headers.get('Referer') || '' };

  if (url.pathname === '/api/contact') return contact(fields, email, meta, env);
  return newsletter(email, meta, env);
}

async function contact(fields, email, meta, env) {
  const name = clean(fields.name, 100);
  const phone = clean(fields.phone, 40);
  const message = clean(fields.message, 5000);
  if (!name || !message) return json({ ok: false, error: 'Please add your name and a message.' }, 400);

  const record = { kind: 'contact', name, email, phone, message, ...meta };
  const key = `contact:${meta.at}:${rand()}`;
  await env.FORMS.put(key, JSON.stringify(record), { expirationTtl: KEEP_SUBMISSIONS_FOR });

  const lines = [
    `Name: ${name}`,
    `Email: ${email}`,
    phone ? `Phone: ${phone}` : null,
    '',
    message,
    '',
    '—',
    `Sent from the website contact form on ${pretty(meta.at)}${meta.page ? ` (${meta.page})` : ''}.`,
    'Reply to this email to answer them.',
  ].filter((l) => l !== null);

  const sent = await send(env, {
    to: env.CONTACT_TO,
    replyTo: { email, name },
    subject: `Website enquiry from ${name}`,
    text: lines.join('\n'),
    html: htmlMail('Website enquiry', [
      row('Name', name), row('Email', `<a href="mailto:${esc(email)}">${esc(email)}</a>`), phone ? row('Phone', phone) : '',
      `<p style="margin:20px 0 0;white-space:pre-wrap">${esc(message)}</p>`,
    ], `Sent from the website contact form on ${esc(pretty(meta.at))}. Reply to this email to answer ${esc(name)}.`),
  });

  if (!sent) return json({ ok: false, error: 'We couldn’t send your message just now. Please try again, or call us on 08\u00a08182\u00a04682.' }, 502);
  return json({ ok: true });
}

async function newsletter(email, meta, env) {
  const key = `subscriber:${email}`;
  const existing = await env.FORMS.get(key);
  if (!existing) {
    await env.FORMS.put(key, JSON.stringify({ kind: 'subscriber', email, ...meta }));
    await send(env, {
      to: env.CONTACT_TO,
      subject: `New newsletter sign-up: ${email}`,
      text: `${email} joined the Serenive community from the website on ${pretty(meta.at)}${meta.page ? ` (${meta.page})` : ''}.\n\nThe full list is kept in the site's KV store (serenive-site-forms) and can be exported at any time.`,
      html: htmlMail('New newsletter sign-up', [row('Email', `<a href="mailto:${esc(email)}">${esc(email)}</a>`), row('When', esc(pretty(meta.at)))],
        'The full list is kept in the site’s KV store (serenive-site-forms) and can be exported at any time.'),
    });
  }
  return json({ ok: true });
}

/* ---- Turnstile ---- */

function turnstileOn(env) {
  return Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);
}

// Asks Cloudflare whether the token is real, unused, for this site and for this form.
// Returns { ok } or { ok: false, retry } where retry means Cloudflare couldn't be reached.
async function verifyTurnstile(env, token, ip, action, hostname) {
  token = String(token || '');
  if (!token || token.length > 2048) return { ok: false };
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET_KEY);
  body.append('response', token);
  if (ip !== 'unknown') body.append('remoteip', ip);
  body.append('idempotency_key', crypto.randomUUID());
  let result;
  for (let attempt = 0; attempt < 2 && !result; attempt++) {
    try {
      const res = await fetch(SITEVERIFY, { method: 'POST', body });
      if (res.ok) result = await res.json();
    } catch (e) {
      console.error('Turnstile siteverify failed', e.message);
    }
  }
  if (!result) return { ok: false, retry: true };
  if (!result.success) {
    console.log('Turnstile rejected', JSON.stringify(result['error-codes'] || []));
    return { ok: false, retry: (result['error-codes'] || []).includes('internal-error') };
  }
  // Test keys answer with action and hostname set to their own values, so only compare real ones.
  const testKey = String(env.TURNSTILE_SITE_KEY).startsWith('1x0000');
  if (!testKey && (result.action !== action || result.hostname !== hostname)) {
    console.log('Turnstile mismatch', result.action, result.hostname);
    return { ok: false };
  }
  return { ok: true };
}

/* ---- helpers ---- */

async function readFields(request) {
  const type = request.headers.get('Content-Type') || '';
  try {
    if (type.includes('application/json')) return await request.json();
    const form = await request.formData();
    const out = {};
    for (const [k, v] of form.entries()) if (typeof v === 'string') out[k] = v;
    return out;
  } catch {
    return null;
  }
}

async function overLimit(kv, ip) {
  const key = `rl:${ip}`;
  const count = Number((await kv.get(key)) || 0) + 1;
  await kv.put(key, String(count), { expirationTtl: 3600 });
  return count > HOURLY_LIMIT;
}

async function send(env, message) {
  try {
    await env.EMAIL.send({ from: { email: env.FROM_ADDRESS, name: env.FROM_NAME }, ...message });
    return true;
  } catch (e) {
    console.error('Email send failed', e.code, e.message);
    return false;
  }
}

function clean(value, max) {
  return String(value || '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}
function rand() {
  return Math.random().toString(36).slice(2, 8);
}
function pretty(iso) {
  return new Date(iso).toLocaleString('en-AU', { timeZone: 'Australia/Adelaide', dateStyle: 'medium', timeStyle: 'short' });
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function row(label, value) {
  return `<p style="margin:0 0 6px"><span style="color:#5c6b58">${label}:</span> ${value}</p>`;
}
function htmlMail(title, parts, footer) {
  return `<!doctype html><html><body style="margin:0;background:#f9f5ee;font-family:Helvetica,Arial,sans-serif;color:#2f4a3b">
<div style="max-width:560px;margin:0 auto;padding:32px 24px">
<p style="margin:0 0 4px;font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:#7a6136">Serenive website</p>
<h1 style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-weight:400;font-size:26px">${title}</h1>
${parts.join('')}
<hr style="border:0;border-top:1px solid #d4b07a;margin:28px 0 12px">
<p style="margin:0;font-size:13px;color:#5c6b58">${footer}</p>
</div></body></html>`;
}
function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}
