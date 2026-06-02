import { useEffect, useState } from 'react'
import type { Flag } from '../server/db.js'
import { fetchFlags } from './api.js'
import { FlagList } from './components/FlagList.js'
import { BeforeAfter } from './components/BeforeAfter.js'
import { RuleEditor } from './components/RuleEditor.js'
import { LiveTester } from './components/LiveTester.js'
import { SafetyProbe } from './components/SafetyProbe.js'

export function App() {
  const [flags, setFlags] = useState<Flag[]>([])
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [draftRule, setDraftRule] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    fetchFlags().then((fs) => {
      setFlags(fs)
      setActiveKey((prev) => prev ?? fs[0]?.key ?? null)
    })
  }, [])

  const active = flags.find((f) => f.key === activeKey) ?? null

  useEffect(() => {
    if (active) setDraftRule(active.rule)
  }, [activeKey, flags])

  return (
    <div className="app">
      <FlagList flags={flags} activeKey={activeKey} onSelect={setActiveKey} />
      <div className="pane">
        {active ? (
          <>
            <h2>{active.key}</h2>
            <BeforeAfter flag={{ ...active, rule: draftRule }} />
            <RuleEditor
              key={active.key}
              flagKey={active.key}
              rule={draftRule}
              onChange={setDraftRule}
              onSaved={() => {
                // Keep local flag state in sync with what we just saved, so navigating
                // away and back shows the saved rule rather than the stale seed value.
                setFlags((fs) => fs.map((f) => (f.key === active.key ? { ...f, rule: draftRule } : f)))
                setVersion((v) => v + 1)
              }}
            />
            <SafetyProbe />
          </>
        ) : (
          <p>Loading...</p>
        )}
      </div>
      {active ? <LiveTester flagKey={active.key} version={version} /> : <div className="pane" />}
    </div>
  )
}
