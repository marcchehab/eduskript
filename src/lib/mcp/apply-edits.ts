/**
 * Exact-string edits for MCP update tools (update_page_content, update_plugin,
 * update_skript_frontpage, update_site_frontpage).
 *
 * Lets a model change a large page/plugin by sending only the changed
 * snippets instead of re-typing the whole document, which models get wrong on
 * long inputs (dropped or altered lines).
 *
 * Semantics: edits apply in order to the current text; each `old` must occur
 * exactly once in the text as it stands at that step; any failure aborts the
 * whole call (nothing is saved). O(n·k) for n = text length, k = edits.
 *
 * Known limit: read-modify-write without a lock. Two concurrent writers to the
 * same document can lose one update (same as a full-content write today).
 */

import { z } from 'zod'
import { ValidationError } from '@/lib/services/pages'

export interface TextEdit {
  old: string
  new: string
}

export const editsSchema = z
  .array(
    z.object({
      old: z.string().min(1).describe('Exact text to replace. Must occur exactly once at this step.'),
      new: z.string().describe('Replacement text; empty string deletes.'),
    })
  )
  .min(1)
  .max(64)
  .optional()
  .describe(
    'Instead of the full text: replacements applied in order, all or nothing. Each `old` is copied exactly from the current text (read it first) and must occur exactly once; include surrounding lines to make it unique. Prefer this over a full rewrite for small changes to large documents.'
  )

function countOccurrences(text: string, needle: string): number {
  let count = 0
  let i = text.indexOf(needle)
  while (i !== -1) {
    count++
    i = text.indexOf(needle, i + needle.length)
  }
  return count
}

export function applyEdits(text: string, edits: TextEdit[]): string {
  let out = text
  edits.forEach((edit, idx) => {
    const n = countOccurrences(out, edit.old)
    if (n !== 1) {
      const preview = edit.old.length > 80 ? `${edit.old.slice(0, 80)}…` : edit.old
      throw new ValidationError(
        `Edit ${idx + 1}: \`old\` found ${n} times (must be exactly once). Nothing was saved. old: ${JSON.stringify(preview)}`
      )
    }
    const i = out.indexOf(edit.old)
    out = out.slice(0, i) + edit.new + out.slice(i + edit.old.length)
  })
  return out
}

/** Exactly one of full text / edits must be given. */
export function requireOneOf(full: string | undefined, edits: TextEdit[] | undefined, fullName: string) {
  if (full !== undefined && edits !== undefined) {
    throw new ValidationError(`Pass either \`${fullName}\` or \`edits\`, not both.`)
  }
}
