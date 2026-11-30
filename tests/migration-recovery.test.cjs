const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const migrationsDir = path.join(root, 'supabase', 'migrations');
const configPath = path.join(root, 'supabase', 'config.jsonc');
const workflowPath = path.join(root, '.github', 'workflows', 'database-migrations.yml');

test('all production migration versions have a same-version source file', () => {
  const files = fs.readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort();
  const required = [
    '202611060001_business_accounting.sql',
    '20261108000000_personal_data_foundation.sql',
    '20261108230538_revoke_public_execution_rls_auto_enable.sql',
    '20261109002219_add_user_financial_settings_sync.sql',
    '20261109175925_business_workspace_cloud_sync.sql',
    '20261109180011_business_workspace_rls_writes.sql',
    '20261109202702_optimize_rls_auth_policy_initplans.sql'
  ];
  for (const filename of required) assert.ok(files.includes(filename), `Missing migration source: ${filename}`);
  assert.ok(!files.includes('202611090001_business_workspace_cloud_sync.sql'));
  assert.ok(!files.includes('202611090002_business_workspace_rls_writes.sql'));

  const versions = files.map(name => name.match(/^(\d+)_/)?.[1]);
  assert.ok(versions.every(Boolean), 'Every migration filename must begin with a version');
  assert.equal(new Set(versions).size, versions.length, 'Migration versions must be unique');
  assert.deepEqual(versions, [...versions].sort(), 'Migration filenames must be in version order');
});

test('local Supabase config runs migrations without seeding fixture or production data', () => {
  const config = fs.readFileSync(configPath, 'utf8');
  assert.match(config, /"project_id":\s*"moneytrace-local"/);
  const migrations = config.match(/"migrations":\s*\{([\s\S]*?)\n\s*\}/)?.[1] || '';
  const seed = config.match(/"seed":\s*\{([\s\S]*?)\n\s*\}/)?.[1] || '';
  assert.match(migrations, /"enabled":\s*true/);
  assert.match(seed, /"enabled":\s*false/);
});

test('reconstructed migrations disclose provenance instead of claiming original SQL recovery', () => {
  for (const filename of [
    '20261108000000_personal_data_foundation.sql',
    '20261108230538_revoke_public_execution_rls_auto_enable.sql',
    '20261109002219_add_user_financial_settings_sync.sql'
  ]) {
    const sql = fs.readFileSync(path.join(migrationsDir, filename), 'utf8');
    assert.match(sql, /PROVENANCE/i, filename);
    assert.match(sql, /reconstructed-equivalent/i, filename);
  }
});

test('database CI resets and tests only the isolated local project', () => {
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  assert.match(workflow, /supabase\/setup-cli@v3/);
  assert.match(workflow, /version: 3\.4\.0/);
  assert.match(workflow, /supabase db start/);
  assert.match(workflow, /supabase db reset --local --no-seed/);
  assert.match(workflow, /supabase test db --local/);
  assert.doesNotMatch(workflow, /--remote|SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD/);
});
