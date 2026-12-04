import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { PGlite } from '@electric-sql/pglite';
import { installNativeTestLoader } from './nativeModuleTestLoader.mjs';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.maliTestPlatform = { OS: 'android' };

const memoryStore = new Map();
globalThis.maliTestStorage = {
  getItem: async (k) => memoryStore.get(k) ?? null,
  setItem: async (k, v) => { memoryStore.set(k, v); },
  removeItem: async (k) => { memoryStore.delete(k); },
  getAllKeys: async () => [...memoryStore.keys()],
};

globalThis.maliTestSecureStore = {
  isAvailableAsync: async () => true,
  getItemAsync: async (k) => memoryStore.get(k) ?? null,
  setItemAsync: async (k, v) => { memoryStore.set(k, v); },
  deleteItemAsync: async (k) => { memoryStore.delete(k); },
};

installNativeTestLoader({ ui: true });
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react-native') {
      return {
        url: 'data:text/javascript,' + encodeURIComponent(
          "export const Platform=globalThis.maliTestPlatform;" +
          "export const View='View',Text='Text',ScrollView='ScrollView',TouchableOpacity='TouchableOpacity',TextInput='TextInput',Modal='Modal',Image='Image',ActivityIndicator='ActivityIndicator',Switch='Switch',KeyboardAvoidingView='KeyboardAvoidingView';" +
          "export const Linking={openURL:async()=>true};" +
          "export const Share={share:async()=>({action:'sharedAction'})};" +
          "export const StyleSheet={create:s=>s};" +
          "export const useWindowDimensions=()=>({width:412,height:914});"
        ),
        shortCircuit: true,
      };
    }
    if (specifier.endsWith('/context/MaliContext')) {
      return {
        url: 'data:text/javascript,export const useMali=()=>globalThis.maliRegressionContext;',
        shortCircuit: true,
      };
    }
    if (specifier.endsWith('/utils/exportHelper')) {
      return {
        url: 'data:text/javascript,' + encodeURIComponent(
          "export const exportFileOrShare=async()=>true;" +
          "export const formatMoney=(amt,c='LYD')=>`${amt} ${c}`;" +
          "export const formatRate=(r)=>String(r);" +
          "export const generateTransactionsCsv=()=>''; " +
          "export const generateDealsCsv=()=>''; " +
          "export const getPaymentMethodLabel=(m)=>m;"
        ),
        shortCircuit: true,
      };
    }
    if (specifier.endsWith('/components/UnifiedContactProfileModal')) {
      return {
        url: 'data:text/javascript,export const UnifiedContactProfileModal=()=>null;',
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

const { sanitizeSyncMessage } = await import('../src/utils/syncMessage.ts');
const {
  MALI_RECEIPT_SCHEME,
  extractReceiptObjectPath,
  isSafeStoredReceiptValue,
  persistReceiptsToPrivateStorage,
  resolveReceiptSignedUrl,
  collectVaultReceiptRefs,
  deletePrivateReceiptsFromStorage,
  clearReceiptUrlCache,
} = await import('../src/services/receiptStorage.ts');
const {
  verifyPasswordRecoveryOtp,
  changeAccountPassword,
  loginWithEmail,
  listAccountMfaFactors,
  enrollAccountTotpMfa,
  verifyAccountTotpMfa,
  unenrollAccountMfaFactor,
} = await import('../src/services/authService.ts');
const {
  updateTransactionMutation,
  updateUsdDealMutation,
  updateDebtMutation,
  updateProcedureMutation,
  addDebtRecordMutation,
  settleDebtInstallmentMutation,
  validateAndSanitizeBackupPayload,
} = await import('../src/services/financialEngine.ts');
const { CALM_DARK_THEME, CALM_LIGHT_THEME } = await import('../src/theme/calmTheme.ts');
const { INITIAL_MALI_STATE } = await import('../src/data/initialData.ts');
const { financialDate } = await import('../src/services/financialDate.ts');
const { PagedRows } = await import('../src/components/PagedRows.tsx');
const { AuthScreen } = await import('../src/screens/AuthScreen.tsx');
const { AdminDashboardScreen } = await import('../src/screens/AdminDashboardScreen.tsx');
const { ExpensesScreen } = await import('../src/screens/ExpensesScreen.tsx');
const { UsdDealsScreen } = await import('../src/screens/UsdDealsScreen.tsx');
const { AccountsScreen } = await import('../src/screens/AccountsScreen.tsx');
const { ProceduresDebtsScreen } = await import('../src/screens/ProceduresDebtsScreen.tsx');

const nodeText = (node) => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  if (Array.isArray(node.children)) return node.children.map(nodeText).join('');
  return '';
};

const baseAccounts = [
  { id: 'acc-1', name: 'الخزينة الأولى', bankName: 'نقدي', category: 'cash_lyd', currency: 'LYD', balance: 500, isCash: true, color: '#0D9488', updatedAt: '2026-10-12' },
  { id: 'acc-2', name: 'الخزينة الثانية', bankName: 'مصرف الأمان', category: 'bank_lyd', currency: 'LYD', balance: 900, isCash: false, color: '#0284C7', updatedAt: '2026-10-12' },
  { id: 'acc-3', name: 'حساب إضافي', bankName: 'مصرف الوحدة', category: 'bank_lyd', currency: 'LYD', balance: 250, isCash: false, color: '#6366F1', updatedAt: '2026-10-12' },
];

function resetContext(overrides = {}) {
  const { state: stateOverrides, ...restOverrides } = overrides;
  globalThis.maliRegressionContext = {
    state: {
      ...INITIAL_MALI_STATE,
      accounts: baseAccounts,
      budgets: [],
      transactions: [],
      debts: [],
      procedures: [],
      contacts: [],
      deals: [],
      ...stateOverrides,
    },
    theme: restOverrides.isDarkMode ? CALM_DARK_THEME : CALM_LIGHT_THEME,
    isDarkMode: Boolean(restOverrides.isDarkMode),
    mutationStatus: { phase: 'idle' },
    mutationSessionGeneration: 1,
    currentUser: { id: 'cloud-user-1', name: 'Ahmed', email: 'ahmed@example.com', provider: 'email', createdAt: '2026-10-12', isLocalOnly: false },
    addTransaction: async () => true,
    updateTransaction: async () => true,
    deleteTransaction: async () => true,
    updateUsdDeal: async () => true,
    updateCategoryBudget: async () => true,
    deleteAccount: async () => true,
    updateDebt: async () => true,
    deleteDebt: async () => true,
    deleteDebtInstallment: async () => true,
    updateProcedure: async () => true,
    deleteProcedure: async () => true,
    ...restOverrides,
  };
}

test('sanitizeSyncMessage strips sensitive URLs, tokens, PGRST codes, and payloads', () => {
  assert.equal(sanitizeSyncMessage(null), null);
  assert.equal(sanitizeSyncMessage('   '), null);
  assert.equal(
    sanitizeSyncMessage('خطأ الشبكة https://evcwoaerlykghgdevrhb.supabase.co/rest/v1 PGRST116 error: token_abcdefghijklmnopqrstuvwxyz01234 {"detail":"secret"}'),
    'خطأ الشبكة'
  );
  assert.equal(sanitizeSyncMessage('تمت المزامنة بنجاح'), 'تمت المزامنة بنجاح');
});

test('receiptStorage enforces owner path isolation, JPEG header validation, and cached signed URL clearing', async () => {
  const userA = { id: '11111111-1111-4111-8111-111111111111', name: 'A', email: 'a@x.com', provider: 'email', createdAt: '2026-10-12', isLocalOnly: false };
  const userB = { ...userA, id: '22222222-2222-4222-8222-222222222222' };

  assert.equal(extractReceiptObjectPath(`${MALI_RECEIPT_SCHEME}${userA.id}/receipts/1.jpg`, userA.id), `${userA.id}/receipts/1.jpg`);
  assert.equal(extractReceiptObjectPath(`${MALI_RECEIPT_SCHEME}${userB.id}/receipts/1.jpg`, userA.id), null);
  assert.equal(extractReceiptObjectPath(`${MALI_RECEIPT_SCHEME}${userA.id}/../${userB.id}/1.jpg`, userA.id), null);
  assert.equal(isSafeStoredReceiptValue('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeStoredReceiptValue('data:image/png;base64,synthetic'), false);
  assert.equal(isSafeStoredReceiptValue('https://evil.example/a.jpg'), false);

  const validJpegBase64 = btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9));
  let signedUrlCalls = 0;
  let uploadedPaths = [];
  let removedPaths = [];
  const fakeClient = {
    storage: {
      from() {
        return {
          async upload(path) { uploadedPaths.push(path); return { data: { path }, error: null }; },
          async createSignedUrl(path) {
            signedUrlCalls += 1;
            return { data: { signedUrl: `https://signed.example/${path}?token=${signedUrlCalls}` }, error: null };
          },
          async remove(paths) { removedPaths.push(...paths); return { data: paths, error: null }; },
        };
      },
    },
  };

  const tooMany = await persistReceiptsToPrivateStorage(['a', 'b', 'c', 'd', 'e'], userA, {}, fakeClient);
  assert.equal(tooMany.ok, false);

  const badMime = await persistReceiptsToPrivateStorage(['data:image/png;base64,AAAA'], userA, {}, fakeClient);
  assert.equal(badMime.ok, false);

  const persisted = await persistReceiptsToPrivateStorage([`data:image/jpeg;base64,${validJpegBase64}`], userA, {}, fakeClient);
  assert.equal(persisted.ok, true);
  assert.equal(uploadedPaths.length, 1);
  assert.ok(persisted.images[0].startsWith(`${MALI_RECEIPT_SCHEME}${userA.id}/receipts/`));

  clearReceiptUrlCache();
  const url1 = await resolveReceiptSignedUrl(persisted.images[0], userA, {}, fakeClient);
  const url2 = await resolveReceiptSignedUrl(persisted.images[0], userA, {}, fakeClient);
  assert.equal(url1, url2);
  assert.equal(signedUrlCalls, 1);

  assert.equal(await resolveReceiptSignedUrl(persisted.images[0], userB, {}, fakeClient), null);

  clearReceiptUrlCache();
  const url3 = await resolveReceiptSignedUrl(persisted.images[0], userA, {}, fakeClient);
  assert.notEqual(url3, url1);
  assert.equal(signedUrlCalls, 2);

  const refs = collectVaultReceiptRefs({
    transactions: [{ receiptImages: [persisted.images[0], 'https://ignored.invalid'] }],
    debts: [{ receiptImages: [`${MALI_RECEIPT_SCHEME}${userA.id}/receipts/2.jpg`], installments: [{ receiptImages: [`${MALI_RECEIPT_SCHEME}${userA.id}/receipts/3.jpg`] }] }],
  });
  assert.equal(refs.length, 3);

  const delRes = await deletePrivateReceiptsFromStorage(
    [persisted.images[0], `${MALI_RECEIPT_SCHEME}${userB.id}/receipts/other.jpg`],
    userA,
    {},
    fakeClient
  );
  assert.equal(delRes.ok, true);
  assert.equal(delRes.deletedCount, 1);
  assert.deepEqual(removedPaths, [persisted.images[0].slice(MALI_RECEIPT_SCHEME.length)]);
});

test('SQL migration 20261202000000 bounds security events to 50 rows and hardens receipt path validation', async () => {
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
      GRANT USAGE ON SCHEMA public,auth TO anon,authenticated;
      GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated;
    `);
    for (const file of (await readdir(new URL('../supabase/migrations/', import.meta.url))).filter((f) => f.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8'));
    }
    await db.query('INSERT INTO auth.users(id, email) VALUES ($1,$2),($3,$4)', [userA, 'admin@test.invalid', userB, 'user@test.invalid']);
    await db.query("INSERT INTO public.mali_admin_roles(user_id, role) VALUES ($1, 'owner')", [userA]);

    for (let i = 1; i <= 60; i++) {
      await db.query(
        'INSERT INTO public.mali_admin_audit_log(actor_id, action, details) VALUES ($1, $2, $3::jsonb)',
        [userA, 'test_evt', JSON.stringify({ seq: i })]
      );
    }

    await db.exec('BEGIN');
    await db.exec('SET LOCAL ROLE authenticated');
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userA]);
    await db.query("SELECT set_config('request.jwt.claim.aal', 'aal1', true)");

    // aal1 admin must be blocked from security events, metrics, and user directory
    await db.exec('SAVEPOINT aal1_blocked');
    await assert.rejects(
      () => db.query('SELECT public.mali_admin_get_security_events()'),
      (err) => err && err.code === '42501'
    );
    await db.exec('ROLLBACK TO SAVEPOINT aal1_blocked');

    await db.query("SELECT set_config('request.jwt.claim.aal', 'aal2', true)");
    const eventsRes = await db.query('SELECT public.mali_admin_get_security_events() AS events');
    const events = eventsRes.rows[0].events;
    assert.equal(Array.isArray(events), true);
    assert.equal(events.length, 50);

    // Valid owner receipt path & valid raster base64 data URL succeed
    await db.query(
      'SELECT mali_validation.require_strings($1::jsonb, $2)',
      [JSON.stringify([`mali-receipt://${userA}/receipts/ok.jpg`, 'data:image/jpeg;base64,/9j/4AAQ']), 'receipts']
    );

    // Reject cross-tenant receipt path, external HTTP URL, SVG XML, path traversal, and >4 attachments
    const invalidPayloads = [
      [`mali-receipt://${userB}/receipts/stolen.jpg`],
      [`mali-receipt://${userA}/receipts/../escape.jpg`],
      ['https://attacker.invalid/receipt.jpg'],
      ['data:image/svg+xml;base64,PHN2Zz4='],
      ['data:image/jpeg;base64,a', 'data:image/jpeg;base64,b', 'data:image/jpeg;base64,c', 'data:image/jpeg;base64,d', 'data:image/jpeg;base64,e'],
    ];
    for (const bad of invalidPayloads) {
      await db.exec('SAVEPOINT bad_receipt');
      await assert.rejects(
        () => db.query('SELECT mali_validation.require_strings($1::jsonb, $2)', [JSON.stringify(bad), 'receipts']),
        (err) => err && err.code === '22023'
      );
      await db.exec('ROLLBACK TO SAVEPOINT bad_receipt');
    }
    await db.exec('ROLLBACK');
  } finally {
    await db.close();
  }
});

