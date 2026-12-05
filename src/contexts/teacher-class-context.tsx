'use client'

import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react'
import { useSession } from 'next-auth/react'
import { createLogger } from '@/lib/logger'
import { useCurrentSite } from '@/contexts/current-site-context'
import { useSiteAccess } from '@/hooks/use-site-access'

const log = createLogger('teacher:context')

const STORAGE_KEY = 'eduskript-teacher-class'
const STUDENT_STORAGE_KEY = 'eduskript-teacher-selected-student'
const PAGE_BROADCAST_KEY = 'eduskript-page-broadcast'
const SUBMITTED_ONLY_KEY = 'eduskript-teacher-submitted-only'
const BROADCAST_PAUSED_KEY = 'eduskript-broadcast-paused'

interface SelectedClass {
  id: string
  name: string
}

interface SelectedStudent {
  id: string
  displayName: string
  pseudonym?: string
  /** Real email — only present when ClassMembership.identityConsent is true. */
  revealedEmail?: string | null
}

/**
 * View mode determines how the teacher's annotations are handled:
 * - 'my-view': Teacher's personal annotations (no targeting)
 * - 'class-broadcast': Teacher broadcasts to entire class
 * - 'student-view': Teacher viewing/annotating individual student's work
 * - 'page-broadcast': Author broadcasts to all page visitors (public annotations)
 */
export type ViewMode = 'my-view' | 'class-broadcast' | 'student-view' | 'page-broadcast'

interface TeacherClassContextValue {
  selectedClass: SelectedClass | null
  setSelectedClass: (classData: SelectedClass | null) => void
  selectedStudent: SelectedStudent | null
  setSelectedStudent: (student: SelectedStudent | null) => void
  /** When true, broadcasts to all page visitors (requires author permission) */
  broadcastToPage: boolean
  setBroadcastToPage: (broadcast: boolean) => void
  /**
   * Filter for the student-cycling UI on exam pages: when true, prev/next
   * skips students who haven't handed in. Lives here (rather than in the
   * exam toolbar) because the navigator needs to read it too, and we want
   * it to survive reloads like the rest of the teacher selection state.
   */
  submittedOnly: boolean
  setSubmittedOnly: (value: boolean) => void
  /**
   * Master broadcast toggle. When true, the teacher's strokes are personal
   * regardless of selectedClass/selectedStudent/broadcastToPage — flipping it
   * back to false resumes the previously selected target without forcing a
   * re-pick. Drives `viewMode` to 'my-view' when paused.
   */
  broadcastingPaused: boolean
  setBroadcastingPaused: (paused: boolean) => void
  viewMode: ViewMode
  /**
   * selectedClass, but only on a site the viewer owns (null elsewhere). The
   * selection is global per browser; class data APIs (quiz-responses etc.)
   * answer only for the site owner, so components that read class data must
   * use this, not selectedClass.
   */
  siteClass: SelectedClass | null
  isTeacher: boolean
  isLoading: boolean
}

const TeacherClassContext = createContext<TeacherClassContextValue | null>(null)

