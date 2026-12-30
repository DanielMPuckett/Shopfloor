import { ipcMain, type WebContents } from 'electron'
import { CAPTURE_METHODS, type CaptureProgress, type CapturesApi, type CaptureSummary, type TalkRow } from '../../shared/captures'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { pickPath } from '../open-dialog'
import { captureAt, captureItem, evidenceItem, listCaptures } from '../tools/packet-analyzer/files'
import { OpenCapture } from '../tools/packet-analyzer/open-captures'

/** The Packet analyzer's captures. `projects` are the ones in the user's list. */
export function registerCaptureHandlers(projects: () => Array<{ id: string; path: string }>): void {
  const pathOf = (projectId: string): string => {
    const project = projects().find((p) => p.id === projectId)
    if (project == null) throw new Error('This project is not in your list.')
    return project.path
  }
  const open = new Map<string, OpenCapture & { page: WebContents }>()
  const pages = new WeakSet<WebContents>()
  const close = (id: string): void => {
    open.get(id)?.close()
    open.delete(id)
  }
  const get = (id: string): OpenCapture => {
    const capture = open.get(id)
    if (capture == null) throw new Error('This capture was closed.')
    return capture
  }
  const read = async (page: WebContents, projectId: string, id: string, path: string): Promise<CaptureSummary> => {
    close(id)
    if (!pages.has(page)) {
      pages.add(page)
      // A page that is gone or loads again can't close its captures any more
      const closeAll = (): void => [...open].filter(([, c]) => c.page === page).forEach(([of]) => close(of))
      page.on('destroyed', closeAll)
      page.on('did-start-loading', closeAll)
    }
    const capture = new OpenCapture(path, pathOf(projectId), (done) => {
      if (!page.isDestroyed()) page.send(IPC_CHANNELS.CAPTURE_PROGRESS, { id, done } satisfies CaptureProgress)
    })
    open.set(id, Object.assign(capture, { page }))
    try {
      return await capture.read()
    } catch (err) {
      close(id)
      throw err
    }
  }
  const apiFor = (page: WebContents): CapturesApi => ({
    list: (projectId) => listCaptures(pathOf(projectId)),
    open: (projectId, id, file) => read(page, projectId, id, captureAt(pathOf(projectId), file)),
    pick: async (projectId, id) => {
      const path = await pickPath({ properties: ['openFile'], filters: [{ name: 'Captures', extensions: ['pcapng', 'pcap', 'cap'] }, { name: 'All files', extensions: ['*'] }] })
      return path == null ? null : read(page, projectId, id, path)
    },
    talks: async (id, from, count) => get(id).ask('talks', from, count),
    view: async (id, spec) => get(id).ask('view', spec),
    more: async (id, view) => get(id).ask('more', view),
    rows: async (id, view, from, count) => get(id).ask('rows', view, from, count),
    packet: async (id, no) => get(id).ask('packet', no),
    find: async (id, view, no) => get(id).ask('find', view, no),
    follow: async (id, talk) => get(id).ask('follow', talk),
    evidence: async (id, talk) => {
      const { summary, project } = get(id)
      if (summary == null) throw new Error('This capture is still being read.')
      return evidenceItem(await captureItem(project, summary), await get(id).ask<TalkRow>('talk', talk))
    },
    item: async (id) => {
      const { summary, project } = get(id)
      if (summary == null) throw new Error('This capture is still being read.')
      return captureItem(project, summary)
    },
    close: async (id) => close(id)
  })
  ipcMain.handle(IPC_CHANNELS.CAPTURE_CALL, (event, method: string, ...args: unknown[]) => {
    const name = CAPTURE_METHODS.find((m) => m === method)
    if (name == null) throw new Error(`The Packet analyzer has no "${method}".`)
    return (apiFor(event.sender)[name] as (...given: unknown[]) => unknown)(...args)
  })
}
