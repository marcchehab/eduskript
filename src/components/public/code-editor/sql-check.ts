/**
 * Grading-time SQL check on the teacher's device: run the student's handed-in
 * query and the editor's `solution` against the editor's database and compare
 * the result sets (sql-compare.ts — the same rule the student's Run button
 * uses). All-or-nothing: `points` when equal, else 0. The result is stored as
 * ComponentScore source="check" under `sql-<id>` (code-editor/index.tsx).
 *
 * The student's query runs inside a SAVEPOINT that is rolled back, so an
 * UPDATE/DELETE in an answer does not change the in-memory database the next
 * student is graded against. A query that itself ends the transaction
 * (COMMIT, ROLLBACK, RELEASE) defeats this; the database is reloaded on the
 * next page load.
 */

import type { SqlResultSet } from '@/lib/sql-executor.client'
import { compareResultSets, hasTopLevelOrderBy } from './sql-compare'

export async function scoreSqlAnswer(query: string, solution: string, db: string, points: number): Promise<number> {
  const { loadDatabase } = await import('@/lib/sql-executor.client')
  const database = await loadDatabase(db)

  let student: SqlResultSet[] | null = null
  database.exec('SAVEPOINT eduskript_grading')
  try {
    student = database.exec(query)
  } catch {
    student = null
  } finally {
    try {
      database.exec('ROLLBACK TO eduskript_grading')
      database.exec('RELEASE eduskript_grading')
    } catch {
      // The query ended the transaction itself; nothing left to roll back.
    }
  }
  if (!student) return 0

  let expected: SqlResultSet[]
  try {
    expected = database.exec(solution)
  } catch {
    return 0
  }
  return compareResultSets(student, expected, { ordered: hasTopLevelOrderBy(solution) }) ? points : 0
}
