const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const migrationPath = path.join(
  root, 'supabase', 'migrations', '20261218200000_quota_abuse_caps.sql'
);
const pgtapPath = path.join(root, 'supabase', 'tests', 'quota_abuse_caps.test.sql');
const sql = fs.readFileSync(migrationPath, 'utf8');

test('quota caps migration sorts after the invitation rate-limit migration', () => {
  const files = fs.readdirSync(path.join(root, 'supabase', 'migrations'))
    .filter(name => name.endsWith('.sql')).sort();
  assert.ok(files.indexOf('20261218200000_quota_abuse_caps.sql')
    > files.indexOf('20261218150000_invitation_send_rate_limit.sql'));
});

test('quota caps are enforced without redefining any public RPC', () => {
  assert.doesNotMatch(sql, /create or replace function public\./i);
  for (const trigger of [
    'mt_transactions_quota',
    'mt_app_usage_events_quota',
    'mt_user_financial_settings_touch',
    'mt_business_members_quota',
    'mt_business_invitations_quota',
    'mt_journal_lines_quota'
  ]) {
    assert.match(sql, new RegExp(`create trigger ${trigger}\\b`), trigger);
  }
});

test('row-shape caps start NOT VALID so legacy rows cannot block rollout', () => {
  const constraints = sql.match(/add constraint \w+/g) || [];
  const notValid = sql.match(/not valid;$/gim) || [];
  assert.ok(constraints.length >= 10, `expected >=10 constraints, got ${constraints.length}`);
  assert.equal(notValid.length, constraints.length);
});

test('caps stay above legitimate client limits', () => {
  // Client invariants: description <=120, amount <=1e8, backup <=20000 rows.
  assert.match(sql, /length\(pg_catalog\.btrim\(description\)\) between 1 and 500/);
  assert.match(sql, /amount > 0 and amount <= 1000000000/);
  assert.match(sql, /limit 100000/);
  assert.match(sql, /limit 2000/);
  assert.match(sql, /pg_column_size\(settings\) <= 1048576/);
});

test('quota failures use a stable SQLSTATE and message prefix', () => {
  const raises = sql.match(/raise exception 'Quota exceeded:[^']+'/g) || [];
  assert.equal(raises.length, 7);
  assert.equal((sql.match(/errcode = '54000'/g) || []).length, raises.length);
});

test('client-writable timestamps are forced to the server clock', () => {
  assert.match(sql, /new\.created_at := pg_catalog\.now\(\)/);
  assert.match(sql, /new\.updated_at := pg_catalog\.now\(\)/);
});

test('pgTAP plan matches its assertion count', () => {
  const pgtap = fs.readFileSync(pgtapPath, 'utf8');
  const plan = Number(pgtap.match(/extensions\.plan\((\d+)\)/)?.[1]);
  const assertions = (pgtap.match(/select extensions\.(throws_ok|is|ok)\(/g) || []).length;
  assert.equal(assertions, plan);
});
