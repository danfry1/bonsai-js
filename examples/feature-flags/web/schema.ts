import type { User } from '../server/db.js'

export type { User }

// Sample context shape that drives autocomplete suggestions in the editor.
export const sampleContext: { user: User } = {
  user: {
    id: 'u_pro_gb',
    plan: 'pro',
    country: 'GB',
    signupDays: 420,
    purchases: [{ amount: 149, category: 'shoes' }],
    tickets: ['t1', 't2'],
  },
}
