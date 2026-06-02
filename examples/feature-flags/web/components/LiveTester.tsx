import { useEffect, useState } from 'react'
import type { User } from '../../server/db.js'
import type { EvalResult } from '../../server/rules-engine.js'
import { evaluate, fetchUsers } from '../api.js'

export function LiveTester({ flagKey, version }: { flagKey: string; version: number }) {
  const [users, setUsers] = useState<User[]>([])
  const [selectedId, setSelectedId] = useState<string>('')
  const [result, setResult] = useState<EvalResult | null>(null)

  useEffect(() => {
    fetchUsers().then((us) => {
      setUsers(us)
      setSelectedId((prev) => prev || us[0]?.id || '')
    })
  }, [])

  useEffect(() => {
    const user = users.find((u) => u.id === selectedId)
    if (!user) return
    evaluate(flagKey, user).then(setResult)
  }, [flagKey, selectedId, users, version])

  return (
    <div className="pane">
      <h3>Live tester</h3>
      <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
        {users.map((u) => (
          <option key={u.id} value={u.id}>{u.id} ({u.plan}/{u.country})</option>
        ))}
      </select>
      {result && (
        <div>
          {result.error ? (
            <p className="error">{result.error.formatted ?? result.error.message}</p>
          ) : (
            <p>
              <span className={`badge ${result.matched ? 'match' : 'nomatch'}`}>
                {result.matched ? 'MATCH' : 'no match'}
              </span>{' '}
              <small>{result.ms.toFixed(2)}ms</small>
            </p>
          )}
          {result.enrichment.length > 0 && (
            <p><small>enriched: {result.enrichment.map((e) => `${e.fn}(${JSON.stringify(e.input)})=${JSON.stringify(e.output)}`).join(', ')}</small></p>
          )}
          <pre>{JSON.stringify(users.find((u) => u.id === selectedId), null, 2)}</pre>
        </div>
      )}
    </div>
  )
}