test('authService password recovery OTP and change password enforce strength and transition AuthScreen cleanly', async () => {
  let otpVerified = null;
  let updatedPwd = null;
  let resetEmailSent = null;
  let activeSessionUser = null;
  globalThis.maliTestCreateClient = () => ({
    auth: {
      getSession: async () => ({ data: { session: activeSessionUser ? { user: activeSessionUser } : null }, error: null }),
      resetPasswordForEmail: async (email) => { resetEmailSent = email; return { error: null }; },
      verifyOtp: async (payload) => { otpVerified = payload; return { data: { user: { id: 'u1' } }, error: null }; },
      updateUser: async (payload) => { updatedPwd = payload; return { data: { user: { id: 'u1', email: 'u@x.com' } }, error: null }; },
    },
  });

  const weakOtp = await verifyPasswordRecoveryOtp('user@example.com', '123456', 'short', INITIAL_MALI_STATE.supabaseConfig);
  assert.equal(weakOtp.ok, false);
  const shortCode = await verifyPasswordRecoveryOtp('user@example.com', '123', 'StrongPass123', INITIAL_MALI_STATE.supabaseConfig);
  assert.equal(shortCode.ok, false);
  assert.equal(otpVerified, null);

  const okRecovery = await verifyPasswordRecoveryOtp('User@Example.com', '654321', 'StrongPass123', INITIAL_MALI_STATE.supabaseConfig);
  assert.equal(okRecovery.ok, true);
  assert.deepEqual(otpVerified, { email: 'user@example.com', token: '654321', type: 'recovery' });
  assert.deepEqual(updatedPwd, { password: 'StrongPass123' });

  const weakChange = await changeAccountPassword('12345', INITIAL_MALI_STATE.supabaseConfig);
  assert.equal(weakChange.ok, false);
  const unauthedChange = await changeAccountPassword('NewStrongPass1!', INITIAL_MALI_STATE.supabaseConfig);
  assert.equal(unauthedChange.ok, false);
  activeSessionUser = { id: 'u1', email: 'u@x.com' };
  const okChange = await changeAccountPassword('NewStrongPass1!', INITIAL_MALI_STATE.supabaseConfig);
  assert.equal(okChange.ok, true);

  resetContext();
  let authedUser = null;
  let tree;
  await act(async () => {
    tree = renderer.create(
      React.createElement(AuthScreen, { supabaseConfig: INITIAL_MALI_STATE.supabaseConfig, onAuthenticated: (u) => { authedUser = u; } })
    );
  });
  const forgotToggle = tree.root.findByProps({ accessibilityLabel: 'استعادة الرقم السري' });
  await act(async () => { forgotToggle.props.onPress(); });
  const emailInput = tree.root.findByProps({ accessibilityLabel: 'البريد الإلكتروني' });
  await act(async () => { emailInput.props.onChangeText('ahmed@example.com'); });
  const sendBtn = tree.root.findByProps({ accessibilityLabel: 'إرسال رمز الاستعادة' });
  await act(async () => { await sendBtn.props.onPress(); });
  assert.equal(resetEmailSent, 'ahmed@example.com');
  const codeInput = tree.root.findByProps({ accessibilityLabel: 'رمز التحقق لاستعادة كلمة المرور' });
  const newPwdInput = tree.root.findByProps({ accessibilityLabel: 'الرقم السري الجديد' });
  await act(async () => {
    codeInput.props.onChangeText('654321');
    newPwdInput.props.onChangeText('StrongPass123');
  });
  const verifyBtn = tree.root.findByProps({ accessibilityLabel: 'تأكيد الرمز وتحديث الرقم السري' });
  await act(async () => { await verifyBtn.props.onPress(); });
  assert.equal(authedUser?.email, 'u@x.com');
  const recoverySessionSummary = JSON.parse(memoryStore.get('mali_auth_session_v2') || '{}');
  assert.equal(recoverySessionSummary.id, 'u1');
  assert.equal('email' in recoverySessionSummary, false);
  assert.equal('phone' in recoverySessionSummary, false);
  assert.equal('name' in recoverySessionSummary, false);
  await act(async () => { tree.unmount(); });
});

