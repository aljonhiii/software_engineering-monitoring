import React from 'react';
import { Tabs } from 'expo-router';
import { ModernBottomBar } from '../../components/navigation/ModernBottomBar';

export default function TabLayout() {
  return (
    <Tabs
      tabBar={(props) => <ModernBottomBar {...props} />}
      // Back from a detail screen returns to wherever it was opened from
      backBehavior="history"
      screenOptions={{
        headerShown: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
        }}
      />

      <Tabs.Screen
        name="transactions/index"
        options={{
          title: 'Orders',
        }}
      />

      <Tabs.Screen
        name="payments/index"
        options={{
          title: 'Payments',
        }}
      />

      <Tabs.Screen
        name="machine/index"
        options={{
          title: 'Telemetry',
        }}
      />

      <Tabs.Screen
        name="sales/index"
        options={{
          title: 'Reports',
        }}
      />

      <Tabs.Screen
        name="settings/index"
        options={{
          title: 'Settings',
        }}
      />

      {/* Detail screen: kept out of the bottom bar by ModernBottomBar.
          Do not use `href: null` here — expo-router 58 redirects hidden tabs to the first tab. */}
      <Tabs.Screen name="transactions/[id]" />
    </Tabs>
  );
}
