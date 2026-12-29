import * as React from 'react'
import { useParams } from 'react-router-dom'
import { CourseCommands } from '@components/courses/CourseCommands'
import { CourseBuilder } from '@components/courses/CourseBuilder'

/** `/learn/:courseId/edit` */
export function EditCourse(): React.JSX.Element | null {
  const { courseId } = useParams<{ courseId: string }>()
  if (courseId == null) return null
  return (
    <CourseCommands key={courseId} courseId={courseId}>
      <CourseBuilder courseId={courseId} />
    </CourseCommands>
  )
}
