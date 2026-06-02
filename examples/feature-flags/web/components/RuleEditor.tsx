import { useMemo, useState } from 'react'
import type { Completion } from 'bonsai-js/autocomplete'
import { expr, autocomplete } from '../bonsai.js'
import { saveRule } from '../api.js'

export function RuleEditor({
  flagKey,
  rule,
  onChange,
  onSaved,
}: {
  flagKey: string
  rule: string
  onChange: (rule: string) => void
  onSaved: () => void
}) {
  const [cursor, setCursor] = useState(rule.length)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  const validation = useMemo(() => expr.validate(rule), [rule])
  const completions: Completion[] = useMemo(
    () => autocomplete.complete(rule, cursor).slice(0, 8),
    [rule, cursor],
  )

  function applyCompletion(c: Completion) {
    const insert = c.insertText ?? c.label
    // Replace the partial token immediately before the cursor.
    const before = rule.slice(0, cursor)
    const tokenStart = before.search(/[\w$]*$/u)
    const next = rule.slice(0, tokenStart) + insert + rule.slice(cursor)
    onChange(next)
    setCursor(tokenStart + insert.length)
  }

  async function save() {
    const res = await saveRule(flagKey, rule)
    setSaveMsg(res.ok ? 'Saved. Live on the next request.' : (res.errors?.[0]?.message ?? 'Save failed'))
    if (res.ok) onSaved()
  }

  return (
    <div className="editor">
      <h3>Rule</h3>
      <textarea
        value={rule}
        spellCheck={false}
        onChange={(e) => {
          onChange(e.target.value)
          setCursor(e.target.selectionStart)
          setSaveMsg(null)
        }}
        onKeyUp={(e) => setCursor(e.currentTarget.selectionStart)}
        onClick={(e) => setCursor(e.currentTarget.selectionStart)}
      />
      {completions.length > 0 && (
        <div className="completions">
          {completions.map((c) => (
            <div key={c.label} onMouseDown={(e) => { e.preventDefault(); applyCompletion(c) }}>
              <strong>{c.label}</strong> <small>{c.detail}</small>
            </div>
          ))}
        </div>
      )}
      {validation.valid ? (
        <p className="ok">
          valid · reads {validation.references.identifiers.join(', ') || '(none)'}
          {validation.references.transforms.length > 0 && ` · transforms ${validation.references.transforms.join(', ')}`}
          {validation.references.functions.length > 0 && ` · functions ${validation.references.functions.join(', ')}`}
        </p>
      ) : (
        <p className="error">{validation.errors[0]?.formatted ?? validation.errors[0]?.message}</p>
      )}
      <button disabled={!validation.valid} onClick={save}>Save rule</button>
      {saveMsg && <span> {saveMsg}</span>}
    </div>
  )
}
