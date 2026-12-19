/**
 * Service utilities (UI-only safe). Keep existing utils intact.
 * This file extends service utilities without modifying unrelated code.
 */

export function isMockEnabled() {
  return true
}

export function getServiceEnv() {
  return {
    mock: true,
    api: false,
  }
}
