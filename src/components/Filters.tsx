import Link from 'next/link'

export interface FilterField {
  name: string
  label: string
  options?: { value: string; label: string }[]   // select when given, text input otherwise
  type?: 'text' | 'date'
  placeholder?: string
  /** Label of the empty first option; null leaves it out (for a sort, which always has a value). */
  allLabel?: string | null
}

/** Plain GET form: filters live in the URL, so a filtered list can be bookmarked or shared. */
export function Filters({ fields, values, action, keep }: {
  fields: FilterField[]; values: Record<string, string | undefined>; action?: string; keep?: Record<string, string>
}) {
  return (
    <form method="get" action={action} className="card mb-3 flex flex-wrap items-end gap-2 p-2.5">
      {Object.entries(keep ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.map((f) => (
        <div key={f.name} className={f.options ? 'min-w-[130px]' : 'min-w-[200px] flex-1'}>
          <label className="label" htmlFor={`f-${f.name}`}>{f.label}</label>
          {f.options ? (
            <select id={`f-${f.name}`} name={f.name} defaultValue={values[f.name] ?? ''} className="input">
              {f.allLabel !== null && <option value="">{f.allLabel ?? 'All'}</option>}
              {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input id={`f-${f.name}`} name={f.name} type={f.type ?? 'text'} defaultValue={values[f.name] ?? ''} placeholder={f.placeholder} className="input" />
          )}
        </div>
      ))}
      <button className="btn-primary">Apply</button>
      <Link href="?" className="btn">Clear</Link>
    </form>
  )
}
