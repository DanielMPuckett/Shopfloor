import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { GithubIssuePicker } from '@components/GithubIssuePicker'
import type { GithubIssueSummary } from '@shared/ipc-types'

function setupMocks(
  listIssues: () => Promise<GithubIssueSummary[]>
): void {
  if (window.shopfloor == null) (window as unknown as Record<string, unknown>).shopfloor = {}
  const sf = window.shopfloor as Record<string, unknown>
  sf.github = { ...(sf.github as object), listIssues, listLabels: async () => ['bug', 'design'] }
}

interface StoryProps {
  issues?: GithubIssueSummary[]
  error?: string
}

function GithubIssuePickerStory({ issues, error }: StoryProps): React.JSX.Element {
  setupMocks(async () => {
    if (error != null) throw new Error(error)
    return issues ?? []
  })

  return (
    <div style={{ padding: '2rem', backgroundColor: 'var(--color-bg)' }}>
      <GithubIssuePicker projectPath="/home/user/alpha-service" onIssueSelected={() => {}} />
    </div>
  )
}

const meta: Meta<typeof GithubIssuePickerStory> = {
  title: 'Components/GithubIssuePicker',
  component: GithubIssuePickerStory
}
export default meta

type Story = StoryObj<typeof GithubIssuePickerStory>

export const Empty: Story = {
  args: { issues: [] }
}

export const SingleIssue: Story = {
  args: {
    issues: [
      {
        number: 42,
        title: 'Dark mode toggle flickers on load',
        body: 'The theme switcher briefly flashes light mode before applying the saved preference.',
        url: 'https://github.com/owner/repo/issues/42',
        labels: ['bug']
      }
    ]
  }
}

export const ManyIssues: Story = {
  args: {
    issues: Array.from({ length: 8 }, (_, i) => ({
      number: i + 1,
      title: `Issue title ${i + 1}`,
      body: i % 2 === 0 ? `Description for issue ${i + 1}` : '',
      url: `https://github.com/owner/repo/issues/${i + 1}`,
      labels: i % 3 === 0 ? ['bug'] : []
    }))
  }
}

export const FetchError: Story = {
  args: { error: 'GitHub is not connected. Connect it in Settings.' }
}
