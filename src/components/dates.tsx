import { useMemo, useState, type FormEvent } from 'react'
import type { DateKind, SpecialDate } from '../lib/types'
import { useStore } from '../lib/store'
import { go } from '../lib/router'
import { milestone, upcomingDates, type Upcoming } from '../lib/dates'
import { fmtShort, uid } from '../lib/util'
import { Icon, Modal, Segmented } from './ui'

const KINDS: { value: DateKind; label: string; icon: string }[] = [
  { value: 'anniversary', label: 'Anniversary', icon: 'heart' },
  { value: 'birthday', label: 'Birthday', icon: 'cake' },
  { value: 'special', label: 'Special date', icon: 'star' },
]

function when(u: Upcoming): string {
  if (u.days === 0) return 'Today'
  if (u.days === 1) return 'Tomorrow'
  return `${u.days} days`
}

/** Dashboard widget: every anniversary, birthday and special date, counted down, soonest first. */
export function DatesWidget() {
  const { settings } = useStore()
  const [form, setForm] = useState<SpecialDate | 'new' | null>(null)
  const list = useMemo(() => upcomingDates(settings), [settings])

  return (
    <section className="w w-dates t-white" aria-label="Dates to remember">
      <div className="w-head">
        <h2 className="w-title">Dates to remember</h2>
        <button type="button" className="chip-btn chip-btn-solid" onClick={() => setForm('new')}>
          <Icon name="plus" size={14} /> Add a date
        </button>
      </div>
      {list.length === 0 && <p className="w-note">Add your anniversary, your birthdays or any date you want counted down.</p>}
      <ul className="dates">
        {list.slice(0, 4).map((u) => {
          const kind = KINDS.find((k) => k.value === u.item.kind) ?? KINDS[2]
          return (
            <li key={u.item.id}>
              <button
                type="button"
                className={`date-row kind-${u.item.kind} ${u.days === 0 ? 'is-today' : ''}`}
                onClick={() => (u.builtIn ? go('settings') : setForm(u.item))}
                aria-label={`${u.item.label}: ${when(u)}. ${u.builtIn ? 'Change it in settings' : 'Edit'}`}
              >
                <span className="date-badge">
                  {u.days === 0 ? <Icon name={kind.icon} size={26} /> : <strong>{u.days}</strong>}
                  <span>{u.days === 0 ? 'today' : u.days === 1 ? 'day' : 'days'}</span>
                </span>
                <span className="date-text">
                  <span className="date-label">
                    <Icon name={kind.icon} size={15} /> {u.item.label}
                  </span>
                  <span className="date-meta">{[fmtShort(u.next) + ' ' + u.next.slice(0, 4), milestone(u)].filter(Boolean).join(', ')}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {list.length > 4 && <p className="w-note">and {list.length - 4} more later in the year</p>}
      {form && <SpecialDateForm item={form === 'new' ? undefined : form} onClose={() => setForm(null)} />}
    </section>
  )
}

function SpecialDateForm({ item, onClose }: { item?: SpecialDate; onClose: () => void }) {
  const { settings, saveSettings, say } = useStore()
  const [label, setLabel] = useState(item?.label ?? '')
  const [kind, setKind] = useState<DateKind>(item?.kind ?? 'birthday')
  const [date, setDate] = useState(item?.date ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async (list: SpecialDate[], message: string) => {
    setSaving(true)
    try {
      await saveSettings({ ...settings, special_dates: list })
      say(message)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.')
      setSaving(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!label.trim()) return setError('Give this date a name.')
    if (!date) return setError('Pick the date.')
    const next: SpecialDate = { id: item?.id ?? uid(), label: label.trim(), kind, date }
    save([...settings.special_dates.filter((x) => x.id !== next.id), next], item ? 'Date saved' : 'Date added')
  }

  return (
    <Modal title={item ? 'Edit date' : 'Add a date'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <span>What kind of date</span>
          <Segmented<DateKind> label="Kind of date" value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k.value, label: k.label }))} />
        </div>
        <label className="field">
          <span>Name</span>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={kind === 'birthday' ? `${settings.name_b}’s birthday` : kind === 'anniversary' ? 'Engagement anniversary' : 'The day we got the keys'} maxLength={50} />
        </label>
        <label className="field">
          <span>{kind === 'birthday' ? 'Date of birth' : 'The date it happened, or will happen'}</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <p className="field-help">
          It is counted down to every year. Use the original year to see {kind === 'birthday' ? 'the age' : 'how many years it has been'}; a future date is counted down to once, then yearly.
        </p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="form-foot">
          {item && (
            <button type="button" className="btn btn-quiet btn-left" onClick={() => save(settings.special_dates.filter((x) => x.id !== item.id), 'Date removed')} disabled={saving}>
              Remove date
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {item ? 'Save date' : 'Add date'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
