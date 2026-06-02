import { bonsai } from 'bonsai-js'
import { arrays } from 'bonsai-js/stdlib'
import { createAutocomplete } from 'bonsai-js/autocomplete'
import { ALLOWED_PROPERTIES } from '../shared/policy.js'
import { sampleContext } from './schema.js'

export const expr = bonsai({
  maxDepth: 50,
  allowedProperties: [...ALLOWED_PROPERTIES],
}).use(arrays)

// lookupTier runs on the server; register a stub so autocomplete knows the name.
expr.addFunction('lookupTier', () => 'free')

export const autocomplete = createAutocomplete(expr, { context: sampleContext })
