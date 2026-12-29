import { useState } from 'react'

// Account-scoped session memory. Never persist private text in browser storage.
const drafts = new Map<string, unknown>()
const requests = new Map<string, string>()
export const clearWorkspaceDrafts = () => { drafts.clear(); requests.clear() }
export function workspaceRequestId(owner: string, scope: string, input: unknown) {
  const key = JSON.stringify([owner, scope, input])
  if (!requests.has(key)) requests.set(key, crypto.randomUUID())
  return requests.get(key)!
}
export function useWorkspaceDraft<T>(owner: string, scope: string, initial: T) {
  const key = JSON.stringify([owner, scope])
  const [value, setValue] = useState<T>(() => drafts.has(key) ? drafts.get(key) as T : initial)
  function update(next: T) { drafts.set(key, next); setValue(next) }
  return [value, update] as const
}
