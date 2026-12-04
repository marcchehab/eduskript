/**
 * Quiz `<question type="…">` values. `multi` is accepted as a short alias for
 * `multiple` (authors type it; Andreia's pages had 18). Unknown/missing → `multiple`,
 * the long-standing default.
 *
 * Applied where the raw attribute is read: the renderer
 * (lib/markdown-components.tsx), the exam scorer (lib/scoring/components.ts) and
 * the legacy PascalCase `<Question>` transform (lib/remark-plugins/quiz.ts).
 */
export type QuestionType = 'single' | 'multiple' | 'text' | 'number' | 'range' | 'match' | 'order' | 'cloze'

const TYPES: readonly string[] = ['single', 'multiple', 'text', 'number', 'range', 'match', 'order', 'cloze']
const ALIASES: Record<string, QuestionType> = { multi: 'multiple' }

export function normalizeQuestionType(raw: unknown): QuestionType {
  if (typeof raw !== 'string') return 'multiple'
  const t = raw.trim().toLowerCase()
  if (ALIASES[t]) return ALIASES[t]
  return (TYPES.includes(t) ? t : 'multiple') as QuestionType
}
