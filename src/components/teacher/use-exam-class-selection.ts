'use client'

import { useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTeacherClass } from '@/contexts/teacher-class-context'

/**
 * Class/student selection on exam pages (used by class-toolbar.tsx). A
 * grading-dashboard deep link (?classId=&student=) wins over the
 * localStorage-restored class and the first-unlocked fallback. Applied once per
 * mount — each dashboard click is a fresh navigation → fresh mount → ref resets —
 * so a manual class switch afterward isn't clobbered.
 *
 * Class and student MUST be set here together, class first: setSelectedClass()
 * clears the selected student, so a separate student-param consumer would race
 * and lose its selection. The student is (re)applied right after the class.
 *
 * Callers must sit inside a Suspense boundary (useSearchParams).
 */
export function useExamClassSelection(
  isExam: boolean,
  unlockedClasses: { id: string; name: string }[],
) {
  const { selectedClass, setSelectedClass, setSelectedStudent, isLoading } = useTeacherClass()
  const searchParams = useSearchParams()
  const appliedUrlSelectionRef = useRef(false)
  useEffect(() => {
    // Wait for the provider's localStorage restore. Child effects run before the
    // provider's, so without this the fallback saw selectedClass === null on every
    // reload, picked the first class and overwrote the stored one.
    if (!isExam || isLoading || appliedUrlSelectionRef.current) return
    appliedUrlSelectionRef.current = true

    const urlClassId = searchParams.get('classId')
    const match = urlClassId ? unlockedClasses.find(c => c.id === urlClassId) : undefined
    if (match) {
      if (selectedClass?.id !== match.id) setSelectedClass({ id: match.id, name: match.name })
      const urlStudent = searchParams.get('student')
      // Placeholder display name; the roster/toolbar refines it once loaded.
      if (urlStudent) setSelectedStudent({ id: urlStudent, displayName: 'Student' })
      return
    }

    // No usable ?classId= → keep the original first-unlocked fallback.
    if (!selectedClass && unlockedClasses.length > 0) {
      setSelectedClass({ id: unlockedClasses[0].id, name: unlockedClasses[0].name })
    }
  }, [isExam, isLoading, selectedClass, unlockedClasses, setSelectedClass, setSelectedStudent, searchParams])
}