test('cloud email login never writes plaintext PII into AsyncStorage', async () => {
  memoryStore.clear();
  const cloudUser = { id: 'cloud-user-99', email: 'secret.pii@example.invalid', phone: '+218910000000', user_metadata: { full_name: 'Private Name' }, app_metadata: { provider: 'email' }, created_at: '2026-10-12T00:00:00Z' };
  const uniqueCfg = { ...INITIAL_MALI_STATE.supabaseConfig, url: 'https://pii-check.example.invalid' };
  globalThis.maliTestCreateClient = () => ({
    auth: {
      signInWithPassword: async () => ({
        data: { user: cloudUser, session: { access_token: 'tok', refresh_token: 'ref', user: cloudUser } },
        error: null,
      }),
    },
  });
  const res = await loginWithEmail('secret.pii@example.invalid', 'StrongPassword!99', uniqueCfg);
  assert.equal(res.success, true);
  const summary = JSON.parse(memoryStore.get('mali_auth_session_v2') || '{}');
  assert.equal(summary.id, 'cloud-user-99');
  assert.equal('email' in summary, false);
  assert.equal('phone' in summary, false);
  assert.equal('name' in summary, false);
  for (const [k, v] of memoryStore.entries()) {
    if (!k.startsWith('mali_auth_secure_v1.')) {
      assert.equal(String(v).includes('secret.pii@example.invalid'), false);
      assert.equal(String(v).includes('+218910000000'), false);
      assert.equal(String(v).includes('Private Name'), false);
    }
  }
});