export function TeacherClassProvider({ children }: { children: ReactNode }) {
  const { data: session, status } = useSession()
  const [selectedClass, setSelectedClassState] = useState<SelectedClass | null>(null)
  const [selectedStudent, setSelectedStudentState] = useState<SelectedStudent | null>(null)
  const [broadcastToPage, setBroadcastToPageState] = useState(false)
  const [submittedOnly, setSubmittedOnlyState] = useState(false)
  // Default OFF so the floating-bar's existing audience selector keeps working
  // out of the box: picking a class there broadcasts immediately (today's
  // behavior). The top toolbar's "Broadcasting" toggle then pauses to personal
  // mode and back, matching its activate/deactivate semantics.
  const [broadcastingPaused, setBroadcastingPausedState] = useState(false)
  const [isLoading, setIsLoading] = useState(true)

  const isTeacher = session?.user?.accountType === 'teacher'
  // Site scoping (src/lib/site-access.ts): the stored selection is global per
  // browser, but a broadcast target is only valid on a site the viewer
  // manages — public layer: site managers; class/student: own personal site
  // only (org sites have no classes). Enforced in viewMode below, so a class
  // picked on site A never turns strokes on site B into a class broadcast.
  const { siteId: currentSiteId } = useCurrentSite()
  const siteAccess = useSiteAccess(currentSiteId)

  // Load from localStorage on mount
  useEffect(() => {
    if (typeof window === 'undefined') return

    try {
      // A grading-dashboard deep link (?classId=&student=) must win over the
      // previous session's localStorage selection. ClassToolbar / TeacherExamGrading
      // apply those params (they carry the class roster to resolve names), and
      // their child effects run BEFORE this provider effect — so restoring from
      // localStorage here would clobber the URL-driven selection. Skip the restore
      // for whichever param the URL carries. Read window.location directly rather
      // than useSearchParams() to avoid forcing a Suspense boundary around this
      // top-level provider.
      const urlParams = new URLSearchParams(window.location.search)
      const urlHasClass = urlParams.has('classId')
      const urlHasStudent = urlParams.has('student')

      const storedClass = localStorage.getItem(STORAGE_KEY)
      if (!urlHasClass && storedClass) {
        const parsed = JSON.parse(storedClass) as SelectedClass
        if (parsed.id && parsed.name) {
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setSelectedClassState(parsed)
        }
      }

      const storedStudent = localStorage.getItem(STUDENT_STORAGE_KEY)
      if (!urlHasStudent && storedStudent) {
        const parsed = JSON.parse(storedStudent) as SelectedStudent
        if (parsed.id && parsed.displayName) {
          setSelectedStudentState(parsed)
        }
      }

      const storedPageBroadcast = localStorage.getItem(PAGE_BROADCAST_KEY)
      if (storedPageBroadcast === 'true') {
        setBroadcastToPageState(true)
      }

      const storedSubmittedOnly = localStorage.getItem(SUBMITTED_ONLY_KEY)
      if (storedSubmittedOnly === 'true') {
        setSubmittedOnlyState(true)
      }

      // Honor an explicit stored value either way; the default is unpaused
      // so the floating-bar audience selector keeps working as before for
      // teachers who haven't interacted with the top toolbar's toggle yet.
      const storedBroadcastingPaused = localStorage.getItem(BROADCAST_PAUSED_KEY)
      if (storedBroadcastingPaused === 'true') {
        setBroadcastingPausedState(true)
      } else if (storedBroadcastingPaused === 'false') {
        setBroadcastingPausedState(false)
      }
    } catch (e) {
      // Invalid stored data, ignore
      console.warn('Failed to parse stored teacher selection:', e)
    }
    setIsLoading(false)
  }, [])

  const setSelectedClass = useCallback((classData: SelectedClass | null) => {
    log('setSelectedClass called', { id: classData?.id, name: classData?.name })
    setSelectedClassState(classData)
    // Clear student selection and page broadcast when class changes
    setSelectedStudentState(null)
    setBroadcastToPageState(false)

    if (typeof window === 'undefined') return

    if (classData) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(classData))
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
    // Always clear student and page broadcast when class changes
    localStorage.removeItem(STUDENT_STORAGE_KEY)
    localStorage.removeItem(PAGE_BROADCAST_KEY)
  }, [])

  const setSelectedStudent = useCallback((student: SelectedStudent | null) => {
    log('setSelectedStudent called', { id: student?.id, displayName: student?.displayName })
    setSelectedStudentState(student)
    // Clear page broadcast when selecting a student
    setBroadcastToPageState(false)

    if (typeof window === 'undefined') return

    if (student) {
      localStorage.setItem(STUDENT_STORAGE_KEY, JSON.stringify(student))
    } else {
      localStorage.removeItem(STUDENT_STORAGE_KEY)
    }
    localStorage.removeItem(PAGE_BROADCAST_KEY)
  }, [])

  const setSubmittedOnly = useCallback((value: boolean) => {
    setSubmittedOnlyState(value)
    if (typeof window === 'undefined') return
    if (value) {
      localStorage.setItem(SUBMITTED_ONLY_KEY, 'true')
    } else {
      localStorage.removeItem(SUBMITTED_ONLY_KEY)
    }
  }, [])

  const setBroadcastingPaused = useCallback((paused: boolean) => {
    log('setBroadcastingPaused called', { paused })
    setBroadcastingPausedState(paused)
    if (typeof window === 'undefined') return
    // Persist explicit values both ways so the default ('paused on') only
    // applies for first-time visitors.
    localStorage.setItem(BROADCAST_PAUSED_KEY, paused ? 'true' : 'false')
  }, [])

  const setBroadcastToPage = useCallback((broadcast: boolean) => {
    log('setBroadcastToPage called', { broadcast })
    setBroadcastToPageState(broadcast)
    // Clear class/student selection when enabling page broadcast
    if (broadcast) {
      setSelectedClassState(null)
      setSelectedStudentState(null)
    }

    if (typeof window === 'undefined') return

    if (broadcast) {
      localStorage.setItem(PAGE_BROADCAST_KEY, 'true')
      localStorage.removeItem(STORAGE_KEY)
      localStorage.removeItem(STUDENT_STORAGE_KEY)
    } else {
      localStorage.removeItem(PAGE_BROADCAST_KEY)
    }
  }, [])

  // Derive view mode from selections. When paused, force 'my-view' regardless
  // of any saved target — the master broadcast toggle is the override.
  const viewMode: ViewMode = useMemo(() => {
    let mode: ViewMode = 'my-view'
    if (!broadcastingPaused) {
      if (broadcastToPage) mode = 'page-broadcast'
      else if (selectedStudent) mode = 'student-view'
      else if (selectedClass) mode = 'class-broadcast'
    }
    if (mode === 'page-broadcast' && !siteAccess.canManage) mode = 'my-view'
    if ((mode === 'class-broadcast' || mode === 'student-view') && !siteAccess.isOwner) mode = 'my-view'
    log('viewMode computed', { mode, broadcastingPaused, broadcastToPage, selectedClassId: selectedClass?.id, selectedStudentId: selectedStudent?.id })
    return mode
  }, [broadcastingPaused, broadcastToPage, selectedClass, selectedStudent, siteAccess.canManage, siteAccess.isOwner])

  // Clear selection if user is not a teacher
  useEffect(() => {
    if (status === 'loading') return
    if (!isTeacher && (selectedClass || selectedStudent)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedClass(null)
    }
  }, [isTeacher, selectedClass, selectedStudent, setSelectedClass, status])

  return (
    <TeacherClassContext.Provider
      value={{
        selectedClass,
        setSelectedClass,
        selectedStudent,
        setSelectedStudent,
        broadcastToPage,
        setBroadcastToPage,
        submittedOnly,
        setSubmittedOnly,
        broadcastingPaused,
        setBroadcastingPaused,
        viewMode,
        siteClass: siteAccess.isOwner ? selectedClass : null,
        isTeacher,
        isLoading: isLoading || status === 'loading',
      }}
    >
      {children}
    </TeacherClassContext.Provider>
  )
}

export function useTeacherClass() {
  const context = useContext(TeacherClassContext)
  if (!context) {
    // Return a safe default when used outside provider (e.g., in dashboard preview)
    return {
      selectedClass: null,
      setSelectedClass: () => {},
      selectedStudent: null,
      setSelectedStudent: () => {},
      broadcastToPage: false,
      setBroadcastToPage: () => {},
      submittedOnly: false,
      setSubmittedOnly: () => {},
      broadcastingPaused: false,
      setBroadcastingPaused: () => {},
      viewMode: 'my-view' as ViewMode,
      siteClass: null,
      isTeacher: false,
      isLoading: false,
    }
  }
  return context
}
