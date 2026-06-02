import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { listFlags, listUsers, getFlag, getUser, setFlagRule } from './db.js'
import { evaluateRule, validateRule } from './rules-engine.js'

const app = new Hono()
app.use('/*', cors())

app.get('/flags', (c) => c.json(listFlags()))

app.get('/users', (c) => c.json(listUsers()))

app.put('/flags/:key/rule', async (c) => {
  const key = c.req.param('key')
  if (!getFlag(key)) return c.json({ ok: false, error: 'unknown flag' }, 404)
  const body = (await c.req.json()) as { rule?: unknown }
  const rule = typeof body.rule === 'string' ? body.rule : ''
  const validation = validateRule(rule)
  if (!validation.valid) {
    return c.json(
      { ok: false, errors: validation.errors.map((e) => ({ message: e.message, formatted: e.formatted })) },
      400,
    )
  }
  setFlagRule(key, rule)
  return c.json({ ok: true })
})

app.post('/evaluate', async (c) => {
  const body = (await c.req.json()) as { flagKey?: string; userId?: string }
  const flag = body.flagKey ? getFlag(body.flagKey) : undefined
  if (!flag) return c.json({ error: 'unknown flag' }, 404)
  // The client sends only a user id; the server loads the trusted user record
  // from its own store. In production this would be your real database, not the
  // in-memory mock. Never let the caller supply the data a rule is evaluated against.
  const user = body.userId ? getUser(body.userId) : undefined
  if (!user) return c.json({ error: 'unknown user' }, 404)
  const result = await evaluateRule(flag.rule, user)
  return c.json(result)
})

export default { port: 8787, fetch: app.fetch }