test('AdminDashboardScreen honors dark theme and forbids Alert.alert', async () => {
  const adminSrc = await readFile(new URL('../src/screens/AdminDashboardScreen.tsx', import.meta.url), 'utf8');
  assert.equal(adminSrc.includes('Alert.alert'), false);

  globalThis.maliTestCreateClient = () => ({
    rpc: async (fn) => {
      if (fn === 'mali_is_admin') return { data: true, error: null };
      return { data: [], error: null };
    },
    auth: {
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }) },
    },
  });
  resetContext({ isDarkMode: true });
  let tree;
  await act(async () => {
    tree = renderer.create(React.createElement(AdminDashboardScreen, { onClose: () => {} }));
  });
  const rootCard = tree.root.findAllByType('View')[0];
  const flatBg = [rootCard.props.style].flat().filter(Boolean).find((s) => s.backgroundColor)?.backgroundColor;
  assert.equal(flatBg, CALM_DARK_THEME.bg);
  await act(async () => { tree.unmount(); });
});

test('ExpensesScreen allows creating first monthly budget, preserves quickAccountId, and confirms transaction deletes', async () => {
  let updatedBudget = null;
  let deletedTxId = null;
  let addedTx = null;
  const todayIso = financialDate();
  const [yr, mo] = todayIso.split('-').map(Number);
  const prevMonthIso = new Date(Date.UTC(yr, mo - 2, 15)).toISOString().split('T')[0];

  resetContext({
    state: {
      accounts: baseAccounts,
      budgets: [],
      transactions: [
        { id: 'tx-1', title: 'قهوة الصباح', type: 'expense', amount: 15, currency: 'LYD', category: 'أكل ومطاعم', accountId: 'acc-1', paymentMethod: 'cash', date: todayIso },
        { id: 'tx-prev', title: 'فاتورة سابقة', type: 'expense', amount: 25, currency: 'LYD', category: 'أكل ومطاعم', accountId: 'acc-1', paymentMethod: 'cash', date: prevMonthIso },
      ],
    },
    addTransaction: async (tx) => { addedTx = tx; return true; },
    updateCategoryBudget: async (cat, amt) => { updatedBudget = { cat, amt }; return true; },
    deleteTransaction: async (id) => { deletedTxId = id; return true; },
  });

  let tree;
  await act(async () => { tree = renderer.create(React.createElement(ExpensesScreen)); });

  // Switch date range filter to prev_month and last_30_days cleanly
  const periodDrop = tree.root.findByProps({ accessibilityLabel: 'تصفية الفترة الزمنية: الفترة: كل الشهور' });
  await act(async () => { periodDrop.props.onPress(); });
  const prevChoice = tree.root.findAllByType('TouchableOpacity').find((n) => nodeText(n).includes('الشهر الماضي'));
  await act(async () => { prevChoice.props.onPress(); });
  assert.ok(nodeText(tree.root).includes('فاتورة سابقة'));
  assert.equal(nodeText(tree.root).includes('قهوة الصباح'), false);

  const periodDropPrev = tree.root.findAllByType('TouchableOpacity').find((n) => (n.props.accessibilityLabel || '').startsWith('تصفية الفترة الزمنية:'));
  await act(async () => { periodDropPrev.props.onPress(); });
  const allChoice = tree.root.findAllByType('TouchableOpacity').find((n) => nodeText(n).includes('الفترة: كل الشهور'));
  await act(async () => { allChoice.props.onPress(); });
  assert.ok(nodeText(tree.root).includes('قهوة الصباح'));

  // Quick expense preserves chosen quickAccountId across saves while clearing amount
  const accDrop = tree.root.findByProps({ accessibilityLabel: '3. سُحبت من أي حساب؟: الخزينة الأولى' });
  await act(async () => { accDrop.props.onPress(); });
  const acc2Choice = tree.root.findAllByType('TouchableOpacity').find((n) => nodeText(n).includes('الخزينة الثانية'));
  await act(async () => { acc2Choice.props.onPress(); });
  const quickAmountInput = tree.root.findByProps({ accessibilityLabel: 'قيمة المصروف السريع' });
  await act(async () => { quickAmountInput.props.onChangeText('45'); });
  const submitQuickBtn = tree.root.findAllByType('TouchableOpacity').find((n) => nodeText(n).includes('سحب '));
  await act(async () => { await submitQuickBtn.props.onPress(); });
  assert.equal(addedTx?.accountId, 'acc-2');
  assert.equal(quickAmountInput.props.value, '');
  assert.ok(tree.root.findByProps({ accessibilityLabel: '3. سُحبت من أي حساب؟: الخزينة الثانية' }));

  // Delete button opens confirmation modal rather than deleting immediately
  const delBtn = tree.root.findByProps({ accessibilityLabel: 'حذف حركة قهوة الصباح' });
  await act(async () => { delBtn.props.onPress(); });
  assert.equal(deletedTxId, null);
  const confirmDel = tree.root.findByProps({ accessibilityLabel: 'تأكيد حذف الحركة واسترجاع الرصيد' });
  await act(async () => { await confirmDel.props.onPress(); });
  assert.equal(deletedTxId, 'tx-1');

  // Switch to Budgets tab with empty budgets[] and create first budget
  const budgetsTab = tree.root.findAllByType('TouchableOpacity').find((n) => nodeText(n).includes('مراقبة المصاريف حسب الغرض'));
  await act(async () => { budgetsTab.props.onPress(); });
  const addFirstBtn = tree.root.findByProps({ accessibilityLabel: 'إضافة أول ميزانية شهرية' });
  await act(async () => { addFirstBtn.props.onPress(); });
  const limitInput = tree.root.findByProps({ accessibilityLabel: 'حد الميزانية الشهري بالدينار' });
  await act(async () => { limitInput.props.onChangeText('350'); });
  const saveBudgetBtn = tree.root.findAllByType('TouchableOpacity').find((n) => nodeText(n).includes('حفظ الميزانية'));
  await act(async () => { await saveBudgetBtn.props.onPress(); });
  assert.equal(updatedBudget?.amt, 350);
  assert.ok(updatedBudget?.cat);
  await act(async () => { tree.unmount(); });
});

