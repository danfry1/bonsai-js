import { test, expect } from 'bun:test'
import { listFlags, listUsers, getFlag, getUser, getTier, setFlagRule } from './db.js'

test('seeds four flags', () => {
  expect(listFlags().map((f) => f.key).sort()).toEqual(
    ['beta-dashboard', 'holiday-sale', 'new-checkout', 'priority-support'],
  )
})

test('every flag has a rule and a before snippet', () => {
  for (const flag of listFlags()) {
    expect(flag.rule.length).toBeGreaterThan(0)
    expect(flag.before.length).toBeGreaterThan(0)
  }
})

test('seeds sample users spanning rule branches', () => {
  const ids = listUsers().map((u) => u.id)
  expect(ids).toContain('u_pro_gb')
  expect(ids).toContain('u_free_us')
})

test('getUser looks up a seeded user by id', () => {
  expect(getUser('u_pro_gb')?.country).toBe('GB')
  expect(getUser('nope')).toBeUndefined()
})

test('getTier reflects the tier map', () => {
  expect(getTier('u_pro_gb')).toBe('gold')
  expect(getTier('nope')).toBe('free')
})

test('setFlagRule mutates the stored rule', () => {
  setFlagRule('new-checkout', 'user.plan == "pro"')
  expect(getFlag('new-checkout')?.rule).toBe('user.plan == "pro"')
})
