import { PagedRows } from '../components/PagedRows';
import { useFinancialSubmission, FinancialSaveNotice } from '../hooks/useFinancialSubmission';
import { nextSubmissionKey } from '../services/submissionKey';
import { financialPreview, parseFinancialInput } from '../utils/financialInput';
import { financialDate } from '../services/financialDate';
import { calculateOperatingExpensesLyd, isDebtTransaction } from '../services/financialEngine';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMali } from '../context/MaliContext';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  QUICK_EXPENSE_PURPOSES,
} from '../data/initialData';
import { Currency, PaymentMethodType, Transaction } from '../types/mali';
import { CalmDropdown, DropdownOption } from '../components/CalmDropdown';
import {
  ReceiptAttachmentField,
  ReceiptInlineStrip,
} from '../components/ReceiptImageAttachment';
import {
  exportFileOrShare,
  formatMoney,
  generateTransactionsCsv,
  getPaymentMethodLabel,
} from '../utils/exportHelper';
import { useResponsiveLayout } from '../theme/responsive';

export const ExpensesScreen: React.FC = () => {
  const { isSmallPhone } = useResponsiveLayout();
  const [submissionKey, setSubmissionKey] = useState(nextSubmissionKey);
  const {
    state,
    theme,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    updateCategoryBudget,
  } = useMali();


  const [subTab, setSubTab] = useState<'ledger' | 'budgets'>('ledger');
  const [typeFilter, setTypeFilter] = useState<
    'all' | 'expense' | 'income' | 'deals'
  >('all');
  const [methodFilter, setMethodFilter] = useState<'all' | 'cash' | 'bank'>(
    'all'
  );
  const [monthFilter, setMonthFilter] = useState<'all' | 'current_month' | 'prev_month' | 'last_30_days'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // --- Fast & Concise Inline Expense State (القيمة المسحوبة + قائمة منسدلة للغرض + قائمة منسدلة للحساب) ---
  const [quickAmount, setQuickAmount] = useState('');
  const quickAmountValue = parseFinancialInput(quickAmount);
  const quickAmountPreview = financialPreview(quickAmountValue);
  const [quickPurposeKey, setQuickPurposeKey] = useState(
    QUICK_EXPENSE_PURPOSES[0].key
  );
  const [quickCustomDetail, setQuickCustomDetail] = useState('');
  const [quickAccountId, setQuickAccountId] = useState(
    state.accounts[0]?.id || ''
  );
  const [quickReceiptImages, setQuickReceiptImages] = useState<string[]>([]);
  const [quickSavedMessage, setQuickSavedMessage] = useState<string | null>(
    null
  );
  const [exportStatusMessage, setExportStatusMessage] = useState<string | null>(null);
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const quickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (quickTimerRef.current) clearTimeout(quickTimerRef.current);
      if (exportTimerRef.current) clearTimeout(exportTimerRef.current);
    };
  }, []);

  // Secondary Modal for Income or Internal Transfer
  const [otherTxModal, setOtherTxModal] = useState(false);
  const [txType, setTxType] = useState<'income' | 'transfer'>('income');
  const [txTitle, setTxTitle] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txCategory, setTxCategory] = useState(INCOME_CATEGORIES[0]);
  const [txAccountId, setTxAccountId] = useState(state.accounts[0]?.id || '');
  const [txTargetAccountId, setTxTargetAccountId] = useState(
    state.accounts[1]?.id || ''
  );

  // Edit / Create Budget Modal
  const [editingBudgetCat, setEditingBudgetCat] = useState<string | null>(null);
  const [isNewBudgetModal, setIsNewBudgetModal] = useState(false);
  const [budgetLimitInput, setBudgetLimitInput] = useState('');

  // Accounting-safe Edit Transaction Modal
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editTxTitle, setEditTxTitle] = useState('');
  const [editTxAmount, setEditTxAmount] = useState('');
  const [editTxCategory, setEditTxCategory] = useState('');
  const [editTxAccountId, setEditTxAccountId] = useState('');
  const [editTxPaymentMethod, setEditTxPaymentMethod] = useState<PaymentMethodType>('cash');
  const [editTxNotes, setEditTxNotes] = useState('');
  const [editTxReceipts, setEditTxReceipts] = useState<string[]>([]);

  const { submit, saving, error: submissionError, reject, fieldRef } = useFinancialSubmission(() => {
    setSubmissionKey(nextSubmissionKey()); setQuickAmount(''); setQuickCustomDetail(''); setQuickReceiptImages([]); setQuickSavedMessage(null);
    setOtherTxModal(false); setTxTitle(''); setTxAmount(''); setEditingBudgetCat(null); setIsNewBudgetModal(false); setBudgetLimitInput('');
    setEditingTx(null); setEditTxReceipts([]);
    setQuickAccountId((prev) => prev || state.accounts[0]?.id || ''); setTxAccountId(''); setTxTargetAccountId(''); setSearchQuery('');
  });

  const accountMap = useMemo(() => new Map(state.accounts.map((a) => [a.id, a])), [state.accounts]);
  const selectedQuickAccount =
    accountMap.get(quickAccountId) || state.accounts[0];

  // Dropdown Options
  const purposeDropdownOptions: DropdownOption[] = useMemo(
    () =>
      QUICK_EXPENSE_PURPOSES.map((p) => ({
        value: p.key,
        label: p.label,
        icon: p.icon,
        badgeColor: p.color,
      })),
    []
  );

  const accountDropdownOptions: DropdownOption[] = useMemo(
    () =>
      state.accounts.map((acc) => ({
        value: acc.id,
        label: acc.name,
        subLabel: `المتاح: ${formatMoney(acc.balance, acc.currency)} (${
          acc.isCash ? 'نقدي كاش' : acc.bankName
        })`,
        icon: acc.isCash ? 'cash-outline' : 'card-outline',
        badgeColor: acc.color,
      })),
    [state.accounts]
  );

  const incomeCategoryOptions: DropdownOption[] = useMemo(
    () =>
      INCOME_CATEGORIES.map((c) => ({
        value: c,
        label: c,
        icon: 'trending-up-outline',
      })),
    []
  );

  const allBudgetCategories = useMemo(
    () => Array.from(new Set([...QUICK_EXPENSE_PURPOSES.map((p) => p.key), ...EXPENSE_CATEGORIES])),
    []
  );

  const availableBudgetCategories = useMemo(() => {
    const existing = new Set(state.budgets.map((b) => b.category));
    const unused = allBudgetCategories.filter((cat) => !existing.has(cat));
    return unused.length > 0 ? unused : allBudgetCategories;
  }, [state.budgets, allBudgetCategories]);

  // Totals (Operating expenses + Cheque Liquidation Fees, excluding debt issuances/repayments and USD deal commissions)
  const totalExpensesLyd = useMemo(
    () => calculateOperatingExpensesLyd(state.transactions),
    [state.transactions]
  );

  const totalIncomeLyd = useMemo(
    () =>
      state.transactions
        .filter(
          (t) =>
            (t.type === 'income' || t.type === 'deal_sell') &&
            t.currency === 'LYD' &&
            !isDebtTransaction(t)
        )
        .reduce((s, t) => s + t.amount, 0),
    [state.transactions]
  );

  const todayIso = financialDate();
  const currentMonthKey = todayIso.slice(0, 7);
  const { prevMonthKey, thirtyDaysAgoIso } = useMemo(() => {
    const [yr, mo, dy] = todayIso.split('-').map(Number);
    const prevDate = new Date(Date.UTC(yr || 2026, (mo || 1) - 2, 1));
    const prevKey = prevDate.toISOString().slice(0, 7);
    const thirtyDate = new Date(Date.UTC(yr || 2026, (mo || 1) - 1, (dy || 1) - 30));
    return { prevMonthKey: prevKey, thirtyDaysAgoIso: thirtyDate.toISOString().split('T')[0] };
  }, [todayIso]);

  const monthlySpentByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of state.transactions) {
      if (
        (t.type === 'expense' || t.type === 'cheque_liquidation') &&
        t.currency === 'LYD' &&
        t.date.slice(0, 7) === currentMonthKey
      ) {
        const val = t.type === 'cheque_liquidation' ? t.feeAmount || 0 : t.amount;
        map.set(t.category, (map.get(t.category) || 0) + val);
      }
    }
    return map;
  }, [state.transactions, currentMonthKey]);

  const filteredTransactions = useMemo(
    () =>
      state.transactions.filter((tx) => {
        if (monthFilter === 'current_month' && tx.date.slice(0, 7) !== currentMonthKey) {
          return false;
        }
        if (monthFilter === 'prev_month' && tx.date.slice(0, 7) !== prevMonthKey) {
          return false;
        }
        if (monthFilter === 'last_30_days' && tx.date.slice(0, 10) < thirtyDaysAgoIso) {
          return false;
        }
        if (
          typeFilter === 'expense' &&
          tx.type !== 'expense' &&
          tx.type !== 'cheque_liquidation'
        ) {
          return false;
        }
        if (typeFilter === 'income' && tx.type !== 'income') return false;
        if (
          typeFilter === 'deals' &&
          tx.type !== 'deal_buy' &&
          tx.type !== 'deal_sell' &&
          tx.type !== 'deal_personal_take'
        ) {
          return false;
        }
        if (methodFilter === 'cash' && tx.paymentMethod !== 'cash') return false;
        if (methodFilter === 'bank' && tx.paymentMethod === 'cash') return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return (
            tx.title.toLowerCase().includes(q) ||
            tx.category.toLowerCase().includes(q) ||
            (tx.notes && tx.notes.toLowerCase().includes(q))
          );
        }
        return true;
      }),
    [state.transactions, monthFilter, currentMonthKey, prevMonthKey, thirtyDaysAgoIso, typeFilter, methodFilter, searchQuery]
  );

  // 1-Tap Save Quick Expense
  const handleQuickExpenseSubmit = async () => {
    const amt = quickAmountValue;
    const acc = selectedQuickAccount;
    if (amt === null || amt <= 0) return reject('أدخل مبلغ مصروف صحيحاً أكبر من صفر.', 'quickAmount');
    if (!acc) return reject('اختر حساباً موجوداً لخصم المصروف.');

    const purposeObj =
      QUICK_EXPENSE_PURPOSES.find((p) => p.key === quickPurposeKey) ||
      QUICK_EXPENSE_PURPOSES[0];

    const detail = quickCustomDetail.trim();
    const finalTitle = detail
      ? `${purposeObj.shortLabel}: ${detail}`
      : `سحب مصروف (${purposeObj.shortLabel})`;

    const method: PaymentMethodType = acc.isCash ? 'cash' : 'card';

    if (!await submit(() => addTransaction({
      idempotencyKey: submissionKey + ":addTransaction",
      title: finalTitle,
      type: 'expense',
      amount: amt,
      currency: acc.currency,
      category: purposeObj.key,
      accountId: acc.id,
      paymentMethod: method,
      receiptImages: quickReceiptImages.length > 0 ? quickReceiptImages : undefined,
      notes: detail ? `الغرض: ${detail} — سحب من ${acc.name}` : undefined,
    }))) return;
    setSubmissionKey(nextSubmissionKey());

    setQuickAmount('');
    setQuickCustomDetail('');
    setQuickReceiptImages([]);
    setQuickSavedMessage(
      `✓ تم خصم ${formatMoney(amt, acc.currency)} لغرض (${
        detail || purposeObj.shortLabel
      }) من حساب «${acc.name}»`
    );
    if (quickTimerRef.current) clearTimeout(quickTimerRef.current);
    quickTimerRef.current = setTimeout(() => {
      setQuickSavedMessage(null);
    }, 4500);
  };

  const handleSaveOtherTransaction = async () => {
    const amt = parseFinancialInput(txAmount);
    if (amt === null || amt <= 0) return reject('أدخل مبلغ حركة صحيحاً أكبر من صفر.', 'txAmount');
    if (!txAccountId) return reject('اختر حساباً موجوداً للحركة المالية.');
    const selectedAcc = accountMap.get(txAccountId);
    const currency: Currency = selectedAcc?.currency || 'LYD';

    if (txType === 'transfer') {
      const targetAcc = accountMap.get(txTargetAccountId);
      if (
        !targetAcc ||
        targetAcc.id === txAccountId ||
        targetAcc.currency !== currency
      ) {
        return reject('اختر حساباً مستلماً مختلفاً وبالعملة نفسها.');
      }
    }

    if (!await submit(() => addTransaction({
      idempotencyKey: submissionKey + ":addTransaction",
      title:
        txTitle.trim() ||
        (txType === 'income'
          ? `إيداع / إيراد: ${txCategory}`
          : 'تحويل بين الحسابات'),
      type: txType,
      amount: amt,
      currency,
      category: txType === 'transfer' ? 'تحويل داخلي' : txCategory,
      accountId: txAccountId,
      targetAccountId: txType === 'transfer' ? txTargetAccountId : undefined,
      paymentMethod: selectedAcc?.isCash ? 'cash' : 'transfer',
    }))) return;
    setSubmissionKey(nextSubmissionKey());

    setTxTitle('');
    setTxAmount('');
    setOtherTxModal(false);
  };

  const openEditTxModal = (tx: Transaction) => {
    setEditingTx(tx);
    setEditTxTitle(tx.title);
    setEditTxAmount(String(tx.amount));
    setEditTxCategory(tx.category);
    setEditTxAccountId(tx.accountId);
    setEditTxPaymentMethod(tx.paymentMethod);
    setEditTxNotes(tx.notes || '');
    setEditTxReceipts(tx.receiptImages || []);
  };

  const handleSaveEditTx = async () => {
    if (!editingTx) return;
    if (!editTxTitle.trim()) return reject('أدخل وصف الحركة قبل الحفظ.', 'editTxTitle');
    const isStandaloneCashflow = editingTx.type === 'expense' || editingTx.type === 'income';
    let parsedAmt: number | undefined;
    if (isStandaloneCashflow) {
      const nextAmt = parseFinancialInput(editTxAmount);
      if (nextAmt === null || nextAmt <= 0) {
        return reject('أدخل مبلغاً صحيحاً أكبر من صفر.', 'editTxAmount');
      }
      parsedAmt = nextAmt;
    }
    const ok = await submit(() => updateTransaction({
      txId: editingTx.id,
      title: editTxTitle.trim(),
      category: isStandaloneCashflow ? editTxCategory : undefined,
      amount: parsedAmt,
      accountId: isStandaloneCashflow ? editTxAccountId : undefined,
      paymentMethod: editingTx.type === 'cheque_liquidation' ? undefined : editTxPaymentMethod,
      notes: editTxNotes.trim(),
      receiptImages: editTxReceipts,
    }));
    if (ok) setEditingTx(null);
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bg }]}
      contentContainerStyle={styles.content}
    >
      <FinancialSaveNotice error={submissionError} />
      {exportStatusMessage ? (
        <View
          style={{
            marginBottom: 12,
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: theme.primary,
            backgroundColor: theme.primarySoft,
          }}
        >
          <Text style={{ color: theme.primary, fontSize: 13, fontWeight: '600', textAlign: 'right' }}>
            {exportStatusMessage}
          </Text>
        </View>
      ) : null}
      {/* ================================================================
          1. FAST & CONCISE EXPENSE CARD (إضافة مصروف سريعة بقوائم منسدلة غير مزدحمة)
         ================================================================ */}
      <View
        style={[
          styles.quickExpenseCard,
          {
            backgroundColor: theme.card,
            borderColor: theme.border,
          },
        ]}
      >
        <View style={styles.quickCardHeader}>
          <View style={styles.quickHeaderRight}>
            <View
              style={[
                styles.quickHeaderIcon,
                { backgroundColor: theme.primarySoft },
              ]}
            >
              <Ionicons
                name="wallet-outline"
                size={18}
                color={theme.primary}
              />
            </View>
            <View>
              <Text style={[styles.quickCardTitle, { color: theme.text }]}>
                سحب مصروف سريع
              </Text>
              <Text
                style={[styles.quickCardSub, { color: theme.textSecondary }]}
              >
                القيمة المسحوبة ← اختر الغرض والحساب من القائمة المنسدلة
              </Text>
            </View>
          </View>
        </View>

        {/* 1. القيمة المسحوبة */}
        <Text style={[styles.fieldLabel, { color: theme.textSecondary }]}>
          1. القيمة المسحوبة ({selectedQuickAccount?.currency || 'LYD'})
        </Text>
        <TextInput accessibilityLabel="قيمة المصروف السريع" ref={fieldRef('quickAmount')} editable={!saving}
          style={[
            styles.amountInput,
            {
              backgroundColor: theme.inputBg,
              borderColor: quickAmount ? theme.primary : theme.border,
              color: theme.text,
            },
            styles.touchTarget,
          ]}
          keyboardType="numeric"
          value={quickAmount}
          onChangeText={setQuickAmount}
          placeholder="أدخل المبلغ المسحوب (مثلاً 50)..."
          placeholderTextColor={theme.textMuted}
        />

        {/* 2. الغرض + 3. الحساب في قوائم منسدلة متناسقة */}
        <View style={[styles.twoColRow, isSmallPhone && { flexDirection: 'column' }]}>
          <View style={{ flex: 1 }}>
            <CalmDropdown disabled={saving}
              label="2. لأي غرض؟"
              value={quickPurposeKey}
              options={purposeDropdownOptions}
              onSelect={setQuickPurposeKey}
            />
          </View>

          <View style={{ flex: 1 }}>
            <CalmDropdown disabled={saving}
              label="3. سُحبت من أي حساب؟"
              value={selectedQuickAccount?.id || ''}
              options={accountDropdownOptions}
              onSelect={setQuickAccountId}
            />
          </View>
        </View>

        {/* تفصيل اختياري */}
        <TextInput accessibilityLabel="ملاحظات المصروف السريع" ref={fieldRef('quickCustomDetail')} editable={!saving}
          style={[
            styles.noteInput,
            {
              backgroundColor: theme.inputBg,
              borderColor: theme.border,
              color: theme.text,
              marginTop: 6,
            },
            styles.touchTarget,
          ]}
          value={quickCustomDetail}
          onChangeText={setQuickCustomDetail}
          placeholder="ملاحظة اختيارية (مثلاً: غداء، بنزين، قميص)..."
          placeholderTextColor={theme.textMuted}
        />

        <ReceiptAttachmentField
          label="إرفاق صورة فاتورة / إيصال (اختياري):"
          images={quickReceiptImages}
          onChange={setQuickReceiptImages}
          accentColor={theme.primary}
        />

        {/* Confirmation Banner if just saved */}
        {quickSavedMessage ? (
          <View
            style={[
              styles.savedFeedbackBox,
              {
                backgroundColor: theme.successSoft,
                borderColor: theme.success,
              },
            ]}
          >
            <Text accessibilityLiveRegion="polite" style={[styles.savedFeedbackText, { color: theme.success }]}>
              {quickSavedMessage}
            </Text>
          </View>
        ) : null}

        {/* Submit Button */}
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
          style={[
            styles.submitQuickBtn,
            {
              backgroundColor:
                quickAmountPreview > 0 ? theme.primary : theme.textMuted,
            },
            styles.touchTarget,
          ]}
          onPress={handleQuickExpenseSubmit}
        >
          <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
          <Text style={styles.submitQuickBtnText} numberOfLines={1}>
            {quickAmountPreview > 0
              ? `سحب ${formatMoney(
                  quickAmountPreview,
                  selectedQuickAccount?.currency || 'LYD'
                )} (${quickCustomDetail.trim() || quickPurposeKey}) من ${
                  selectedQuickAccount?.name || ''
                }`
              : 'سحب وحفظ المصروف الآن'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Secondary Action Bar: Record Income / Transfer / Export */}
      <View style={styles.secondaryActionRow}>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
          style={[
            styles.secondaryActionBtn,
            { backgroundColor: theme.card, borderColor: theme.border },
            styles.touchTarget,
          ]}
          onPress={() => {
            const firstAcc = state.accounts[0];
            setTxAccountId(firstAcc?.id || '');
            const sameCurrTarget = state.accounts.find(
              (a) => a.id !== firstAcc?.id && a.currency === firstAcc?.currency
            );
            setTxTargetAccountId(sameCurrTarget?.id || '');
            setOtherTxModal(true);
          }}
        >
          <Ionicons
            name="add-circle-outline"
            size={17}
            color={theme.primary}
          />
          <Text style={[styles.secondaryActionBtnText, { color: theme.text }]}>
            إيراد وارد أو تحويل داخلي
          </Text>
        </TouchableOpacity>

        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
          style={[
            styles.exportBtn,
            { backgroundColor: theme.blueSoft, borderColor: theme.blue },
            styles.touchTarget,
          ]}
          onPress={async () => {
            const csv = generateTransactionsCsv(state);
            const ok = await exportFileOrShare('كشف_الحركات_والمصاريف_مالي.csv', csv);
            if (exportTimerRef.current) clearTimeout(exportTimerRef.current);
            setExportStatusMessage(
              ok ? 'تم تجهيز ومشاركة كشف الحركات والمصاريف بنجاح.' : 'تعذر تصدير سجل الحركات أو أُلغيت العملية.'
            );
            exportTimerRef.current = setTimeout(() => setExportStatusMessage(null), 4000);
          }}
        >
          <Ionicons name="download-outline" size={17} color={theme.blue} />
          <Text style={[styles.exportBtnText, { color: theme.blue }]}>
            Excel
          </Text>
        </TouchableOpacity>
      </View>

      {/* Clean 2-Item Summary Row */}
      <View style={styles.summaryRow}>
        <View
          style={[
            styles.summaryCard,
            {
              backgroundColor: theme.card,
              borderColor: theme.border,
            },
          ]}
        >
          <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
            إجمالي المسحوبات والمصاريف
          </Text>
          <Text style={[styles.summaryVal, { color: theme.danger }]}>
            {formatMoney(totalExpensesLyd, 'LYD')}
          </Text>
        </View>
        <View
          style={[
            styles.summaryCard,
            {
              backgroundColor: theme.card,
              borderColor: theme.border,
            },
          ]}
        >
          <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
            إجمالي الإيرادات الواردة
          </Text>
          <Text style={[styles.summaryVal, { color: theme.success }]}>
            {formatMoney(totalIncomeLyd, 'LYD')}
          </Text>
        </View>
      </View>

      {/* Sub-navigation: Ledger vs Monthly Budgets */}
      <View accessibilityRole="tablist" accessibilityLabel="سجل المصروفات والميزانيات"
        style={[
          styles.subTabs,
          { backgroundColor: theme.cardAlt, borderColor: theme.border },
        ]}
      >
        <TouchableOpacity aria-selected={subTab === 'ledger'} accessibilityRole="tab" accessibilityState={{ disabled: saving, selected: subTab === 'ledger' }} disabled={saving}
          style={[
            styles.subTab,
            subTab === 'ledger' && {
              backgroundColor: theme.card,
              shadowColor: '#000',
              shadowOpacity: 0.05,
              shadowRadius: 4,
              elevation: 1,
            },
            styles.touchTarget,
          ]}
          onPress={() => setSubTab('ledger')}
        >
          <Ionicons
            name="list-outline"
            size={16}
            color={subTab === 'ledger' ? theme.primary : theme.textSecondary}
          />
          <Text
            style={[
              styles.subTabText,
              {
                color:
                  subTab === 'ledger' ? theme.primary : theme.textSecondary,
              },
              subTab === 'ledger' && { fontWeight: 'bold' },
            ]}
          >
            سجل المسحوبات والحركات ({filteredTransactions.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity aria-selected={subTab === 'budgets'} accessibilityRole="tab" accessibilityState={{ disabled: saving, selected: subTab === 'budgets' }} disabled={saving}
          style={[
            styles.subTab,
            subTab === 'budgets' && {
              backgroundColor: theme.card,
              shadowColor: '#000',
              shadowOpacity: 0.05,
              shadowRadius: 4,
              elevation: 1,
            },
            styles.touchTarget,
          ]}
          onPress={() => setSubTab('budgets')}
        >
          <Ionicons
            name="pie-chart-outline"
            size={16}
            color={subTab === 'budgets' ? theme.primary : theme.textSecondary}
          />
          <Text
            style={[
              styles.subTabText,
              {
                color:
                  subTab === 'budgets' ? theme.primary : theme.textSecondary,
              },
              subTab === 'budgets' && { fontWeight: 'bold' },
            ]}
          >
            مراقبة المصاريف حسب الغرض
          </Text>
        </TouchableOpacity>
      </View>

      {subTab === 'ledger' ? (
        <>
          {/* Compact Search + Dropdown Filters Row */}
          <View style={styles.filtersToolbar}>
            <View
              style={[
                styles.searchBox,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}
            >
              <Ionicons
                name="search-outline"
                size={16}
                color={theme.textMuted}
              />
              <TextInput accessibilityLabel="البحث عن حركة بالغرض أو الحساب" ref={fieldRef('searchQuery')} role="searchbox" editable={!saving}
                style={[styles.searchInput, { color: theme.text }, styles.touchTarget]}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="بحث بالغرض أو الحساب..."
                placeholderTextColor={theme.textMuted}
              />
            </View>

            <View style={styles.twoColRow}>
              <CalmDropdown disabled={saving} label="تصفية نوع الحركة"
                compact
                value={typeFilter}
                options={[
                  {
                    value: 'all',
                    label: 'النوع: كل الحركات',
                    icon: 'layers-outline',
                  },
                  {
                    value: 'expense',
                    label: 'المصاريف والمسحوبات فقط',
                    icon: 'arrow-up-circle-outline',
                  },
                  {
                    value: 'income',
                    label: 'الإيرادات الواردة فقط',
                    icon: 'arrow-down-circle-outline',
                  },
                  {
                    value: 'deals',
                    label: 'حركات تداول الدولار',
                    icon: 'trending-up-outline',
                  },
                ]}
                onSelect={(v) => setTypeFilter(v as any)}
              />

              <CalmDropdown disabled={saving} label="تصفية طريقة الدفع"
                compact
                value={methodFilter}
                options={[
                  {
                    value: 'all',
                    label: 'الدفع: كاش + مصارف',
                    icon: 'wallet-outline',
                  },
                  {
                    value: 'cash',
                    label: 'كاش نقدي فقط',
                    icon: 'cash-outline',
                  },
                  {
                    value: 'bank',
                    label: 'مصارف وبطاقات فقط',
                    icon: 'card-outline',
                  },
                ]}
                onSelect={(v) => setMethodFilter(v as any)}
              />
            </View>

            <CalmDropdown disabled={saving} label="تصفية الفترة الزمنية"
              compact
              value={monthFilter}
              options={[
                {
                  value: 'all',
                  label: 'الفترة: كل الشهور',
                  icon: 'calendar-outline',
                },
                {
                  value: 'current_month',
                  label: `الشهر الحالي (${currentMonthKey})`,
                  icon: 'today-outline',
                },
                {
                  value: 'prev_month',
                  label: `الشهر الماضي (${prevMonthKey})`,
                  icon: 'time-outline',
                },
                {
                  value: 'last_30_days',
                  label: 'آخر 30 يوماً',
                  icon: 'calendar-number-outline',
                },
              ]}
              onSelect={(v) => setMonthFilter(v as any)}
            />
          </View>

          {/* Transactions Cards */}
          {filteredTransactions.length === 0 ? (
            <View
              style={[
                styles.txCard,
                { backgroundColor: theme.card, borderColor: theme.border, alignItems: 'center', paddingVertical: 24, gap: 10 },
              ]}
            >
              <Ionicons name="receipt-outline" size={30} color={theme.textMuted} />
              <Text style={[styles.txNotes, { color: theme.textMuted, textAlign: 'center', fontSize: 13 }]}>
                {state.transactions.length === 0
                  ? 'لا توجد حركات مالية مسجلة بعد'
                  : 'لا توجد حركات مطابقة للفلاتر الحالية'}
              </Text>
              {(searchQuery || typeFilter !== 'all' || methodFilter !== 'all' || monthFilter !== 'all') && (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="إعادة ضبط فلاتر الحركات"
                  style={[styles.saveBtn, { backgroundColor: theme.primary }, styles.touchTarget]}
                  onPress={() => {
                    setSearchQuery('');
                    setTypeFilter('all');
                    setMethodFilter('all');
                    setMonthFilter('all');
                  }}
                >
                  <Text style={styles.saveBtnText}>إعادة ضبط الفلاتر</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
          <PagedRows items={filteredTransactions} label="سجل الحركات" disabled={saving} resetKey={JSON.stringify([typeFilter, methodFilter, monthFilter, searchQuery])}>{(tx) => {
            const acc = accountMap.get(tx.accountId);
            const isPositive =
              tx.type === 'income' ||
              tx.type === 'deal_sell' ||
              (tx.type === 'debt_settlement' &&
                (tx.title.startsWith('تحصيل') || tx.title.startsWith('استلام')));
            const isInternalTransfer =
              tx.type === 'cheque_liquidation' || tx.type === 'transfer';
            return (
              <View
                key={tx.id}
                style={[
                  styles.txCard,
                  { backgroundColor: theme.card, borderColor: theme.border },
                ]}
              >
                <View style={styles.txCardTop}>
                  <View style={styles.txCardRight}>
                    <View
                      style={[
                        styles.txIcon,
                        {
                          backgroundColor: isPositive
                            ? theme.successSoft
                            : isInternalTransfer
                            ? theme.blueSoft
                            : theme.dangerSoft,
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          isPositive
                            ? 'arrow-down'
                            : isInternalTransfer
                            ? 'swap-horizontal'
                            : 'arrow-up'
                        }
                        size={18}
                        color={
                          isPositive
                            ? theme.success
                            : isInternalTransfer
                            ? theme.blue
                            : theme.danger
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.txTitle, { color: theme.text }]}>
                        {tx.title}
                      </Text>
                      <Text
                        style={[styles.txSub, { color: theme.textSecondary }]}
                      >
                        الغرض:{' '}
                        <Text
                          style={{ color: theme.primary, fontWeight: 'bold' }}
                        >
                          {tx.category}
                        </Text>{' '}
                        • الحساب:{' '}
                        <Text style={{ color: theme.text, fontWeight: 'bold' }}>
                          {acc?.name || 'حساب'}
                        </Text>{' '}
                        • {tx.date}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.txCardLeft}>
                    <Text
                      style={[
                        styles.txAmount,
                        {
                          color: isPositive
                            ? theme.success
                            : isInternalTransfer
                            ? theme.blue
                            : theme.danger,
                        },
                      ]}
                    >
                      {isPositive ? '+' : isInternalTransfer ? '⇄ ' : '-'}
                      {formatMoney(tx.amount, tx.currency)}
                    </Text>
                    <View
                      style={[
                        styles.methodBadge,
                        { backgroundColor: theme.cardAlt },
                      ]}
                    >
                      <Text
                        style={[
                          styles.methodBadgeText,
                          { color: theme.textSecondary },
                        ]}
                      >
                        {getPaymentMethodLabel(tx.paymentMethod)}
                      </Text>
                    </View>
                  </View>
                </View>

                {tx.receiptImages && tx.receiptImages.length > 0 && (
                  <View style={{ marginBottom: 8 }}>
                    <ReceiptInlineStrip
                      images={tx.receiptImages}
                      title={tx.title}
                      compactLabel="إيصال"
                      accentColor={theme.primary}
                    />
                  </View>
                )}

                <View
                  style={[styles.txFooter, { borderTopColor: theme.border }]}
                >
                  <Text
                    style={[styles.txNotes, { color: theme.textSecondary }]}
                  >
                    {tx.notes || `حركة مسجلة على ${acc?.name || 'الحساب'}`}
                  </Text>
                  <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                    {!tx.debtId && !tx.dealId && !tx.installmentId && !tx.saleId && (
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityState={{ disabled: saving }}
                        accessibilityLabel={`تعديل حركة ${tx.title}`}
                        disabled={saving}
                        style={[
                          styles.deleteSmallBtn,
                          { backgroundColor: theme.primarySoft },
                          styles.touchTarget,
                        ]}
                        onPress={() => openEditTxModal(tx)}
                      >
                        <Ionicons
                          name="create-outline"
                          size={13}
                          color={theme.primary}
                        />
                        <Text
                          style={{
                            color: theme.primary,
                            fontSize: 10,
                            fontWeight: '600',
                          }}
                        >
                          تعديل
                        </Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} accessibilityLabel={`حذف حركة ${tx.title}`} disabled={saving}
                      style={[
                        styles.deleteSmallBtn,
                        { backgroundColor: theme.dangerSoft },
                        styles.touchTarget,
                      ]}
                      onPress={() => setTxToDelete(tx)}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={13}
                        color={theme.danger}
                      />
                      <Text
                        style={{
                          color: theme.danger,
                          fontSize: 10,
                          fontWeight: '600',
                        }}
                      >
                        حذف واسترجاع الرصيد
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            );
          }}</PagedRows>
          )}
        </>
      ) : (
        /* Budgets & Categories Analytics View */
        <View>
          <View style={[styles.secondaryActionRow, { marginBottom: 10, alignItems: 'center', justifyContent: 'space-between' }]}>
            <Text style={[styles.budgetIntro, { color: theme.textSecondary, flex: 1, marginBottom: 0 }]}>
              تتبع مصاريفك الشهرية حسب كل غرض (أكل، ملابس، سيارة، منزل...) مقارنة بالسقف الشهري:
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="إضافة ميزانية شهرية جديدة"
              accessibilityState={{ disabled: saving }}
              disabled={saving}
              style={[styles.saveBtn, { backgroundColor: theme.primary }, styles.touchTarget]}
              onPress={() => {
                setIsNewBudgetModal(true);
                setEditingBudgetCat(availableBudgetCategories[0] || EXPENSE_CATEGORIES[0]);
                setBudgetLimitInput('');
              }}
            >
              <Text style={styles.saveBtnText}>+ إضافة ميزانية</Text>
            </TouchableOpacity>
          </View>
          {state.budgets.length === 0 ? (
            <View
              style={[
                styles.budgetCard,
                { backgroundColor: theme.card, borderColor: theme.border, alignItems: 'center', paddingVertical: 24, gap: 10 },
              ]}
            >
              <Ionicons name="pie-chart-outline" size={30} color={theme.textMuted} />
              <Text style={[styles.txNotes, { color: theme.textMuted, textAlign: 'center', fontSize: 13 }]}>
                لم تحدد ميزانيات شهرية بعد لمراقبة سقوف المصاريف
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="إضافة أول ميزانية شهرية"
                style={[styles.saveBtn, { backgroundColor: theme.primary }, styles.touchTarget]}
                onPress={() => {
                  setIsNewBudgetModal(true);
                  setEditingBudgetCat(availableBudgetCategories[0] || EXPENSE_CATEGORIES[0]);
                  setBudgetLimitInput('');
                }}
              >
                <Text style={styles.saveBtnText}>إضافة أول ميزانية شهرية</Text>
              </TouchableOpacity>
            </View>
          ) : (
          <PagedRows items={state.budgets} label="الميزانيات" disabled={saving}>{(b) => {
            const spentLyd = monthlySpentByCategory.get(b.category) || 0;

            const pct =
              b.monthlyLimitLyd > 0
                ? Math.min(
                    100,
                    Math.round((spentLyd / b.monthlyLimitLyd) * 100)
                  )
                : 0;

            const barColor =
              pct >= 100
                ? theme.danger
                : pct >= 75
                ? theme.warning
                : theme.primary;

            return (
              <View
                key={b.id}
                style={[
                  styles.budgetCard,
                  { backgroundColor: theme.card, borderColor: theme.border },
                ]}
              >
                <View style={styles.budgetHeader}>
                  <View style={styles.budgetTitleRow}>
                    <View
                      style={[styles.budgetDot, { backgroundColor: b.color }]}
                    />
                    <Text style={[styles.budgetCatName, { color: theme.text }]}>
                      {b.category}
                    </Text>
                  </View>
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
                    style={[
                      styles.editBudgetBtn,
                      {
                        backgroundColor: theme.blueSoft,
                        borderColor: theme.blue,
                      },
                      styles.touchTarget,
                    ]}
                    onPress={() => {
                      setEditingBudgetCat(b.category);
                      setBudgetLimitInput(String(b.monthlyLimitLyd));
                    }}
                  >
                    <Ionicons
                      name="create-outline"
                      size={15}
                      color={theme.blue}
                    />
                    <Text
                      style={[styles.editBudgetText, { color: theme.blue }]}
                    >
                      تعديل السقف
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.budgetAmountsRow}>
                  <Text
                    style={[
                      styles.budgetSpentText,
                      { color: theme.textSecondary },
                    ]}
                  >
                    المصروف الفعلي:{' '}
                    <Text style={{ color: theme.text, fontWeight: 'bold' }}>
                      {formatMoney(spentLyd, 'LYD')}
                    </Text>
                  </Text>
                  <Text
                    style={[styles.budgetLimitText, { color: theme.textMuted }]}
                  >
                    من أصل {formatMoney(b.monthlyLimitLyd, 'LYD')} ({pct}%)
                  </Text>
                </View>

                <View
                  style={[
                    styles.progressBarBg,
                    { backgroundColor: theme.cardAlt },
                  ]}
                >
                  <View
                    style={[
                      styles.progressBarFill,
                      { width: `${pct}%`, backgroundColor: barColor },
                    ]}
                  />
                </View>
              </View>
            );
          }}</PagedRows>
          )}
        </View>
      )}

      {/* Modal: Record Income or Internal Transfer (Using Clean Dropdowns) */}
      <Modal
        visible={otherTxModal}
        transparent
        animationType="fade"
        onRequestClose={() => setOtherTxModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { backgroundColor: theme.overlay }]}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            <ScrollView showsVerticalScrollIndicator={false}>
              <FinancialSaveNotice error={submissionError} />
              <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.text }]}>
                تسجيل إيراد وارد أو تحويل بين حساباتك
              </Text>

            <CalmDropdown disabled={saving}
              label="نوع العملية:"
              value={txType}
              options={[
                {
                  value: 'income',
                  label: 'إيراد وارد / تغذية حساب',
                  icon: 'arrow-down-circle-outline',
                },
                {
                  value: 'transfer',
                  label: 'تحويل داخلي بين حسابين',
                  icon: 'swap-horizontal-outline',
                },
              ]}
              onSelect={(v) => {
                const nextType = v as 'income' | 'transfer';
                setTxType(nextType);
                if (nextType === 'transfer') {
                  const fromAcc = accountMap.get(txAccountId);
                  const validTarget = state.accounts.find(
                    (a) =>
                      a.id !== txAccountId && a.currency === fromAcc?.currency
                  );
                  setTxTargetAccountId(validTarget?.id || '');
                }
              }}
            />

            <CalmDropdown disabled={saving}
              label={
                txType === 'transfer' ? 'من الحساب المصدر:' : 'إيداع في حساب:'
              }
              value={txAccountId}
              options={accountDropdownOptions}
              onSelect={(nextAccId) => {
                setTxAccountId(nextAccId);
                const fromAcc = accountMap.get(nextAccId);
                const currentTarget = accountMap.get(txTargetAccountId);
                if (
                  !currentTarget ||
                  currentTarget.id === nextAccId ||
                  currentTarget.currency !== fromAcc?.currency
                ) {
                  const validTarget = state.accounts.find(
                    (a) =>
                      a.id !== nextAccId && a.currency === fromAcc?.currency
                  );
                  setTxTargetAccountId(validTarget?.id || '');
                }
              }}
            />

            {txType === 'transfer' ? (
              <CalmDropdown disabled={saving}
                label="إلى الحساب المستلم (نفس العملة):"
                value={txTargetAccountId}
                options={accountDropdownOptions.filter((a) => {
                  const fromAcc = accountMap.get(txAccountId);
                  const targetAcc = accountMap.get(a.value);
                  return (
                    a.value !== txAccountId &&
                    targetAcc?.currency === fromAcc?.currency
                  );
                })}
                onSelect={setTxTargetAccountId}
              />
            ) : (
              <CalmDropdown disabled={saving}
                label="نوع الإيراد:"
                value={txCategory}
                options={incomeCategoryOptions}
                onSelect={setTxCategory}
              />
            )}

            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              المبلغ
            </Text>
            <TextInput accessibilityLabel="مبلغ الحركة المالية" ref={fieldRef('txAmount')} editable={!saving}
              style={[
                styles.input,
                {
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.text,
                },
                styles.touchTarget,
              ]}
              keyboardType="numeric"
              value={txAmount}
              onChangeText={setTxAmount}
              placeholder="0.00"
              placeholderTextColor={theme.textMuted}
            />

            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              ملاحظة مختصرة (اختياري)
            </Text>
            <TextInput accessibilityLabel="عنوان الحركة المالية" ref={fieldRef('txTitle')} editable={!saving}
              style={[
                styles.input,
                {
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.text,
                },
                styles.touchTarget,
              ]}
              value={txTitle}
              onChangeText={setTxTitle}
              placeholder="مثال: راتب، إيداع نقدي، تغذية..."
              placeholderTextColor={theme.textMuted}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
                style={[
                  styles.cancelBtn,
                  {
                    backgroundColor: theme.cardAlt,
                    borderColor: theme.border,
                  },
                  styles.touchTarget,
                ]}
                onPress={() => setOtherTxModal(false)}
              >
                <Text
                  style={[
                    styles.cancelBtnText,
                    { color: theme.textSecondary },
                  ]}
                >
                  إلغاء
                </Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
                style={[styles.saveBtn, { backgroundColor: theme.primary }, styles.touchTarget]}
                onPress={handleSaveOtherTransaction}
              >
                <Text style={styles.saveBtnText}>حفظ العملية</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 2: Edit or Add Monthly Budget Limit */}
      <Modal
        visible={Boolean(editingBudgetCat)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setEditingBudgetCat(null);
          setIsNewBudgetModal(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { backgroundColor: theme.overlay }]}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            <ScrollView showsVerticalScrollIndicator={false}>
              <FinancialSaveNotice error={submissionError} />
              <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.text }]}>
                {isNewBudgetModal
                  ? 'إضافة ميزانية شهرية جديدة'
                  : `تحديد السقف الشهري لغرض: ${editingBudgetCat}`}
              </Text>
              {isNewBudgetModal && editingBudgetCat && (
                <CalmDropdown
                  disabled={saving}
                  label="اختر الفئة / الغرض:"
                  value={editingBudgetCat}
                  options={availableBudgetCategories.map((cat) => ({
                    value: cat,
                    label: cat,
                    icon: 'pricetag-outline',
                  }))}
                  onSelect={(val) => setEditingBudgetCat(val)}
                />
              )}
            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              الميزانية الشهرية بالدينار الليبي
            </Text>
            <TextInput accessibilityLabel="حد الميزانية الشهري بالدينار" ref={fieldRef('budgetLimitInput')} editable={!saving}
              style={[
                styles.input,
                {
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.text,
                },
                styles.touchTarget,
              ]}
              keyboardType="numeric"
              value={budgetLimitInput}
              onChangeText={setBudgetLimitInput}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
                style={[
                  styles.cancelBtn,
                  {
                    backgroundColor: theme.cardAlt,
                    borderColor: theme.border,
                  },
                  styles.touchTarget,
                ]}
                onPress={() => {
                  setEditingBudgetCat(null);
                  setIsNewBudgetModal(false);
                }}
              >
                <Text
                  style={[
                    styles.cancelBtnText,
                    { color: theme.textSecondary },
                  ]}
                >
                  إلغاء
                </Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
                style={[styles.saveBtn, { backgroundColor: theme.primary }, styles.touchTarget]}
                onPress={async () => {
                  if (editingBudgetCat) {
                    const val = parseFinancialInput(budgetLimitInput);
                    if (val === null || val < 0) return reject('أدخل حد ميزانية صحيحاً لا يقل عن صفر.', 'budgetLimitInput');
                    if (!await submit(() => updateCategoryBudget(editingBudgetCat, val))) return;
                    setEditingBudgetCat(null);
                    setIsNewBudgetModal(false);
                  }
                }}
              >
                <Text style={styles.saveBtnText}>حفظ الميزانية</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 3: Confirm Transaction Deletion */}
      <Modal
        visible={Boolean(txToDelete)}
        transparent
        animationType="fade"
        onRequestClose={() => setTxToDelete(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { backgroundColor: theme.overlay }]}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.danger }]}>
              تأكيد حذف الحركة المالية
            </Text>
            <Text style={{ fontSize: 13, textAlign: 'right', color: theme.textSecondary, marginBottom: 10 }}>
              {txToDelete
                ? `هل تريد حذف "${txToDelete.title}" بقيمة ${formatMoney(txToDelete.amount, txToDelete.currency)} واسترجاع أثرها على الحساب؟`
                : ''}
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="إلغاء حذف الحركة"
                accessibilityState={{ disabled: saving }}
                disabled={saving}
                style={[
                  styles.cancelBtn,
                  { backgroundColor: theme.cardAlt, borderColor: theme.border },
                  styles.touchTarget,
                ]}
                onPress={() => setTxToDelete(null)}
              >
                <Text style={[styles.cancelBtnText, { color: theme.textSecondary }]}>إلغاء</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="تأكيد حذف الحركة واسترجاع الرصيد"
                accessibilityState={{ disabled: saving }}
                disabled={saving}
                style={[styles.saveBtn, { backgroundColor: theme.danger }, styles.touchTarget]}
                onPress={async () => {
                  const target = txToDelete;
                  if (!target) return;
                  if (!await submit(() => deleteTransaction(target.id))) return;
                  setTxToDelete(null);
                }}
              >
                <Text style={styles.saveBtnText}>حذف واسترجاع</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 4: Accounting-Safe Transaction Edit */}
      <Modal
        visible={Boolean(editingTx)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingTx(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { backgroundColor: theme.overlay }]}
        >
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            <ScrollView showsVerticalScrollIndicator={false}>
              <FinancialSaveNotice error={submissionError} />
              <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.text }]}>
                تعديل الحركة المالية
              </Text>

              {editingTx && (editingTx.type === 'transfer' || editingTx.type === 'cheque_liquidation') && (
                <View style={{ backgroundColor: theme.cardAlt, borderColor: theme.border, borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10 }}>
                  <Text style={{ color: theme.textSecondary, fontSize: 11, textAlign: 'right' }}>
                    القيمة والحسابات مقيدة تلقائياً لحركات التحويل وتسييل الصكوك حفاظاً على سلامة الأرصدة والعمولات. يمكنك تعديل الوصف والملاحظات والإيصالات بأمان.
                  </Text>
                </View>
              )}

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                البيان / الوصف
              </Text>
              <TextInput
                accessibilityLabel="وصف الحركة المعدل"
                ref={fieldRef('editTxTitle')}
                editable={!saving}
                style={[
                  styles.input,
                  { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text },
                  styles.touchTarget,
                ]}
                value={editTxTitle}
                onChangeText={setEditTxTitle}
              />

              {editingTx && (editingTx.type === 'expense' || editingTx.type === 'income') && (
                <>
                  <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                    المبلغ ({editingTx.currency})
                  </Text>
                  <TextInput
                    accessibilityLabel="مبلغ الحركة المعدل"
                    ref={fieldRef('editTxAmount')}
                    editable={!saving}
                    keyboardType="decimal-pad"
                    style={[
                      styles.input,
                      { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text },
                      styles.touchTarget,
                    ]}
                    value={editTxAmount}
                    onChangeText={setEditTxAmount}
                  />

                  <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                    التصنيف
                  </Text>
                  <CalmDropdown
                    label="التصنيف"
                    value={editTxCategory}
                    options={editingTx.type === 'income'
                      ? incomeCategoryOptions
                      : allBudgetCategories.map((c) => ({ value: c, label: c, icon: 'pricetag-outline' }))}
                    onSelect={setEditTxCategory}
                  />

                  <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                    الحساب / الخزينة ({editingTx.currency})
                  </Text>
                  <CalmDropdown
                    label="الحساب"
                    value={editTxAccountId}
                    options={accountDropdownOptions.filter((opt) => {
                      const acc = accountMap.get(opt.value);
                      return acc?.currency === editingTx.currency;
                    })}
                    onSelect={setEditTxAccountId}
                  />
                </>
              )}

              {editingTx && editingTx.type !== 'cheque_liquidation' && (
                <>
                  <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                    طريقة الدفع
                  </Text>
                  <CalmDropdown
                    label="طريقة الدفع"
                    value={editTxPaymentMethod}
                    options={[
                      { value: 'cash', label: 'نقدي كاش', icon: 'cash-outline' },
                      { value: 'transfer', label: 'تحويل مصرفي', icon: 'swap-horizontal-outline' },
                      { value: 'cheque', label: 'صك مصرفي', icon: 'document-text-outline' },
                      { value: 'card', label: 'بطاقة', icon: 'card-outline' },
                    ]}
                    onSelect={(v) => setEditTxPaymentMethod(v as PaymentMethodType)}
                  />
                </>
              )}

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                ملاحظات إضافية
              </Text>
              <TextInput
                accessibilityLabel="ملاحظات الحركة المعدلة"
                editable={!saving}
                style={[
                  styles.input,
                  { backgroundColor: theme.inputBg, borderColor: theme.border, color: theme.text },
                  styles.touchTarget,
                ]}
                value={editTxNotes}
                onChangeText={setEditTxNotes}
                placeholder="اختياري..."
                placeholderTextColor={theme.textMuted}
              />

              <ReceiptAttachmentField
                label="مرفقات الإيصال / المستند (اختياري):"
                images={editTxReceipts}
                onChange={setEditTxReceipts}
                accentColor={theme.primary}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="إلغاء تعديل الحركة"
                  accessibilityState={{ disabled: saving }}
                  disabled={saving}
                  style={[styles.cancelBtn, { backgroundColor: theme.cardAlt, borderColor: theme.border }, styles.touchTarget]}
                  onPress={() => setEditingTx(null)}
                >
                  <Text style={[styles.cancelBtnText, { color: theme.textSecondary }]}>إلغاء</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="حفظ تعديل الحركة"
                  accessibilityState={{ disabled: saving }}
                  disabled={saving}
                  style={[styles.saveBtn, { backgroundColor: theme.primary }, styles.touchTarget]}
                  onPress={handleSaveEditTx}
                >
                  <Text style={styles.saveBtnText}>حفظ التعديل</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  touchTarget: { minHeight: 48, minWidth: 48 },
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  quickExpenseCard: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
  },
  quickCardHeader: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  quickHeaderRight: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
  },
  quickHeaderIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickCardTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  quickCardSub: {
    fontSize: 11,
    textAlign: 'right',
    marginTop: 1,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'right',
    marginBottom: 5,
    marginTop: 4,
  },
  amountInput: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  noteInput: {
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 13,
    textAlign: 'right',
  },
  savedFeedbackBox: {
    borderRadius: 10,
    padding: 10,
    marginTop: 6,
    borderWidth: 1,
  },
  savedFeedbackText: {
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  submitQuickBtn: {
    borderRadius: 11,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
    minHeight: 48,
  },
  submitQuickBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 13,
  },
  secondaryActionRow: {
    flexDirection: 'row-reverse',
    gap: 10,
    marginBottom: 14,
  },
  secondaryActionBtn: {
    flex: 2,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    minHeight: 48,
    minWidth: 48,
  },
  secondaryActionBtnText: {
    fontWeight: '600',
    fontSize: 12,
  },
  exportBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    minHeight: 48,
    minWidth: 48,
  },
  exportBtnText: {
    fontWeight: 'bold',
    fontSize: 12,
  },
  summaryRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  summaryCard: {
    flex: 1,
    minWidth: 140,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    alignItems: 'flex-end',
  },
  summaryLabel: {
    fontSize: 11,
    marginBottom: 4,
    fontWeight: '600',
  },
  summaryVal: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  subTabs: {
    flexDirection: 'row-reverse',
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
    borderWidth: 1,
  },
  subTab: {
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 8,
    minHeight: 48,
    minWidth: 48,
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '600',
  },
  filtersToolbar: {
    marginBottom: 12,
    gap: 8,
  },
  searchBox: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    borderRadius: 11,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    textAlign: 'right',
    fontSize: 13,
  },
  txCard: {
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
  },
  txCardTop: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  txCardRight: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  txIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  txSub: {
    fontSize: 11,
    textAlign: 'right',
    marginTop: 2,
  },
  txCardLeft: {
    alignItems: 'flex-start',
    marginRight: 8,
  },
  txAmount: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  methodBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    marginTop: 4,
  },
  methodBadgeText: {
    fontSize: 10,
  },
  txFooter: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  txNotes: {
    fontSize: 11,
    textAlign: 'right',
    flex: 1,
  },
  deleteSmallBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    minHeight: 48,
    minWidth: 48,
  },
  budgetIntro: {
    fontSize: 12,
    textAlign: 'right',
    marginBottom: 12,
  },
  budgetCard: {
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
  },
  budgetHeader: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  budgetTitleRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  budgetDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  budgetCatName: {
    fontSize: 15,
    fontWeight: 'bold',
  },
  editBudgetBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
    minHeight: 48,
    minWidth: 48,
  },
  editBudgetText: {
    fontSize: 11,
    fontWeight: '600',
  },
  budgetAmountsRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  budgetSpentText: {
    fontSize: 12,
  },
  budgetLimitText: {
    fontSize: 12,
  },
  progressBarBg: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    maxWidth: 500,
    width: '100%',
    maxHeight: '90%',
    alignSelf: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'right',
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: 12,
    textAlign: 'right',
    marginBottom: 5,
    marginTop: 6,
    fontWeight: '600',
  },
  input: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    textAlign: 'right',
    fontSize: 14,
  },
  twoColRow: {
    flexDirection: 'row-reverse',
    gap: 10,
    alignItems: 'flex-start',
  },
  modalActions: {
    flexDirection: 'row-reverse',
    justifyContent: 'flex-start',
    gap: 10,
    marginTop: 16,
  },
  cancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  saveBtn: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 13,
  },
});
