import type { Flag, User } from '../server/db.js'
import type { EvalResult } from '../server/rules-engine.js'

const BASE = 'http://localhost:8787'

export async function fetchFlags(): Promise<Flag[]> {
  return (await fetch(`${BASE}/flags`)).json()
}

export async function fetchUsers(): Promise<User[]> {
  return (await fetch(`${BASE}/users`)).json()
}

export interface SaveRuleResult {
  ok: boolean
  errors?: { message: string; formatted?: string }[]
}

export async function saveRule(key: string, rule: string): Promise<SaveRuleResult> {
  const res = await fetch(`${BASE}/flags/${key}/rule`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rule }),
  })
  return res.json()
}

export async function evaluate(flagKey: string, userId: string): Promise<EvalResult> {
  const res = await fetch(`${BASE}/evaluate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ flagKey, userId }),
  })
  return res.json()
}
