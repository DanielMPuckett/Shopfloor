import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { BUILT_TOOLS, type ToolInfo } from '@shared/tools'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { sendTo, type SentItem } from '@renderer/lib/send-to'
import { SendToMenu, type SendToMenuProps } from './SendToMenu'

/** An item that takes work to make, so it is only made once it is sent. */
export interface ItemToMake {
  name: string
  type: string
  make: () => Promise<SentItem>
}

/** Send to for a real item: opens the tool the person picks, with the item in it. */
export function SendItem({ projectId, source, currentToolId, variant = 'ghost' }: { projectId: string; source: SentItem | ItemToMake; currentToolId?: string; variant?: SendToMenuProps['variant'] }): React.JSX.Element {
  const navigate = useNavigate()

  async function send(tool: ToolInfo): Promise<void> {
    try {
      const { to, state } = await sendTo(projectId, 'make' in source ? await source.make() : source, tool)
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
      variant={variant}
      label={`Send ${source.name} to`}
      onSend={(_, tool) => void send(tool)}
    />
  )
}
