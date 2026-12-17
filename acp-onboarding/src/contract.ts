export type LoginState = 'not-installed' | 'signed-out' | 'signed-in' | 'unknown'

export type OnboardingAgent = 'codex' | 'claude' | 'antigravity'

export const ONBOARDING_AGENTS: Readonly<Record<OnboardingAgent, string>> = {
  codex: 'Codex',
  claude: 'Claude Code',
  antigravity: 'Antigravity',
}

export const ONBOARDING_CATALOG_IDS: Readonly<Record<OnboardingAgent, string>> = {
  codex: 'codex-acp',
  claude: 'claude-acp',
  antigravity: 'antigravity-acp',
}

export function isOnboardingCatalogId(value: string): boolean {
  return Object.values(ONBOARDING_CATALOG_IDS).includes(value)
}

export function isOnboardingAgent(value: string): value is OnboardingAgent {
  return Object.hasOwn(ONBOARDING_AGENTS, value)
}

export interface OnboardingProfile {
  command: string
  args: string[]
  path: string
  caFile?: string
  codexPath?: string
  loginRequired?: boolean
}

export interface OnboardingView {
  id: string
  phase: 'installing' | 'prepared' | 'starting-login' | 'authorize' | 'verifying' | 'logged-in' | 'failed' | 'cancelled' | 'expired'
  profile?: OnboardingProfile
  url?: string
  expiresAt?: number
  deviceCode?: string
  acceptsCode?: boolean
  error?: 'unsupported-host' | 'install-failed' | 'login-failed' | 'login-rejected' | 'auth-check-failed'
}

export type OnboardingAction = 'prepare' | 'status' | 'login' | 'code' | 'cancel'
