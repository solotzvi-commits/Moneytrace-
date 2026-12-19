const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const features = read('features.js');
const businessMode = read('business-mode.js');
const businessSections = read('business-render-sections.js');
const indexHtml = read('index.html');
const backup = require('../backup-restore.js');

test('budget and savings renderers escape category-derived strings (H1)', () => {
  assert.match(features, /userContent\(x\.cat\)/);
  assert.match(features, /userContent\(cat\)/);
  assert.match(features, /data-cat="\$\{esc\(cat\)\}"/);
  assert.doesNotMatch(features, /<b>\$\{x\.cat\}<\/b>/);
  assert.doesNotMatch(features, /<b>\$\{cat\}<\/b>/);
  assert.doesNotMatch(features, /data-cat="\$\{cat\}"/);
  assert.match(features, /esc\(x\.name\)/);
  assert.match(features, /esc\(x\.suggestion\)/);
  assert.doesNotMatch(features, /<b>\$\{x\.name\}<\/b>/);
  assert.doesNotMatch(features, /<span>\$\{x\.name\}</);
  assert.doesNotMatch(features, /\$\{x\.suggestion\}/);
  assert.match(features, /value="\$\{Number\(g\.saved\)\|\|0\}"/);
});

test('business renderers coerce numeric-looking workspace fields (H1)', () => {
  assert.match(businessSections, /Number\(x\.stock\)\|\|0/);
  assert.match(businessSections, /value="\$\{Number\(profile\.vat\)\|\|0\}"/);
  assert.match(businessSections, /Number\(x\.hours\)\|\|0/);
  assert.match(businessSections, /Number\(x\.amount\)\|\|0\} יחידות/);
  assert.doesNotMatch(businessSections, /מלאי: \$\{x\.stock\}/);
  assert.doesNotMatch(businessSections, /value="\$\{profile\.vat\}"/);
  assert.doesNotMatch(businessSections, /\$\{x\.hours\} שעות/);
  assert.doesNotMatch(businessMode, /<td>'\+a\.code\+'<\/td>/);
});

test('backup restore rejects markup in budget and transaction categories', () => {
  const payload = '<img src=x onerror=alert(1)>';
  assert.throws(() => backup.parse({
    format: backup.FORMAT, version: backup.VERSION,
    data: { storage: { moneytrace_budgets_v1: { '2026-12': { [payload]: 500 } } } }
  }, 'local'), /invalid budget value/i);
  assert.throws(() => backup.parse({
    format: backup.FORMAT, version: backup.VERSION,
    data: { storage: { moneytrace_transactions_v1: [{
      id: '1', description: 'Test', category: payload,
      date: '2026-12-01', type: 'expense', amount: 10
    }] } }
  }, 'local'), /invalid transaction/i);
});

test('backup restore still accepts legitimate Hebrew category names', () => {
  const parsed = backup.parse({
    format: backup.FORMAT, version: backup.VERSION,
    data: { storage: {
      moneytrace_budgets_v1: { '2026-12': { 'אוכל': 500, 'תחבורה ציבורית': 200 } },
      moneytrace_transactions_v1: [{
        id: '1', description: 'קניות', category: 'אוכל',
        date: '2026-12-01', type: 'expense', amount: 10
      }]
    } }
  }, 'local');
  assert.equal(parsed.storage.moneytrace_budgets_v1['2026-12']['אוכל'], 500);
});

test('CSP pins CDN scripts to exact package paths, not the whole domain (H1)', () => {
  assert.match(indexHtml, /script-src 'self' https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.105\.0 https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.105\.0\/ https:\/\/cdn\.jsdelivr\.net\/npm\/pdfjs-dist@3\.11\.174\//);
  assert.match(indexHtml, /worker-src 'self' blob: https:\/\/cdn\.jsdelivr\.net\/npm\/pdfjs-dist@3\.11\.174\//);
  assert.ok(!indexHtml.includes('https://cdn.jsdelivr.net;'), 'bare jsDelivr origin must not end a CSP directive');
  assert.ok(!indexHtml.includes('https://cdn.jsdelivr.net '), 'bare jsDelivr origin must not appear in CSP');
});

// Extract the real send function and run it against stubs so the token
// clearing behavior is tested, not just its source text.
function loadSendFunction(sendImpl) {
  const start = businessMode.indexOf('async function sendBusinessInvitationEmail');
  const end = businessMode.indexOf('async function deliverPendingBusinessInvitationEmail');
  assert.ok(start >= 0 && end > start, 'send function found');
  const store = new Map([
    ['moneytrace_google_mail_access_token_v1', 'test-token'],
    ['moneytrace_pending_invitation_email_v1', '{"invitationId":"inv-1"}']
  ]);
  const sandbox = {
    BUSINESS_INVITE_EMAIL_PENDING_KEY: 'moneytrace_pending_invitation_email_v1',
    GOOGLE_MAIL_ACCESS_TOKEN_KEY: 'moneytrace_google_mail_access_token_v1',
    sessionStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key)
    },
    sharedWorkspaceSession: { sendInvitationEmail: sendImpl },
    requestGoogleMailPermission: async () => { throw new Error('should not be called'); }
  };
  vm.createContext(sandbox);
  vm.runInContext(businessMode.slice(start, end) + '\nthis.send = sendBusinessInvitationEmail;', sandbox);
  return { send: sandbox.send, store };
}

test('Gmail token is cleared after a successful invitation send (H2)', async () => {
  const { send, store } = loadSendFunction(async () => ({ ok: true }));
  assert.equal((await send('inv-1')).sent, true);
  assert.equal(store.has('moneytrace_google_mail_access_token_v1'), false);
  assert.equal(store.has('moneytrace_pending_invitation_email_v1'), false);
});

test('Gmail token is cleared after a failed invitation send (H2)', async () => {
  const { send, store } = loadSendFunction(async () => { throw new Error('send failed'); });
  await assert.rejects(send('inv-1'), /send failed/);
  assert.equal(store.has('moneytrace_google_mail_access_token_v1'), false);
  assert.equal(store.has('moneytrace_pending_invitation_email_v1'), false);
});
