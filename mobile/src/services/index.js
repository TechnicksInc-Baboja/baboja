// Service facade — the live API modules plus the remaining demo-only assets.
//
// Screens import the handler functions they need directly from
// `services/api/handlers` or `services/api/chatHandlers`. This barrel exists for
// callers that prefer a namespaced entry point.
import * as authApi from './api/auth'
import * as handlers from './api/handlers'
import * as chatHandlers from './api/chatHandlers'

import * as mockHandlers from './mock/mockHandlers'
import * as mockData from './mock/mockData'
import * as mockAuth from './mock/mockAuth'
import * as mockChatHandlers from './mock/chatHandlers'
import * as chatData from './mock/chatData'

import { unwrapPagination, mapApiError } from './api/client'
import { API_ENABLED } from './api/baseConfig'

export const api = {
  auth: authApi,
  handlers,
  chat: chatHandlers,
  unwrapPagination,
  mapApiError,
  enabled: API_ENABLED,
}

// Demo-only modules still referenced by UI copy (password-reset notices,
// chat screen copy) and useful as fixtures for local development.
export const mock = {
  handlers: mockHandlers,
  data: mockData,
  auth: mockAuth,
  chatHandlers: mockChatHandlers,
  chatData,
}

export default {
  api,
  mock,
  API_ENABLED,
}
