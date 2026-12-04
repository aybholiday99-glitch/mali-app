import { PagedRows } from '../components/PagedRows';
import { useFinancialSubmission, FinancialSaveNotice } from '../hooks/useFinancialSubmission';
import { nextSubmissionKey } from '../services/submissionKey';
import { financialPreview, parseFinancialInput } from '../utils/financialInput';
import { proportionalMoney, addMoney } from '../services/financialEngine';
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
import { LIBYAN_BANKS } from '../data/initialData';
import { Account, Currency } from '../types/mali';
import { CalmDropdown } from '../components/CalmDropdown';
import {
  exportFileOrShare,
  formatMoney,
  generateTransactionsCsv,
} from '../utils/exportHelper';
import { useResponsiveLayout } from '../theme/responsive';

export const AccountsScreen: React.FC = () => {
  const { isSmallPhone } = useResponsiveLayout();
  const [submissionKey, setSubmissionKey] = useState(nextSubmissionKey);
  const {
    state,
    theme,
    addAccount,
    updateAccountBalance,
    deleteAccount,
    liquidateChequeToCash,
    addTransaction,
  } = useMali();


  const [filterType, setFilterType] = useState<'all' | 'cash' | 'bank'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);
  const [exportStatusMessage, setExportStatusMessage] = useState<string | null>(null);
  const exportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (exportTimerRef.current) clearTimeout(exportTimerRef.current);
    };
  }, []);

  // Add Account Modal
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [accName, setAccName] = useState('');
  const [selectedBank, setSelectedBank] = useState(LIBYAN_BANKS[1]);
  const [accCurrency, setAccCurrency] = useState<Currency>('LYD');
  const [isCashAcc, setIsCashAcc] = useState(false);
  const [initialBalance, setInitialBalance] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accNotes, setAccNotes] = useState('');

  // Cheque Liquidation Modal
  const [liqModalVisible, setLiqModalVisible] = useState(false);
  const bankLydAccounts = state.accounts.filter(
    (a) => a.currency === 'LYD' && !a.isCash
  );
  const cashLydAccounts = state.accounts.filter(
    (a) => a.currency === 'LYD' && a.isCash
  );

  const [sourceBankId, setSourceBankId] = useState(
    bankLydAccounts[0]?.id || ''
  );
  const [targetCashId, setTargetCashId] = useState(
    cashLydAccounts[0]?.id || ''
  );
  const [chequeAmount, setChequeAmount] = useState('10000');
  const [discountPct, setDiscountPct] = useState(
    String(state.marketRates.defaultChequeDiscountPercent)
  );
  const [liqNotes, setLiqNotes] = useState('');

  // Direct Transfer Modal (تحويل مباشر بين حساباتي)
  const [transferModalVisible, setTransferModalVisible] = useState(false);
  const [trFromId, setTrFromId] = useState(state.accounts[0]?.id || '');
  const [trToId, setTrToId] = useState(state.accounts[1]?.id || '');
  const [trAmountStr, setTrAmountStr] = useState('1000');
  const [trNotes, setTrNotes] = useState('');

  // Edit Balance Modal
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [newBalanceStr, setNewBalanceStr] = useState('');

  const { submit, saving, error: submissionError, reject, fieldRef } = useFinancialSubmission(() => {
    setSubmissionKey(nextSubmissionKey()); setAddModalVisible(false); setLiqModalVisible(false); setTransferModalVisible(false); setEditingAccount(null);
    setAccName(''); setInitialBalance(''); setAccountNumber(''); setAccNotes(''); setLiqNotes(''); setTrNotes(''); setNewBalanceStr('');
    setSourceBankId(''); setTargetCashId(''); setTrFromId(''); setTrToId('');
    setChequeAmount(''); setDiscountPct(''); setTrAmountStr('');
  });

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.accounts.filter((a) => {
      if (filterType === 'cash' && !a.isCash) return false;
      if (filterType === 'bank' && a.isCash) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.bankName.toLowerCase().includes(q) ||
        (a.accountNumber || '').toLowerCase().includes(q)
      );
    });
  }, [state.accounts, filterType, searchQuery]);

  const txCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of state.transactions) {
      counts.set(t.accountId, (counts.get(t.accountId) || 0) + 1);
      if (t.targetAccountId && t.targetAccountId !== t.accountId) {
        counts.set(t.targetAccountId, (counts.get(t.targetAccountId) || 0) + 1);
      }
    }
    return counts;
  }, [state.transactions]);

  const { totalCashLyd, totalBankLyd, totalUsd } = useMemo(
    () => ({
      totalCashLyd: state.accounts
        .filter((a) => a.currency === 'LYD' && a.isCash)
        .reduce((s, a) => s + a.balance, 0),
      totalBankLyd: state.accounts
        .filter((a) => a.currency === 'LYD' && !a.isCash)
        .reduce((s, a) => s + a.balance, 0),
      totalUsd: state.accounts
        .filter((a) => a.currency === 'USD')
        .reduce((s, a) => s + a.balance, 0),
    }),
    [state.accounts]
  );

  const chequeValue = parseFinancialInput(chequeAmount);
  const discountValue = parseFinancialInput(discountPct);
  const parsedChequeAmt = financialPreview(chequeValue);
  const parsedDiscount = discountValue ?? 0;
  const calculatedFee = financialPreview(proportionalMoney(parsedChequeAmt, discountValue ?? 0, 100));
  const calculatedNetCash = financialPreview(addMoney(parsedChequeAmt, -calculatedFee));

  const handleCreateAccount = async () => {
    if (!accName.trim()) return reject('أدخل اسم الحساب ثم أعد الحفظ.', 'accName');
    const bal = parseFinancialInput(initialBalance);
    if (bal === null) return reject('أدخل رصيداً افتتاحياً صحيحاً.', 'initialBalance');
    const colors = [
      '#0D9488',
      '#0284C7',
      '#6366F1',
      '#10B981',
      '#D97706',
      '#EC4899',
    ];
    const randomColor = colors[state.accounts.length % colors.length];

    if (!await submit(() => addAccount({
      name: accName.trim(),
      bankName: isCashAcc ? 'خزينة نقدية (كاش)' : selectedBank,
      category: isCashAcc
        ? accCurrency === 'USD'
          ? 'cash_usd'
          : 'cash_lyd'
        : accCurrency === 'USD'
        ? 'bank_usd'
        : 'bank_lyd',
      currency: accCurrency,
      balance: bal,
      isCash: isCashAcc,
      accountNumber: accountNumber.trim() || undefined,
      color: randomColor,
      notes: accNotes.trim() || undefined,
    }))) return;

    setAccName('');
    setInitialBalance('');
    setAccountNumber('');
    setAccNotes('');
    setAddModalVisible(false);
  };

  const handleLiquidateCheque = async () => {
    if (chequeValue === null || chequeValue <= 0) return reject('أدخل مبلغ صك صحيحاً أكبر من صفر.', 'chequeAmount');
    if (discountValue === null || discountValue < 0 || discountValue >= 100) return reject('أدخل نسبة خصم صحيحة من 0 إلى أقل من 100.', 'discountPct');
    if (!sourceBankId || !targetCashId) return reject('اختر الحساب المصرفي وخزينة الكاش قبل تسييل الصك.');
    if (!await submit(() => liquidateChequeToCash({
      idempotencyKey: submissionKey + ":liquidateChequeToCash",
      sourceBankAccountId: sourceBankId,
      targetCashAccountId: targetCashId,
      chequeAmountLyd: chequeValue,
      discountPercent: discountValue,
      notes: liqNotes.trim() || undefined,
    }))) return;
    setSubmissionKey(nextSubmissionKey());
    setLiqModalVisible(false);
    setLiqNotes('');
  };

  const handleDirectTransfer = async () => {
    const amt = parseFinancialInput(trAmountStr);
    if (amt === null || amt <= 0) return reject('أدخل مبلغ تحويل صحيحاً أكبر من صفر.', 'trAmountStr');
    if (!trFromId || !trToId || trFromId === trToId) return reject('اختر حساب مصدر وحساب مستلم مختلفاً.');
    const fromAcc = state.accounts.find((a) => a.id === trFromId);
    const toAcc = state.accounts.find((a) => a.id === trToId);
    if (!fromAcc || !toAcc) return reject('اختر حسابين موجودين للتحويل.');

    if (!await submit(() => addTransaction({
      idempotencyKey: submissionKey + ":addTransaction",
      title: `تحويل من ${fromAcc.name} إلى ${toAcc.name}`,
      category: 'transfer',
      type: 'transfer',
      amount: amt,
      currency: fromAcc.currency,
      paymentMethod: fromAcc.isCash ? 'cash' : 'transfer',
      accountId: trFromId,
      targetAccountId: trToId,
      notes: trNotes.trim() || undefined,
    }))) return;
    setSubmissionKey(nextSubmissionKey());
    setTransferModalVisible(false);
    setTrNotes('');
  };

  const handleExportAccountCsv = async (acc: Account) => {
    const csv = generateTransactionsCsv(state, acc.id);
    const ok = await exportFileOrShare(`كشف_حساب_${acc.name}.csv`, csv);
    if (exportTimerRef.current) clearTimeout(exportTimerRef.current);
    setExportStatusMessage(
      ok ? `تم تجهيز ومشاركة كشف حساب ${acc.name} بنجاح.` : 'تعذر تصدير كشف الحساب في الوضع الحالي أو أُلغيت العملية.'
    );
    exportTimerRef.current = setTimeout(() => setExportStatusMessage(null), 4000);
  };

  const fromAccObj = state.accounts.find((a) => a.id === trFromId);
  const matchingToAccounts = state.accounts.filter(
    (a) => a.id !== trFromId && a.currency === (fromAccObj?.currency || 'LYD')
  );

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
      {/* Compact Summary Header Strip */}
      <View
        style={[
          styles.summaryRow,
          {
            backgroundColor: theme.card,
            borderColor: theme.border,
            borderRadius: 14,
            borderWidth: 1,
            paddingVertical: 10,
            paddingHorizontal: 14,
            alignItems: 'center',
            justifyContent: 'space-between',
          },
        ]}
      >
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
            الكاش النقدي
          </Text>
          <Text style={[styles.summaryVal, { color: theme.primary }]}>
            {formatMoney(totalCashLyd, 'LYD')}
          </Text>
        </View>
        <View
          style={{ width: 1, height: 26, backgroundColor: theme.border }}
        />
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
            المصارف والصكوك
          </Text>
          <Text style={[styles.summaryVal, { color: theme.blue }]}>
            {formatMoney(totalBankLyd, 'LYD')}
          </Text>
        </View>
        <View
          style={{ width: 1, height: 26, backgroundColor: theme.border }}
        />
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>
            خزائن الدولار ($)
          </Text>
          <Text style={[styles.summaryVal, { color: theme.warning }]}>
            {formatMoney(totalUsd, 'USD')}
          </Text>
        </View>
      </View>

      {/* Top Action & Filter Bar */}
      <View style={styles.topActionRow}>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
          style={[styles.primaryBtn, { backgroundColor: theme.primary }, styles.touchTarget]}
          onPress={() => setAddModalVisible(true)}
        >
          <Ionicons name="add-circle-outline" size={16} color="#FFFFFF" />
          <Text style={styles.primaryBtnText}>+ حساب</Text>
        </TouchableOpacity>

        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
          style={[
            styles.secondaryBtn,
            {
              backgroundColor: theme.blueSoft,
              borderColor: theme.blue,
            },
            styles.touchTarget,
          ]}
          onPress={() => {
            const first = state.accounts[0];
            const second = state.accounts.find(
              (a) => a.id !== first?.id && a.currency === first?.currency
            );
            setTrFromId(first?.id || '');
            setTrToId(second?.id || '');
            setTransferModalVisible(true);
          }}
        >
          <Ionicons
            name="swap-vertical-outline"
            size={16}
            color={theme.blue}
          />
          <Text style={[styles.secondaryBtnText, { color: theme.blue }]}>
            تحويل
          </Text>
        </TouchableOpacity>

        <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
          style={[
            styles.secondaryBtn,
            {
              backgroundColor: theme.warningSoft,
              borderColor: theme.warning,
            },
            styles.touchTarget,
          ]}
          onPress={() => {
            setSourceBankId(bankLydAccounts[0]?.id || '');
            setTargetCashId(cashLydAccounts[0]?.id || '');
            setLiqModalVisible(true);
          }}
        >
          <Ionicons
            name="swap-horizontal-outline"
            size={16}
            color={theme.warning}
          />
          <Text style={[styles.secondaryBtnText, { color: theme.warning }]}>
            تسييل صك
          </Text>
        </TouchableOpacity>

        <View style={{ width: isSmallPhone ? '100%' : 155 }}>
          <CalmDropdown disabled={saving} label="تصفية الحسابات"
            compact
            value={filterType}
            options={[
              {
                value: 'all',
                label: `الكل (${state.accounts.length})`,
                icon: 'wallet-outline',
                badgeColor: theme.primary,
              },
              {
                value: 'cash',
                label: 'خزائن الكاش النقدي',
                icon: 'cash-outline',
                badgeColor: theme.primary,
              },
              {
                value: 'bank',
                label: 'المصارف والصكوك',
                icon: 'business-outline',
                badgeColor: theme.blue,
              },
            ]}
            onSelect={(val) => setFilterType(val as any)}
          />
        </View>
      </View>

      {/* Search Bar */}
      <TextInput
        accessibilityLabel="البحث في الحسابات"
        accessibilityHint="ابحث باسم الحساب أو المصرف أو الرقم"
        editable={!saving}
        style={[
          styles.input,
          {
            backgroundColor: theme.card,
            borderColor: theme.border,
            color: theme.text,
            marginBottom: 12,
          },
          styles.touchTarget,
        ]}
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder="ابحث باسم الحساب أو المصرف..."
        placeholderTextColor={theme.textMuted}
      />

      {/* Accounts List */}
      {filteredAccounts.length === 0 ? (
        <View
          style={[
            styles.accountCard,
            { backgroundColor: theme.card, borderColor: theme.border, alignItems: 'center', paddingVertical: 24, gap: 10 },
          ]}
        >
          <Ionicons name="wallet-outline" size={30} color={theme.textMuted} />
          <Text style={[styles.summaryLabel, { color: theme.textMuted, fontSize: 13 }]}>
            {state.accounts.length === 0
              ? 'لا توجد حسابات مسجلة بعد'
              : 'لا توجد حسابات مطابقة للبحث أو التصفية الحالية'}
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={state.accounts.length === 0 ? 'إضافة أول حساب' : 'إعادة ضبط البحث والتصفية'}
            style={[styles.primaryBtn, { flex: 0, backgroundColor: theme.primary }, styles.touchTarget]}
            onPress={() => {
              if (state.accounts.length === 0) {
                setAddModalVisible(true);
              } else {
                setSearchQuery('');
                setFilterType('all');
              }
            }}
          >
            <Text style={styles.primaryBtnText}>
              {state.accounts.length === 0 ? '+ إضافة أول حساب' : 'إعادة ضبط التصفية'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
      <PagedRows items={filteredAccounts} label="الحسابات" disabled={saving} resetKey={`${filterType}:${searchQuery}`}>{(acc) => {
        const txCount = txCountMap.get(acc.id) || 0;

        return (
          <View
            key={acc.id}
            style={[
              styles.accountCard,
              {
                backgroundColor: theme.card,
                borderColor: theme.border,
                borderRightColor: acc.color,
              },
            ]}
          >
            <View style={styles.accHeader}>
              <View style={{ flex: 1 }}>
                <View style={styles.accBadgesRow}>
                  <View
                    style={[
                      styles.typeBadge,
                      {
                        backgroundColor: acc.isCash
                          ? theme.primarySoft
                          : theme.blueSoft,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: acc.isCash ? theme.primary : theme.blue,
                        fontSize: 10,
                        fontWeight: 'bold',
                      }}
                    >
                      {acc.isCash ? 'كاش نقدي' : 'مصرف / صكوك'}
                    </Text>
                  </View>
                  <Text
                    style={[styles.bankTag, { color: theme.textSecondary }]}
                  >
                    {acc.bankName}
                  </Text>
                </View>
                <Text style={[styles.accTitle, { color: theme.text }]}>
                  {acc.name}
                </Text>
                {acc.accountNumber ? (
                  <Text style={[styles.accNumber, { color: theme.textMuted }]}>
                    {acc.accountNumber}
                  </Text>
                ) : null}
              </View>

              <View style={styles.accBalanceBox}>
                <Text
                  style={[
                    styles.accBalanceLabel,
                    { color: theme.textSecondary },
                  ]}
                >
                  الرصيد المتاح
                </Text>
                <Text
                  style={[
                    styles.accBalanceValue,
                    {
                      color:
                        acc.currency === 'USD' ? theme.warning : theme.text,
                    },
                  ]}
                >
                  {formatMoney(acc.balance, acc.currency)}
                </Text>
              </View>
            </View>

            <View
              style={[styles.accFooter, { borderTopColor: theme.border }]}
            >
              <Text style={[styles.txCountText, { color: theme.textMuted }]}>
                {txCount} حركات
              </Text>
              <View style={styles.accActions}>
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
                  style={[
                    styles.accActionBtn,
                    {
                      backgroundColor: theme.cardAlt,
                      borderColor: theme.border,
                    },
                    styles.touchTarget,
                  ]}
                  onPress={() => handleExportAccountCsv(acc)}
                >
                  <Ionicons
                    name="download-outline"
                    size={14}
                    color={theme.textSecondary}
                  />
                  <Text
                    style={[
                      styles.accActionText,
                      { color: theme.textSecondary },
                    ]}
                  >
                    Excel
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} disabled={saving}
                  style={[
                    styles.accActionBtn,
                    {
                      backgroundColor: theme.primarySoft,
                      borderColor: theme.primary,
                    },
                    styles.touchTarget,
                  ]}
                  onPress={() => {
                    setEditingAccount(acc);
                    setNewBalanceStr(String(acc.balance));
                  }}
                >
                  <Ionicons
                    name="create-outline"
                    size={14}
                    color={theme.primary}
                  />
                  <Text
                    style={[styles.accActionText, { color: theme.primary }]}
                  >
                    تعديل الرصيد
                  </Text>
                </TouchableOpacity>

                {state.accounts.length > 2 && (
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: saving }} accessibilityLabel={`حذف حساب ${acc.name}`} disabled={saving}
                    style={[
                      styles.accActionBtn,
                      {
                        backgroundColor: theme.dangerSoft,
                        borderColor: theme.danger,
                      },
                      styles.touchTarget,
                    ]}
                    onPress={() => setAccountToDelete(acc)}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={14}
                      color={theme.danger}
                    />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        );
      }}</PagedRows>
      )}

      {/* Modal 0: Direct Transfer Between Accounts (تحويل مباشر بين حساباتي) */}
      <Modal
        visible={transferModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setTransferModalVisible(false)}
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
                تحويل مباشر بين حساباتي
              </Text>
            <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
              انقل الأموال بسهولة بين حساباتك المصرفية وخزائن الكاش بدون عمولة
            </Text>

            <CalmDropdown disabled={saving}
              label="من الحساب (المصدر):"
              value={trFromId}
              options={state.accounts.map((acc) => ({
                value: acc.id,
                label: acc.name,
                subLabel: `${formatMoney(acc.balance, acc.currency)} • ${
                  acc.isCash ? 'نقدي كاش' : acc.bankName
                }`,
                icon: acc.isCash ? 'cash-outline' : 'card-outline',
                badgeColor: acc.color,
              }))}
              onSelect={(id) => {
                setTrFromId(id);
                const selectedAcc = state.accounts.find((a) => a.id === id);
                if (selectedAcc) {
                  const validTargets = state.accounts.filter(
                    (a) =>
                      a.id !== selectedAcc.id &&
                      a.currency === selectedAcc.currency
                  );
                  if (validTargets.length > 0) {
                    setTrToId(validTargets[0].id);
                  }
                }
              }}
            />

            <CalmDropdown disabled={saving}
              label={`إلى الحساب المستلم (${fromAccObj?.currency || 'LYD'}):`}
              value={trToId}
              options={matchingToAccounts.map((acc) => ({
                value: acc.id,
                label: acc.name,
                subLabel: `${formatMoney(acc.balance, acc.currency)} • ${
                  acc.isCash ? 'نقدي كاش' : acc.bankName
                }`,
                icon: acc.isCash ? 'cash-outline' : 'card-outline',
                badgeColor: acc.color,
              }))}
              onSelect={setTrToId}
            />

            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              المبلغ المراد تحويله ({fromAccObj?.currency || 'LYD'})
            </Text>
            <TextInput accessibilityLabel="مبلغ التحويل" ref={fieldRef('trAmountStr')} editable={!saving}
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
              value={trAmountStr}
              onChangeText={setTrAmountStr}
            />

            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              ملاحظة (اختياري)
            </Text>
            <TextInput accessibilityLabel="ملاحظات التحويل" ref={fieldRef('trNotes')} editable={!saving}
              style={[
                styles.input,
                {
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.text,
                },
                styles.touchTarget,
              ]}
              value={trNotes}
              onChangeText={setTrNotes}
              placeholder="مثال: تغذية البطاقة أو سحب كاش..."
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
                onPress={() => setTransferModalVisible(false)}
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
                onPress={handleDirectTransfer}
              >
                <Text style={styles.saveBtnText}>تنفيذ التحويل الآن</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 1: Cheque Liquidation (تسييل الصكوك إلى كاش) */}
      <Modal
        visible={liqModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setLiqModalVisible(false)}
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
                تسييل صك مصرفي / تحويل رصيد مصرفي إلى كاش
              </Text>
            <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
              يخصم قيمة الصك من حسابك المصرفي ويودع الصافي النقدي في خزينة الكاش بعد احتساب نسبة الخصم تلقائياً
            </Text>

            <CalmDropdown disabled={saving}
              label="من الحساب المصرفي (مصدر الصك/الحوالة):"
              value={sourceBankId}
              options={bankLydAccounts.map((b) => ({
                value: b.id,
                label: b.name,
                subLabel: `${formatMoney(b.balance, 'LYD')} • ${b.bankName}`,
                icon: 'business-outline',
                badgeColor: b.color,
              }))}
              onSelect={setSourceBankId}
            />

            <CalmDropdown disabled={saving}
              label="إلى خزينة الكاش المستلمة:"
              value={targetCashId}
              options={cashLydAccounts.map((c) => ({
                value: c.id,
                label: c.name,
                subLabel: `${formatMoney(c.balance, 'LYD')} • خزينة نقدية`,
                icon: 'cash-outline',
                badgeColor: c.color,
              }))}
              onSelect={setTargetCashId}
            />

            <View style={styles.twoColRow}>
              <View style={{ flex: 1 }}>
                <Text
                  style={[styles.inputLabel, { color: theme.textSecondary }]}
                >
                  قيمة الصك / الحوالة (د.ل)
                </Text>
                <TextInput accessibilityLabel="مبلغ الصك بالدينار" ref={fieldRef('chequeAmount')} editable={!saving}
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
                  value={chequeAmount}
                  onChangeText={setChequeAmount}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[styles.inputLabel, { color: theme.textSecondary }]}
                >
                  نسبة الخصم / العمولة (%)
                </Text>
                <TextInput accessibilityLabel="نسبة خصم الصك (%)" ref={fieldRef('discountPct')} editable={!saving}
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
                  value={discountPct}
                  onChangeText={setDiscountPct}
                />
              </View>
            </View>

            {/* Live Calculation Preview */}
            <View
              style={[
                styles.previewBox,
                {
                  backgroundColor: theme.cardAlt,
                  borderColor: theme.border,
                },
              ]}
            >
              <View style={styles.previewRow}>
                <Text
                  style={[styles.previewLabel, { color: theme.textSecondary }]}
                >
                  المخصوم من المصرف:
                </Text>
                <Text style={[styles.previewVal, { color: theme.text }]}>
                  {formatMoney(parsedChequeAmt, 'LYD')}
                </Text>
              </View>
              <View style={styles.previewRow}>
                <Text
                  style={[styles.previewLabel, { color: theme.textSecondary }]}
                >
                  عمولة التسييل ({parsedDiscount}%):
                </Text>
                <Text style={[styles.previewVal, { color: theme.danger }]}>
                  -{formatMoney(calculatedFee, 'LYD')}
                </Text>
              </View>
              <View style={styles.previewRow}>
                <Text
                  style={[styles.previewLabel, { color: theme.textSecondary }]}
                >
                  الصافي المودع في خزينة الكاش:
                </Text>
                <Text
                  style={[
                    styles.previewVal,
                    { color: theme.success, fontSize: 16 },
                  ]}
                >
                  +{formatMoney(calculatedNetCash, 'LYD')}
                </Text>
              </View>
            </View>

            <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
              ملاحظات (رقم الصك / مكتب التسييل)
            </Text>
            <TextInput accessibilityLabel="ملاحظات تسييل الصك" ref={fieldRef('liqNotes')} editable={!saving}
              style={[
                styles.input,
                {
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.text,
                },
                styles.touchTarget,
              ]}
              value={liqNotes}
              onChangeText={setLiqNotes}
              placeholder="مثال: تسييل صك رقم 84920 عبر مكتب..."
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
                onPress={() => setLiqModalVisible(false)}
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
                onPress={handleLiquidateCheque}
              >
                <Text style={styles.saveBtnText}>
                  تنفيذ التسييل وإيداع الكاش
                </Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 2: Add New Account */}
      <Modal
        visible={addModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setAddModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[styles.modalBackdrop, { backgroundColor: theme.overlay }]}
        >
          <ScrollView
            contentContainerStyle={{ justifyContent: 'center', flexGrow: 1 }}
          >
            <View
              style={[
                styles.modalCard,
                { backgroundColor: theme.card, borderColor: theme.border },
              ]}
            >
              <FinancialSaveNotice error={submissionError} />
              <Text accessibilityRole="header" style={[styles.modalTitle, { color: theme.text }]}>
                إضافة حساب مصرفي أو خزينة نقدية
              </Text>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <CalmDropdown disabled={saving}
                    label="نوع الرصيد:"
                    value={isCashAcc ? 'cash' : 'bank'}
                    options={[
                      {
                        value: 'bank',
                        label: 'حساب مصرفي / صكوك',
                        subLabel: 'مصرف، بطاقة، أو صكوك',
                        icon: 'business-outline',
                        badgeColor: theme.blue,
                      },
                      {
                        value: 'cash',
                        label: 'خزينة كاش (نقدي)',
                        subLabel: 'سيولة نقدية باليد',
                        icon: 'cash-outline',
                        badgeColor: theme.primary,
                      },
                    ]}
                    onSelect={(val) => setIsCashAcc(val === 'cash')}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <CalmDropdown disabled={saving}
                    label="العملة:"
                    value={accCurrency}
                    options={[
                      {
                        value: 'LYD',
                        label: 'دينار ليبي (LYD)',
                        subLabel: 'العملة المحلية د.ل',
                        icon: 'wallet-outline',
                        badgeColor: theme.primary,
                      },
                      {
                        value: 'USD',
                        label: 'دولار أمريكي ($ USD)',
                        subLabel: 'العملة الأجنبية $',
                        icon: 'logo-usd',
                        badgeColor: theme.warning,
                      },
                    ]}
                    onSelect={(val) => setAccCurrency(val as Currency)}
                  />
                </View>
              </View>

              {!isCashAcc && (
                <CalmDropdown disabled={saving}
                  label="اختر المصرف الليبي:"
                  value={selectedBank}
                  options={LIBYAN_BANKS.slice(1).map((bank) => ({
                    value: bank,
                    label: bank,
                    icon: 'business-outline',
                    badgeColor: theme.blue,
                  }))}
                  onSelect={setSelectedBank}
                />
              )}

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                اسم الحساب المميز
              </Text>
              <TextInput accessibilityLabel="اسم الحساب" ref={fieldRef('accName')} editable={!saving}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                  styles.touchTarget,
                ]}
                value={accName}
                onChangeText={setAccName}
                placeholder="مثال: حساب مصرف الوحدة (جاري) أو خزينة البيت"
                placeholderTextColor={theme.textMuted}
              />

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.inputLabel, { color: theme.textSecondary }]}
                  >
                    الرصيد الافتتاحي
                  </Text>
                  <TextInput accessibilityLabel="الرصيد الافتتاحي" ref={fieldRef('initialBalance')} editable={!saving}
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
                    value={initialBalance}
                    onChangeText={setInitialBalance}
                    placeholder="0"
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[styles.inputLabel, { color: theme.textSecondary }]}
                  >
                    رقم الحساب / البطاقة (اختياري)
                  </Text>
                  <TextInput accessibilityLabel="رقم الحساب المصرفي" ref={fieldRef('accountNumber')} editable={!saving}
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.inputBg,
                        borderColor: theme.border,
                        color: theme.text,
                      },
                      styles.touchTarget,
                    ]}
                    value={accountNumber}
                    onChangeText={setAccountNumber}
                    placeholder="LY..."
                    placeholderTextColor={theme.textMuted}
                  />
                </View>
              </View>

              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                ملاحظات
              </Text>
              <TextInput accessibilityLabel="ملاحظات الحساب" ref={fieldRef('accNotes')} editable={!saving}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                  styles.touchTarget,
                ]}
                value={accNotes}
                onChangeText={setAccNotes}
                placeholder="تفاصيل إضافية حول الحساب..."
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
                  onPress={() => setAddModalVisible(false)}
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
                  onPress={handleCreateAccount}
                >
                  <Text style={styles.saveBtnText}>حفظ الحساب</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 3: Edit Account Balance */}
      <Modal
        visible={Boolean(editingAccount)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingAccount(null)}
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
                تعديل ومطابقة رصيد: {editingAccount?.name}
              </Text>
              <Text style={[styles.inputLabel, { color: theme.textSecondary }]}>
                الرصيد الفعلي الحالي ({editingAccount?.currency})
              </Text>
              <TextInput accessibilityLabel="الرصيد المصحح" ref={fieldRef('newBalanceStr')} editable={!saving}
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
                value={newBalanceStr}
                onChangeText={setNewBalanceStr}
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
                  onPress={() => setEditingAccount(null)}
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
                    if (editingAccount) {
                      const val = parseFinancialInput(newBalanceStr);
                      if (val === null) return reject('أدخل رصيداً صحيحاً.', 'newBalanceStr');
                      if (!await submit(() => updateAccountBalance(editingAccount.id, val))) return;
                      setEditingAccount(null);
                    }
                  }}
                >
                  <Text style={styles.saveBtnText}>تحديث الرصيد</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Modal 4: Confirm Account Deletion */}
      <Modal
        visible={Boolean(accountToDelete)}
        transparent
        animationType="fade"
        onRequestClose={() => setAccountToDelete(null)}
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
              تأكيد حذف الحساب
            </Text>
            <Text style={[styles.modalSub, { color: theme.textSecondary }]}>
              {accountToDelete
                ? `هل أنت متأكد من حذف حساب "${accountToDelete.name}" برصيد ${formatMoney(accountToDelete.balance, accountToDelete.currency)}؟`
                : ''}
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="إلغاء حذف الحساب"
                accessibilityState={{ disabled: saving }}
                disabled={saving}
                style={[
                  styles.cancelBtn,
                  { backgroundColor: theme.cardAlt, borderColor: theme.border },
                  styles.touchTarget,
                ]}
                onPress={() => setAccountToDelete(null)}
              >
                <Text style={[styles.cancelBtnText, { color: theme.textSecondary }]}>إلغاء</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="تأكيد حذف الحساب نهائياً"
                accessibilityState={{ disabled: saving }}
                disabled={saving}
                style={[styles.saveBtn, { backgroundColor: theme.danger }, styles.touchTarget]}
                onPress={async () => {
                  const target = accountToDelete;
                  if (!target) return;
                  if (!await submit(() => deleteAccount(target.id))) return;
                  setAccountToDelete(null);
                }}
              >
                <Text style={styles.saveBtnText}>حذف نهائي</Text>
              </TouchableOpacity>
            </View>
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
  summaryRow: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  summaryBox: {
    flex: 1,
    minWidth: 140,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    alignItems: 'flex-end',
  },
  summaryLabel: {
    fontSize: 11,
    marginBottom: 4,
    fontWeight: '600',
  },
  summaryVal: {
    fontSize: 17,
    fontWeight: 'bold',
  },
  topActionRow: {
    flexDirection: 'row-reverse',
    gap: 10,
    marginBottom: 14,
    flexWrap: 'wrap',
  },
  primaryBtn: {
    flex: 1,
    minWidth: 100,
    minHeight: 48,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 13,
  },
  secondaryBtn: {
    flex: 1,
    minWidth: 100,
    minHeight: 48,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontWeight: 'bold',
    fontSize: 13,
  },
  filterTabs: {
    flexDirection: 'row-reverse',
    borderRadius: 12,
    padding: 4,
    marginBottom: 14,
    borderWidth: 1,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 48,
  },
  filterTabText: {
    fontSize: 12,
    fontWeight: '600',
  },
  accountCard: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderRightWidth: 5,
  },
  accHeader: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  accBadgesRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  bankTag: {
    fontSize: 12,
  },
  accTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  accNumber: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 2,
  },
  accBalanceBox: {
    alignItems: 'flex-start',
  },
  accBalanceLabel: {
    fontSize: 11,
  },
  accBalanceValue: {
    fontSize: 20,
    fontWeight: 'bold',
    marginTop: 2,
  },
  accNotes: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 10,
    padding: 9,
    borderRadius: 10,
  },
  accFooter: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  txCountText: {
    fontSize: 11,
  },
  accActions: {
    flexDirection: 'row-reverse',
    gap: 8,
  },
  accActionBtn: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 48,
    minWidth: 48,
  },
  accActionText: {
    fontSize: 11,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    maxWidth: 540,
    width: '100%',
    maxHeight: '90%',
    alignSelf: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    textAlign: 'right',
    marginBottom: 4,
  },
  modalSub: {
    fontSize: 12,
    textAlign: 'right',
    marginBottom: 12,
  },
  inputLabel: {
    fontSize: 12,
    textAlign: 'right',
    marginBottom: 6,
    marginTop: 8,
    fontWeight: '600',
  },
  input: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    textAlign: 'right',
    borderWidth: 1,
  },
  twoColRow: {
    flexDirection: 'row-reverse',
    gap: 10,
  },
  chipsWrap: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipText: {
    fontSize: 12,
  },
  choiceBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 48,
  },
  choiceBtnText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  previewBox: {
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    gap: 6,
  },
  previewRow: {
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
  },
  previewLabel: {
    fontSize: 12,
  },
  previewVal: {
    fontSize: 13,
    fontWeight: 'bold',
  },
  modalActions: {
    flexDirection: 'row-reverse',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 18,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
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
    paddingHorizontal: 18,
    paddingVertical: 10,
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
