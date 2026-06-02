import type { Flag } from '../../server/db.js'

export function FlagList({
  flags,
  activeKey,
  onSelect,
}: {
  flags: Flag[]
  activeKey: string | null
  onSelect: (key: string) => void
}) {
  return (
    <div className="pane">
      <h3>Feature flags</h3>
      {flags.map((flag) => (
        <div
          key={flag.key}
          className={`flag${flag.key === activeKey ? ' active' : ''}`}
          onClick={() => onSelect(flag.key)}
        >
          <strong>{flag.key}</strong>
          <div><small>{flag.description}</small></div>
        </div>
      ))}
    </div>
  )
}
