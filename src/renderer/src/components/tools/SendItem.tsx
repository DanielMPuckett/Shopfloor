import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { BUILT_TOOLS, type ToolInfo } from '@shared/tools'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { sendTo, type SentItem } from '@renderer/lib/send-to'
import { SendToMenu } from './SendToMenu'

/** Send to for a real item: opens the tool the person picks, with the item in it. */
export function SendItem({ projectId, source, currentToolId }: { projectId: string; source: SentItem; currentToolId?: string }): React.JSX.Element {
  const navigate = useNavigate()

  async function send(tool: ToolInfo): Promise<void> {
    try {
      const { to, state } = await sendTo(projectId, source, tool)
      void navigate(to, { state })
    } catch (err) {
      toast.error(`Could not send it to ${tool.name}`, { description: errorReason(err, 'Please try again.') })
    }
  }

  return (
    <SendToMenu
      item={{ id: source.name, name: source.name, type: source.type }}
      tools={BUILT_TOOLS}
      currentToolId={currentToolId}
      variant="ghost"
      label={`Send ${source.name} to`}
      onSend={(_, tool) => void send(tool)}
    />
  )
}
