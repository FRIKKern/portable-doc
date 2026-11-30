import { describe, it, expect } from 'vitest'
import { MANIFEST_STATUS_ROLES, MANIFEST_STATUS_TO_ROLE } from '../src/status-vocab.gen'

// The Markdown and plain-text writers keep their own copy of the status ladder
// (packages/text/util.js). A manifest change regenerates the React file only, so
// this pins the copy to it: a stale label or role fails here, not in a reader's text.
type TextUtil = {
  STATUS_ROLES: [string, string, string][]
  STATUS_TO_ROLE: Record<string, string>
}
// `as string` keeps the type checker from asking for a declaration file; the import is the same.
const util: TextUtil = await import('../../text/util.js' as string)

describe("the text writers' status ladder", () => {
  it('has the manifest roles, labels and meanings, in manifest order', () => {
    const manifest = MANIFEST_STATUS_ROLES.map(({ role, label, meaning }) => [role, label, meaning])
    expect(util.STATUS_ROLES).toEqual(manifest)
  })

  it('maps each stored status to the manifest role', () => {
    expect(util.STATUS_TO_ROLE).toEqual(MANIFEST_STATUS_TO_ROLE)
  })
})
