const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const analytics = fs.readFileSync(require.resolve('../usage-analytics.js'), 'utf8');

test('manual transaction analytics is emitted only after the local save call', () => {
  assert.match(
    app,
    /transactions\.push\(\{id:newTransactionId\(\),description,amount,type,category,date\}\);save\(\);document\.dispatchEvent\(new CustomEvent\('mt:transaction-saved'\)\);render\(\)/
  );
  assert.match(analytics, /document\.addEventListener\('mt:transaction-saved',\(\)=>record\('transaction_created'\)\)/);
  assert.doesNotMatch(analytics, /addEventListener\('submit',[^;]*transaction_created/);
});

test('analytics ignores form submission and records the explicit successful-save event', () => {
  const documentListeners = new Map();
  const inserted = [];
  const document = {
    addEventListener(type, listener) {
      documentListeners.set(type, listener);
    },
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    }
  };
  const window = {
    mtSupabase: {
      from(table) {
        return {
          insert(row) {
            inserted.push({ table, row });
            return Promise.resolve({ error: null });
          }
        };
      }
    },
    mtUser: { id: 'test-user' },
    addEventListener() {}
  };
  const sandbox = {
    window,
    document,
    localStorage: {
      getItem() {
        return String(Date.now());
      },
      setItem() {}
    },
    console: { warn() {}, error() {} }
  };

  vm.runInNewContext(analytics, sandbox, { filename: 'usage-analytics.js' });

  // A form submission alone is not evidence that a transaction was saved.
  documentListeners.get('submit')?.({ target: { id: 'transactionForm' } });
  assert.equal(inserted.filter(x => x.row.event_name === 'transaction_created').length, 0);

  // The app emits this only after save() has completed its localStorage write.
  documentListeners.get('mt:transaction-saved')?.();
  assert.equal(inserted.filter(x => x.row.event_name === 'transaction_created').length, 1);
  assert.equal(inserted[0].table, 'app_usage_events');
  assert.equal(inserted[0].row.user_id, 'test-user');
});
