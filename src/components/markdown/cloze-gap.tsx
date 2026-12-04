"use client"

/**
 * One gap of a `<question type="cloze">`: the `<cloze-gap data-gap="i">`
 * element that rehypeClozeGaps (lib/rehype-plugins/cloze-gaps.ts) puts into
 * the running text. The question (quiz.tsx) owns all state and passes it down
 * through ClozeContext; the gap only renders an input for its index.
 *
 * Without a context (a gap rendered outside its question, e.g. the prompt
 * repeated in the print solutions list) it renders an empty write-in line.
 */

import { createContext, useContext } from 'react'
import { Check, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { gapWidth } from '@/lib/cloze-question'

export interface ClozeContextValue {
  /** Accepted answers per gap (sizes the inputs; shown on reveal). */
  key: string[][]
  value: (gap: number) => string
  onChange: (gap: number, text: string) => void
  onBlur: () => void
  disabled: boolean
  /** Disabled look (off on a printed blank worksheet). */
  lockedLook: boolean
  /** Per gap: true/false mark, null = blank but counted wrong, undefined = no mark. */
  result: (gap: number) => boolean | null | undefined
  /** On full reveal: show the first accepted answer next to a wrong (or blank, marked) gap. */
  revealKey: boolean
  /** Static preview (no page): show the accepted answers instead of an input. */
  staticKey?: boolean
  /** Question id base, for input ids/labels. */
  idBase: string
}

export const ClozeContext = createContext<ClozeContextValue | null>(null)

export function ClozeGap(props: Record<string, unknown>) {
  const ctx = useContext(ClozeContext)
  const raw = props['data-gap'] ?? props['dataGap']
  const index = Number(raw)
  if (!ctx || !Number.isInteger(index)) {
    return <span className="inline-block min-w-[4ch] border-b border-current align-baseline">&nbsp;</span>
  }
  const accepted = ctx.key[index] ?? []
  const width = gapWidth(accepted)
  if (ctx.staticKey) {
    return (
      <span className="rounded border border-dashed border-green-600/60 px-1 text-green-700 dark:text-green-400" data-cloze-gap={index}>
        {accepted.join(' / ') || '?'}
      </span>
    )
  }
  const result = ctx.result(index)
  const showKey = ctx.revealKey && (result === false || result === null) && accepted.length > 0
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <input
        type="text"
        id={`${ctx.idBase}-gap-${index}`}
        data-cloze-gap={index}
        aria-label={`Gap ${index + 1}`}
        aria-invalid={result === false || result === null ? true : undefined}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        value={ctx.value(index)}
        onChange={(e) => ctx.onChange(index, e.target.value)}
        onBlur={ctx.onBlur}
        disabled={ctx.disabled}
        style={{ width: `${width + 1}ch` }}
        className={cn(
          'mx-0.5 rounded border bg-background px-1 py-0 font-[inherit] text-[length:inherit] leading-normal outline-none',
          'focus-visible:ring-2 focus-visible:ring-ring',
          result === true && 'border-green-600 dark:border-green-500 bg-green-500/10',
          (result === false || result === null) && 'border-red-600 dark:border-red-500 bg-red-500/10',
          result === undefined && 'border-muted-foreground/50',
          ctx.lockedLook && 'opacity-80 cursor-not-allowed'
        )}
      />
      {result === true && <Check className="h-3.5 w-3.5 shrink-0 self-center text-green-600 dark:text-green-400" aria-label="Correct" />}
      {result === false && <X className="h-3.5 w-3.5 shrink-0 self-center text-red-600 dark:text-red-400" aria-label="Incorrect" />}
      {showKey && (
        <span className="text-sm font-semibold text-green-700 dark:text-green-400" data-cloze-key={index}>
          {accepted[0]}
        </span>
      )}
    </span>
  )
}
