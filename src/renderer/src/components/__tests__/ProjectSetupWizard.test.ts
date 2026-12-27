import { describe, it, expect } from 'vitest'
import { EXPERIENCE_LEVELS, EXPERIENCE_SKIP_DEFAULT } from '../ProjectSetupWizard'

// Pure-data checks for the onboarding experience-level question (M2-05).
// These don't render the wizard (no RTL/jsdom in this repo's vitest setup —
// see vitest.config.ts's `environment: 'node'`); they guard the one thing a
// unit test *can* catch without a DOM: that the copy and skip-default match
// the approved design (src/stories/OnboardingStep.stories.tsx) exactly, and
// don't silently drift on a future edit.

describe('ProjectSetupWizard experience-level question', () => {
  it('has exactly the three levels from the approved design, in order', () => {
    expect(EXPERIENCE_LEVELS.map((l) => l.value)).toEqual(['new', 'familiar', 'regular'])
  })

  it('copies the label/description wording verbatim from the design', () => {
    expect(EXPERIENCE_LEVELS).toEqual([
      {
        value: 'new',
        label: 'New to this',
        description: "We'll explain what's happening as you go."
      },
      {
        value: 'familiar',
        label: 'Used similar tools before',
        description: 'Light explanations — a nudge when it matters.'
      },
      {
        value: 'regular',
        label: 'Build pipelines regularly',
        description: 'Straight to the point, no hand-holding.'
      }
    ])
  })

  it('skip default is the middle tier ("familiar"), not an extreme', () => {
    expect(EXPERIENCE_SKIP_DEFAULT).toBe('familiar')
    expect(EXPERIENCE_LEVELS[1].value).toBe(EXPERIENCE_SKIP_DEFAULT)
  })
})
