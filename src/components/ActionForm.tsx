'use client'
import { useActionState, useEffect, useRef } from 'react'
import type { ActionState } from '@/lib/rpc'

type Action = (state: ActionState, form: FormData) => Promise<ActionState>

/**
 * A form bound to a server action, with pending state, inline result and an optional confirm
 * step for irreversible actions. Hidden values are passed as `hidden`.
 */
export function ActionForm({ action, hidden, children, submit, confirm, tone = 'primary', className, success, resetOnSuccess }: {
  action: Action; hidden?: Record<string, string | null | undefined>; children?: React.ReactNode; submit: string
  confirm?: string; tone?: 'primary' | 'danger' | 'plain'; className?: string; success?: string; resetOnSuccess?: boolean
}) {
  const [state, formAction, pending] = useActionState(action, null)
  const ref = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset()
  }, [state, resetOnSuccess])
  return (
    <form ref={ref} action={formAction} className={className ?? 'space-y-2'}
      onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault() }}>
      {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v ?? ''} />)}
      {children}
      <div className="flex items-center gap-2">
        <button disabled={pending} className={tone === 'danger' ? 'btn-danger' : tone === 'plain' ? 'btn' : 'btn-primary'}>
          {pending ? 'Working…' : submit}
        </button>
        {state && !pending && (
          <span role="status" className={state.ok ? 'text-[13px] text-ok' : 'text-[13px] text-st-disputed'}>
            {state.ok ? (success ?? 'Saved.') : state.message}
          </span>
        )}
      </div>
    </form>
  )
}