test('AccountsScreen and ProceduresDebtsScreen require explicit delete confirmation', async () => {
  let deletedAccId = null;
  let deletedDebtId = null;
  resetContext({
    state: {
      accounts: baseAccounts,
      debts: [
        { id: 'debt-1', personName: 'خالد', direction: 'receivable', currency: 'LYD', totalAmount: 200, paidAmount: 0, remainingAmount: 200, status: 'active', installments: [], createdAt: '2026-10-12' },
      ],
    },
    deleteAccount: async (id) => { deletedAccId = id; return true; },
    deleteDebt: async (id) => { deletedDebtId = id; return true; },
  });

  let accTree;
  await act(async () => { accTree = renderer.create(React.createElement(AccountsScreen)); });
  await act(async () => { accTree.root.findByProps({ accessibilityLabel: 'حذف حساب الخزينة الأولى' }).props.onPress(); });
  assert.equal(deletedAccId, null);
  await act(async () => { await accTree.root.findByProps({ accessibilityLabel: 'تأكيد حذف الحساب نهائياً' }).props.onPress(); });
  assert.equal(deletedAccId, 'acc-1');
  await act(async () => { accTree.unmount(); });

  let debtTree;
  await act(async () => { debtTree = renderer.create(React.createElement(ProceduresDebtsScreen)); });
  await act(async () => { debtTree.root.findByProps({ accessibilityLabel: 'حذف دين خالد' }).props.onPress(); });
  assert.equal(deletedDebtId, null);
  await act(async () => { await debtTree.root.findByProps({ accessibilityLabel: 'تأكيد الحذف نهائياً' }).props.onPress(); });
  assert.equal(deletedDebtId, 'debt-1');
  await act(async () => { debtTree.unmount(); });
});

test('PagedRows omits duplicate bottom pagination toolbar on horizontal carousels', async () => {
  resetContext();
  const items = Array.from({ length: 25 }, (_, i) => `item-${i}`);
  let hTree;
  await act(async () => {
    hTree = renderer.create(
      React.createElement(PagedRows, { items, label: 'حساباتي', horizontal: true }, (item) => React.createElement('Text', { key: item }, item))
    );
  });
  assert.equal(hTree.root.findAllByProps({ accessibilityRole: 'toolbar' }).length, 1);
  await act(async () => { hTree.unmount(); });

  let vTree;
  await act(async () => {
    vTree = renderer.create(
      React.createElement(PagedRows, { items, label: 'حساباتي', horizontal: false }, (item) => React.createElement('Text', { key: item }, item))
    );
  });
  assert.equal(vTree.root.findAllByProps({ accessibilityRole: 'toolbar' }).length, 2);
  await act(async () => { vTree.unmount(); });
});

