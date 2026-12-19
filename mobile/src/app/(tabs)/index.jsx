import { Redirect } from 'expo-router'

// The app opens on the Dashboard tab (matching the website's mobile bottom nav).
export default function TabsIndex() {
  return <Redirect href="/dashboard" />
}
