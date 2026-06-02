export interface Purchase {
  amount: number
  category: string
}

export interface User {
  id: string
  plan: 'free' | 'pro'
  country: string
  signupDays: number
  purchases: Purchase[]
  tickets: string[]
}

export interface Flag {
  key: string
  description: string
  rule: string
  /** Hardcoded-TypeScript equivalent, shown in the Before/After toggle (display only). */
  before: string
}

const users: User[] = [
  {
    id: 'u_pro_gb',
    plan: 'pro',
    country: 'GB',
    signupDays: 420,
    purchases: [{ amount: 149, category: 'shoes' }, { amount: 30, category: 'socks' }],
    tickets: ['t1', 't2', 't3', 't4'],
  },
  {
    id: 'u_free_us',
    plan: 'free',
    country: 'US',
    signupDays: 3,
    purchases: [{ amount: 12, category: 'socks' }],
    tickets: [],
  },
  {
    id: 'u_whale',
    plan: 'pro',
    country: 'DE',
    signupDays: 90,
    purchases: [{ amount: 800, category: 'electronics' }],
    tickets: ['t1'],
  },
  {
    id: 'u_loyal',
    plan: 'free',
    country: 'GB',
    signupDays: 365,
    purchases: [{ amount: 20, category: 'books' }],
    tickets: ['t1', 't2', 't3', 't4', 't5'],
  },
]

const tiers: Record<string, string> = {
  u_pro_gb: 'gold',
  u_whale: 'gold',
  u_free_us: 'free',
  u_loyal: 'silver',
}

const flags: Flag[] = [
  {
    key: 'new-checkout',
    description: 'Roll out the new checkout to pro users in the UK.',
    rule: 'user.plan == "pro" && user.country == "GB"',
    before: `if (user.plan === 'pro' && user.country === 'GB') {\n  // changing this list = PR + review + deploy\n  return true\n}`,
  },
  {
    key: 'beta-dashboard',
    description: 'Beta dashboard for customers who have made a large purchase.',
    rule: 'user.purchases.some(.amount > 100)',
    before: `return user.purchases.some((p) => p.amount > 100)`,
  },
  {
    key: 'holiday-sale',
    description: 'Holiday banner for gold-tier customers (tier resolved server-side).',
    rule: 'lookupTier(user.id) == "gold"',
    before: `const tier = await db.tiers.get(user.id)\nreturn tier === 'gold'`,
  },
  {
    key: 'priority-support',
    description: 'Priority support queue for tenured users with several tickets.',
    rule: 'user.signupDays > 30 && (user.tickets |> count) > 3',
    before: `return user.signupDays > 30 && user.tickets.length > 3`,
  },
]

export function listFlags(): Flag[] {
  return flags
}

export function getFlag(key: string): Flag | undefined {
  return flags.find((f) => f.key === key)
}

export function setFlagRule(key: string, rule: string): void {
  const flag = getFlag(key)
  if (flag) flag.rule = rule
}

export function listUsers(): User[] {
  return users
}

export function getUser(id: string): User | undefined {
  return users.find((u) => u.id === id)
}

export function getTier(userId: string): string {
  return tiers[userId] ?? 'free'
}
