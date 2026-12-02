import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CALM_LIGHT_THEME, type ThemePalette } from '../theme/calmTheme';

interface OfflineBannerProps {
  isOffline?: boolean;
  message?: string;
  theme?: ThemePalette;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  isOffline = false,
  message,
  theme = CALM_LIGHT_THEME,
}) => {
  if (!isOffline) return null;

  return (
    <View
      style={[
        styles.bannerContainer,
        { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
      ]}
      accessibilityRole="alert"
    >
      <Ionicons name="cloud-offline" size={18} color={theme.danger} />
      <Text style={[styles.bannerText, { color: theme.danger }]}>
        {message ||
          'لا يوجد اتصال بالإنترنت. العمليات المالية تتطلب اتصالاً مباشراً بالخادم المركزي لضمان الأمان والمطابقة.'}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  bannerContainer: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    gap: 8,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    textAlign: 'right',
    fontWeight: '500',
    lineHeight: 18,
  },
});