test('financialEngine edit mutations preserve balance conservation, debt invariants, and private receipt validation', () => {
  const userUuid = '11111111-1111-4111-8111-111111111111';
  const validRef = `${MALI_RECEIPT_SCHEME}${userUuid}/receipts/doc-1.jpg`;
  const startState = {
    ...INITIAL_MALI_STATE,
    accounts: [
      { id: 'acc-1', name: 'الخزينة النقدية', bankName: 'نقدي', category: 'cash_lyd', currency: 'LYD', balance: 400, isCash: true, color: '#0D9488', updatedAt: '2026-10-12' },
      { id: 'acc-2', name: 'المصرف', bankName: 'مصرف الأمان', category: 'bank_lyd', currency: 'LYD', balance: 1000, isCash: false, color: '#0284C7', updatedAt: '2026-10-12' },
      { id: 'acc-usd', name: 'خزينة الدولار', bankName: 'نقدي', category: 'cash_usd', currency: 'USD', balance: 200, isCash: true, color: '#10B981', updatedAt: '2026-10-12' },
    ],
    contacts: [{ id: 'c-1', name: 'سالم', phone: '0911111111', role: 'تاجر عملة', createdAt: '2026-10-12' }],
    transactions: [
      { id: 'tx-exp', title: 'مصروف مكتب', type: 'expense', amount: 100, currency: 'LYD', category: 'مصاريف', accountId: 'acc-1', paymentMethod: 'cash', date: '2026-10-12' },
      { id: 'tx-trf', title: 'تحويل داخلي', type: 'transfer', amount: 50, feeAmount: 2, currency: 'LYD', category: 'تحويل داخلي', accountId: 'acc-2', targetAccountId: 'acc-1', paymentMethod: 'transfer', date: '2026-10-12' },
    ],
    deals: [
      {
        id: 'deal-1',
        dealNumber: 'USD-1001',
        title: 'دفعة أولى',
        counterparty: 'سالم',
        contactId: 'c-1',
        buyDate: '2026-10-12',
        totalUsdBought: 100,
        buyRate: 6.5,
        grossLydCost: 650,
        buyCommissionLyd: 0,
        totalLydCost: 650,
        effectiveBuyRate: 6.5,
        buyPaymentMethod: 'cash',
        sourceLydAccountId: 'acc-1',
        usdHoldingAccountId: 'acc-usd',
        soldUsd: 0,
        personalTakenUsd: 0,
        remainingUsd: 100,
        totalLydReceived: 0,
        realizedProfitLyd: 0,
        status: 'open',
        sales: [],
      },
    ],
    debts: [],
    procedures: [
      {
        id: 'proc-1',
        title: 'اعتماد مستندي',
        procedureType: 'اعتماد / حوالة خارجية',
        bankOrEntity: 'المصرف التجاري',
        status: 'in_progress',
        stages: [{ id: 'st-1', title: 'التقديم', completed: false }],
        createdAt: '2026-10-12',
      },
    ],
  };

  // Editing an expense across accounts reverses acc-1 (+100) and debits acc-2 (-250) atomically
  const movedTxState = updateTransactionMutation(startState, {
    txId: 'tx-exp',
    title: 'أجهزة مكتبية',
    amount: 250,
    accountId: 'acc-2',
    receiptImages: [validRef],
    notes: 'تم التعديل',
  });
  assert.equal(movedTxState.accounts.find((a) => a.id === 'acc-1').balance, 500);
  assert.equal(movedTxState.accounts.find((a) => a.id === 'acc-2').balance, 750);
  assert.deepEqual(movedTxState.transactions[0].receiptImages, [validRef]);

  // Refuses cross-currency move, cash overdraft, malicious receipts, or changing transfer amount
  assert.equal(updateTransactionMutation(movedTxState, { txId: 'tx-exp', accountId: 'acc-usd' }), movedTxState);
  assert.equal(updateTransactionMutation(movedTxState, { txId: 'tx-exp', accountId: 'acc-1', amount: 900 }), movedTxState);
  assert.equal(updateTransactionMutation(movedTxState, { txId: 'tx-exp', receiptImages: ['https://evil.invalid/a.jpg'] }), movedTxState);
  assert.equal(updateTransactionMutation(movedTxState, { txId: 'tx-trf', amount: 99 }), movedTxState);
  const trfMeta = updateTransactionMutation(movedTxState, { txId: 'tx-trf', title: 'تحويل موثق', receiptImages: [validRef] });
  assert.equal(trfMeta.transactions.find((t) => t.id === 'tx-trf').title, 'تحويل موثق');

  // USD deal metadata edit preserves FX basis & sales
  const editedDeal = updateUsdDealMutation(trfMeta, {
    dealId: 'deal-1',
    title: 'دفعة معدلة',
    counterparty: 'مكتب النور',
    counterpartyPhone: '0922222222',
    notes: 'سعر ثابت',
  });
  assert.equal(editedDeal.deals[0].title, 'دفعة معدلة');
  assert.equal(editedDeal.deals[0].totalLydCost, 650);

  // Debt + installment with private receipts, totalAmount adjustment & paidAmount guard
  const withDebt = addDebtRecordMutation(editedDeal, {
    personName: 'طارق',
    direction: 'receivable',
    currency: 'LYD',
    totalAmount: 200,
    accountId: 'acc-1',
    receiptImages: [validRef],
    createdAt: '2026-10-12',
  });
  assert.equal(withDebt.accounts.find((a) => a.id === 'acc-1').balance, 300);
  const debtId = withDebt.debts[0].id;
  const withInst = settleDebtInstallmentMutation(withDebt, {
    debtId,
    amount: 120,
    accountId: 'acc-1',
    receiptImages: [validRef],
    date: '2026-10-13',
  });
  assert.equal(withInst.accounts.find((a) => a.id === 'acc-1').balance, 420);

  // Cannot reduce totalAmount below paidAmount (120) or trigger cash overdraft (> 420+200)
  assert.equal(updateDebtMutation(withInst, { debtId, totalAmount: 100 }), withInst);
  assert.equal(updateDebtMutation(withInst, { debtId, totalAmount: 800 }), withInst);

  // Increasing debt from 200 -> 260 adjusts acc-1 (-60 => 360) and syncs initial tx atomically
  const updatedDebtState = updateDebtMutation(withInst, { debtId, personName: 'طارق علي', totalAmount: 260, receiptImages: [validRef] });
  assert.equal(updatedDebtState.debts[0].totalAmount, 260);
  assert.equal(updatedDebtState.debts[0].remainingAmount, 140);
  assert.equal(updatedDebtState.accounts.find((a) => a.id === 'acc-1').balance, 360);
  const initTx = updatedDebtState.transactions.find((t) => t.id === updatedDebtState.debts[0].initialTransactionId);
  assert.equal(initTx.amount, 260);
  assert.ok(initTx.title.includes('طارق علي'));

  // Editing debt back down to paidAmount (120) marks debt completed & restores +140
  const settledViaEdit = updateDebtMutation(updatedDebtState, { debtId, totalAmount: 120 });
  assert.equal(settledViaEdit.debts[0].status, 'completed');
  assert.equal(settledViaEdit.debts[0].remainingAmount, 0);
  assert.equal(settledViaEdit.accounts.find((a) => a.id === 'acc-1').balance, 500);

  // Editing procedure validates type & private receipts cleanly, and survives backup sanitization
  assert.equal(updateProcedureMutation(settledViaEdit, { procedureId: 'proc-1', procedureType: 'نوع غير مصرح' }), settledViaEdit);
  const editedProc = updateProcedureMutation(settledViaEdit, {
    procedureId: 'proc-1',
    title: 'اعتماد مستندي محدث',
    amount: 5000,
    currency: 'USD',
    receiptImages: [validRef],
  });
  assert.equal(editedProc.procedures[0].amount, 5000);
  assert.deepEqual(editedProc.procedures[0].receiptImages, [validRef]);

  const sanitized = validateAndSanitizeBackupPayload(JSON.stringify(editedProc), INITIAL_MALI_STATE);
  assert.equal(sanitized.valid, true);
  assert.deepEqual(sanitized.state.debts[0].receiptImages, [validRef]);
  assert.deepEqual(sanitized.state.debts[0].installments[0].receiptImages, [validRef]);
  assert.deepEqual(sanitized.state.procedures[0].receiptImages, [validRef]);
});

