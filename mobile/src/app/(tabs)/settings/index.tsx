import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Spacing, BorderRadius, Shadows } from '../../../constants/theme';
import { useAuth } from '../../../context/AuthContext';
import { useNotifications } from '../../../context/NotificationContext';
import { getMachineStatusApi } from '../../../api/machineApi';
import { KioskMachine } from '../../../types';
import { AppConfig } from '../../../constants/config';
import { ScreenHeader } from '../../../components/common/ScreenHeader';
import { Card } from '../../../components/common/Card';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { PrimaryButton } from '../../../components/common/PrimaryButton';
import { kioskHasLocation } from '../../../utils/kioskLocationFlow';

export default function SettingsScreen() {
  const router = useRouter();
  const { user, logout, changePassword } = useAuth();

  // Kiosks state
  const [kiosks, setKiosks] = useState<KioskMachine[]>([]);

  // Password change form state
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPass, setIsChangingPass] = useState(false);

  // Notification preferences state (managed globally)
  const {
    notifyOrders,
    setNotifyOrders,
    notifyMachineAlerts,
    setNotifyMachineAlerts,
    notifyRefills,
    setNotifyRefills,
  } = useNotifications();

  // Reload on every focus so a location saved from the kiosk location flow shows right away.
  useFocusEffect(
    useCallback(() => {
      let isMounted = true;
      getMachineStatusApi()
        .then((res) => {
          if (isMounted && res.success && Array.isArray(res.kiosks)) {
            setKiosks(res.kiosks);
          }
        })
        .catch((err) => console.warn('[Settings] Failed to fetch kiosks:', err.message));
      return () => {
        isMounted = false;
      };
    }, [])
  );

  const openLocationFlow = (kiosk: KioskMachine) => {
    const hasLocation = kioskHasLocation(kiosk);
    router.push({
      pathname: '/(onboarding)/location-method',
      params: {
        mode: 'settings',
        kioskId: kiosk.id,
        kioskName: kiosk.name,
        ...(hasLocation
          ? { currentLat: String(kiosk.latitude), currentLng: String(kiosk.longitude) }
          : {}),
      },
    });
  };

  const handlePasswordSubmit = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Incomplete Form', 'Please fill in all password fields.');
      return;
    }

    if (newPassword !== confirmPassword) {
      Alert.alert('Mismatch', 'New password and confirmation do not match.');
      return;
    }

    if (newPassword.length < 6) {
      Alert.alert('Too Short', 'New password must be at least 6 characters.');
      return;
    }

    setIsChangingPass(true);
    try {
      await changePassword(currentPassword, newPassword);
      Alert.alert('Success', 'Your password has been successfully changed.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswordForm(false);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to update password.');
    } finally {
      setIsChangingPass(false);
    }
  };

  const handleLogout = () => {
    Alert.alert(
      'Sign Out',
      'Are you sure you want to end your monitoring session?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign Out',
          style: 'destructive',
          onPress: async () => {
            await logout();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScreenHeader
        title="Settings"
        subtitle="Account preferences & system config"
        showLiveIndicator={false}
      />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* User Profile Card */}
        <Card style={styles.profileCard}>
          <View style={styles.profileRow}>
            <View style={styles.avatarCircle}>
              <Ionicons
                name="person-outline"
                size={22}
                color="#0F172A"
              />
            </View>
            <View style={styles.profileInfo}>
              <Text style={styles.userName}>{user?.fullName || 'Operator'}</Text>
              <Text style={styles.userEmail}>{user?.email}</Text>
              <View style={styles.roleContainer}>
                <StatusBadge status={user?.role || 'admin'} type="role" size="sm" />
                <Text style={styles.usernameTag}>@{user?.username}</Text>
              </View>
            </View>
          </View>
        </Card>

        {/* Assigned Kiosks & Fleet Terminals Section */}
        <Text style={styles.sectionHeader}>ASSIGNED KIOSKS & TERMINALS</Text>
        <Card style={styles.card}>
          {kiosks.length > 0 ? (
            kiosks.map((kiosk, idx) => {
              const statusColor =
                kiosk.status === 'online'
                  ? '#10B981'
                  : kiosk.status === 'busy'
                  ? '#3B82F6'
                  : kiosk.status === 'maintenance'
                  ? '#F59E0B'
                  : '#94A3B8';
              const statusBg =
                kiosk.status === 'online'
                  ? '#F0FDF4'
                  : kiosk.status === 'busy'
                  ? '#EFF6FF'
                  : kiosk.status === 'maintenance'
                  ? '#FFFBEB'
                  : '#F8FAFC';
              const statusBorder =
                kiosk.status === 'online'
                  ? '#BBF7D0'
                  : kiosk.status === 'busy'
                  ? '#BFDBFE'
                  : kiosk.status === 'maintenance'
                  ? '#FDE68A'
                  : '#E2E8F0';
              const hasLocation = kioskHasLocation(kiosk);
              const savedAddress = [kiosk.address || kiosk.location, kiosk.city]
                .filter(Boolean)
                .join(', ');

              return (
                <View key={kiosk.id} style={styles.kioskItemBlock}>
                  {idx > 0 && <View style={styles.divider} />}
                  <View style={styles.kioskCardContent}>
                    {/* Top Row: Machine Name + Status Badge Pill */}
                    <View style={styles.kioskTopRow}>
                      <Text style={styles.kioskTitle} numberOfLines={1}>
                        {kiosk.name}
                      </Text>
                      <View style={[styles.statusBadgePill, { backgroundColor: statusBg, borderColor: statusBorder }]}>
                        <View style={[styles.statusBadgeDot, { backgroundColor: statusColor }]} />
                        <Text style={[styles.kioskStatusText, { color: statusColor }]}>
                          {kiosk.status.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    {/* Metadata line: Terminal ID and City/Location */}
                    <View style={styles.kioskMetaRow}>
                      <Text style={styles.kioskTerminalId}>Terminal: {kiosk.id}</Text>
                      <Text style={styles.kioskMetaDot}>•</Text>
                      <Text style={styles.kioskLocText} numberOfLines={1}>
                        {kiosk.city || kiosk.location || 'Hub Location'}
                      </Text>
                    </View>

                    {/* Registered location, or a clear warning when it is missing */}
                    {hasLocation ? (
                      <View style={styles.locationRow}>
                        <Ionicons name="location" size={13} color="#0284C7" />
                        <Text style={styles.locationText} numberOfLines={2}>
                          {savedAddress || 'Location registered'}
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.locationMissingBadge}>
                        <Ionicons name="alert-circle" size={13} color="#B45309" />
                        <Text style={styles.locationMissingText}>Location Not Set</Text>
                      </View>
                    )}

                    {/* Dedicated Action Button Row */}
                    <View style={styles.kioskActionsRow}>
                      <TouchableOpacity
                        style={styles.viewTxBtn}
                        onPress={() => router.push(`/(tabs)/transactions?kioskId=${kiosk.id}` as any)}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="receipt-outline" size={13} color="#475569" />
                        <Text style={styles.viewTxBtnText}>View Transactions</Text>
                        <Ionicons name="arrow-forward" size={12} color="#475569" />
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={hasLocation ? styles.viewTxBtn : styles.setLocationBtn}
                        onPress={() => openLocationFlow(kiosk)}
                        activeOpacity={0.75}
                      >
                        <Ionicons
                          name={hasLocation ? 'create-outline' : 'location-outline'}
                          size={13}
                          color={hasLocation ? '#475569' : '#FFFFFF'}
                        />
                        <Text style={hasLocation ? styles.viewTxBtnText : styles.setLocationBtnText}>
                          {hasLocation ? 'Update Location' : 'Set Location'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })
          ) : (
            <View style={styles.emptyKioskBox}>
              <Ionicons name="storefront-outline" size={24} color="#94A3B8" />
              <Text style={styles.emptyKioskText}>No kiosks registered to this account.</Text>
            </View>
          )}
        </Card>

        {/* Security & Password Section */}
        <Text style={styles.sectionHeader}>SECURITY & ACCESS</Text>
        <Card style={styles.card}>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => setShowPasswordForm(!showPasswordForm)}
            activeOpacity={0.7}
          >
            <View style={styles.menuLeft}>
              <Ionicons name="lock-closed-outline" size={18} color="#64748B" />
              <View>
                <Text style={styles.menuTitle}>Change Password</Text>
                <Text style={styles.menuSub}>Update operator login credentials</Text>
              </View>
            </View>
            <Ionicons
              name={showPasswordForm ? 'chevron-up' : 'chevron-down'}
              size={16}
              color="#94A3B8"
            />
          </TouchableOpacity>

          {showPasswordForm && (
            <View style={styles.passwordForm}>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>CURRENT PASSWORD</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Enter current password"
                  placeholderTextColor="#94A3B8"
                  value={currentPassword}
                  onChangeText={setCurrentPassword}
                  secureTextEntry
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>NEW PASSWORD</Text>
                <TextInput
                  style={styles.input}
                  placeholder="At least 6 characters"
                  placeholderTextColor="#94A3B8"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>CONFIRM NEW PASSWORD</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Repeat new password"
                  placeholderTextColor="#94A3B8"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                />
              </View>

              <PrimaryButton
                title="Update Password"
                onPress={handlePasswordSubmit}
                loading={isChangingPass}
                style={{ marginTop: Spacing.sm }}
              />
            </View>
          )}
        </Card>

        {/* Notification Preferences */}
        <Text style={styles.sectionHeader}>NOTIFICATION PREFERENCES</Text>
        <Card style={styles.card}>
          <View style={styles.switchRow}>
            <View style={styles.switchTextCol}>
              <Text style={styles.switchTitle}>New Order Paid</Text>
              <Text style={styles.switchSub}>Alert when a customer completes payment</Text>
            </View>
            <Switch
              value={notifyOrders}
              onValueChange={setNotifyOrders}
              thumbColor={notifyOrders ? '#0284C7' : '#94A3B8'}
              trackColor={{ false: '#E2E8F0', true: 'rgba(2, 132, 199, 0.2)' }}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.switchRow}>
            <View style={styles.switchTextCol}>
              <Text style={styles.switchTitle}>Machine Errors & Disconnects</Text>
              <Text style={styles.switchSub}>Notify immediately on hardware faults</Text>
            </View>
            <Switch
              value={notifyMachineAlerts}
              onValueChange={setNotifyMachineAlerts}
              thumbColor={notifyMachineAlerts ? '#0284C7' : '#94A3B8'}
              trackColor={{ false: '#E2E8F0', true: 'rgba(2, 132, 199, 0.2)' }}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.switchRow}>
            <View style={styles.switchTextCol}>
              <Text style={styles.switchTitle}>Low Consumables Warning</Text>
              <Text style={styles.switchSub}>Disinfectant Water tank & detergent refill triggers deodorizer tank refill alerts</Text>
            </View>
            <Switch
              value={notifyRefills}
              onValueChange={setNotifyRefills}
              thumbColor={notifyRefills ? '#0284C7' : '#94A3B8'}
              trackColor={{ false: '#E2E8F0', true: 'rgba(2, 132, 199, 0.2)' }}
            />
          </View>
        </Card>

        {/* Connection & App Info */}
        <Text style={styles.sectionHeader}>NETWORK & API CONFIGURATION</Text>
        <Card style={styles.card}>
          <View style={styles.specLine}>
            <Text style={styles.specLabel}>API Server</Text>
            <Text style={[styles.specVal, styles.monoVal]}>
              {AppConfig.apiUrl}
            </Text>
          </View>
          <View style={styles.specLine}>
            <Text style={styles.specLabel}>WebSocket Stream</Text>
            <Text style={[styles.specVal, styles.monoVal]}>
              {AppConfig.socketUrl}
            </Text>
          </View>
          <View style={styles.specLine}>
            <Text style={styles.specLabel}>Database Driver</Text>
            <Text style={styles.specVal}>MariaDB / MySQL</Text>
          </View>
          <View style={[styles.specLine, { borderBottomWidth: 0 }]}>
            <Text style={styles.specLabel}>App Version</Text>
            <Text style={styles.specVal}>v1.2.0 (Enterprise Release)</Text>
          </View>
        </Card>

        {/* Sign Out Button */}
        <PrimaryButton
          title="Sign Out"
          variant="danger"
          onPress={handleLogout}
          style={styles.logoutBtn}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: 110,
  },
  profileCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.cardLarge,
    ...Shadows.small,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#D4F63D',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  userEmail: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  roleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: 4,
  },
  usernameTag: {
    fontSize: 11,
    color: '#94A3B8',
    fontFamily: 'monospace',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: Spacing.xs,
    marginTop: Spacing.sm,
  },
  card: {
    marginBottom: Spacing.md,
    padding: Spacing.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.cardLarge,
    ...Shadows.small,
  },
  // Kiosk Fleet Item Styles (Non-overlapping card content)
  kioskItemBlock: {
    paddingVertical: 4,
  },
  kioskCardContent: {
    gap: 5,
  },
  kioskTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  kioskTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  statusBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.pill,
    borderWidth: 1,
  },
  statusBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  kioskStatusText: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  kioskMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kioskTerminalId: {
    fontFamily: 'monospace',
    fontSize: 11,
    color: '#64748B',
  },
  kioskMetaDot: {
    fontSize: 11,
    color: '#94A3B8',
  },
  kioskLocText: {
    flex: 1,
    fontSize: 11,
    color: '#94A3B8',
  },
  viewTxBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: BorderRadius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 4,
    ...Shadows.small,
  },
  viewTxBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0F172A',
  },
  kioskActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  setLocationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#0284C7',
    borderWidth: 1,
    borderColor: '#0284C7',
    borderRadius: BorderRadius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 4,
    ...Shadows.small,
  },
  setLocationBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    marginTop: 2,
  },
  locationText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    color: '#475569',
  },
  locationMissingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 2,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.pill,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  locationMissingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  emptyKioskBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    gap: 6,
  },
  emptyKioskText: {
    fontSize: 12,
    color: '#64748B',
  },
  menuItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  menuTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  menuSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  passwordForm: {
    marginTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: Spacing.md,
  },
  inputGroup: {
    marginBottom: Spacing.sm,
  },
  inputLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748B',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: BorderRadius.sm,
    height: 40,
    paddingHorizontal: Spacing.md,
    color: '#0F172A',
    fontSize: 13,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  switchTextCol: {
    flex: 1,
    paddingRight: Spacing.md,
  },
  switchTitle: {
    fontSize: 13,
    color: '#0F172A',
    fontWeight: '600',
  },
  switchSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 1,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: Spacing.sm,
  },
  specLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  specLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  specVal: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0F172A',
  },
  monoVal: {
    fontFamily: 'monospace',
    color: '#0284C7',
  },
  logoutBtn: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xl,
  },
});
