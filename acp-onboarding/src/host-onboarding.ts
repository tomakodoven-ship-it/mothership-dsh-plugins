import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { AuthCheckFailed, claudeLoggedIn, installAgent, UnsupportedHost, vendorEnvironment } from './install.ts'
import type { OnboardingAction, OnboardingAgent, OnboardingProfile, OnboardingView } from './contract.ts'

const TIMEOUT = 10 * 60_000
const VENDOR_LOGIN: Record<OnboardingAgent, string[]> = {
  codex: ['login', '--device-auth'],
  claude: ['auth', 'login', '--claudeai'],
  antigravity: ['acp', '--login'],
}
const AUTH_ENDPOINTS: Record<OnboardingAgent, readonly string[]> = {
  codex: ['https://auth.openai.com/codex/device'],
  claude: ['https://claude.ai/oauth/authorize', 'https://platform.claude.com/oauth/authorize'],
  antigravity: ['https://accounts.google.com/o/oauth2/auth', 'https://accounts.google.com/o/oauth2/v2/auth'],
}

export function loginDetails(agent: OnboardingAgent, text: string) {
  const plain = text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
  const urls = plain.match(/https:\/\/[^\s<>"'\x00-\x1f]+(?=\s)/g) ?? []
  const url = urls.find((raw) => {
    try {
      const parsed = new URL(raw)
      return !parsed.username && !parsed.password && !parsed.hash
        && AUTH_ENDPOINTS[agent].includes(parsed.origin + parsed.pathname)
    } catch {
      return false
    }
  })
  const deviceCode = agent === 'codex' ? plain.match(/\b[A-Z0-9]{4,6}-[A-Z0-9]{4,6}\b/)?.[0] : undefined
  const acceptsCode = agent !== 'codex' && /paste (?:the )?(?:authorization )?code/i.test(plain)
  return { url, deviceCode, acceptsCode }
}

type Install = typeof installAgent
type Login = (agent: OnboardingAgent, cli: string, profile: OnboardingProfile) => ChildProcessWithoutNullStreams

function launchVendorLogin(agent: OnboardingAgent, cli: string, profile: OnboardingProfile) {
  return spawn(cli, VENDOR_LOGIN[agent], {
    cwd: homedir(),
    env: {
      ...vendorEnvironment(),
      PATH: profile.path,
      ...(profile.caFile === undefined ? {} : { SSL_CERT_FILE: profile.caFile }),
      ...(process.platform === 'win32' ? {} : { BROWSER: '/bin/false' }),
      NO_COLOR: '1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
}

interface Attempt {
  session: string
  controller: AbortController
  timer: ReturnType<typeof setTimeout>
  child?: ChildProcessWithoutNullStreams
  cli?: string
  view: OnboardingView
}

function stop(child: ChildProcessWithoutNullStreams | undefined) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  child.stdin.destroy()
  child.kill()
  const timer = setTimeout(() => child.kill('SIGKILL'), 2000)
  timer.unref()
  child.once('close', () => clearTimeout(timer))
}

export class AgentOnboarding {
  onLoggedIn?: (agent: OnboardingAgent) => void
  private readonly attempts = new Map<OnboardingAgent, Attempt>()

  private readonly install: Install
  private readonly login: Login
  private readonly duration: number
  private readonly checkClaude: typeof claudeLoggedIn

  constructor(
    install: Install = installAgent,
    login: Login = launchVendorLogin,
    duration = TIMEOUT,
    checkClaude: typeof claudeLoggedIn = claudeLoggedIn,
  ) {
    this.install = install
    this.login = login
    this.duration = duration
    this.checkClaude = checkClaude
  }

  execute(session: string, agent: OnboardingAgent, action: OnboardingAction, id?: string, code?: string) {
    const attempt = this.attempts.get(agent)
    if (action === 'prepare') {
      if (attempt && ['installing', 'starting-login', 'authorize', 'verifying'].includes(attempt.view.phase))
        return attempt.session === session ? { ...attempt.view } : null
      if (attempt) this.finish(attempt, 'cancelled')
      return this.prepare(session, agent)
    }
    if (!attempt || attempt.session !== session || attempt.view.id !== id) return null
    if (action === 'cancel') this.finish(attempt, 'cancelled')
    if (action === 'login' && attempt.view.phase === 'prepared') this.beginLogin(agent, attempt)
    if (action === 'code') {
      if (attempt.view.phase !== 'authorize' || !attempt.view.acceptsCode || !attempt.child ||
          !code || code.length > 4096 || /[\x00-\x20\x7f]/.test(code)) return null
      attempt.view = { id: attempt.view.id, phase: 'verifying' }
      attempt.child.stdin.end(code + '\n')
    }
    return { ...attempt.view }
  }

  dispose() {
    for (const attempt of this.attempts.values()) this.finish(attempt, 'cancelled')
    this.attempts.clear()
  }

  private prepare(session: string, agent: OnboardingAgent): OnboardingView {
    const controller = new AbortController()
    const attempt: Attempt = {
      session, controller,
      timer: setTimeout(() => this.finish(attempt, 'expired'), this.duration),
      view: { id: randomUUID(), phase: 'installing' },
    }
    attempt.timer.unref()
    this.attempts.set(agent, attempt)
    void this.install(agent, controller.signal).then(
      ({ cli, profile }) => {
        if (controller.signal.aborted) return
        attempt.cli = cli
        attempt.view = { id: attempt.view.id, phase: 'prepared', profile }
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        const kind = error instanceof UnsupportedHost ? 'unsupported-host'
          : error instanceof AuthCheckFailed ? 'auth-check-failed' : 'install-failed'
        this.finish(attempt, 'failed', kind)
      },
    )
    return { ...attempt.view }
  }

  private beginLogin(agent: OnboardingAgent, attempt: Attempt) {
    const { cli, view: { profile } } = attempt
    if (!cli || !profile) return
    clearTimeout(attempt.timer)
    const expiresAt = Date.now() + this.duration
    attempt.timer = setTimeout(() => this.finish(attempt, 'expired'), this.duration)
    attempt.timer.unref()
    attempt.view = { id: attempt.view.id, phase: 'starting-login' }
    let child: ChildProcessWithoutNullStreams
    try {
      child = this.login(agent, cli, profile)
    } catch {
      this.finish(attempt, 'failed', 'login-failed')
      return
    }
    attempt.child = child
    // The process output may contain credentials. Extract only allowlisted values, never relay or log the raw text.
    let url: string | undefined, deviceCode: string | undefined, acceptsCode = false, rejected = false
    for (const stream of [child.stdout, child.stderr]) {
      let buffer = ''
      stream.setEncoding('utf8').on('data', (chunk: string) => {
        buffer = (buffer + chunk).slice(-16_384)
        rejected ||= /\b403\s+forbidden\b|\b(?:http|status(?: code)?)\s*[:=]?\s*403\b/i.test(buffer)
        if (attempt.view.phase !== 'starting-login') return
        const details = loginDetails(agent, buffer)
        url ??= details.url
        deviceCode ??= details.deviceCode
        acceptsCode ||= details.acceptsCode
        if (url && (acceptsCode || deviceCode)) {
          attempt.view = {
            id: attempt.view.id,
            phase: 'authorize',
            expiresAt,
            url,
            ...(deviceCode ? { deviceCode } : {}),
            ...(acceptsCode ? { acceptsCode: true } : {}),
          }
        }
      })
      stream.on('error', () => {})
    }
    child.stdin.on('error', () => {})
    child.once('error', () => {
      if (!attempt.controller.signal.aborted) this.finish(attempt, 'failed', 'login-failed')
    })
    child.once('close', (code) => {
      if (attempt.controller.signal.aborted) return
      if (code !== 0) {
        this.finish(attempt, 'failed', rejected ? 'login-rejected' : 'login-failed')
        return
      }
      if (agent !== 'claude') {
        this.onLoggedIn?.(agent)
        this.finish(attempt, 'logged-in')
        return
      }
      attempt.view = { id: attempt.view.id, phase: 'verifying' }
      void this.confirmClaude(attempt, cli, profile)
    })
  }

  private async confirmClaude(attempt: Attempt, cli: string, profile: OnboardingProfile) {
    try {
      const loggedIn = await this.checkClaude(cli, profile, attempt.controller.signal)
      if (!attempt.controller.signal.aborted)
        loggedIn ? this.finish(attempt, 'logged-in') : this.finish(attempt, 'failed', 'login-failed')
    } catch {
      if (!attempt.controller.signal.aborted) this.finish(attempt, 'failed', 'auth-check-failed')
    }
  }

  private finish(attempt: Attempt, phase: OnboardingView['phase'], error?: OnboardingView['error']) {
    clearTimeout(attempt.timer)
    attempt.controller.abort()
    stop(attempt.child)
    delete attempt.child
    delete attempt.cli
    attempt.view = { id: attempt.view.id, phase, ...(error ? { error } : {}) }
  }
}
