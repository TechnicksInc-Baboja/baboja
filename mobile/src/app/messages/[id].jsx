import { Redirect, useLocalSearchParams } from 'expo-router'

import ErrorView from '../../components/feedback/ErrorView'

export default function MessageConversationRoute() {
  const { id } = useLocalSearchParams()
  const conversationId = Array.isArray(id) ? id[0] : id

  if (!conversationId) {
    return <ErrorView message="Conversation ID is missing." />
  }

  return (
    <Redirect href={`/chat/${encodeURIComponent(conversationId)}`} />
  )
}
