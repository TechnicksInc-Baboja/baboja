import { get, post, uploadForm } from './api'

const CONVERSATIONS_BASE = '/conversations'

export const messageService = {
  listConversations: (params)                    => get(CONVERSATIONS_BASE, params),
  getConversation:   (id)                        => get(`${CONVERSATIONS_BASE}/${id}/`),
  createConversation: (body)                     => post(`${CONVERSATIONS_BASE}/create/`, body),
  acceptConversation: (id)                       => post(`${CONVERSATIONS_BASE}/${id}/accept/`),
  rejectConversation: (id)                       => post(`${CONVERSATIONS_BASE}/${id}/reject/`),
  getMessages:       (convId, params)            => get(`${CONVERSATIONS_BASE}/${convId}/messages/`, params),
  sendMessage:       (convId, body)              => post(`${CONVERSATIONS_BASE}/${convId}/messages/`, body),
  sendMessageWithAttachment: (convId, formData)  => uploadForm(`${CONVERSATIONS_BASE}/${convId}/messages/`, formData),
  getUnreadCount: ()                           => get(`${CONVERSATIONS_BASE}/unread-count/`),
}
