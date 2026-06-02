// Single source of truth for the property allowlist, shared by the server rules
// engine and the browser bonsai instance so client-side validation/autocomplete
// match exactly what the server will accept.
export const ALLOWED_PROPERTIES = [
  'user', 'id', 'plan', 'country', 'purchases', 'amount', 'category', 'signupDays', 'tickets',
  // Array methods authors may use in rules (the allowlist governs method calls too).
  'some', 'every', 'filter', 'find', 'map', 'length',
]
