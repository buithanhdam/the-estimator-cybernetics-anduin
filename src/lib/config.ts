type EnvRecord = Record<string, string | undefined>

function readEnv(key: string): string {
  const meta = import.meta as unknown as { env?: EnvRecord }
  const fromVite = meta?.env?.[key]
  if (fromVite !== undefined) return fromVite
  const proc = (globalThis as { process?: { env?: EnvRecord } }).process
  return proc?.env?.[key] ?? ''
}

export const config = {
  get databaseUrl() {
    return readEnv('VITE_DATABASE_URL')
  },
  get llmBaseUrl() {
    return (readEnv('VITE_LLM_BASE_URL') || 'https://api.z.ai/api/paas/v4').replace(/\/+$/, '')
  },
  get llmApiKey() {
    return readEnv('VITE_LLM_API_KEY')
  },
  get llmModel() {
    return readEnv('VITE_LLM_MODEL') || 'glm-5.3-flash'
  },
}
