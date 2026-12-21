import React from 'react';
import { Linking, StyleSheet, Text } from 'react-native';
import { LEGAL_LINKS } from '../config/legalLinks';
import { useTheme } from '../contexts/ThemeContext';

/** "By creating an account you agree to our Terms and Privacy Policy." */
const LegalNote = ({ action }: { action: string }) => {
  const { colors } = useTheme();
  const link = (title: string, url: string) => (
    <Text
      style={[styles.link, { color: colors.primary }]}
      onPress={() => void Linking.openURL(url)}
      accessibilityRole="link"
    >
      {title}
    </Text>
  );
  return (
    <Text style={[styles.note, { color: colors.text.secondary }]}>
      By {action} you agree to our {link('Terms of Service', LEGAL_LINKS.terms)} and{' '}
      {link('Privacy Policy', LEGAL_LINKS.privacy)}. Hateful, violent or sexual posts and
      harassment are not allowed.
    </Text>
  );
};

const styles = StyleSheet.create({
  note: { fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 14 },
  link: { fontWeight: '600' },
});

export default LegalNote;
