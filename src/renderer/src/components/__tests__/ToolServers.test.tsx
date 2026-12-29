// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvokeModelStep, McpServerDefinition, PipelineStep } from '@shared/pipeline-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { usePipelineStore } from '@renderer/stores/pipelineStore'
import { ToolServersSection } from '../ToolServers'
import { StepFields } from '../pipeline/StepFields'
import { ToastProvider } from '../ui/Toast'

type Servers = Record<string, McpServerDefinition>
let stored: Servers

const toolServers = {
  list: vi.fn(async () => stored),
  save: vi.fn(async (_path: string, name: string, definition: McpServerDefinition) => (stored = { ...stored, [name]: definition })),
  remove: vi.fn(async (_path: string, name: string) => (stored = Object.fromEntries(Object.entries(stored).filter(([key]) => key !== name)))),
  test: vi.fn(async () => [{ name: 'look', description: 'Looks around' }])
}
const box = (name: string): HTMLElement => screen.getByRole('textbox', { name })
const click = (name: string | RegExp, role = 'button'): Promise<void> => userEvent.click(screen.getByRole(role, { name }))

beforeEach(() => {
  vi.clearAllMocks()
  stored = { files: { command: 'npx', args: ['files'] } }
  stubApi({ toolServers, providers: { listEvaluationModels: async () => [] }, library: { listLocalCopies: async () => [], listItems: async () => [] } })
})

describe('The tool servers of a project', () => {
  async function open(): Promise<void> {
    renderPage(<><ToolServersSection projectPath="/demo" /><ToastProvider /></>, '/', '/')
    await screen.findByText('npx files')
  }

  it('are tested and added', async () => {
    await open()
    await click('Add tool server')
    await userEvent.type(box('Name'), 'files')
    expect(screen.getByText('This name is taken.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Test' })).toHaveProperty('disabled', true)
    await userEvent.type(box('Name'), '2')
    await userEvent.type(box('Command'), 'node "my server.js"')
    await click('Test')
    expect((await screen.findByRole('list', { name: 'Tools' })).textContent).toBe('lookLooks around')
    toolServers.test.mockRejectedValueOnce(new Error('The program was not found on this computer.'))
    await click('Test')
    expect((await screen.findByRole('alert')).textContent).toBe('The program was not found on this computer.')
    expect(screen.queryByRole('list', { name: 'Tools' })).toBeNull()
    await click('Save')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toolServers.save).toHaveBeenCalledWith('/demo', 'files2', { command: 'node', args: ['my server.js'] })
    expect(screen.getByText('files2')).toBeTruthy()
  })

  it('are changed, removed and brought back', async () => {
    await open()
    await click('Edit files')
    await userEvent.type(box('Command'), ' --all')
    await click('Save')
    expect(await screen.findByText('npx files --all')).toBeTruthy()
    await click('Remove files')
    await waitFor(() => expect(screen.queryByText('npx files --all')).toBeNull())
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByText('npx files --all')).toBeTruthy()
  })
})

describe('The tools of a step', () => {
  function open(attached?: string[]): ReturnType<typeof vi.fn<(step: PipelineStep) => void>> {
    const onChange = vi.fn<(step: PipelineStep) => void>()
    const step: InvokeModelStep = { type: 'invoke-model', name: 'build', model: 'ollama/x', ...(attached != null ? { mcp_servers: attached } : {}) }
    renderPage(<StepFields projectPath="/demo" step={step} mcpServers={stored} pipelineNames={[]} onChange={onChange} />, '/', '/')
    return onChange
  }

  it('are chosen from the servers of the project, and one that is gone is marked', async () => {
    const onChange = open(['gone'])
    expect(within(screen.getByRole('list', { name: 'Tools of this step' })).getByText('Not in this project')).toBeTruthy()
    await click('Add tool')
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['Shopfloor tool…', 'files', 'Run commands', 'New tool server…'])
    await click('files', 'menuitem')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ mcp_servers: ['gone', 'files'] }))
    await click('Remove tool gone')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ mcp_servers: undefined }))
  })

  it('are chosen from Shopfloor’s own, one action at a time', async () => {
    const onChange = open()
    await click('Add tool')
    await click('Shopfloor tool…', 'menuitem')
    await click(/^Work board and backlog/)
    await click(/^Check that a task is ready/, 'checkbox')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ tools: ['work-board-and-backlog/check-ready'] }))
  })

  it('get a new server as soon as it is saved', async () => {
    usePipelineStore.setState({ ast: { projectName: 'demo', activePipeline: 'default', pipelines: {} } })
    const onChange = open()
    await click('Add tool')
    await click('New tool server…', 'menuitem')
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByRole('textbox', { name: 'Name' }), 'web')
    await userEvent.type(dialog.getByRole('textbox', { name: 'Command' }), 'npx web')
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ mcp_servers: ['web'] })))
    expect(usePipelineStore.getState().ast?.mcpServers).toEqual(stored)
  })
})