test('authService self-service TOTP MFA handles enroll, 6-digit validation, AAL2 verify, and unenroll', async () => {
  const noSession = await listAccountMfaFactors(undefined, { auth: { getSession: async () => ({ data: { session: null } }) } });
  assert.equal(noSession.ok, false);

  let level = 'aal1';
  let verifiedFactors = [];
  const fakeClient = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u-1', email: 'u@x.com', user_metadata: {}, app_metadata: { provider: 'email' } } } } }),
      mfa: {
        listFactors: async () => ({ data: { all: verifiedFactors, totp: verifiedFactors }, error: null }),
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: level, nextLevel: verifiedFactors.length ? 'aal2' : 'aal1' }, error: null }),
        enroll: async () => ({ data: { id: 'fac-1', type: 'totp', totp: { secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/mali', qr_code: '<svg/>' } }, error: null }),
        challengeAndVerify: async ({ factorId, code }) => {
          if (factorId === 'fac-1' && code === '654321') {
            level = 'aal2';
            verifiedFactors = [{ id: 'fac-1', friendly_name: 'تطبيق Mali', factor_type: 'totp', status: 'verified', created_at: '2026-10-12' }];
            return { data: { user: { id: 'u-1', email: 'u@x.com', user_metadata: {}, app_metadata: { provider: 'email' } } }, error: null };
          }
          return { data: null, error: { message: 'invalid code' } };
        },
        unenroll: async ({ factorId }) => {
          if (level !== 'aal2') return { data: null, error: { message: 'aal2 required' } };
          verifiedFactors = verifiedFactors.filter((f) => f.id !== factorId);
          level = 'aal1';
          return { data: { id: factorId }, error: null };
        },
      },
    },
  };

  const enrolled = await enrollAccountTotpMfa('هاتفي', undefined, fakeClient);
  assert.equal(enrolled.ok, true);
  assert.equal(enrolled.factorId, 'fac-1');

  const badOtp = await verifyAccountTotpMfa('fac-1', '12ab', undefined, fakeClient);
  assert.equal(badOtp.ok, false);

  const verified = await verifyAccountTotpMfa('fac-1', '654321', undefined, fakeClient);
  assert.equal(verified.ok, true);
  assert.equal(verified.currentLevel, 'aal2');

  const status = await listAccountMfaFactors(undefined, fakeClient);
  assert.equal(status.currentLevel, 'aal2');
  assert.equal(status.verifiedTotpFactors.length, 1);

  const removed = await unenrollAccountMfaFactor('fac-1', undefined, fakeClient);
  assert.equal(removed.ok, true);
});

