const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const helpers = require('../business-ui-helpers.js');
const forms = require('../business-forms.js');

test('business UI helpers escape user content and label team roles', () => {
  assert.equal(helpers.esc('<b>"x"</b>'), '&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
  assert.match(helpers.userContent('<script>'), /data-mt-user-content/);
  assert.equal(helpers.userContent('<script>').includes('<script>'), false);
  assert.equal(helpers.teamRoleLabel('admin'), 'מנהל');
  assert.equal(helpers.teamDate(''), '—');
  assert.equal(helpers.sum([1, 2, 3], x => x * 2), 12);
  assert.match(helpers.listRows([], 'אין', x => x), /business-empty/);
});

test('team management permission helpers mirror server rules', () => {
  assert.equal(helpers.canManageTeamMember('owner', { role: 'admin', userId: '2' }, '1'), true);
  assert.equal(helpers.canManageTeamMember('admin', { role: 'admin', userId: '2' }, '1'), false);
  assert.equal(helpers.canManageTeamMember('admin', { role: 'viewer', userId: '2' }, '1'), true);
  assert.equal(helpers.canManageTeamMember('owner', { role: 'owner', userId: '2' }, '1'), false);
  assert.equal(helpers.canManageTeamMember('owner', { role: 'viewer', userId: '1' }, '1'), false);
  assert.deepEqual(helpers.teamMemberRoleOptions('admin').map(([r]) => r), ['accountant', 'bookkeeper', 'viewer']);
  assert.deepEqual(helpers.teamMemberRoleOptions('owner').map(([r]) => r), ['admin', 'accountant', 'bookkeeper', 'viewer']);
});

test('invitation rate-limit error message is preserved', () => {
  assert.match(
    helpers.invitationEmailErrorMessage({ code: 'invitation_rate_limited', retryAfterSeconds: 300 }),
    /נשלחו יותר מדי הזמנות\. נסה שוב בעוד 5 דקות\./
  );
  assert.equal(helpers.invitationEmailErrorMessage(new Error('boom')), 'boom');
});

test('business catalog and forms render with escaped, dated defaults', () => {
  assert.ok(forms.TYPES.retail.modules.includes('inventory'));
  assert.ok(forms.MODULES.some(([key]) => key === 'accounting'));
  assert.deepEqual(forms.blank().customers, []);
  assert.match(forms.onboarding(), /id="bizSetup"/);
  assert.match(forms.customerForm(), /id="bizCustomer"/);
  assert.match(forms.invoiceForm(), new RegExp(`value="${helpers.today()}"`));
});

test('section renderers read live state through getters and escape names', () => {
  global.window = { MTBusinessAccounting: require('../business-accounting-core.js') };
  delete require.cache[require.resolve('../business-render-sections.js')];
  const sections = require('../business-render-sections.js');
  let data = {
    customers: [{ id: '1', name: '<b>x</b>', kind: 'business' }],
    suppliers: [], supplierBills: [],
    products: [{ id: '3', name: 'P', stock: 1, reorder: 3, cost: 5, price: 9 }],
    invoices: [], entries: [], staff: [], special: [],
  };
  const profile = { name: 'Biz', type: 'retail', vat: 18, modules: [] };
  const renderers = sections.create({
    getData: () => data,
    getProfile: () => profile,
    money: n => '₪' + n,
    monthTotals: () => ({ inc: 0, out: 0, net: 0 }),
  });
  for (const [name, render] of Object.entries(renderers)) {
    assert.equal(typeof render(), 'string', name);
    assert.ok(render().length > 0, name);
  }
  assert.doesNotMatch(renderers.renderCustomers(), /<b>x<\/b>/);
  data = { ...data, products: [] };
  assert.doesNotMatch(renderers.renderInventory(), /שווי מלאי לפי עלות: ₪5/);
});

test('feature loader and service worker include split modules before business-mode', () => {
  const loader = fs.readFileSync(path.join(root, 'js/runtime/feature-loader.js'), 'utf8');
  const worker = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const file of ['business-ui-helpers.js', 'business-forms.js', 'business-render-sections.js']) {
    assert.ok(loader.indexOf(file) > -1 && loader.indexOf(file) < loader.indexOf('business-mode.js'), file);
    assert.ok(worker.includes(`'./${file}'`), file);
  }
  assert.ok(Number(worker.match(/moneytrace-release-v(\d+)/)[1]) >= 73, 'cache at least v73');
});
