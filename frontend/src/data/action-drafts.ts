// Session-memory only: no private drafts written to persistent browser storage.
export interface ActionDraftState {
  action: string
  minutes: number
  criteria: string
  version: number
  requestId: string
}
const drafts = new Map<string, ActionDraftState>()
export const actionDraftKey = (owner: string, direction: string, question: string) => JSON.stringify([owner, direction, question])
export const readActionDraft = (key: string) => drafts.get(key)
export const saveActionDraft = (key: string, draft: ActionDraftState) => drafts.set(key, draft)
export const removeActionDraft = (key: string) => drafts.delete(key)
export const clearActionDrafts = () => drafts.clear()
