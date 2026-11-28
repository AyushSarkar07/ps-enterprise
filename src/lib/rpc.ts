import 'server-only'

/** Turn a Postgres error raised by the write API into a message fit for the user. */
export function dbMessage(error: { message?: string; code?: string } | null): string {
  if (!error) return 'Something went wrong.'
  if (error.code === '42501') return error.message?.startsWith('Permission denied') ? 'You do not have permission to do that.' : error.message ?? 'Not allowed.'
  if (error.code === '23P01') return 'That clashes with an existing booking.'
  return error.message ?? 'Something went wrong.'
}

export type ActionState = { ok: boolean; message?: string; data?: any } | null
