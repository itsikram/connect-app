import React, { useState, useContext, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  ImageBackground,
  Image,
  TextInput,
  StatusBar,
  Platform,
  type TextInputInstance,
} from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../contexts/ThemeContext';
import Logo from '../components/Logo';
import LegalNote from '../components/LegalNote';
import Toast from 'react-native-toast-message';
import { AuthContext } from '../contexts/AuthContext';
// import { GoogleSigninButton } from '@react-native-google-signin/google-signin'; // Temporarily disabled due to ViewManagerDelegate error
import Icon from 'react-native-vector-icons/Ionicons';
import KeyboardSafeView from '../components/KeyboardSafeView';
import FaceCapture from '../components/FaceCapture';
import { faceDeviceTokens } from '../lib/faceDevices';
import ForgotPasswordModal from '../components/ForgotPasswordModal';
import AddAccountBar from '../components/accounts/AddAccountBar';
import SavedAccounts from '../components/accounts/SavedAccounts';
import { CREATE_ACCOUNT_SCREEN } from '../components/accounts/useOpenAccount';
import { useAccounts } from '../lib/accountVault';
import { glassHairline } from '../theme/glass';
import {
  explainDeviceAuthFailure,
  getDeviceSecurityStatus,
  offerDeviceLogin,
  type DeviceSecurityStatus,
} from '../lib/deviceSecurity';

type RootStackParamList = {
  Home: undefined;
  Login: undefined;
  Register: undefined;
  CreateAccount: undefined;
};