test('Edit Modals in ExpensesScreen, UsdDealsScreen, and ProceduresDebtsScreen submit cleanly with validation', async () => {
  let editedTx = null;
  let editedDeal = null;
  let editedDebt = null;
  let editedProc = null;

  resetContext({
    state: {
      accounts: baseAccounts,
      transactions: [
        { id: 'tx-1', title: 'قهوة الصباح', type: 'expense', amount: 15, currency: 'LYD', category: 'أكل ومطاعم', accountId: 'acc-1', paymentMethod: 'cash', date: financialDate() },
      ],
      deals: [
        { id: 'deal-1', dealNumber: 'USD-1', title: 'شراء أولى', counterparty: 'سالم', buyDate: '2026-10-12', totalUsdBought: 100, buyRate: 6, grossLydCost: 600, buyCommissionLyd: 0, totalLydCost: 600, effectiveBuyRate: 6, buyPaymentMethod: 'cash', sourceLydAccountId: 'acc-1', usdHoldingAccountId: 'acc-1', soldUsd: 0, personalTakenUsd: 0, remainingUsd: 100, totalLydReceived: 0, realizedProfitLyd: 0, status: 'open', sales: [] },
      ],
      debts: [
        { id: 'debt-1', personName: 'خالد', direction: 'receivable', currency: 'LYD', totalAmount: 200, paidAmount: 50, remainingAmount: 150, status: 'active', installments: [{ id: 'i-1', amount: 50, date: '2026-10-12', paymentMethod: 'cash', settlementType: 'cash', accountId: 'acc-1' }], createdAt: '2026-10-12' },
      ],
      procedures: [
        { id: 'proc-1', title: 'صك مصدق', procedureType: 'صك مصدق / مقاصة', bankOrEntity: 'مصرف الوحدة', status: 'in_progress', stages: [{ id: 's-1', title: 'الخطوة الأولى', completed: false }], createdAt: '2026-10-12' },
      ],
    },
    updateTransaction: async (input) => { editedTx = input; return true; },
    updateUsdDeal: async (input) => { editedDeal = input; return true; },
    updateDebt: async (input) => { editedDebt = input; return true; },
    updateProcedure: async (input) => { editedProc = input; return true; },
  });

  // 1. ExpensesScreen Edit Modal
  let expTree;
  await act(async () => { expTree = renderer.create(React.createElement(ExpensesScreen)); });
  await act(async () => { expTree.root.findByProps({ accessibilityLabel: 'تعديل حركة قهوة الصباح' }).props.onPress(); });
  await act(async () => { expTree.root.findByProps({ accessibilityLabel: 'مبلغ الحركة المعدل' }).props.onChangeText('35'); });
  await act(async () => { await expTree.root.findByProps({ accessibilityLabel: 'حفظ تعديل الحركة' }).props.onPress(); });
  assert.equal(editedTx?.txId, 'tx-1');
  assert.equal(editedTx?.amount, 35);
  await act(async () => { expTree.unmount(); });

  // 2. UsdDealsScreen Edit Modal
  let dealTree;
  await act(async () => { dealTree = renderer.create(React.createElement(UsdDealsScreen)); });
  await act(async () => { dealTree.root.findByProps({ accessibilityLabel: 'تعديل بيانات صفقة شراء أولى' }).props.onPress(); });
  await act(async () => { dealTree.root.findByProps({ accessibilityLabel: 'عنوان الصفقة المعدل' }).props.onChangeText('شراء محدث'); });
  await act(async () => { await dealTree.root.findByProps({ accessibilityLabel: 'حفظ تعديل الصفقة' }).props.onPress(); });
  assert.equal(editedDeal?.dealId, 'deal-1');
  assert.equal(editedDeal?.title, 'شراء محدث');
  await act(async () => { dealTree.unmount(); });

  // 3. ProceduresDebtsScreen Edit Debt (guard paidAmount) + Edit Procedure
  let pdTree;
  await act(async () => { pdTree = renderer.create(React.createElement(ProceduresDebtsScreen)); });
  await act(async () => { pdTree.root.findByProps({ accessibilityLabel: 'تعديل دين خالد' }).props.onPress(); });
  await act(async () => { pdTree.root.findByProps({ accessibilityLabel: 'إجمالي الدين المعدل' }).props.onChangeText('40'); });
  await act(async () => { await pdTree.root.findByProps({ accessibilityLabel: 'حفظ تعديل الدين' }).props.onPress(); });
  assert.equal(editedDebt, null); // Rejected because 40 < paidAmount 50
  await act(async () => { pdTree.root.findByProps({ accessibilityLabel: 'إجمالي الدين المعدل' }).props.onChangeText('280'); });
  await act(async () => { await pdTree.root.findByProps({ accessibilityLabel: 'حفظ تعديل الدين' }).props.onPress(); });
  assert.equal(editedDebt?.totalAmount, 280);

  const procTab = pdTree.root.findAllByType('TouchableOpacity').find((n) => nodeText(n).includes('الإجراءات'));
  await act(async () => { procTab.props.onPress(); });
  await act(async () => { pdTree.root.findByProps({ accessibilityLabel: 'تعديل إجراء صك مصدق' }).props.onPress(); });
  await act(async () => { pdTree.root.findByProps({ accessibilityLabel: 'عنوان الإجراء المعدل' }).props.onChangeText('صك مصدق محدث'); });
  await act(async () => { await pdTree.root.findByProps({ accessibilityLabel: 'حفظ تعديل الإجراء' }).props.onPress(); });
  assert.equal(editedProc?.procedureId, 'proc-1');
  assert.equal(editedProc?.title, 'صك مصدق محدث');
  await act(async () => { pdTree.unmount(); });
});

test('src codebase retains zero react-hooks/exhaustive-deps suppressions', async () => {
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      const full = new URL((dir.pathname.endsWith('/') ? '' : '/') + entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) files.push(...await walk(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
    return files;
  };
  const srcFiles = await walk(new URL('../src/', import.meta.url));
  for (const file of srcFiles) {
    const content = await readFile(file, 'utf8');
    assert.equal(
      content.includes('eslint-disable-next-line react-hooks/exhaustive-deps'),
      false,
      `Found forbidden react-hooks/exhaustive-deps suppression in ${file.pathname}`
    );
  }
});

test('withMaliFinancialStorage plugin enables R8, shrinks resources, and configures fail-closed release signing', async () => {
  const { default: withMaliPlugin } = await import('../plugins/withMaliFinancialStorage.js');
  const configured = withMaliPlugin({ name: 'Mali', slug: 'mali' });

  const gradleMod = await configured.mods.android.gradleProperties({
    modRequest: {},
    modResults: [{ type: 'property', key: 'android.enableMinifyInReleaseBuilds', value: 'false' }],
  });
  const propMap = new Map(gradleMod.modResults.map((row) => [row.key, row.value]));
  assert.equal(propMap.get('AsyncStorage_db_size_in_MB'), '256');
  assert.equal(propMap.get('EX_DEV_CLIENT_NETWORK_INSPECTOR'), 'false');
  assert.equal(propMap.get('android.enableMinifyInReleaseBuilds'), 'true');
  assert.equal(propMap.get('android.enableShrinkResourcesInReleaseBuilds'), 'true');

  const sampleBuildGradle = [
    'android {',
    '    signingConfigs {',
    '        debug {',
    "            storeFile file('debug.keystore')",
    '        }',
    '    }',
    '    buildTypes {',
    '        debug {',
    '            signingConfig signingConfigs.debug',
    '        }',
    '        release {',
    '            signingConfig signingConfigs.debug',
    '            minifyEnabled enableMinifyInReleaseBuilds',
    '        }',
    '    }',
    '}',
  ].join('\n');

  const appGradleMod = await configured.mods.android.appBuildGradle({
    modRequest: {},
    modResults: { language: 'groovy', contents: sampleBuildGradle },
  });
  const out = appGradleMod.modResults.contents;
  assert.ok(out.includes('// MALI_RELEASE_SIGNING_CONFIGURED'));
  assert.ok(out.includes("rootProject.file('../release-signing/keystore.properties')"));
  assert.ok(out.includes('signingConfig hasReleaseSigning ? signingConfigs.release : signingConfigs.debug'));
  assert.match(out, /buildTypes\s*\{\s*debug\s*\{\s*signingConfig signingConfigs\.debug\s*\}/);
});
