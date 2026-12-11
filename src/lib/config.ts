const capabilities = {
  dbReady: true,
  llmReady: true,
}

export function setServerCapabilities(next: { dbReady: boolean; llmReady: boolean }) {
  capabilities.dbReady = next.dbReady
  capabilities.llmReady = next.llmReady
}

export const config = {
  get dbReady() {
    return capabilities.dbReady
  },
  get llmReady() {
    return capabilities.llmReady
  },
}
