import * as React from 'react'
import { CourseListPage } from '@components/courses/CourseListPage'

// M6-14 — replaces the `ComingSoonPanel` placeholder with the real course
// list (see `CourseListPage.tsx`). The player itself lives at
// `/learn/:courseId`, see `LearnCourse.tsx`.
export function Learn(): React.JSX.Element {
  return <CourseListPage />
}
