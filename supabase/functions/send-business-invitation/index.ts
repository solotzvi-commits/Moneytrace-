import { createClient } from 'npm:@supabase/supabase-js@2'

const APP_URL = 'https://solotzvi-commits.github.io/Moneytrace-/'
const APP_SENDER_EMAIL = 'solotzvi@gmail.com'
const allowedOrigins = new Set([
  'https://solotzvi-commits.github.io',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
])
const corsHeadersFor = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-google-access-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
})
const json = (
  body: Record<string, unknown>,
  status = 200,
  origin: string | null = null,
  extraHeaders: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeadersFor(origin), 'Content-Type': 'application/json', ...extraHeaders },
  })
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!))
const validId = (value: unknown) =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const base64 = (value: string) => {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
const base64Url = (value: string) => base64(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin')
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeadersFor(origin) })
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, origin)
  if (origin && !allowedOrigins.has(origin)) return json({ error: 'Origin is not allowed.' }, 403, origin)

  const authorization = request.headers.get('authorization')
  const googleAccessToken = request.headers.get('x-google-access-token')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!authorization || !supabaseUrl || !anonKey) return json({ error: 'Sign in to send this invitation.' }, 401, origin)
  if (!googleAccessToken) return json({ error: 'Approve Google permission to send email from the MONEYTRACE account.' }, 401, origin)

  let body: { invitation_id?: unknown }
  try { body = await request.json() } catch { return json({ error: 'Invalid request.' }, 400, origin) }
  if (!validId(body.invitation_id)) return json({ error: 'A valid invitation is required.' }, 400, origin)

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  })
  const { data: userResult, error: authError } = await supabase.auth.getUser()
  if (authError || !userResult.user) return json({ error: 'Your sign-in has expired. Sign in and try again.' }, 401, origin)

  const { data: invitationRows, error: invitationError } = await supabase
    .rpc('mt_get_business_invitation_email', { p_invitation_id: body.invitation_id })
  if (invitationError) {
    console.error('Invitation authorization failed', invitationError.code)
    return json({ error: 'This invitation is no longer available or you cannot send it.' }, 403, origin)
  }
  const invitation = Array.isArray(invitationRows) ? invitationRows[0] : invitationRows
  if (!invitation?.email || !invitation?.invite_token || !invitation?.business_name) {
    return json({ error: 'This invitation is no longer available.' }, 409, origin)
  }

  const googleResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${googleAccessToken}` },
  })
  if (!googleResponse.ok) return json({ error: 'Google email permission expired. Choose send email again to reconnect.' }, 401, origin)
  const googleUser = await googleResponse.json()
  if (String(googleUser.email || '').toLowerCase() !== APP_SENDER_EMAIL || googleUser.verified_email !== true) {
    return json({ error: `Connect the Google account ${APP_SENDER_EMAIL} to send this invitation.` }, 403, origin)
  }

  // Rate limit (S4): atomically claim a send slot before touching Gmail.
  // Claiming after Google sender verification means a bad/expired Google
  // token does not burn quota; a claimed attempt counts even if Gmail then
  // fails, so the limit cannot be bypassed by forcing send failures.
  const { data: claimRows, error: claimError } = await supabase
    .rpc('mt_claim_business_invitation_email_send', { p_invitation_id: body.invitation_id })
  if (claimError) {
    console.error('Invitation send claim failed', claimError.code)
    return json({ error: 'This invitation is no longer available or you cannot send it.' }, 403, origin)
  }
  const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows
  if (!claim?.claimed) {
    const retryAfter = Math.max(1, Number(claim?.retry_after_seconds) || 60)
    return json(
      {
        error: 'Too many invitation emails were sent. Please try again later.',
        code: 'invitation_rate_limited',
        retry_after_seconds: retryAfter,
        sends_remaining: Number(claim?.sends_remaining) || 0,
      },
      429,
      origin,
      { 'Retry-After': String(retryAfter) },
    )
  }

  const link = new URL(APP_URL)
  link.searchParams.set('mt_invite', invitation.invite_token)
  const safeBusiness = escapeHtml(invitation.business_name)
  const safeEmail = escapeHtml(invitation.email)
  const safeLink = escapeHtml(link.toString())
  const roleNames: Record<string, string> = {
    admin: 'Administrator', accountant: 'Accountant', bookkeeper: 'Bookkeeper', viewer: 'Viewer',
  }
  const role = roleNames[invitation.role] || 'Team member'
  const safeRole = escapeHtml(role)
  const expires = new Date(invitation.expires_at)
  const expiryText = Number.isNaN(expires.getTime()) ? '' : `This invitation expires ${expires.toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' })}.`
  const text = `You’re invited to join ${invitation.business_name} on MONEYTRACE as a ${role}. Open ${link.toString()} and sign in with ${invitation.email}; the app will add you to the workspace automatically. ${expiryText} If you weren’t expecting this invitation, ignore this email.`
  const html = `<div style="background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#142033"><div style="max-width:560px;margin:auto;background:#fff;border:1px solid #e1e7ef;border-radius:18px;padding:32px"><div style="font-size:13px;letter-spacing:2px;font-weight:700;color:#168568">MONEYTRACE</div><h1 style="font-size:24px;margin:18px 0 12px">You’re invited to join ${safeBusiness}</h1><p>You’ve been invited as a ${safeRole} to a shared business workspace.</p><p>Open MONEYTRACE and sign in with <strong>${safeEmail}</strong>. Once signed in, the app will add you to the workspace automatically.</p><p style="margin:28px 0"><a href="${safeLink}" style="background:#168568;color:#fff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:700">Open MONEYTRACE</a></p><p style="font-size:13px;color:#5d6b7e">${escapeHtml(expiryText)} If you weren’t expecting this invitation, you can ignore this email.</p></div></div>`
  const boundary = `moneytrace-${crypto.randomUUID()}`
  const subject = base64(`You're invited to ${invitation.business_name} on MONEYTRACE`)
  const mime = [
    `From: MONEYTRACE <${APP_SENDER_EMAIL}>`,
    `To: ${invitation.email}`,
    `Subject: =?UTF-8?B?${subject}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(text),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64(html),
    `--${boundary}--`,
    '',
  ].join('\r\n')

  const mailResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${googleAccessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: base64Url(mime) }),
  })
  if (!mailResponse.ok) {
    console.error('Gmail did not accept the invitation email', mailResponse.status)
    return json({ error: 'Gmail could not send the invitation. Reconnect the app Gmail account and try again.' }, 502, origin)
  }
  return json({ sent: true, email: invitation.email, sender: APP_SENDER_EMAIL }, 200, origin)
})

