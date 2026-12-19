// Holds the authenticated user for the current session.
//
// The API handler modules need to know who is signed in to derive presentation
// fields the backend does not expose (an offer's `viewer_role`, the ids of a
// conversation's two sides, whether an order is being viewed as buyer or
// seller). SessionContext writes the user here whenever it changes; handlers
// only read it. This is not a source of truth for authorization — every rule
// is still enforced by the API.

let currentUser = null

export function setCurrentUser(user) {
  currentUser = user ?? null
}

export function getCurrentUser() {
  return currentUser
}
