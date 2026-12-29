import * as React from 'react'
import { useParams } from 'react-router-dom'
import { CourseCommands } from '@components/courses/CourseCommands'
import { CoursePlayer } from '@components/courses/CoursePlayer'

// M6-14 — `/learn/:courseId`, the real course player (CoursePlayer.tsx).
export function LearnCourse(): React.JSX.Element | null {
  const { courseId } = useParams<{ courseId: string }>()
  if (courseId == null) return null
  return (
    <CourseCommands key={courseId} courseId={courseId} askAtOnce>
      <CoursePlayer courseId={courseId} />
    </CourseCommands>
  )
}
