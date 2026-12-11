type EnvRecord = Record<string, string | undefined>

function readProcessEnv(key: string): string | undefined {
  const proc = (globalThis as { process?: { env?: EnvRecord } }).process
  return proc?.env?.[key]
}

export const config = {
  get databaseUrl() {
    return import.meta.env.VITE_DATABASE_URL ?? readProcessEnv('VITE_DATABASE_URL') ?? ''
  },
  get llmBaseUrl() {
    const raw = import.meta.env.VITE_LLM_BASE_URL ?? readProcessEnv('VITE_LLM_BASE_URL') ?? 'https://api.z.ai/api/paas/v4'
    return (raw || 'https://api.z.ai/api/paas/v4').replace(/\/+$/, '')
  },
  get llmApiKey() {
    return import.meta.env.VITE_LLM_API_KEY ?? readProcessEnv('VITE_LLM_API_KEY') ?? ''
  },
  get llmModel() {
    return (import.meta.env.VITE_LLM_MODEL ?? readProcessEnv('VITE_LLM_MODEL')) || 'glm-5.3-flash'
  },
}
