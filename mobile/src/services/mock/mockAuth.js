// mockAuth.js — DEMO auth copy, UI-only.
//
// There is no authentication in this phase. These strings describe what WOULD
// happen against the real backend, so the UI can preview the flow without
// pretending anything was authenticated, saved, emailed, or reset. This module
// is intentionally isolated from any future services/api/ auth module.
//
// It must never: send credentials, store passwords, create tokens, or claim a
// registration/reset/password change was persisted remotely.

export const AUTH_DEMO = true

export const DEMO_NOTICES = {
  // "Valid submission" previews. Values are preserved in the form.
  signIn: 'Local preview only — no sign-in occurred in this UI-only build.',
  register:
    'Local preview only — no account was created in this UI-only build.',
  forgot: (email) =>
    `Local preview only — a reset link would be emailed to ${email} by the real backend. Nothing was sent.`,
  reset:
    'Local preview only — the new password was checked locally, not saved to any account.',

  // Non-functional social entry point (kept for visual fidelity to the site).
  google:
    'Google sign-in is not available in this UI-only build. It will be enabled when authentication is connected.',
}