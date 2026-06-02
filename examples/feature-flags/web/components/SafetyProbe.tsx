import { useState } from 'react'
import { expr } from '../bonsai.js'
import { sampleContext } from '../schema.js'

// Each of these is blocked: the first two by bonsai's built-in denylist (always, even
// if allowlisted), the third because it is not in the property allowlist.
const ATTACKS = [
  'user.constructor',
  'user.__proto__',
  'user.passwordHash',
]

export function SafetyProbe() {
  const [out, setOut] = useState<string | null>(null)

  function tryAttack(src: string) {
    try {
      const value = expr.evaluateSync(src, sampleContext)
      setOut(`${src} => ${JSON.stringify(value)} (allowed)`)
    } catch (err) {
      const message = err instanceof Error ? `${err.constructor.name}: ${err.message}` : String(err)
      setOut(`${src} => blocked: ${message}`)
    }
  }

  return (
    <details className="editor">
      <summary>Try to break it (safety)</summary>
      {ATTACKS.map((a) => (
        <div key={a}>
          <button onMouseDown={(e) => e.preventDefault()} onClick={() => tryAttack(a)}>{a}</button>
        </div>
      ))}
      {out && <p className="error">{out}</p>}
    </details>
  )
}
