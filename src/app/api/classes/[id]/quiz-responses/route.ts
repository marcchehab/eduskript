import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { checkClassSiteRead } from '@/lib/class-site-auth'

interface RouteParams {
  params: Promise<{
    id: string
  }>
}

interface QuizData {
  selected?: number[]
  textAnswer?: string
  numberAnswer?: number
  isSubmitted: boolean
  textRatio?: number // Auto-check similarity (predict-output), 0–1
  matchRatio?: number // Match question: correct rows / rows, 0–1 (client-computed)
  orderRatio?: number // Order question: lib/order-question.ts ratio, 0–1 (client-computed)
  clozeRatio?: number // Cloze question: correct gaps / gaps, 0–1 (client-computed)
}

interface QuizResponseItem {
  studentId: string
  pseudonym: string
  displayName: string
  data: QuizData | null
  submittedAt: number | null
  // For choice questions, include correctness
  isCorrect?: boolean
  isPartiallyCorrect?: boolean
}

interface QuizStats {
  correct: number
  partial: number
  wrong: number
  notAnswered: number
  total: number
}

// GET /api/classes/[id]/quiz-responses?pageId=X&componentId=Y&siteId=S
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: classId } = await params
    const session = await getServerSession(authOptions)

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Get query parameters
    const { searchParams } = new URL(request.url)
    const pageId = searchParams.get('pageId')
    const componentId = searchParams.get('componentId')

    if (!pageId || !componentId) {
      return NextResponse.json(
        { error: 'Missing required parameters: pageId and componentId' },
        { status: 400 }
      )
    }

    // Site scoping: data of ONE site; caller must manage it (class teacher +
    // site owner for regular classes, site manager for implicit survey
    // classes). See src/lib/class-site-auth.ts.
    const siteId = searchParams.get('siteId')
    const classRecord = await prisma.class.findUnique({
      where: { id: classId },
      select: {
        teacherId: true,
        isImplicit: true,
        implicitPageId: true,
      },
    })

    if (!classRecord) {
      return NextResponse.json({ error: 'Class not found' }, { status: 404 })
    }

    const denied = await checkClassSiteRead(session.user.id, classRecord, siteId, pageId)
    if (denied) return denied

    // Get all members of the class
    const memberships = await prisma.classMembership.findMany({
      where: { classId },
      include: {
        student: {
          select: {
            id: true,
            name: true,
            studentPseudonym: true
          }
        }
      }
    })

    // Get the student IDs
    let studentIds = memberships.map(m => m.student.id)

    // For implicit (survey) classes, drop members who haven't actually saved
    // any quiz answer on this page. The survey POST creates a membership
    // before writing answers, and a Send with all-empty fields (or a session
    // abandoned mid-answer in an older client) can leave a member row that
    // never gets a `quiz-*` userData. Without this filter the per-question
    // progress bar shows "1/2 answered" when only one person really answered.
    if (classRecord.isImplicit && studentIds.length > 0) {
      const respondingRows = await prisma.userData.findMany({
        where: {
          userId: { in: studentIds },
          siteId: siteId!,
          itemId: pageId,
          adapter: { startsWith: 'quiz-' },
        },
        select: { userId: true },
        distinct: ['userId'],
      })
      const responders = new Set(respondingRows.map(r => r.userId))
      studentIds = studentIds.filter(id => responders.has(id))
    }

    // Get quiz responses for all students in the class
    // The adapter is the componentId (e.g., "quiz-q1"), itemId is the pageId
    const responses = await prisma.userData.findMany({
      where: {
        userId: { in: studentIds },
        siteId: siteId!,
        adapter: componentId,
        itemId: pageId
      },
      select: {
        userId: true,
        data: true,
        updatedAt: true
      }
    })

    // Create a map for quick lookup
    const responseMap = new Map(
      responses.map(r => [r.userId, { data: r.data as unknown as QuizData, updatedAt: r.updatedAt }])
    )

    // Get correctIndices from query param if provided (for calculating correctness)
    const correctIndicesParam = searchParams.get('correctIndices')
    const correctIndices: number[] = correctIndicesParam
      ? JSON.parse(correctIndicesParam)
      : []

    // For implicit classes we've filtered `studentIds` to actual responders;
    // narrow the memberships set the same way so stats.total and the row
    // list both reflect the filtered roster. For non-implicit (classroom)
    // classes this is a no-op.
    const visibleMemberships = classRecord.isImplicit
      ? memberships.filter(m => studentIds.includes(m.student.id))
      : memberships

    // Build response items and calculate stats
    const stats: QuizStats = {
      correct: 0,
      partial: 0,
      wrong: 0,
      notAnswered: 0,
      total: visibleMemberships.length
    }

    const responseItems: QuizResponseItem[] = visibleMemberships.map(m => {
      const response = responseMap.get(m.student.id)
      const quizData = response?.data ?? null
      const isSubmitted = quizData?.isSubmitted ?? false

      // Calculate correctness for choice questions
      let isCorrect = false
      let isPartiallyCorrect = false

      if (!isSubmitted) {
        stats.notAnswered++
      } else if (correctIndices.length > 0 && quizData?.selected) {
        // Choice question with known correct answers
        const selectedSet = new Set(quizData.selected)
        const correctSet = new Set(correctIndices)

        // Check if all correct answers are selected and no wrong answers
        const allCorrectSelected = correctIndices.every(i => selectedSet.has(i))
        const noWrongSelected = quizData.selected.every(i => correctSet.has(i))

        if (allCorrectSelected && noWrongSelected) {
          isCorrect = true
          stats.correct++
        } else if (quizData.selected.some(i => correctSet.has(i))) {
          // At least one correct answer selected
          isPartiallyCorrect = true
          stats.partial++
        } else {
          stats.wrong++
        }
      } else if (
        typeof quizData?.textRatio === 'number' ||
        typeof quizData?.matchRatio === 'number' ||
        typeof quizData?.orderRatio === 'number' ||
        typeof quizData?.clozeRatio === 'number'
      ) {
        // Auto-checked text answer (predict-output) or match/order/cloze question:
        // classify by ratio, matching the per-student icon and the
        // python-check bar.
        const ratio = (quizData.textRatio ?? quizData.matchRatio ?? quizData.orderRatio ?? quizData.clozeRatio) as number
        if (ratio >= 1) { isCorrect = true; stats.correct++ }
        else if (ratio > 0) { isPartiallyCorrect = true; stats.partial++ }
        else { stats.wrong++ }
      } else {
        // Number/range, or text without an answer key — answered, ungradable
        // here; counted toward "answered" (the bar shows it green).
        stats.correct++
      }

      return {
        studentId: m.student.id,
        pseudonym: m.student.studentPseudonym ?? '',
        displayName: m.student.name ?? '—',
        data: quizData,
        submittedAt: response?.updatedAt ? response.updatedAt.getTime() : null,
        isCorrect,
        isPartiallyCorrect
      }
    })

    return NextResponse.json({
      stats,
      responses: responseItems
    })
  } catch (error) {
    console.error('[API] Error fetching quiz responses:', error)
    return NextResponse.json(
      { error: 'Failed to fetch quiz responses' },
      { status: 500 }
    )
  }
}