const LoginScreen = ({ route }: { route?: { params?: { email?: string } } }) => {
  // Android 15+ draws this full-bleed screen under the system bars; keep the
  // form clear of them (older Android reports 0 for the navigation bar).
  const insets = useSafeAreaInsets();
  const androidBarsPadding =
    Platform.OS === 'android'
      ? { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }
      : null;
  const isFocused = useIsFocused();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [faceLoginMode, setFaceLoginMode] = useState(false);
  const [faceKnown, setFaceKnown] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const { isDarkMode, colors: themeColors } = useTheme();
  const {
    user,
    login,
    faceLogin,
    googleSignIn,
    isLoading,
    deviceLoginAccount,
    deviceLogin,
    enableDeviceLogin,
  } = useContext(AuthContext);
  const [deviceStatus, setDeviceStatus] = useState<DeviceSecurityStatus | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);
  // Signed in already: this adds another account, which then opens.
  const adding = Boolean(user);
  const { accounts } = useAccounts();

  // Put in by the account list, for one that needs its password again.
  const askedEmail = route?.params?.email;
  useEffect(() => {
    if (isFocused && askedEmail) setEmail(askedEmail);
  }, [isFocused, askedEmail]);

  // This screen stays in memory behind the app: don't keep what was typed.
  useEffect(() => {
    if (!adding || isFocused) return;
    setEmail('');
    setPassword('');
    setError('');
    setFaceLoginMode(false);
  }, [adding, isFocused]);

  useEffect(() => {
    let alive = true;
    getDeviceSecurityStatus().then(status => {
      if (alive) setDeviceStatus(status);
    });
    return () => {
      alive = false;
    };
  }, []);

  // An account that is still signed in opens from the list instead.
  const canDeviceLogin = Boolean(
    deviceLoginAccount &&
      deviceStatus?.hasLock &&
      !accounts.some(a => !a.expired && a.userId === String(deviceLoginAccount.userId)),
  );

  // After a password / Google / face login, offer the phone's lock for next time.
  const afterLogin = (signedIn: any) => {
    if (adding) {
      // Another account is opening by itself; still here means it was the one
      // in use.
      navigation.navigate('Home');
      return;
    }
    const userId = signedIn?.user_id || signedIn?._id;
    if (userId) offerDeviceLogin(String(userId), enableDeviceLogin).catch(() => {});
  };

  const handleDeviceLogin = async () => {
    if (deviceBusy || isLoading) return;
    setError('');
    setDeviceBusy(true);
    try {
      const result = await deviceLogin();
      if (result.success) {
        Toast.show({ type: 'success', text1: 'Signed in' });
        if (adding) navigation.navigate('Home');
      } else if (result.unlock && !result.unlock.ok) {
        explainDeviceAuthFailure('Sign in', result.unlock);
      } else {
        setError(result.error || 'Sign-in failed. Please try again.');
      }
    } finally {
      setDeviceBusy(false);
    }
  };

  const handleFaceLogin = async (frames: string[]) => {
    setError('');
    const result = await faceLogin(frames);
    if (result.success) {
      Toast.show({ type: 'success', text1: 'Face login successful!' });
      setFaceLoginMode(false);
      afterLogin(result.user);
    } else if (result.code !== 'liveness_failed' && result.code !== 'no_face') {
      // Blink / framing problems are shown (and retried) in the camera panel.
      setError(result.error || 'Could not verify your face. Please try again.');
    }
    // Lets the camera panel show "Verified" or a retry in place.
    return result;
  };

  const validate = () => {
    if (!email) {
      setError('Email is required');
      return false;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setError('Invalid email address');
      return false;
    }
    if (!password) {
      setError('Password is required');
      return false;
    }
    setError('');
    return true;
  };

  const handleLogin = async () => {
    if (validate()) {
      setError('');
      const result = await login(email.trim(), password);
      if (result.success) {
        Toast.show({
          type: 'success',
          text1: 'Login successful!',
        });
        afterLogin(result.user);
      } else {
        setError(result.error || 'Login failed. Please try again.');
        Toast.show({
          type: 'error',
          text1: result.error || 'Login failed. Please try again.',
        });
      }
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      setError('');
      const result = await googleSignIn();
      console.log('Google sign-in result:', result);
      if (result.success) {
        Toast.show({
          type: 'success',
          text1: 'Google sign-in successful!',
        });
        afterLogin(result.user);
      } else {
        Toast.show({
          type: 'error',
          text1: result.error || 'Google sign-in failed. Please try again.',
        });
      }
    } catch (error) {
      console.error('Google sign-in error:', error);
      Toast.show({
        type: 'error',
        text1: 'Google sign-in failed. Please try again.',
      });
    }
  };

  const fieldBg = isDarkMode ? 'rgba(8,11,13,0.72)' : 'rgba(255,255,255,0.72)';
  const altBg = isDarkMode ? 'rgba(25,34,37,0.75)' : 'rgba(255,255,255,0.72)';
  const fieldBorder = (field: 'email' | 'password') => {
    if (error.toLowerCase().includes(field)) return themeColors.status.error;
    if (focusedField === field) return themeColors.primary;
    return themeColors.border.secondary;
  };

  return (
    <KeyboardSafeView>
      <StatusBar
        barStyle={isDarkMode ? 'light-content' : 'dark-content'}
      />
      <ImageBackground
        source={
          isDarkMode
            ? require('../assets/images/login-registrasion-bg-dark.png')
            : require('../assets/images/login-registrasion-bg.png')
        }
        style={[
          styles.background,
          { backgroundColor: isDarkMode ? '#080B0D' : '#FAFBFC' },
        ]}
        fadeDuration={0}
        resizeMode="cover"
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          bounces={false}
          contentContainerStyle={[styles.container, androidBarsPadding]}
        >
          <View style={styles.content}>
            {adding ? (
              <AddAccountBar onBack={() => navigation.navigate('Home')} disabled={isLoading} />
            ) : null}
            <Logo size="xlarge" active={isFocused} />
            <Text style={[styles.brandTitle, { color: themeColors.primary }]}>Connect</Text>
            <Text style={[styles.subtitle, { color: themeColors.text.secondary }]}>
              {adding
                ? 'Log in to add another account.\nYou stay logged in to the one you use now.'
                : 'Connect with people, share moments\nand be part of our community.'}
            </Text>
            {!adding && !faceLoginMode ? (
              <SavedAccounts
                background={altBg}
                disabled={isLoading}
                onSignInAgain={account => {
                  setEmail(account.user?.email || '');
                  setError(`Enter the password of ${account.name || 'this account'} to log in again.`);
                }}
              />
            ) : null}
            {canDeviceLogin && !faceLoginMode ? (
              <>
                <TouchableOpacity
                  onPress={handleDeviceLogin}
                  disabled={isLoading || deviceBusy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel={`Continue as ${deviceLoginAccount?.firstName || 'saved account'} with ${deviceStatus?.label}`}
                  accessibilityState={{ disabled: isLoading || deviceBusy, busy: deviceBusy }}
                  style={[
                    styles.deviceButton,
                    { backgroundColor: fieldBg, borderColor: themeColors.primary },
                  ]}
                >
                  <View style={[styles.deviceIcon, { backgroundColor: `${themeColors.primary}22` }]}>
                    {deviceBusy ? (
                      <ActivityIndicator size="small" color={themeColors.primary} />
                    ) : (
                      <Icon name={deviceStatus?.icon || 'finger-print'} size={26} color={themeColors.primary} />
                    )}
                  </View>
                  <View style={styles.deviceCopy}>
                    <Text style={[styles.deviceTitle, { color: themeColors.text.primary }]} numberOfLines={1}>
                      Continue as {deviceLoginAccount?.firstName || 'your account'}
                    </Text>
                    <Text style={[styles.deviceDetail, { color: themeColors.text.secondary }]} numberOfLines={1}>
                      Sign in with {deviceStatus?.label?.toLowerCase()}
                    </Text>
                  </View>
                  <Icon name="chevron-forward" size={20} color={themeColors.text.secondary} />
                </TouchableOpacity>
                <Text style={[styles.orPassword, { color: themeColors.text.secondary }]}>
                  or log in with your password
                </Text>
              </>
            ) : null}
            {!faceLoginMode ? (
              <>
                <View style={[
                  styles.input,
                  { backgroundColor: fieldBg, borderColor: fieldBorder('email') },
                ]}>
                  <Icon name="mail-outline" size={20} color={focusedField === 'email' ? themeColors.primary : themeColors.text.secondary} />
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    onFocus={() => setFocusedField('email')}
                    onBlur={() => setFocusedField(null)}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoComplete="email"
                    textContentType="emailAddress"
                    autoCorrect={false}
                    returnKeyType="next"
                    onSubmitEditing={() => passwordRef.current?.focus()}
                    submitBehavior="submit"
                    accessibilityLabel="Email address"
                    placeholder="Email address"
                    placeholderTextColor={themeColors.text.tertiary}
                    selectionColor={themeColors.primary}
                    style={[styles.nativeInput, { color: themeColors.text.primary }]}
                  />
                </View>
                <View style={[
                  styles.input,
                  { backgroundColor: fieldBg, borderColor: fieldBorder('password') },
                ]}>
                  <Icon name="lock-closed-outline" size={20} color={focusedField === 'password' ? themeColors.primary : themeColors.text.secondary} />
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => setFocusedField(null)}
                    ref={passwordRef}
                    secureTextEntry={!showPassword}
                    autoComplete="current-password"
                    textContentType="password"
                    returnKeyType="go"
                    onSubmitEditing={handleLogin}
                    accessibilityLabel="Password"
                    placeholder="Password"
                    placeholderTextColor={themeColors.text.tertiary}
                    selectionColor={themeColors.primary}
                    style={[styles.nativeInput, { color: themeColors.text.primary }]}
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(value => !value)}
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    hitSlop={12}
                  >
                    <Icon name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={themeColors.text.secondary} />
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  onPress={() => setShowForgot(true)}
                  disabled={isLoading}
                  style={styles.forgotLink}
                  accessibilityRole="button"
                  hitSlop={8}
                >
                  <Text style={[styles.linkAction, { color: themeColors.primary }]}>Forgotten password?</Text>
                </TouchableOpacity>
              </>
            ) : null}
            {error ? (
              <View style={styles.errorRow} accessibilityLiveRegion="polite">
                <Icon name="alert-circle" size={16} color={themeColors.status.error} />
                <Text style={[styles.error, { color: themeColors.status.error }]}>{error}</Text>
              </View>
            ) : null}
            {!faceLoginMode ? (
              <TouchableOpacity
                onPress={handleLogin}
                disabled={isLoading}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ disabled: isLoading, busy: isLoading }}
                style={[styles.loginButton, { backgroundColor: themeColors.primary, shadowColor: themeColors.primary }, isLoading && styles.disabledButton]}
              >
                {isLoading ? (
                  <View style={styles.loadingContent}>
                    <ActivityIndicator size="small" color={themeColors.onPrimary} />
                    <Text style={[styles.loginButtonText, { color: themeColors.onPrimary }]}>Logging in…</Text>
                  </View>
                ) : (
                  <Text style={[styles.loginButtonText, { color: themeColors.onPrimary }]}>Log in</Text>
                )}
              </TouchableOpacity>
            ) : !faceKnown ? (
              <Text style={[styles.faceHint, { color: themeColors.text.secondary }]}>
                Your face works on this phone once you have logged in here with your password or Google.
              </Text>
            ) : (
              <FaceCapture
                mode="login"
                onCapture={handleFaceLogin}
                disabled={isLoading}
                actionLabel="Log in with my face"
              />
            )}
            <View style={styles.divider}>
              <View style={[styles.dividerLine, { backgroundColor: themeColors.border.secondary }]} />
              <Text style={[styles.dividerText, { color: themeColors.text.secondary }]}>
                {faceLoginMode ? 'OR' : 'OR CONTINUE WITH'}
              </Text>
              <View style={[styles.dividerLine, { backgroundColor: themeColors.border.secondary }]} />
            </View>
            {!faceLoginMode ? (
              <TouchableOpacity
                style={[styles.altButton, { borderColor: glassHairline(themeColors), backgroundColor: altBg }]}
                onPress={handleGoogleSignIn}
                disabled={isLoading}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Continue with Google"
              >
                <Image
                  source={require('../assets/icons/google-logo.png')}
                  style={styles.altIcon}
                  resizeMode="contain"
                />
                <Text style={[styles.altButtonText, { color: themeColors.text.primary }]}>Continue with Google</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={async () => {
                setError('');
                setFaceKnown((await faceDeviceTokens()).length > 0);
                setFaceLoginMode(value => !value);
              }}
              disabled={isLoading}
              activeOpacity={0.8}
              accessibilityRole="button"
              style={[styles.altButton, { borderColor: glassHairline(themeColors), backgroundColor: altBg }]}
            >
              <Icon
                name={faceLoginMode ? 'key-outline' : 'scan-outline'}
                size={20}
                color={themeColors.primary}
                style={styles.altIconGlyph}
              />
              <Text style={[styles.altButtonText, { color: themeColors.text.primary }]}>
                {faceLoginMode ? 'Use email and password' : 'Log in with Face'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => navigation.navigate(adding ? CREATE_ACCOUNT_SCREEN : 'Register')}
              disabled={isLoading}
              style={styles.link}
              accessibilityRole="link"
              hitSlop={8}
            >
              <Text style={[styles.linkText, { color: themeColors.text.secondary }]}>Don’t have an account? </Text>
              <Text style={[styles.linkAction, { color: themeColors.primary }]}>Sign up</Text>
            </TouchableOpacity>
            <LegalNote action="continuing" />
            <ForgotPasswordModal
              visible={showForgot}
              initialEmail={email}
              onClose={() => setShowForgot(false)}
            />
            <Toast />
          </View>
        </ScrollView>
      </ImageBackground>
    </KeyboardSafeView>
  );
};

