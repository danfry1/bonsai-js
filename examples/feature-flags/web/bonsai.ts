import { bonsai } from 'bonsai-js'
import { createAutocomplete } from 'bonsai-js/autocomplete'
import { ALLOWED_PROPERTIES } from '../shared/policy.js'
import { sampleContext } from './schema.js'

// Mirror the server's configuration exactly (same allowlist, same transforms) so
// validation and autocomplete in the editor reflect precisely what the server will
// accept and evaluate.
export const expr = bonsai({
  timeout: 100,
  maxDepth: 50,
  allowedProperties: [...ALLOWED_PROPERTIES],
})

expr.addTransform('count', (value) => (Array.isArray(value) ? value.length : 0))

// lookupTier runs on the server; register a stub so autocomplete knows the name.
expr.addFunction('lookupTier', () => 'free')

export const autocomplete = createAutocomplete(expr, { context: sampleContext })
