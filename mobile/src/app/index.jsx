import { Redirect } from 'expo-router'

import { useSession } from '../context/SessionContext'

// Entry route: signed-in users land on their dashboard, guests on the public
// marketplace, matching the web home page.
// The root layout already holds the UI back while the session is restoring.
export default function Index() {
  const { isAuthenticated, loading } = useSession()

  if (loading) return null

  return <Redirect href={isAuthenticated ? '/dashboard' : '/browse'} />
}
