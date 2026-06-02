import { useState } from 'react'
import { expr } from '../bonsai.js'
import { sampleContext } from '../schema.js'

const ATTACKS = [
  'user.constructor',
  'user.__proto__',
  '[1,2,3].map(. * 1000000000)',
]

export function SafetyProbe() {
  const [open, setOpen] = useState(false)
  const [out, setOut] = useState<string | null>(null)

  function tryAttack(src: string) {
    try {
      const value = expr.evaluateSync(src, sampleContext)
      setOut(`${src} => ${JSON.stringify(value)} (allowed)`)
    } catch (err) {
      setOut(`${src} => blocked: ${(err as Error).constructor.name}: ${(err as Error).message}`)
    }
  }

  return (
    <details className="editor" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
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
