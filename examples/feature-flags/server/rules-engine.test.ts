import { test, expect } from 'bun:test'
import { evaluateRule, validateRule } from './rules-engine.js'
import { listUsers } from './db.js'

const user = (id: string) => {
  const u = listUsers().find((x) => x.id === id)
  if (!u) throw new Error(`no user ${id}`)
  return u
}

test('basic rule matches a pro/GB user', async () => {
  const r = await evaluateRule('user.plan == "pro" && user.country == "GB"', user('u_pro_gb'))
  expect(r.matched).toBe(true)
  expect(r.references.identifiers).toContain('user')
})

test('basic rule rejects a free/US user', async () => {
  const r = await evaluateRule('user.plan == "pro" && user.country == "GB"', user('u_free_us'))
  expect(r.matched).toBe(false)
})

test('lambda over arrays works', async () => {
  const r = await evaluateRule('user.purchases.some(.amount > 100)', user('u_whale'))
  expect(r.matched).toBe(true)
})

test('async enrichment fires and is logged', async () => {
  const r = await evaluateRule('lookupTier(user.id) == "gold"', user('u_pro_gb'))
  expect(r.matched).toBe(true)
  expect(r.enrichment).toEqual([{ fn: 'lookupTier', input: 'u_pro_gb', output: 'gold' }])
})

test('pipe transform from stdlib works', async () => {
  const r = await evaluateRule('user.signupDays > 30 && (user.tickets |> count) > 3', user('u_loyal'))
  expect(r.matched).toBe(true)
})

test('blocked property fails closed with a security error', async () => {
  const r = await evaluateRule('user.constructor', user('u_pro_gb'))
  expect(r.matched).toBeNull()
  expect(r.error?.type).toBe('BonsaiSecurityError')
})

test('validateRule reports syntax errors with a formatted message', () => {
  const v = validateRule('1 + * 2')
  expect(v.valid).toBe(false)
  expect(v.errors[0]?.formatted).toBeTruthy()
})
