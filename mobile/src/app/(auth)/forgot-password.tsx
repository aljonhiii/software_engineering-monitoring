import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Pressable,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants/theme';
import { PrimaryButton } from '../../components/common/PrimaryButton';
import { Card } from '../../components/common/Card';
import { KixCleenLogo } from '../../components/common/KixCleenLogo';
import { forgotPasswordApi, verifyResetCodeApi, resetPasswordApi } from '../../api/authApi';

type Step = 'request' | 'verify' | 'reset' | 'done';
const CODE_LENGTH = 6;
const STEP_ORDER: Step[] = ['request', 'verify', 'reset'];

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const codeInputRef = useRef<TextInputInstance>(null);

  const [step, setStep] = useState<Step>('request');
  const [identifier, setIdentifier] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [consoleMode, setConsoleMode] = useState(false);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  // Resend countdown
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const backToLogin = () => router.replace('/(auth)/login');

  const sendCode = async (isResend = false) => {
    if (!identifier.trim()) {
      setErrorMessage('Enter the email or username of your owner account.');
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const res = await forgotPasswordApi(identifier.trim());
      setMaskedEmail(res.maskedEmail);
      setConsoleMode(res.deliveryMode === 'console_dev');
      setResendIn(res.resendAfterSeconds ?? 30);
      setCode('');
      setStep('verify');
      if (isResend) setInfoMessage(`A new code was sent to ${res.maskedEmail}.`);
      setTimeout(() => codeInputRef.current?.focus(), 250);
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not send the verification code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async () => {
    if (code.length !== CODE_LENGTH) {
      setErrorMessage('Enter all 6 digits of the verification code.');
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      await verifyResetCodeApi(identifier.trim(), code);
      setStep('reset');
    } catch (err: any) {
      setErrorMessage(err.message || 'That code did not work. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const resetPassword = async () => {
    if (newPassword.length < 6) {
      setErrorMessage('Your new password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('The two passwords do not match.');
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      await resetPasswordApi(identifier.trim(), code, newPassword);
      setStep('done');
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not reset your password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const stepIndex = STEP_ORDER.indexOf(step);

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          bounces={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandHeader}>
            <KixCleenLogo width={180} height={86} />
            <Text style={styles.portalTitle}>Account Recovery</Text>
          </View>

          <Card style={styles.card}>
            {step !== 'done' && (
              <View style={styles.stepper} accessibilityLabel={`Step ${stepIndex + 1} of 3`}>
                {STEP_ORDER.map((s, i) => (
                  <View
                    key={s}
                    style={[styles.stepDot, i <= stepIndex && styles.stepDotActive]}
                  />
                ))}
                <Text style={styles.stepText}>Step {stepIndex + 1} of 3</Text>
              </View>
            )}

            {errorMessage && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={Colors.red} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}
            {infoMessage && !errorMessage && (
              <View style={styles.infoBox}>
                <Ionicons name="mail-outline" size={16} color={Colors.primary} />
                <Text style={styles.infoText}>{infoMessage}</Text>
              </View>
            )}

            {step === 'request' && (
              <>
                <Text style={styles.cardHeader}>Forgot your password?</Text>
                <Text style={styles.cardSub}>
                  Enter the email or username of your owner account. We will email a 6-digit
                  verification code to the address registered in the Web Admin.
                </Text>
                <View style={styles.inputGroup}>
                  <Text style={styles.inputLabel}>EMAIL OR USERNAME</Text>
                  <View style={styles.inputWrap}>
                    <Ionicons name="mail-outline" size={18} color={Colors.textMuted} />
                    <TextInput
                      style={styles.input}
                      placeholder="name@company.com"
                      placeholderTextColor={Colors.textMuted}
                      value={identifier}
                      onChangeText={(val) => {
                        setIdentifier(val);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
                      returnKeyType="send"
                      onSubmitEditing={() => sendCode()}
                    />
                  </View>
                </View>
                <PrimaryButton
                  title="Send Verification Code"
                  onPress={() => sendCode()}
                  loading={loading}
                  style={styles.primaryBtn}
                />
              </>
            )}

            {step === 'verify' && (
              <>
                <Text style={styles.cardHeader}>Check your email</Text>
                <Text style={styles.cardSub}>
                  We sent a 6-digit verification code to{' '}
                  <Text style={styles.maskedEmail}>{maskedEmail}</Text>. It expires in 15 minutes.
                </Text>
                {consoleMode && (
                  <Text style={styles.devNote}>
                    Email sending is not set up on the server, so the code was printed in the
                    backend console instead.
                  </Text>
                )}

                <Pressable
                  style={styles.codeRow}
                  onPress={() => codeInputRef.current?.focus()}
                  accessibilityLabel="Verification code"
                >
                  {Array.from({ length: CODE_LENGTH }).map((_, i) => {
                    const filled = i < code.length;
                    const active = i === Math.min(code.length, CODE_LENGTH - 1);
                    return (
                      <View
                        key={i}
                        style={[styles.codeBox, filled && styles.codeBoxFilled, active && styles.codeBoxActive]}
                      >
                        <Text style={styles.codeDigit}>{code[i] ?? ''}</Text>
                      </View>
                    );
                  })}
                </Pressable>
                <TextInput
                  ref={codeInputRef}
                  value={code}
                  onChangeText={(val) => {
                    setCode(val.replace(/\D/g, '').slice(0, CODE_LENGTH));
                    if (errorMessage) setErrorMessage(null);
                  }}
                  keyboardType="number-pad"
                  maxLength={CODE_LENGTH}
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  style={styles.hiddenInput}
                  onSubmitEditing={verifyCode}
                />

                <PrimaryButton
                  title="Verify Code"
                  onPress={verifyCode}
                  loading={loading}
                  disabled={code.length !== CODE_LENGTH}
                  style={styles.primaryBtn}
                />

                <View style={styles.resendRow}>
                  <Text style={styles.resendText}>Didn&apos;t get it?</Text>
                  {resendIn > 0 ? (
                    <Text style={styles.resendTimer}>Resend in {resendIn}s</Text>
                  ) : (
                    <TouchableOpacity onPress={() => sendCode(true)} disabled={loading}>
                      <Text style={styles.linkText}>Resend code</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setStep('request');
                    setErrorMessage(null);
                    setInfoMessage(null);
                  }}
                  style={styles.secondaryLink}
                >
                  <Text style={styles.mutedLink}>Use a different email or username</Text>
                </TouchableOpacity>
              </>
            )}

            {step === 'reset' && (
              <>
                <Text style={styles.cardHeader}>Set a new password</Text>
                <Text style={styles.cardSub}>
                  Choose a password with at least 6 characters for {maskedEmail}.
                </Text>
                {[
                  { label: 'NEW PASSWORD', value: newPassword, set: setNewPassword },
                  { label: 'CONFIRM NEW PASSWORD', value: confirmPassword, set: setConfirmPassword },
                ].map((field, i) => (
                  <View key={field.label} style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>{field.label}</Text>
                    <View style={styles.inputWrap}>
                      <Ionicons name="lock-closed-outline" size={18} color={Colors.textMuted} />
                      <TextInput
                        style={styles.input}
                        placeholder={i === 0 ? 'At least 6 characters' : 'Type it again'}
                        placeholderTextColor={Colors.textMuted}
                        value={field.value}
                        onChangeText={(val) => {
                          field.set(val);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        returnKeyType={i === 0 ? 'next' : 'done'}
                        onSubmitEditing={i === 1 ? resetPassword : undefined}
                      />
                      {i === 0 && (
                        <TouchableOpacity
                          onPress={() => setShowPassword(!showPassword)}
                          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                          accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                        >
                          <Ionicons
                            name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                            size={18}
                            color={Colors.textSecondary}
                          />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ))}
                <Text style={[styles.hint, newPassword.length >= 6 && styles.hintOk]}>
                  {newPassword.length >= 6 ? '✓ ' : ''}Minimum 6 characters
                </Text>
                <PrimaryButton
                  title="Reset Password"
                  onPress={resetPassword}
                  loading={loading}
                  style={styles.primaryBtn}
                />
              </>
            )}

            {step === 'done' && (
              <View style={styles.doneWrap}>
                <View style={styles.doneIcon}>
                  <Ionicons name="checkmark" size={30} color="#FFFFFF" />
                </View>
                <Text style={[styles.cardHeader, styles.centerText]}>Password updated</Text>
                <Text style={[styles.cardSub, styles.centerText]}>
                  Your password has been reset. Sign in with your new password.
                </Text>
                <PrimaryButton title="Back to Sign In" onPress={backToLogin} style={styles.primaryBtn} />
              </View>
            )}
          </Card>

          {step !== 'done' && (
            <TouchableOpacity onPress={backToLogin} style={styles.backLink}>
              <Ionicons name="arrow-back" size={16} color={Colors.textSecondary} />
              <Text style={styles.backLinkText}>Back to Sign In</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F8FAFC' },
  keyboardView: { flex: 1 },
  scrollContent: {
    padding: Spacing.xl,
    flexGrow: 1,
    justifyContent: 'center',
    maxWidth: 440,
    width: '100%',
    alignSelf: 'center',
  },
  brandHeader: { alignItems: 'center', marginBottom: Spacing.lg },
  portalTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    marginTop: Spacing.xs,
  },
  card: {
    padding: Spacing.xl,
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E8F0',
    borderWidth: 1,
    borderRadius: BorderRadius.lg,
    ...Shadows.card,
  },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: Spacing.lg },
  stepDot: { width: 22, height: 4, borderRadius: 2, backgroundColor: '#E2E8F0' },
  stepDotActive: { backgroundColor: Colors.primary },
  stepText: { marginLeft: 6, fontSize: 11, fontWeight: '700', color: Colors.textMuted, letterSpacing: 0.4 },
  cardHeader: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.3 },
  cardSub: { fontSize: 13, color: Colors.textSecondary, marginTop: 4, marginBottom: Spacing.lg, lineHeight: 19 },
  maskedEmail: { fontWeight: '700', color: Colors.textPrimary },
  devNote: {
    fontSize: 12,
    color: '#92400E',
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: BorderRadius.sm,
    padding: 10,
    marginTop: -6,
    marginBottom: Spacing.md,
    lineHeight: 17,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  errorText: { fontSize: 12, color: '#B91C1C', flex: 1, lineHeight: 16 },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    marginBottom: Spacing.md,
    gap: Spacing.sm,
  },
  infoText: { fontSize: 12, color: '#075985', flex: 1, lineHeight: 16 },
  inputGroup: { marginBottom: Spacing.md },
  inputLabel: { fontSize: 11, fontWeight: '600', color: Colors.textSecondary, letterSpacing: 0.5, marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    height: 46,
    gap: Spacing.sm,
  },
  input: { flex: 1, color: Colors.textPrimary, fontSize: 14 },
  primaryBtn: { marginTop: Spacing.sm, height: 46, borderRadius: BorderRadius.md },
  codeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: Spacing.md },
  codeBox: {
    flex: 1,
    height: 54,
    maxWidth: 52,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: BorderRadius.md,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeBoxFilled: { backgroundColor: '#FFFFFF', borderColor: '#94A3B8' },
  codeBoxActive: { borderColor: Colors.primary, borderWidth: 2 },
  codeDigit: { fontSize: 22, fontWeight: '800', color: Colors.textPrimary },
  hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  resendRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: Spacing.md },
  resendText: { fontSize: 13, color: Colors.textSecondary },
  resendTimer: { fontSize: 13, fontWeight: '600', color: Colors.textMuted },
  linkText: { fontSize: 13, fontWeight: '700', color: Colors.primary },
  secondaryLink: { alignItems: 'center', marginTop: Spacing.sm },
  mutedLink: { fontSize: 12, color: Colors.textSecondary, textDecorationLine: 'underline' },
  hint: { fontSize: 12, color: Colors.textMuted, marginTop: -6, marginBottom: Spacing.sm },
  hintOk: { color: Colors.green },
  doneWrap: { alignItems: 'center' },
  doneIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  centerText: { textAlign: 'center' },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: Spacing.xl,
    paddingVertical: 8,
  },
  backLinkText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
});
