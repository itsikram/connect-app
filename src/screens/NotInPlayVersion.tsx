import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../contexts/ThemeContext';
import GlassBackground from '../components/glass/GlassBackground';
import { SettingsSecondaryButton } from '../components/settings/settingsUi';

/**
 * Stands in for the screens the Google Play version leaves out
 * (scripts/play/storeBuild.js). Nothing links here; it is for an old
 * notification or a saved page that still names one of them.
 */
const NotInPlayVersion = ({ navigation }: { navigation?: any }) => {
  const { colors } = useTheme();
  return (
    <GlassBackground>
      <View style={styles.content}>
        <Icon name="info-outline" size={36} color={colors.text.secondary} />
        <Text style={[styles.title, { color: colors.text.primary }]}>
          This page is not part of this version of Connect
        </Text>
        <SettingsSecondaryButton
          title="Go back"
          onPress={() =>
            navigation?.canGoBack?.() ? navigation.goBack() : navigation?.navigate?.('Home')
          }
        />
      </View>
    </GlassBackground>
  );
};

const styles = StyleSheet.create({
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 32,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
});

export default NotInPlayVersion;
