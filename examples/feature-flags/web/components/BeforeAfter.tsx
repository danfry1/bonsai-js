import { useState } from 'react'
import type { Flag } from '../../server/db.js'

export function BeforeAfter({ flag }: { flag: Flag }) {
  const [view, setView] = useState<'after' | 'before'>('after')
  return (
    <div>
      <div>
        <button disabled={view === 'before'} onClick={() => setView('before')}>Before (hardcoded)</button>
        <button disabled={view === 'after'} onClick={() => setView('after')}>After (bonsai rule)</button>
      </div>
      {view === 'before' ? (
        <>
          <pre>{flag.before}</pre>
          <small>Changing this means a PR, review, and deploy.</small>
        </>
      ) : (
        <>
          <pre>{flag.rule}</pre>
          <small>Edited live below. Stored in the DB. In effect on the next request, no deploy needed.</small>
        </>
      )}
    </div>
  )
}
