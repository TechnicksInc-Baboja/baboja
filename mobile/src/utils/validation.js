// validation.js — pure form-validation helpers shared by the auth, buyer
// request and seller offer forms.
//
// These mirror the backend's own authoritative rules:
//   - password: at least 8 characters
//   - password2: must match password
//   - email: valid address
//   - buyer request budget/quantity: positive DecimalField / PositiveIntegerField
//   - offer price/delivery days: positive DecimalField / PositiveIntegerField
// The backend re-validates everything once it is connected; this is UI-only.

export const MIN_PASSWORD_LENGTH = 8

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isEmail(value) {
  return EMAIL_REGEX.test(String(value ?? '').trim())
}

export function hasMinLength(value, min) {
  return String(value ?? '').length >= min
}

export function matches(value, other) {
  return String(value ?? '') === String(other ?? '')
}

export function isRequired(value) {
  return String(value ?? '').trim().length > 0
}

// Field-level validation messages, using the product's wording where the
// backend already defines one.
export const FIELD_ERRORS = {
  emailInvalid: 'Enter a valid email address.',
  emailRequired: 'Email is required.',
  passwordShort: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
  passwordRequired: 'Password is required.',
  nameRequired: 'Full name is required.',
  mismatch: 'Passwords do not match.',
}

// ─── Buyer request form (AGENTS §12 marketplace validation) ───────────────
// Mirrors the backend BuyerRequest rules: budget is a positive DecimalField
// (0.01 .. 9,999,999,999.99) and quantity is a PositiveIntegerField (>= 1).
// Budgets stay decimal STRINGS end-to-end — no authoritative float math
// (AGENTS §13).

export const URGENCY_OPTIONS = [
  { value: 'low', label: 'Low — flexible timeline' },
  { value: 'medium', label: 'Medium — within a month' },
  { value: 'high', label: 'High — within 2 weeks' },
  { value: 'urgent', label: 'Urgent — need ASAP' },
]

const BUDGET_REGEX = /^\d{1,10}(\.\d{1,2})?$/
const POSITIVE_INTEGER_REGEX = /^\d+$/

export function isPositiveDecimal(value) {
  const text = String(value ?? '').trim()
  // The regex alone accepts "0" / "0.00"; the backend requires >= 0.01.
  return BUDGET_REGEX.test(text) && Number(text) > 0
}

export function isPositiveInteger(value) {
  return POSITIVE_INTEGER_REGEX.test(String(value ?? '').trim())
}

/**
 * Validate a buyer request form. Returns `{ errors, values }` with
 * field-keyed messages; `values` is the trimmed/normalised form so callers
 * can keep user input intact while fixing errors.
 */
export function validateBuyerRequest(form = {}) {
  const values = {
    title: String(form.title ?? '').trim(),
    description: String(form.description ?? '').trim(),
    budget: String(form.budget ?? '').trim(),
    quantity: String(form.quantity ?? '').trim(),
    category: form.category ?? '',
    location: String(form.location ?? '').trim(),
    urgency: form.urgency ?? 'medium',
  }
  const errors = {}

  if (!values.title) errors.title = 'Title is required.'
  if (!values.budget) errors.budget = 'Budget is required.'
  else if (!isPositiveDecimal(values.budget)) {
    errors.budget = 'Enter a positive budget with up to 2 decimals (e.g. 500 or 500.50).'
  }
  if (values.quantity && !isPositiveInteger(values.quantity)) {
    errors.quantity = 'Quantity must be a whole number of 1 or more.'
  }

  return { errors, values }
}

// ─── Seller offer form (AGENTS §12 marketplace validation) ─────────────────
// Mirrors the backend Offer rules (marketplace/models.py): offered_price is a
// positive DecimalField (>= 0.01), delivery_days is a PositiveIntegerField
// (>= 1), message is required. Prices stay decimal STRINGS end-to-end
// (AGENTS §13).

export const OFFER_MIN_MESSAGE_LENGTH = 10

export function validateOffer(form = {}) {
  const values = {
    offered_price: String(form.offered_price ?? '').trim(),
    delivery_days: String(form.delivery_days ?? '').trim(),
    message: String(form.message ?? '').trim(),
    warranty_info: String(form.warranty_info ?? '').trim(),
  }
  const errors = {}

  if (!values.offered_price) errors.offered_price = 'Offered price is required.'
  else if (!isPositiveDecimal(values.offered_price)) {
    errors.offered_price = 'Enter a positive price with up to 2 decimals (e.g. 350 or 350.50).'
  }
  if (!values.delivery_days) errors.delivery_days = 'Delivery days are required.'
  else if (!isPositiveInteger(values.delivery_days) || Number(values.delivery_days) < 1) {
    errors.delivery_days = 'Enter delivery days as a whole number of 1 or more.'
  }
  if (!values.message) errors.message = 'Message is required.'
  else if (String(values.message).length < OFFER_MIN_MESSAGE_LENGTH) {
    errors.message = `Message must be at least ${OFFER_MIN_MESSAGE_LENGTH} characters.`
  }

  return { errors, values }
}