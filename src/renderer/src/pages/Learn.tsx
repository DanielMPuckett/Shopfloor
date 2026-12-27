import * as React from 'react'
import { GraduationCap } from 'lucide-react'
import { ComingSoonPanel } from '@components/ComingSoonPanel'

// App-wide "coming soon" destination for the AppRail's Learn item.
export function Learn(): React.JSX.Element {
  return (
    <ComingSoonPanel
      icon={<GraduationCap size={48} />}
      title="Learn"
      milestone="Planned — Milestone 6"
      blurb="Course list, drag-and-drop builder, and course player land in a later milestone."
    />
  )
}
