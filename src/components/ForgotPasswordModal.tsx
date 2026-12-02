import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../contexts/ThemeContext';
import { authAPI } from '../lib/api';
import Modal from './SystemBarsModal';
import { glassFill, glassHairline } from '../theme/glass';
import GlassSheetFill, { useGlassFillColor } from './glass/GlassSheetFill';

type Step = 'request' | 'reset' | 'done';

/** Accepts the emailed link (…/reset-password/<token>) or the bare token. */
const extractToken = (value: string) => {
  const text = value.trim();
  const match = text.match(/reset-password\/([A-Za-z0-9]+)/);
  if (match) return match[1];
  return /^[A-Za-z0-9]{16,}$/.test(text) ? text : '';
};

const errorMessage = (error: any, fallback: string) => error?.response?.data?.message || fallback;

const ForgotPasswordModal = ({
  visible,
  initialEmail,
  onClose,
}: {
  visible: boolean;
  initialEmail?: string;
  onClose: () => void;
}) => {
  const { colors } = useTheme();
  const [step, setStep] = useState<Step>('request');
  const [email, setEmail] = useState('');
  const [link, setLink] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setStep('request');
    setEmail(initialEmail || '');
    setLink('');
    setPassword('');
    setConfirm('');
    setMessage('');
    setError('');
  }, [visible, initialEmail]);

  const sendLink = async () => {
    const value = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(value)) {
      setError('Enter the email address of your account.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await authAPI.forgotPassword(value);
      setMessage(response.data?.message || 'If an account with that email exists, a reset link has been sent.');
      setStep('reset');
    } catch (e) {
      setError(errorMessage(e, 'Failed to send reset link. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async () => {
    const token = extractToken(link);
    if (!token) {
      setError('Paste the reset link from the email.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await authAPI.resetPassword(token, password, confirm);
      setMessage(response.data?.message || 'Password reset successful. You can log in now.');
      setStep('done');
    } catch (e) {
      setError(errorMessage(e, 'Failed to reset password. The link may have expired.'));
    } finally {
      setLoading(false);
    }
  };

  const sheetBg = useGlassFillColor(colors.background.primary);
  const inputStyle = [styles.input, { color: colors.text.primary, borderColor: glassHairline(colors), backgroundColor: glassFill(colors.surface.secondary) }];

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, { backgroundColor: sheetBg }]}>
          <GlassSheetFill />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <View style={styles.titleRow}>
              <Text style={[styles.title, { color: colors.text.primary }]}>
                {step === 'request' ? 'Forgotten password' : step === 'reset' ? 'Set a new password' : 'All done'}
              </Text>
              <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={10}>
                <Icon name="close" size={24} color={colors.text.secondary} />
              </TouchableOpacity>
            </View>

            {!!message && <Text style={[styles.info, { color: colors.text.secondary }]}>{message}</Text>}

            {step === 'request' && (
              <>
                <Text style={[styles.info, { color: colors.text.secondary }]}>
                  Enter your email and we'll send you a link to reset your password. The link expires in 15 minutes.
                </Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="Email address"
                  placeholderTextColor={colors.text.tertiary}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  style={inputStyle}
                  onSubmitEditing={sendLink}
                  accessibilityLabel="Email address"
                />
                <PrimaryButton label="Send reset link" onPress={sendLink} loading={loading} />
                <TouchableOpacity onPress={() => { setError(''); setStep('reset'); }} style={styles.link} accessibilityRole="button">
                  <Text style={[styles.linkText, { color: colors.primary }]}>I already have a reset link</Text>
                </TouchableOpacity>
              </>
            )}

            {step === 'reset' && (
              <>
                <Text style={[styles.info, { color: colors.text.secondary }]}>
                  Open the email, copy the reset link (or long-press it and copy), and paste it here. You can also just open the link in a browser.
                </Text>
                <TextInput
                  value={link}
                  onChangeText={setLink}
                  placeholder="Paste the reset link"
                  placeholderTextColor={colors.text.tertiary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={inputStyle}
                  accessibilityLabel="Reset link"
                />
                <View>
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="New password"
                    placeholderTextColor={colors.text.tertiary}
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    autoComplete="password-new"
                    style={[inputStyle, styles.passwordInput]}
                    accessibilityLabel="New password"
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword((value) => !value)}
                    style={styles.eye}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  >
                    <Icon name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.text.secondary} />
                  </TouchableOpacity>
                </View>
                <TextInput
                  value={confirm}
                  onChangeText={setConfirm}
                  placeholder="Confirm new password"
                  placeholderTextColor={colors.text.tertiary}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  style={inputStyle}
                  onSubmitEditing={resetPassword}
                  accessibilityLabel="Confirm new password"
                />
                <PrimaryButton label="Reset password" onPress={resetPassword} loading={loading} />
                <TouchableOpacity onPress={() => { setError(''); setMessage(''); setStep('request'); }} style={styles.link} accessibilityRole="button">
                  <Text style={[styles.linkText, { color: colors.primary }]}>Send a new link</Text>
                </TouchableOpacity>
              </>
            )}

            {step === 'done' && <PrimaryButton label="Back to log in" onPress={onClose} loading={false} />}

            {!!error && <Text style={[styles.error, { color: colors.status.error }]}>{error}</Text>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const PrimaryButton = ({ label, onPress, loading }: { label: string; onPress: () => void; loading: boolean }) => {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={loading}
      style={[styles.button, { backgroundColor: colors.primary, opacity: loading ? 0.7 : 1 }]}
      accessibilityRole="button"
    >
      {loading ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={[styles.buttonText, { color: colors.onPrimary }]}>{label}</Text>}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, maxHeight: '90%' },
  body: { padding: 20, paddingBottom: 36, gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 22, fontWeight: '700' },
  info: { fontSize: 14, lineHeight: 20 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 16 },
  passwordInput: { paddingRight: 46 },
  eye: { position: 'absolute', right: 14, top: 15 },
  button: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700' },
  link: { alignSelf: 'center', paddingVertical: 6 },
  linkText: { fontSize: 14, fontWeight: '600' },
  error: { fontSize: 14, textAlign: 'center' },
});

export default ForgotPasswordModal;
