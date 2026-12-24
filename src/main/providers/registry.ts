import { readFileSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'
import { parse as parseYaml } from 'yaml'
import type { Provider } from '../../shared/provider-types'
import type { ProviderStatus } from '../../shared/ipc-types'
import { OllamaProvider } from './ollama'
import { AnthropicProvider } from './anthropic'
import { CodexProvider } from './codex-provider'
import { CursorProvider } from './cursor-provider'

// ---------------------------------------------------------------------------
// Global config (~/.shopfloor/config.yaml)
// ---------------------------------------------------------------------------

interface GlobalConfig {
  providers?: {
    ollama?: {
      base_url?: string
    }
  }
}

function readGlobalConfig(): GlobalConfig {
  try {
    const configPath = join(homedir(), '.shopfloor', 'config.yaml')
    const content = readFileSync(configPath, 'utf-8')
    return (parseYaml(content) as GlobalConfig) ?? {}
  } catch {
    return {}
  }
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export class ProviderRegistry {
  private providers = new Map<string, Provider>()
  private statusCache = new Map<string, ProviderStatus>()
  private pollInterval: ReturnType<typeof setInterval> | null = null
  private statusListeners: ((statuses: ProviderStatus[]) => void)[] = []

  register(provider: Provider): void {
    this.providers.set(provider.name, provider)
  }

  get(name: string): Provider | undefined {
    return this.providers.get(name)
  }

  list(): Provider[] {
    return Array.from(this.providers.values())
  }

  getStatuses(): ProviderStatus[] {
    return Array.from(this.statusCache.values())
  }

  async pingAll(): Promise<ProviderStatus[]> {
    const results = await Promise.all(
      this.list().map(async (p): Promise<ProviderStatus> => {
        const online = p.ping != null ? await p.ping() : false
        const status: ProviderStatus = { name: p.name, online, checkedAt: Date.now() }
        this.statusCache.set(p.name, status)
        return status
      })
    )
    this.statusListeners.forEach((l) => l(results))
    return results
  }

  startPolling(intervalMs = 30_000): void {
    if (this.pollInterval != null) return
    void this.pingAll()
    this.pollInterval = setInterval(() => {
      void this.pingAll()
    }, intervalMs)
  }

  stopPolling(): void {
    if (this.pollInterval != null) {
      clearInterval(this.pollInterval)
      this.pollInterval = null
    }
  }

  onStatusChange(listener: (statuses: ProviderStatus[]) => void): () => void {
    this.statusListeners.push(listener)
    return () => {
      this.statusListeners = this.statusListeners.filter((l) => l !== listener)
    }
  }
}

export const providerRegistry = new ProviderRegistry()

// Register built-in providers
const globalConfig = readGlobalConfig()
const ollamaBaseUrl =
  globalConfig.providers?.ollama?.base_url ??
  process.env['OLLAMA_BASE_URL'] ??
  'http://localhost:11434'

providerRegistry.register(new OllamaProvider({ baseUrl: ollamaBaseUrl }))
providerRegistry.register(new AnthropicProvider())
providerRegistry.register(new CodexProvider())
providerRegistry.register(new CursorProvider())

// Keep the status cache warm from app start — getStatuses() is read synchronously
// (e.g. by the critic agent) and would otherwise stay empty until the renderer's
// Settings page happened to trigger a ping-all.
providerRegistry.startPolling()
