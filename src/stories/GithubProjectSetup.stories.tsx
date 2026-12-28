import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { GithubProjectSetupPanel } from '@components/GithubProjectSetupPanel'
import type { GithubProjectSetup } from '@shared/ipc-types'

const LOCAL: GithubProjectSetup = {
  connected: true,
  login: 'dana',
  browserSignIn: false,
  repo: null,
  originUrl: null,
  originRepo: null,
  hasCommits: true,
  opensPullRequests: false,
  suggestedName: 'alpha-service'
}

function Story({ setup, failure }: { setup: GithubProjectSetup; failure?: string }): React.JSX.Element {
  if (window.shopfloor == null) (window as unknown as Record<string, unknown>).shopfloor = {}
  const answer = async (): Promise<void> => {
    if (failure != null) throw new Error(failure)
  }
  ;(window.shopfloor as Record<string, unknown>).github = {
    connectToken: answer,
    connectRepo: answer,
    createRepo: answer
  }
  return (
    <div className="h-screen bg-bg">
      <GithubProjectSetupPanel
        projectPath="/home/user/alpha-service"
        setup={setup}
        onChanged={async () => {}}
        onDone={() => {}}
      />
    </div>
  )
}

const meta: Meta<typeof Story> = {
  title: 'Components/GithubProjectSetup',
  component: Story,
  parameters: { layout: 'fullscreen' }
}
export default meta

type StoryType = StoryObj<typeof Story>

export const SignedOut: StoryType = { args: { setup: { ...LOCAL, connected: false, login: null } } }

export const SignedOutWithBrowserSignIn: StoryType = {
  args: { setup: { ...LOCAL, connected: false, login: null, browserSignIn: true } }
}

export const NoRemote: StoryType = { args: { setup: LOCAL } }

export const RemoteOnGithub: StoryType = {
  args: {
    setup: { ...LOCAL, originUrl: 'https://github.com/dana/alpha-service.git', originRepo: 'dana/alpha-service' }
  }
}

export const RemoteElsewhere: StoryType = {
  args: { setup: { ...LOCAL, originUrl: 'https://gitlab.com/dana/alpha-service.git' } }
}

export const NoCommits: StoryType = { args: { setup: { ...LOCAL, hasCommits: false } } }

export const NameTaken: StoryType = {
  args: { setup: LOCAL, failure: `GitHub can't create "alpha-service". You may already have a repository with that name.` }
}
