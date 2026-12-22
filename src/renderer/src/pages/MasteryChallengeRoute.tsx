import * as React from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { MasteryChallenge } from '@components/MasteryChallenge'

export function MasteryChallengeRoute(): React.JSX.Element {
  const { challengeId } = useParams<{ challengeId: string }>()
  const navigate = useNavigate()
  const [totalXp, setTotalXp] = React.useState<number | null>(null)

  if (!challengeId) {
    navigate('/mastery', { replace: true })
    return <></>
  }

  return (
    <MasteryChallenge
      challengeId={challengeId}
      onComplete={(xpEarned) => {
        setTotalXp((prev) => (prev ?? 0) + xpEarned)
      }}
      onDismiss={() => {
        void totalXp
      }}
    />
  )
}
