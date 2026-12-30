import { mergeConfig, defineConfig } from 'vitest/config'
import base from './vitest.config'
const config = mergeConfig(base, defineConfig({ test: { testTimeout: 600_000, reporters: ['verbose'] } }))
config.test.include = ['probe.test.ts', 'src/main/run-space/__tests__/windows.test.ts']
config.test.fileParallelism = false
export default config
