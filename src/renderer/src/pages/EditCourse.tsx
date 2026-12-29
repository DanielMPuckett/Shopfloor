import * as React from 'react'
import { useParams } from 'react-router-dom'
import { CourseBuilder } from '@components/courses/CourseBuilder'

/** `/learn/:courseId/edit` */
export function EditCourse(): React.JSX.Element | null {
  const { courseId } = useParams<{ courseId: string }>()
  return courseId == null ? null : <CourseBuilder key={courseId} courseId={courseId} />
}
