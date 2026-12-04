import React, { useState, useEffect } from 'react';
import { View,Text,StyleSheet,TouchableOpacity,StatusBar,Modal,TextInput,ScrollView } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Link,router,usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useMali } from '../context/MaliContext';
import { useResponsiveLayout, MIN_TOUCH_TARGET } from '../theme/responsive';
import { CloudAndExportModal } from '../screens/CloudAndExportModal';
import { LegacyVaultMigrationModal } from '../components/LegacyVaultMigrationModal';
import { OfflineBanner } from '../components/OfflineBanner';
import { AdminDashboardScreen } from '../screens/AdminDashboardScreen';
import { verifyAdminRoleOnServer } from '../services/adminService';
import {
  changeAccountPassword,
  enrollAccountTotpMfa,
  launchSocialOAuthWindow,
  listAccountMfaFactors,
  unenrollAccountMfaFactor,
  verifyAccountTotpMfa,
  type AccountMfaStatus,
} from '../services/authService';
import { sanitizeSyncMessage } from '../utils/syncMessage';
import { sectionFromPath,pathForSection,type VaultSection as TabKey } from './routes';
import { VaultActionsProvider } from './VaultActions';

export const MaliVaultShell: React.FC<{children:React.ReactNode}> = ({children}) => {
  const {
    state,
    theme,
    isDarkMode,
    toggleTheme,
    currentUser,
    lastSyncMessage,
    cloudSyncStatus,
    loginUser,
    logoutUser,
    legacyVaultPendingMigration,
    isMigratingLegacy,
    migrationStepStatus,
    migrationError,
    performLegacyVaultMigration,
    cancelLegacyVaultMigration,
    isEmergencyMaintenance,
  } = useMali();
  const insets = useSafeAreaInsets();
  const { isSmallPhone } = useResponsiveLayout();
  const activeTab=sectionFromPath(usePathname());
  const [cloudModalVisible, setCloudModalVisible] = useState(false);
  const [profileModalVisible, setProfileModalVisible] = useState(false);
  const [adminModalVisible, setAdminModalVisible] = useState(false);
  const [adminAuthorizedKey, setAdminAuthorizedKey] = useState<string | null>(null);
  const [profileMessage,setProfileMessage]=useState<string | null>(null);
  const [profileBusy,setProfileBusy]=useState(false);
  const [showChangePassword,setShowChangePassword]=useState(false);
  const [newProfilePassword,setNewProfilePassword]=useState('');
  const [browserOffline, setBrowserOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const cleanSyncMessage = sanitizeSyncMessage(lastSyncMessage);
  const [mfaStatus, setMfaStatus] = useState<AccountMfaStatus | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);

  const closeProfileModal = () => {
    setProfileModalVisible(false);
    setMfaFactorId(null);
    setMfaSecret(null);
    setMfaCode('');
  };

  useEffect(() => {
    if (!profileModalVisible || !currentUser || currentUser.isLocalOnly) {
      return;
    }
    let active = true;
    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setMfaBusy(true);
        return listAccountMfaFactors(state.supabaseConfig);
      })
      .then((res) => {
        if (active && res) setMfaStatus(res);
      })
      .finally(() => {
        if (active) setMfaBusy(false);
      });
    return () => { active = false; };
  }, [profileModalVisible, currentUser, state.supabaseConfig]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onOffline = () => setBrowserOffline(true);
    const onOnline = () => setBrowserOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const adminScope = currentUser ? [currentUser.id, state.supabaseConfig.url, state.supabaseConfig.anonKey].join('|') : null;
  const adminAuthorized = adminAuthorizedKey !== null && adminAuthorizedKey === adminScope;

  // The client-side user profile is not an authorization source. Only a
  // server-checked administrative role can reveal the privileged entry point.
  useEffect(() => {
    let current = true;
    // Defer invalidation; the scoped render guard hides prior privileges immediately.
    void Promise.resolve().then(() => {
      if (current) { setAdminAuthorizedKey(null); setAdminModalVisible(false); }
    });
    if (currentUser && !currentUser.isLocalOnly) {
      void verifyAdminRoleOnServer(state.supabaseConfig, currentUser)
        .then(allowed => { if (current) setAdminAuthorizedKey(allowed ? adminScope : null); })
        .catch(() => { if (current) setAdminAuthorizedKey(null); });
    }
    return () => { current = false; };
  }, [adminScope, currentUser, state.supabaseConfig, mfaStatus?.currentLevel]);

  if (!currentUser) return null;

  // 4 Clean, Spacious Bottom Navigation Tabs instead of 6 crowded ones
  const bottomNavItems: {
    id: 'home' | 'wallet' | 'deals' | 'relations';
    defaultTab: TabKey;
    label: string;
    icon: keyof typeof Ionicons.glyphMap;
    matches: TabKey[];
  }[] = [
    {
      id: 'home',
      defaultTab: 'dashboard',
      label: 'الرئيسية',
      icon: 'grid',
      matches: ['dashboard'],
    },
    {
      id: 'wallet',
      defaultTab: 'expenses',
      label: 'المصاريف والحسابات',
      icon: 'wallet',
      matches: ['expenses', 'accounts'],
    },
    {
      id: 'deals',
      defaultTab: 'deals',
      label: 'تداول الدولار',
      icon: 'trending-up',
      matches: ['deals'],
    },
    {
      id: 'relations',
      defaultTab: 'contacts',
      label: 'المتعاملون والديون',
      icon: 'people',
      matches: ['contacts', 'procedures'],
    },
  ];

  const getProviderIcon = () => {
    if (currentUser.provider === 'google') return 'logo-google';
    if (currentUser.provider === 'facebook') return 'logo-facebook';
    return 'person';
  };

  const getProviderLabel = () => {
    if (currentUser.isLocalOnly) return 'وضع محلي';
    if (currentUser.provider === 'google') return 'حساب Google';
    if (currentUser.provider === 'facebook') return 'حساب Facebook';
    return 'بريد إلكتروني';
  };

  return (
    <VaultActionsProvider value={{openExport:()=>setCloudModalVisible(true)}}>
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.headerBg }]}
    >
      <StatusBar
        barStyle={isDarkMode ? 'light-content' : 'dark-content'}
        backgroundColor={theme.headerBg}
      />

      {/* Minimal, Calm Top App Bar */}
      <View
        style={[
          styles.topHeader,
          {
            backgroundColor: theme.headerBg,
            borderBottomColor: theme.border,
          },
        ]}
      >
        <View style={styles.headerInner}>
          <View style={styles.brandRow}>
            <View
              style={[styles.logoBadge, { backgroundColor: theme.primary }]}
            >
              <Ionicons name="wallet" size={17} color="#FFFFFF" />
            </View>
            <Text style={[styles.appTitle, { color: theme.text }]}>مالي</Text>
          </View>

          <View style={[styles.headerActions, isSmallPhone && styles.headerActionsSmall]}>
            <TouchableOpacity
              style={[
                styles.iconActionBtn,
                {
                  backgroundColor: theme.cardAlt,
                  borderColor: theme.border,
                },
              ]}
              onPress={toggleTheme}
              accessibilityRole="button"
              accessibilityLabel={isDarkMode ? 'تفعيل المظهر الفاتح' : 'تفعيل المظهر الداكن'}
            >
              <Ionicons
                name={isDarkMode ? 'sunny-outline' : 'moon-outline'}
                size={18}
                color={isDarkMode ? '#FBBF24' : theme.textSecondary}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.cloudPill,
                isSmallPhone && styles.cloudPillCompact,
                {
                  backgroundColor: theme.cardAlt,
                  borderColor: theme.border,
                },
              ]}
              onPress={() => setCloudModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="تصدير التقارير والنسخ الاحتياطي"
            >
              <Ionicons
                name="document-text-outline"
                size={16}
                color={theme.primary}
              />
              {!isSmallPhone && (
                <Text
                  style={[
                    styles.cloudPillText,
                    {
                      color: theme.primary,
                    },
                  ]}
                  numberOfLines={1}
                >
                  تصدير التقارير
                </Text>
              )}
            </TouchableOpacity>

            {adminAuthorized && (
              <TouchableOpacity
                style={[
                  styles.iconActionBtn,
                  {
                    backgroundColor: '#FEF3C7',
                    borderColor: '#FDE68A',
                  },
                ]}
                onPress={() => setAdminModalVisible(true)}
                accessibilityRole="button"
                accessibilityLabel="لوحة تحكم مالك النظام"
              >
                <Ionicons name="shield-checkmark" size={18} color="#D97706" />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.userPill,
                isSmallPhone && styles.userPillCompact,
                {
                  backgroundColor: theme.cardAlt,
                  borderColor: theme.border,
                },
              ]}
              onPress={() => setProfileModalVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="عرض الحساب وتسجيل الخروج"
            >
              <Ionicons
                name={getProviderIcon() as any}
                size={15}
                color={theme.primary}
              />
              <Text
                style={[styles.userPillText, { color: theme.text }]}
                numberOfLines={1}
              >
                {currentUser.name.split(' ')[0]}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <OfflineBanner
        theme={theme}
        isOffline={Boolean(
          isEmergencyMaintenance ||
          browserOffline ||
          cloudSyncStatus?.phase === 'retrying' ||
          (cleanSyncMessage &&
            (cleanSyncMessage.includes('تعذر الاتصال بالخادم') ||
              cleanSyncMessage.includes('لا يوجد اتصال')))
        )}
        message={
          isEmergencyMaintenance
            ? 'النظام في وضع الصيانة المركزية المؤقتة. العمليات المالية متوقفة لحماية بياناتك.'
            : browserOffline
            ? 'أنت غير متصل بالإنترنت حالياً. استعد الاتصال للمتابعة مع الخادم.'
            : undefined
        }
      />

      {cleanSyncMessage && <Text accessibilityRole="alert" style={{ color: theme.text, backgroundColor: theme.surfaceSoft, padding: 10, textAlign: 'right' }}>{cleanSyncMessage}</Text>}

      {/* Contextual Sub-Bar ONLY when inside unified tabs (Wallet or Relations) */}
      {(activeTab === 'expenses' || activeTab === 'accounts') && (
        <View
          style={[
            styles.subNavWrapper,
            {
              backgroundColor: theme.headerBg,
              borderBottomColor: theme.border,
            },
          ]}
        >
          <View
            style={[
              styles.subNavSegment,
              { backgroundColor: theme.cardAlt, borderColor: theme.border },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.subNavBtn,
                activeTab === 'expenses' && {
                  backgroundColor: theme.card,
                  borderColor: theme.primary,
                },
              ]}
              onPress={() => router.navigate(pathForSection('expenses'))}
            >
              <Ionicons
                name="receipt-outline"
                size={15}
                color={
                  activeTab === 'expenses' ? theme.primary : theme.textSecondary
                }
              />
              <Text
                style={[
                  styles.subNavBtnText,
                  {
                    color:
                      activeTab === 'expenses'
                        ? theme.primary
                        : theme.textSecondary,
                  },
                  activeTab === 'expenses' && { fontWeight: 'bold' },
                ]}
              >
                سحب مصروف والسجل
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.subNavBtn,
                activeTab === 'accounts' && {
                  backgroundColor: theme.card,
                  borderColor: theme.primary,
                },
              ]}
              onPress={() => router.navigate(pathForSection('accounts'))}
            >
              <Ionicons
                name="card-outline"
                size={15}
                color={
                  activeTab === 'accounts' ? theme.primary : theme.textSecondary
                }
              />
              <Text
                style={[
                  styles.subNavBtnText,
                  {
                    color:
                      activeTab === 'accounts'
                        ? theme.primary
                        : theme.textSecondary,
                  },
                  activeTab === 'accounts' && { fontWeight: 'bold' },
                ]}
              >
                حساباتي وخزائني ({state.accounts.length})
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {(activeTab === 'contacts' || activeTab === 'procedures') && (
        <View
          style={[
            styles.subNavWrapper,
            {
              backgroundColor: theme.headerBg,
              borderBottomColor: theme.border,
            },
          ]}
        >
          <View
            style={[
              styles.subNavSegment,
              { backgroundColor: theme.cardAlt, borderColor: theme.border },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.subNavBtn,
                activeTab === 'contacts' && {
                  backgroundColor: theme.card,
                  borderColor: theme.primary,
                },
              ]}
              onPress={() => router.navigate(pathForSection('contacts'))}
            >
              <Ionicons
                name="people-outline"
                size={15}
                color={
                  activeTab === 'contacts' ? theme.primary : theme.textSecondary
                }
              />
              <Text
                style={[
                  styles.subNavBtnText,
                  {
                    color:
                      activeTab === 'contacts'
                        ? theme.primary
                        : theme.textSecondary,
                  },
                  activeTab === 'contacts' && { fontWeight: 'bold' },
                ]}
              >
                الأشخاص والمتعاملون ({state.contacts.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.subNavBtn,
                activeTab === 'procedures' && {
                  backgroundColor: theme.card,
                  borderColor: theme.primary,
                },
              ]}
              onPress={() => router.navigate(pathForSection('procedures'))}
            >
              <Ionicons
                name="briefcase-outline"
                size={15}
                color={
                  activeTab === 'procedures'
                    ? theme.primary
                    : theme.textSecondary
                }
              />
              <Text
                style={[
                  styles.subNavBtnText,
                  {
                    color:
                      activeTab === 'procedures'
                        ? theme.primary
                        : theme.textSecondary,
                  },
                  activeTab === 'procedures' && { fontWeight: 'bold' },
                ]}
              >
                الديون والإجراءات
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Main Content Screen Centered & Properly Sized */}
      <View style={[styles.screenWrapper, { backgroundColor: theme.bg }]}>
        <View style={styles.responsiveContentBox}>
          {children}
        </View>
      </View>

      {/* Bottom Navigation Bar (4 Spacious Tabs) */}
      <View
        style={[
          styles.bottomNav,
          {
            backgroundColor: theme.headerBg,
            borderTopColor: theme.border,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        <View style={styles.bottomNavInner}>
          {bottomNavItems.map((item) => {
            const isActive = item.matches.includes(activeTab);
            const iconName: keyof typeof Ionicons.glyphMap = isActive
              ? item.icon
              : (`${item.icon}-outline` as any);

            return (
              <Link key={item.id} href={pathForSection(item.defaultTab)} asChild>
              <TouchableOpacity
                accessibilityRole="link"
                accessibilityLabel={item.label}
                accessibilityState={{selected:isActive}}
                style={styles.navItem}
              >
                <View
                  style={[
                    styles.navIconWrap,
                    isActive && { backgroundColor: theme.primarySoft },
                  ]}
                >
                  <Ionicons
                    name={iconName}
                    size={20}
                    color={isActive ? theme.primary : theme.textSecondary}
                  />
                </View>
                <Text
                  style={[
                    styles.navLabel,
                    { color: isActive ? theme.primary : theme.textSecondary },
                    isActive && { fontWeight: 'bold' },
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
              </Link>
            );
          })}
        </View>
      </View>

      {/* Cloud Sync & Export Modal */}
      <CloudAndExportModal
        visible={cloudModalVisible}
        onClose={() => setCloudModalVisible(false)}
      />

      {/* User Profile & Logout Modal */}
      <Modal
        visible={profileModalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeProfileModal}
      >
        <View
          style={[styles.modalBackdrop, { backgroundColor: theme.overlay }]}
        >
          <View
            style={[
              styles.profileCard,
              { backgroundColor: theme.card, borderColor: theme.border, maxHeight: '90%' },
            ]}
          >
            <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.profileTopRow}>
              <View
                style={[
                  styles.profileAvatar,
                  {
                    backgroundColor: theme.primarySoft,
                    borderColor: theme.primary,
                  },
                ]}
              >
                <Ionicons
                  name={getProviderIcon() as any}
                  size={24}
                  color={theme.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.profileName, { color: theme.text }]}>
                  {currentUser.name}
                </Text>
                <Text
                  style={[styles.profileEmail, { color: theme.textSecondary }]}
                >
                  {currentUser.email}
                </Text>
                <View
                  style={[
                    styles.providerBadge,
                    { backgroundColor: theme.blueSoft },
                  ]}
                >
                  <Text
                    style={[styles.providerBadgeText, { color: theme.blue }]}
                  >
                    مسجل عبر: {getProviderLabel()}
                  </Text>
                </View>
              </View>
            </View>

            <View
              style={[
                styles.profileInfoBox,
                {
                  backgroundColor: theme.cardAlt,
                  borderColor: theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.profileInfoLabel,
                  { color: theme.textSecondary },
                ]}
              >
                حالة الحساب:
              </Text>
              <Text style={[styles.profileInfoVal, { color: theme.primary }]}>
                موثق
              </Text>
            </View>

            <TouchableOpacity
              style={{
                flexDirection: 'row-reverse',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                minHeight: MIN_TOUCH_TARGET,
                paddingVertical: 12,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: theme.primarySoft,
                borderWidth: 1,
                borderColor: theme.primary,
                marginBottom: 8,
              }}
              onPress={async () => {
                setProfileBusy(true);setProfileMessage(null);
                try { const res = await launchSocialOAuthWindow(
                  'google',
                  state.supabaseConfig
                );
                if (!('fallbackModal' in res) && res.success && res.user) {
                  loginUser(res.user);
                  setProfileModalVisible(false);
                } else if ('message' in res) setProfileMessage(res.message);
                } catch { setProfileMessage('تعذر بدء تسجيل الدخول. أعد المحاولة.'); }
                finally { setProfileBusy(false); }
              }}
              disabled={profileBusy}
              accessibilityRole="button"
              accessibilityLabel="تسجيل الدخول أو ربط Google"
              accessibilityState={{disabled:profileBusy,busy:profileBusy}}
            >
              <Ionicons name="logo-google" size={18} color="#EA4335" />
              <Text
                style={{
                  color: theme.primary,
                  fontWeight: 'bold',
                  fontSize: 13,
                }}
              >
                {profileBusy ? 'جارٍ فتح تسجيل الدخول…' : currentUser.provider === 'google'
                  ? 'إعادة التحقق عبر Google'
                  : 'ربط أو الدخول عبر Google'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={{
                flexDirection: 'row-reverse',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                minHeight: MIN_TOUCH_TARGET,
                paddingVertical: 12,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: theme.blueSoft,
                borderWidth: 1,
                borderColor: theme.blue,
                marginBottom: 8,
              }}
              onPress={async () => {
                setProfileBusy(true);setProfileMessage(null);
                try { const res = await launchSocialOAuthWindow(
                  'facebook',
                  state.supabaseConfig
                );
                if (!('fallbackModal' in res) && res.success && res.user) {
                  loginUser(res.user);
                  setProfileModalVisible(false);
                } else if ('message' in res) setProfileMessage(res.message);
                } catch { setProfileMessage('تعذر بدء تسجيل الدخول. أعد المحاولة.'); }
                finally { setProfileBusy(false); }
              }}
              disabled={profileBusy}
              accessibilityRole="button"
              accessibilityLabel="تسجيل الدخول أو ربط Facebook"
              accessibilityState={{disabled:profileBusy,busy:profileBusy}}
            >
              <Ionicons name="logo-facebook" size={18} color="#1877F2" />
              <Text style={{ color: theme.blue, fontWeight: 'bold', fontSize: 13 }}>
                {profileBusy ? 'جارٍ فتح تسجيل الدخول…' : currentUser.provider === 'facebook'
                  ? 'إعادة التحقق عبر Facebook'
                  : 'ربط أو الدخول عبر Facebook'}
              </Text>
            </TouchableOpacity>

            {!currentUser.isLocalOnly && (
              <View style={{ marginBottom: 10 }}>
                <TouchableOpacity
                  style={{
                    flexDirection: 'row-reverse',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    minHeight: MIN_TOUCH_TARGET,
                    paddingVertical: 10,
                    paddingHorizontal: 14,
                    borderRadius: 12,
                    backgroundColor: theme.cardAlt,
                    borderWidth: 1,
                    borderColor: theme.border,
                  }}
                  onPress={() => { setShowChangePassword((v) => !v); setProfileMessage(null); }}
                  disabled={profileBusy}
                  accessibilityRole="button"
                  accessibilityLabel="تغيير كلمة مرور الحساب"
                >
                  <Ionicons name="key-outline" size={16} color={theme.text} />
                  <Text style={{ color: theme.text, fontWeight: '600', fontSize: 13 }}>
                    {showChangePassword ? 'إخفاء تغيير كلمة المرور' : 'تغيير كلمة المرور'}
                  </Text>
                </TouchableOpacity>
                {showChangePassword && (
                  <View style={{ marginTop: 8, gap: 8 }}>
                    <TextInput
                      accessibilityLabel="كلمة المرور الجديدة"
                      secureTextEntry
                      value={newProfilePassword}
                      onChangeText={setNewProfilePassword}
                      placeholder="كلمة مرور جديدة (8 خانات على الأقل)"
                      placeholderTextColor={theme.textMuted}
                      style={{
                        minHeight: MIN_TOUCH_TARGET,
                        borderWidth: 1,
                        borderColor: theme.border,
                        borderRadius: 10,
                        backgroundColor: theme.inputBg,
                        color: theme.text,
                        paddingHorizontal: 12,
                        textAlign: 'right',
                      }}
                    />
                    <TouchableOpacity
                      style={{
                        minHeight: MIN_TOUCH_TARGET,
                        borderRadius: 10,
                        backgroundColor: theme.primary,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      disabled={profileBusy}
                      accessibilityRole="button"
                      accessibilityLabel="حفظ كلمة المرور الجديدة"
                      onPress={async () => {
                        setProfileBusy(true); setProfileMessage(null);
                        try {
                          const res = await changeAccountPassword(newProfilePassword, state.supabaseConfig);
                          setProfileMessage(res.message);
                          if (res.success) { setNewProfilePassword(''); setShowChangePassword(false); }
                        } finally { setProfileBusy(false); }
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontWeight: 'bold', fontSize: 13 }}>
                        اعتماد كلمة المرور الجديدة
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Self-Service TOTP 2FA Panel */}
                <View
                  style={{
                    marginTop: 10,
                    padding: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    backgroundColor: theme.cardAlt,
                    borderColor: mfaStatus?.currentLevel === 'aal2' ? theme.success : theme.border,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 6 }}>
                      <Ionicons
                        name={mfaStatus?.currentLevel === 'aal2' ? 'shield-checkmark' : 'shield-outline'}
                        size={16}
                        color={mfaStatus?.currentLevel === 'aal2' ? theme.success : theme.primary}
                      />
                      <Text style={{ color: theme.text, fontWeight: 'bold', fontSize: 13 }}>
                        التحقق الثنائي (2FA / TOTP)
                      </Text>
                    </View>
                    <Text style={{ color: mfaStatus?.currentLevel === 'aal2' ? theme.success : theme.textSecondary, fontSize: 11, fontWeight: 'bold' }}>
                      {mfaBusy && 'جارٍ الفحص...'}
                      {!mfaBusy && mfaStatus?.currentLevel === 'aal2' && 'مفعل (AAL2)'}
                      {!mfaBusy && mfaStatus?.currentLevel !== 'aal2' && (mfaStatus?.verifiedTotpFactors.length ? 'مربوط (AAL1)' : 'غير مفعل')}
                    </Text>
                  </View>

                  {mfaStatus?.verifiedTotpFactors.map((factor) => (
                    <View
                      key={factor.id}
                      style={{
                        flexDirection: 'row-reverse',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: 8,
                        borderRadius: 8,
                        backgroundColor: theme.card,
                        borderWidth: 1,
                        borderColor: theme.border,
                      }}
                    >
                      <Text style={{ color: theme.text, fontSize: 12, fontWeight: '600', flex: 1, textAlign: 'right' }}>
                        {factor.friendlyName} (موثق)
                      </Text>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={`تعطيل عامل التحقق ${factor.friendlyName}`}
                        disabled={mfaBusy || profileBusy}
                        style={{
                          minHeight: MIN_TOUCH_TARGET,
                          minWidth: MIN_TOUCH_TARGET,
                          paddingHorizontal: 10,
                          borderRadius: 8,
                          backgroundColor: theme.dangerSoft,
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}
                        onPress={async () => {
                          setMfaBusy(true); setProfileMessage(null);
                          try {
                            const res = await unenrollAccountMfaFactor(factor.id, state.supabaseConfig);
                            setProfileMessage(res.message);
                            const refreshed = await listAccountMfaFactors(state.supabaseConfig);
                            setMfaStatus(refreshed);
                          } finally { setMfaBusy(false); }
                        }}
                      >
                        <Text style={{ color: theme.danger, fontSize: 11, fontWeight: 'bold' }}>إلغاء الربط</Text>
                      </TouchableOpacity>
                    </View>
                  ))}

                  {Boolean(mfaStatus?.verifiedTotpFactors.length) && (
                    <View style={{ gap: 6 }}>
                      {mfaStatus?.currentLevel !== 'aal2' && (
                        <>
                          <TextInput
                            accessibilityLabel="رمز التحقق الثنائي"
                            value={mfaCode}
                            onChangeText={setMfaCode}
                            keyboardType="number-pad"
                            maxLength={6}
                            placeholder="أدخل رمز 6 أرقام لرفع الجلسة إلى AAL2"
                            placeholderTextColor={theme.textMuted}
                            style={{
                              minHeight: MIN_TOUCH_TARGET,
                              borderWidth: 1,
                              borderColor: theme.border,
                              borderRadius: 10,
                              backgroundColor: theme.inputBg,
                              color: theme.text,
                              paddingHorizontal: 12,
                              textAlign: 'center',
                            }}
                          />
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel="توثيق الجلسة بالرمز الثنائي"
                            disabled={mfaBusy || profileBusy}
                            style={{
                              minHeight: MIN_TOUCH_TARGET,
                              borderRadius: 10,
                              backgroundColor: theme.primary,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                            onPress={async () => {
                              const primaryFactor = mfaStatus?.verifiedTotpFactors[0];
                              if (!primaryFactor) return;
                              setMfaBusy(true); setProfileMessage(null);
                              try {
                                const res = await verifyAccountTotpMfa(primaryFactor.id, mfaCode, state.supabaseConfig);
                                setProfileMessage(res.message);
                                if (res.ok) {
                                  setMfaCode('');
                                  const refreshed = await listAccountMfaFactors(state.supabaseConfig);
                                  setMfaStatus(refreshed);
                                }
                              } finally { setMfaBusy(false); }
                            }}
                          >
                            <Text style={{ color: '#FFFFFF', fontWeight: 'bold', fontSize: 12 }}>
                              تأكيد الجلسة الآن (AAL2)
                            </Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  )}

                  {!mfaStatus?.verifiedTotpFactors.length && Boolean(mfaFactorId && mfaSecret) && (
                    <View style={{ gap: 8 }}>
                      <Text style={{ color: theme.textSecondary, fontSize: 11, textAlign: 'right' }}>
                        انسخ هذا المفتاح إلى تطبيق المصادقة (Google Authenticator / 1Password) ثم أدخل الرمز:
                      </Text>
                      <Text
                        selectable
                        style={{
                          padding: 8,
                          borderRadius: 8,
                          backgroundColor: theme.card,
                          color: theme.primary,
                          fontWeight: 'bold',
                          fontSize: 13,
                          textAlign: 'center',
                        }}
                      >
                        {mfaSecret}
                      </Text>
                      <TextInput
                        accessibilityLabel="رمز التفعيل السداسي"
                        value={mfaCode}
                        onChangeText={setMfaCode}
                        keyboardType="number-pad"
                        maxLength={6}
                        placeholder="رمز 6 أرقام"
                        placeholderTextColor={theme.textMuted}
                        style={{
                          minHeight: MIN_TOUCH_TARGET,
                          borderWidth: 1,
                          borderColor: theme.border,
                          borderRadius: 10,
                          backgroundColor: theme.inputBg,
                          color: theme.text,
                          paddingHorizontal: 12,
                          textAlign: 'center',
                        }}
                      />
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="تأكيد تفعيل التحقق الثنائي"
                        disabled={mfaBusy || profileBusy}
                        style={{
                          minHeight: MIN_TOUCH_TARGET,
                          borderRadius: 10,
                          backgroundColor: theme.success,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        onPress={async () => {
                          if (!mfaFactorId) return;
                          setMfaBusy(true); setProfileMessage(null);
                          try {
                            const res = await verifyAccountTotpMfa(mfaFactorId, mfaCode, state.supabaseConfig);
                            setProfileMessage(res.message);
                            if (res.ok) {
                              setMfaFactorId(null);
                              setMfaSecret(null);
                              setMfaCode('');
                              const refreshed = await listAccountMfaFactors(state.supabaseConfig);
                              setMfaStatus(refreshed);
                            }
                          } finally { setMfaBusy(false); }
                        }}
                      >
                        <Text style={{ color: '#FFFFFF', fontWeight: 'bold', fontSize: 12 }}>
                          تحقق وتفعيل الحماية الثنائية
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {!mfaStatus?.verifiedTotpFactors.length && !(mfaFactorId && mfaSecret) && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel="بدء إعداد التحقق الثنائي TOTP"
                      disabled={mfaBusy || profileBusy}
                      style={{
                        minHeight: MIN_TOUCH_TARGET,
                        borderRadius: 10,
                        backgroundColor: theme.primarySoft,
                        borderWidth: 1,
                        borderColor: theme.primary,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      onPress={async () => {
                        setMfaBusy(true); setProfileMessage(null);
                        try {
                          const res = await enrollAccountTotpMfa('تطبيق Mali', state.supabaseConfig);
                          setProfileMessage(res.message);
                          if (res.ok && res.factorId && res.secret) {
                            setMfaFactorId(res.factorId);
                            setMfaSecret(res.secret);
                          }
                        } finally { setMfaBusy(false); }
                      }}
                    >
                      <Text style={{ color: theme.primary, fontWeight: 'bold', fontSize: 12 }}>
                        تفعيل المصادقة الثنائية (TOTP)
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {profileMessage && <Text accessibilityRole="alert" style={{color:theme.text,textAlign:'right',marginBottom:12}}>{profileMessage}</Text>}

            <View style={styles.profileActions}>
              <TouchableOpacity
                style={[
                  styles.closeProfileBtn,
                  {
                    backgroundColor: theme.cardAlt,
                    borderColor: theme.border,
                  },
                ]}
                onPress={closeProfileModal}
              >
                <Text
                  style={[
                    styles.closeProfileBtnText,
                    { color: theme.textSecondary },
                  ]}
                >
                  إغلاق
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.logoutBtn, { backgroundColor: theme.danger }]}
                onPress={() => {
                  closeProfileModal();
                  void logoutUser();
                }}
                accessibilityRole="button"
                accessibilityLabel="تسجيل الخروج"
              >
                <Ionicons name="log-out-outline" size={18} color="#FFFFFF" />
                <Text style={styles.logoutBtnText}>تسجيل الخروج</Text>
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Legacy Vault Migration Modal */}
      <LegacyVaultMigrationModal
        visible={Boolean(legacyVaultPendingMigration)}
        summary={legacyVaultPendingMigration}
        isMigrating={isMigratingLegacy}
        stepStatus={migrationStepStatus}
        errorMessage={migrationError}
        onStartMigration={performLegacyVaultMigration}
        onCancelOrLogout={cancelLegacyVaultMigration}
      />

      {/* System Owner Admin Dashboard Modal */}
      <Modal
        visible={adminModalVisible && adminAuthorized}
        animationType="slide"
        onRequestClose={() => setAdminModalVisible(false)}
      >
        <AdminDashboardScreen onClose={() => setAdminModalVisible(false)} />
      </Modal>
    </SafeAreaView>
    </VaultActionsProvider>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  topHeader: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  headerInner: {
    width: '100%',
    maxWidth: 780,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brandRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  logoBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  headerActions: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 6,
  },
  headerActionsSmall: {
    gap: 4,
  },
  iconActionBtn: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: MIN_TOUCH_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  userPill: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 24,
    borderWidth: 1,
    maxWidth: 110,
  },
  userPillCompact: {
    maxWidth: 80,
    paddingHorizontal: 6,
  },
  userPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  cloudPill: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 24,
    borderWidth: 1,
  },
  cloudPillCompact: {
    paddingHorizontal: 12,
    minWidth: MIN_TOUCH_TARGET,
    justifyContent: 'center',
  },
  cloudPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  subNavWrapper: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  subNavSegment: {
    width: '100%',
    maxWidth: 780,
    flexDirection: 'row-reverse',
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
  },
  subNavBtn: {
    minHeight: MIN_TOUCH_TARGET,
    flex: 1,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  subNavBtnText: {
    fontSize: 12,
  },
  screenWrapper: {
    flex: 1,
    alignItems: 'center',
  },
  responsiveContentBox: {
    flex: 1,
    width: '100%',
    maxWidth: 780,
  },
  bottomNav: {
    borderTopWidth: 1,
    paddingVertical: 6,
    alignItems: 'center',
  },
  bottomNavInner: {
    width: '100%',
    maxWidth: 780,
    flexDirection: 'row-reverse',
    justifyContent: 'space-around',
  },
  navItem: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  navIconWrap: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 14,
  },
  navLabel: {
    fontSize: 11,
    marginTop: 2,
    fontWeight: '500',
    lineHeight: 14,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 18,
  },
  profileCard: {
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  profileTopRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  profileAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  profileName: {
    fontSize: 17,
    fontWeight: 'bold',
    textAlign: 'right',
  },
  profileEmail: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 2,
  },
  providerBadge: {
    alignSelf: 'flex-end',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginTop: 6,
  },
  providerBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  profileInfoBox: {
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
  },
  profileInfoLabel: {
    fontSize: 11,
    textAlign: 'right',
  },
  profileInfoVal: {
    fontSize: 13,
    fontWeight: 'bold',
    textAlign: 'right',
    marginTop: 4,
  },
  profileActions: {
    flexDirection: 'row-reverse',
    gap: 10,
  },
  closeProfileBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeProfileBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  logoutBtn: {
    minHeight: MIN_TOUCH_TARGET,
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  logoutBtnText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 13,
  },
});