const styles = StyleSheet.create({
  deviceButton: {
    width: '100%',
    minHeight: 68,
    borderWidth: 1.5,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  deviceIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  deviceCopy: { flex: 1 },
  deviceTitle: { fontSize: 16, fontWeight: '700' },
  deviceDetail: { fontSize: 13, marginTop: 2 },
  orPassword: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 14,
    marginBottom: 12,
  },
  forgotLink: { alignSelf: 'flex-end', marginTop: 8, paddingVertical: 4 },
  background: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 30,
    paddingVertical: 12,
  },
  content: {
    width: '100%',
    alignItems: 'center',
    maxWidth: 440,
    alignSelf: 'center',
  },
  brandTitle: {
    color: '#12C8EA',
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: -1.5,
    marginTop: 4,
    marginBottom: 6,
    textAlign: 'center',
  },
  subtitle: {
    color: '#536B98',
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 20,
  },
  input: {
    width: '100%',
    height: 56,
    borderWidth: 1.5,
    borderColor: '#9BE6F6',
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.42)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    marginBottom: 12,
  },
  nativeInput: {
    flex: 1,
    color: '#1B315C',
    fontSize: 16,
    marginLeft: 12,
    paddingVertical: 0,
  },
  loginButton: {
    width: '100%',
    height: 54,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 4,
  },
  disabledButton: {
    opacity: 0.7,
  },
  loginButtonText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  loadingContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -2,
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  error: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginTop: 22,
    marginBottom: 16,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth * 2,
  },
  faceHint: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  dividerText: {
    marginHorizontal: 12,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.8,
  },
  altButton: {
    width: '100%',
    height: 52,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  altIcon: {
    width: 20,
    height: 20,
    marginRight: 10,
  },
  altIconGlyph: {
    marginRight: 10,
  },
  altButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  link: {
    marginTop: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    color: '#536B98',
    fontSize: 16,
  },
  linkAction: {
    color: '#12C8EA',
    fontSize: 17,
    fontWeight: '700',
  },
});

export default LoginScreen;
