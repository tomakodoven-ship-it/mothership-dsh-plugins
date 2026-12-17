import { createElement as h, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Button,
  IconChevronRightOutlineRegular,
  IconChevronDownOutlineRegular,
  IconCheckOutlineMedium,
  IconClockOutlineRegular,
  IconCloseOutlineRegular,
  IconWarningOutlineRegular,
  Toast,
  IconLinkOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { ONBOARDING_AGENTS, ONBOARDING_CATALOG_IDS, isOnboardingAgent } from '../../onboarding/contract.ts'
import type { LoginState, OnboardingProfile, OnboardingAction, OnboardingAgent, OnboardingView } from '../../onboarding/contract.ts'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { HostObservable, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { AcpRemoteLike } from '../data/acp-remote.ts'
import type { AcpPanelController } from '../data/controller.ts'
import { draftFromCatalogEntry } from '../data/logic.ts'

import { selectedAgentProvider } from './composer-provider.ts'
import { AgentMark, Authorization, Progress, vendors } from './connection-ui.ts'
import css from './MothershipOnboarding.module.css'

class ConnectionError extends Error {}
const autoFocus = { 'data-modal-autofocus': '' }
const agents = Object.keys(ONBOARDING_AGENTS).filter(isOnboardingAgent)
const activePhases = new Set(['installing', 'starting-login', 'authorize', 'verifying'])

const copy = {
  zh: {
    intro: '选择要在本会话使用的 Agent，缺少的组件会自动安装。',
    introHistory: '选择其他 Agent 后，可以新建空白会话，或交接当前对话。',
    signIn: '待登录',
    signedIn: '已登录',
    checkLogin: '检查中',
    unknown: '检查失败',
    notInstalled: '未安装',
    chooser: '选择 Agent',
    switching: '正在切换会话模型…',
    unconfirmed: '会话还未确认切换，请稍后重试。',
    currentReady: '当前会话正在使用',
    current: '当前使用',
    pending: '待授权',
    resume: '继续授权',
    connecting: '连接中',
    attention: '需处理',
    workingHint: '首次安装可能需要几分钟，可以先收起窗口。',
    checkHint: '已有登录会自动复用。',
    retryTitle: '连接未完成',
    authCheck: '无法确认账号的登录状态，请重试。',
    close: '关闭',
    background: '收起',
    back: '换一个 Agent',
    cancel: '取消连接',
    retry: '重试连接',
    recheck: '重新检查',
    install: '正在准备所需组件…',
    check: '正在确认连接…',
    startLogin: '正在获取授权链接…',
    verify: '正在确认授权…',
    selected: '已切换到',
    modelUnavailable: '模型列表还在加载，请重新检查。',
    useAgent: '重新切换',
    busy: '会话正在处理任务，空闲后可以重试。',
    manualLogin: '重新登录',
    probeFailed: 'Agent 尚未就绪。可以重新检查，或重新登录。',
    configureFailed: '保存 Agent 设置失败，请重试。',
    requestFailed: '暂时无法连接，请重试。',
    denied: '当前会话没有权限连接 Agent。',
    concurrent: '这个 Agent 正在另一个会话连接。请在那里完成或取消后再重试。',
    polling: '暂时无法读取进度，正在重试。',
    unsupported: '当前工作台不支持自动安装此 Agent。',
    installFailed: '组件安装失败，请重试。',
    loginFailed: '授权未完成，请重试。',
    loginRejected: '厂商拒绝了此次授权请求（HTTP 403）。请检查账号和服务可用地区。',
    expired: '连接请求已过期，请重新连接。',
    cancelled: '已取消连接。',
  },
  en: {
    intro: 'Choose an agent for this chat. Missing components install automatically.',
    introHistory: 'Choose another agent to start a new conversation or hand off this one.',
    signIn: 'Sign in',
    signedIn: 'Signed in',
    checkLogin: 'Checking',
    unknown: 'Check status',
    notInstalled: 'Not installed',
    chooser: 'Choose an agent',
    switching: 'Switching the conversation model…',
    unconfirmed: 'The switch hasn’t been confirmed. Try again shortly.',
    currentReady: 'Already using',
    current: 'In use',
    pending: 'Sign in',
    resume: 'Continue',
    connecting: 'Connecting',
    attention: 'Needs attention',
    workingHint: 'First-time setup can take a few minutes. You can hide this window.',
    checkHint: 'We’ll reuse your sign-in if available.',
    retryTitle: 'Connection incomplete',
    authCheck: 'Couldn’t check your sign-in status. Try again.',
    close: 'Close',
    background: 'Hide',
    back: 'Choose another agent',
    cancel: 'Cancel connection',
    retry: 'Retry connection',
    recheck: 'Check again',
    install: 'Checking and installing required components…',
    check: 'Checking the connection…',
    startLogin: 'Getting your authorization link…',
    verify: 'Confirming authorization…',
    selected: 'Switched to',
    modelUnavailable: 'The model list is still loading. Check again shortly.',
    useAgent: 'Retry switch',
    busy: 'The conversation is busy. Try again when it is idle.',
    manualLogin: 'Sign in again',
    probeFailed: 'The agent isn’t ready. Check again or sign in again.',
    configureFailed: 'Couldn’t save the agent settings. Try again.',
    requestFailed: 'Couldn’t connect. Try again.',
    denied: 'This conversation does not have permission to connect an agent.',
    concurrent: 'This agent is connecting in another conversation. Finish or cancel it there, then try again.',
    polling: 'Couldn’t read progress. Retrying…',
    unsupported: 'This workbench cannot install this agent automatically.',
    installFailed: 'Couldn’t install the required components. Try again.',
    loginFailed: 'Authorization did not complete. Try again.',
    loginRejected: 'The provider declined this authorization request (HTTP 403). Check your account and supported regions.',
    expired: 'This connection request expired. Connect again.',
    cancelled: 'Connection cancelled.',
  },
} as const

interface Props {
  directory: HostObservable<ModelDirectoryState>
  sessionId: string
  language: keyof typeof copy
  remote: AcpRemoteLike
  panel: AcpPanelController
  offerSwitch: (target: { provider: string; model: string }) => Promise<boolean>
  hasAgent: (id: string) => boolean
}

type Setup = { readonly agent: OnboardingAgent; readonly view?: OnboardingView; readonly profile?: OnboardingProfile; readonly verified?: true }
type ConnectionAction = (setup: Setup) => Promise<void>

export function AgentOnboarding({
  useSessions, useProjection, useRemoteAccess, useWorkspaces,
  ...props
}: Props & Pick<PropsRuntime<'conversation.input.left'>, 'useSessions' | 'useProjection' | 'useRemoteAccess' | 'useWorkspaces'>) {
  const hasHistory = useSessions((list) => list.byId[props.sessionId as keyof typeof list.byId]?.blank === false)
  const inWorkspace = useWorkspaces(list =>
    list.items.some(item => item.sessionIds.some(id => id === props.sessionId)))
  const projection = useProjection('modelSelection')
  // Observe the same model directory as the native picker without starting another catalog request.
  const directory = useSyncExternalStore(props.directory.subscribe, props.directory.getSnapshot)
  const provider = selectedAgentProvider(projection, directory.routable ? directory.current?.provider : undefined)
  const current = agents.find(agent => provider === 'acp-' + ONBOARDING_CATALOG_IDS[agent])
  const canManage = useRemoteAccess('settings/mutate')
  if (!canManage || (!hasHistory && !inWorkspace)) return null
  return h(AgentConnection, { ...props, hasHistory, current, key: props.sessionId })
}

function AgentConnection({
  sessionId, language, remote, panel, hasAgent, hasHistory, offerSwitch, current: currentAgent,
}: Props & { hasHistory: boolean; current: OnboardingAgent | undefined }) {
  const labels = copy[language]
  const [open, setOpen] = useState(false)
  const [setup, setSetup] = useState<Setup>()
  const [selected, setSelected] = useState<string>()
  const [logins, setLogins] = useState<Partial<Record<OnboardingAgent, LoginState>>>({})
  const checks = useRef(new Map<OnboardingAgent, { read: Promise<LoginState>; until: number }>())
  const [switching, setSwitching] = useState<OnboardingAgent>()
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [notifyLogin, setNotifyLogin] = useState(false)
  const [pollingInterrupted, setPollingInterrupted] = useState(false)
  const [mayLogIn, setMayLogIn] = useState(false)
  const revision = useRef(0)
  const confirming = useRef<string>()
  const view = setup?.view
  const name = setup && ONBOARDING_AGENTS[setup.agent]
  const pending = view !== undefined && activePhases.has(view.phase)
  const ongoing = working || pending || !!switching
  const needsAuth = view?.phase === 'authorize'
  const dismissLabel = ongoing ? labels.background : labels.close

  async function request(agent: OnboardingAgent, action: OnboardingAction, id?: string, value?: string): Promise<OnboardingView> {
    const response = await remote.onboardAgent(sessionId, agent, action, id, value)
    if (!response.ok)
      throw new ConnectionError(response.error.code === 'dsh-acp/user-rejected' ? labels.denied : labels.requestFailed)
    if (response.value === null && id && action !== 'code') return { id, phase: 'expired' } as const
    if (response.value === null)
      throw new ConnectionError(action === 'prepare' ? labels.concurrent : labels.requestFailed)
    return response.value
  }

  function run(target: Setup, task: ConnectionAction) {
    ++revision.current
    setWorking(true)
    setError('')
    setPollingInterrupted(false)
    void task(target).catch((cause: unknown) => {
      setError(cause instanceof ConnectionError ? cause.message : labels.requestFailed)
    }).finally(() => setWorking(false))
  }

  // The picker and its click handler share one status read. Never reuse it across login attempts.
  function readLogin(agent: OnboardingAgent): Promise<LoginState> {
    const recent = checks.current.get(agent)
    if (recent && recent.until > Date.now()) return recent.read
    const read = remote.agentLoginState(sessionId, agent)
      .then<LoginState>(result => result.ok ? result.value : 'unknown')
      .catch(() => 'unknown' as const)
    const record = { read, until: Infinity }
    checks.current.set(agent, record)
    void read.then(state => { record.until = state === 'unknown' ? 0 : Date.now() + 10000 })
    return read
  }

  const picking = open && !setup
  useEffect(() => {
    if (!picking) return
    let active = true
    setLogins(previous => Object.fromEntries(agents
      .filter(agent => (checks.current.get(agent)?.until ?? 0) > Date.now() && previous[agent])
      .map(agent => [agent, previous[agent]])))
    for (const agent of agents) {
      void readLogin(agent).then(state => {
        if (active) setLogins(previous => ({ ...previous, [agent]: state }))
      })
    }
    return () => { active = false }
  }, [picking, sessionId])

  useEffect(() => {
    if (!switching) return
    if (currentAgent === switching) {
      setSelected(labels.selected + ' ' + ONBOARDING_AGENTS[switching])
      setSwitching(undefined)
      setSetup(undefined)
      setOpen(false)
      return
    }
    const timer = setTimeout(() => {
      setSwitching(undefined)
      setError(labels.unconfirmed)
    }, 10000)
    return () => clearTimeout(timer)
  }, [currentAgent, switching, labels])

  async function routeModel(agent: OnboardingAgent) {
    const result = await remote.onboardingModel(sessionId, agent)
    if (!result.ok) throw new ConnectionError(labels.requestFailed)
    return result.value
  }

  async function useAgent(target: Setup, verifiedModel?: string) {
    if (currentAgent === target.agent) {
      setSelected(labels.currentReady + ' ' + ONBOARDING_AGENTS[target.agent])
      setSetup(undefined)
      setOpen(false)
      return
    }
    setSetup({ agent: target.agent, verified: true })
    const provider = 'acp-' + ONBOARDING_CATALOG_IDS[target.agent]
    const model = verifiedModel ?? await routeModel(target.agent)
    if (!model) throw new ConnectionError(labels.modelUnavailable)
    if (hasHistory) {
      // The original conversation retains its Agent. The coordinator owns the
      // decision, cancellation and destination, just as in the native picker.
      if (!await offerSwitch({ provider, model })) throw new ConnectionError(labels.unconfirmed)
      setSetup(undefined)
      setOpen(false)
      return
    }
    const response = await remote.selectBlankSessionModel(sessionId, { provider, model })
    if (!response.ok)
      throw new ConnectionError(response.error.code === 'session/agent-busy' ? labels.busy : labels.requestFailed)
    setSwitching(target.agent)
  }

  async function begin(target: Setup) {
    const profileId = ONBOARDING_CATALOG_IDS[target.agent]
    setSetup({ agent: target.agent })
    setMayLogIn(false)
    if (hasAgent(profileId) && await readLogin(target.agent) === 'signed-in') {
      const model = await routeModel(target.agent)
      if (model) return useAgent({ agent: target.agent }, model)
    }
    checks.current.delete(target.agent)
    setSetup({ agent: target.agent, view: await request(target.agent, 'prepare') })
  }

  async function login(target: Setup) {
    const profile = target.view?.profile
    if (!target.view || !profile) throw new ConnectionError(labels.configureFailed)
    checks.current.delete(target.agent)
    setSetup({ agent: target.agent, profile, view: await request(target.agent, 'login', target.view.id) })
  }

  async function confirm(target: Setup) {
    const { agent, view } = target
    if (!view) return
    setMayLogIn(false)
    const profileId = ONBOARDING_CATALOG_IDS[agent]
    const profile = view.profile ?? target.profile
    // A cancelled sign-in must not create a selectable but unauthenticated provider.
    if (view.phase === 'prepared' && profile?.loginRequired) return login(target)
    if (view.phase === 'logged-in') {
      checks.current.delete(agent)
      if (await readLogin(agent) !== 'signed-in') throw new ConnectionError(labels.authCheck)
      // A browser reload may have rejoined a pending login without its original profile.
      if (!profile) return begin({ agent })
    }
    if (profile) {
      const draft = draftFromCatalogEntry(profileId)
      if (!draft) throw new ConnectionError(labels.configureFailed)
      const failure = await panel.saveAgent(hasAgent(profileId) ? profileId : undefined, {
        ...draft,
        id: profileId,
        name: ONBOARDING_AGENTS[agent],
        command: profile.command,
        argsText: profile.args.join('\n'),
        envText: [
          `PATH=${profile.path}`,
          ...(profile.caFile ? [`SSL_CERT_FILE=${profile.caFile}`] : []),
          ...(profile.codexPath ? [`CODEX_PATH=${profile.codexPath}`] : []),
        ].join('\n'),
        loginHint: '',
      }, { checkAfterSave: false })
      if (failure !== undefined) throw new ConnectionError(labels.configureFailed)
    }
    const model = await routeModel(agent)
    if (model) return useAgent(target, model)
    // Only the failure path needs detailed health diagnostics and a forced recheck.
    const ready = await remote.health({ recheck: true, agentId: profileId })
    if (!ready.ok) throw new ConnectionError(labels.requestFailed)
    const status = ready.value.providers[0]?.state
    if (status === 'auth-required') {
      if (view.phase === 'prepared') return login(target)
      throw new ConnectionError(labels.loginFailed)
    }
    if (status !== 'ready') {
      setMayLogIn(view.phase === 'prepared')
      throw new ConnectionError(labels.probeFailed)
    }
    await useAgent(target)
  }

  useEffect(() => {
    if (!setup || !view || !pending || working) return
    const target = setup
    const current = view
    const generation = revision.current
    let active = true
    let timer: ReturnType<typeof setTimeout>
    let inFlight = false
    const resume = () => {
      if (!document.hidden && !inFlight && active) {
        clearTimeout(timer)
        void poll()
      }
    }
    async function poll() {
      inFlight = true
      try {
        const next = await request(target.agent, 'status', current.id)
        if (!active || generation !== revision.current) return
        setPollingInterrupted(false)
        if (next.phase !== current.phase || next.url !== current.url || next.deviceCode !== current.deviceCode ||
            next.acceptsCode !== current.acceptsCode || next.error !== current.error) {
          setError('')
          if (next.phase === 'authorize') setNotifyLogin(true)
          setSetup({ ...target, view: next })
          return
        }
        const transition = current.phase === 'starting-login' || current.phase === 'verifying'
        timer = setTimeout(poll, transition ? 450 : 1100)
      } catch (cause) {
        if (!active || generation !== revision.current) return
        if (cause instanceof Error && cause.message === labels.denied) {
          setSetup({ agent: target.agent })
          setError(labels.denied)
          return
        }
        setPollingInterrupted(true)
        timer = setTimeout(poll, 2200)
      } finally {
        inFlight = false
      }
    }
    document.addEventListener('visibilitychange', resume)
    timer = setTimeout(poll, current.phase === 'authorize' ? 650 : 200)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', resume)
      clearTimeout(timer)
    }
  }, [setup, view, pending, working])

  useEffect(() => {
    if (!setup || !view || (view.phase !== 'prepared' && view.phase !== 'logged-in')) return
    const signature = `${view.id}/${view.phase}`
    if (confirming.current === signature) return
    confirming.current = signature
    run(setup, confirm)
  }, [setup, view])

  useEffect(() => {
    if (open || !needsAuth) setNotifyLogin(false)
  }, [open, needsAuth, notifyLogin])

  const cancelled = view?.phase === 'cancelled'
  const failed = !!error || view?.phase === 'expired' || view?.phase === 'failed'
  const step = setup?.verified || view?.phase === 'logged-in' || view?.phase === 'verifying' ? 2
    : needsAuth || view?.phase === 'starting-login' || view?.error === 'login-failed' || view?.error === 'login-rejected' ||
      view?.error === 'auth-check-failed' || view?.phase === 'expired' ? 1 : 0
  const message = error || (view?.phase === 'expired' ? labels.expired
    : view?.error === 'unsupported-host' ? labels.unsupported
    : view?.error === 'install-failed' ? labels.installFailed
    : view?.error === 'login-rejected' ? labels.loginRejected
    : view?.error === 'auth-check-failed' ? labels.authCheck : labels.loginFailed)
  const status = (switching || setup?.verified) ? labels.switching : view?.phase === 'starting-login' ? labels.startLogin
    : view?.phase === 'verifying' ? labels.verify
    : view?.phase === 'installing' ? labels.install : labels.check
  const recheck = view?.phase === 'prepared' || view?.phase === 'logged-in'
  const recovery = setup?.verified ? useAgent : recheck ? confirm : begin
  const reset = () => {
    setSetup(undefined)
    setError('')
    setMayLogIn(false)
    setPollingInterrupted(false)
  }
  const dismiss = () => {
    setOpen(false)
    if (cancelled) reset()
  }
  const action = failed || cancelled ? labels.attention
    : needsAuth ? labels.pending : labels.connecting
  const harness = currentAgent && ONBOARDING_AGENTS[currentAgent]
  const entryLabel = setup ? name + ' · ' + action : harness ? harness + ' · ' + labels.chooser : labels.chooser
  const title = name ?? labels.chooser
  const content = useRef<HTMLDivElement>(null)
  // A removed action can leave keyboard focus on the page behind the modal.
  useEffect(() => {
    const node = content.current
    if (!open || !node) return
    const focused = node.ownerDocument.activeElement
    if (focused !== node && focused !== node.ownerDocument.body) return
    const control = node.querySelector<HTMLElement>('[data-modal-autofocus]') ?? node
    control.focus({ preventScroll: true })
  }, [open, setup, failed])

  const picker = picking && h('div', { className: css.picker },
    h('p', { className: css.hint }, hasHistory ? labels.introHistory : labels.intro),
    h('div', { className: css.choices }, agents.map((agent, index) => {
      const current = currentAgent === agent
      const login = logins[agent]
      const loginLabel = !login ? labels.checkLogin : {
        'signed-in': labels.signedIn, 'signed-out': labels.signIn,
        'not-installed': labels.notInstalled, unknown: labels.unknown,
      }[login]
      return h('button', {
        type: 'button', className: css.choice, key: agent,
        ...(index === 0 ? { 'data-modal-autofocus': '' } : {}),
        onClick: () => {
          // Re-selecting the session's current route is a no-op, not a new handshake.
          if (current && login === 'signed-in') {
            setOpen(false)
            return
          }
          run({ agent }, begin)
        },
      },
      h(AgentMark, { agent }),
      h('span', { className: css.choiceText },
        h('strong', null, ONBOARDING_AGENTS[agent]), h('span', { className: css.caption },
          vendors[agent], current ? ' · ' + labels.current : '')),
      h('span', { className: css.badge, 'data-current': login === 'signed-in', 'data-login': login }, loginLabel),
      current ? h(IconCheckOutlineMedium, { size: 16 }) : h(IconChevronRightOutlineRegular, { size: 16 }))
    })))

  const body = setup && h('div', { className: css.body },
    !cancelled && h(Progress, { language, step, failed: failed && !pending }),
    needsAuth && view ? h(Authorization, {
      key: view.id, language, view, working,
      submit: (value) => run(setup, async ({ agent }) => {
        setSetup({ ...setup, view: await request(agent, 'code', view.id, value) })
      }),
    }) : h('div', { className: css.notice, 'data-tone': failed ? 'error' : 'normal',
      role: failed ? 'alert' : 'status' },
      failed ? h(IconWarningOutlineRegular, { size: 20 })
        : cancelled ? h(IconClockOutlineRegular, { size: 20 })
        : h('span', { className: css.spinner, 'aria-hidden': true }),
      h('div', null,
        h('strong', null, failed ? labels.retryTitle : cancelled ? labels.cancelled : status),
        !cancelled && h('p', { className: css.hint },
          failed ? message : view?.phase === 'installing' ? labels.workingHint : labels.checkHint))),
    needsAuth && error && h('p', { className: css.error, role: 'alert' }, error),
    pollingInterrupted && h('p', { className: css.caption, role: 'status' }, labels.polling),
    h('div', { className: css.footer },
      ongoing ? h(Button, {
        variant: 'ghost', disabled: !pending || working,
        onClick: () => run(setup, async ({ agent }) => setSetup({ agent, view: await request(agent, 'cancel', view!.id) })),
      }, labels.cancel) : h(Button, { variant: 'ghost', onClick: reset }, labels.back),
      mayLogIn && view?.phase === 'prepared' && !working &&
        h(Button, { variant: 'outline', onClick: () => run(setup, login) }, labels.manualLogin),
      ongoing ? h(Button, { variant: 'outline', onClick: dismiss }, labels.background)
        : view?.error !== 'unsupported-host' && h(Button, {
          variant: 'primary', ...autoFocus, onClick: () => run(setup, recovery),
        }, setup.verified ? labels.useAgent : recheck ? labels.recheck : labels.retry)))

  const entryIcon = failed ? IconWarningOutlineRegular
    : needsAuth ? IconClockOutlineRegular : IconLinkOutlineRegular
  return h('div', { className: css.dock, 'data-mothership-acp-onboarding': true },
    h(Button, {
      variant: 'toolbar', size: 'sm', className: css.entry, title: entryLabel, 'aria-label': entryLabel,
      'aria-haspopup': 'dialog', 'aria-expanded': open, onClick: () => setOpen(true),
      ...{ 'data-state': failed ? 'failed' : needsAuth ? 'auth' : ongoing ? 'busy' : 'idle' },
      icon: ongoing && !needsAuth ? h('span', { className: css.spinner })
        : !setup && currentAgent ? h(AgentMark, { agent: currentAgent }) : h(entryIcon, { size: 15 }),
    }, h('span', { className: css.entryText }, setup ? action : harness ?? labels.chooser),
    !setup && h(IconChevronDownOutlineRegular, { size: 12 })),
    !open && setup && h('span', { className: css.srOnly, role: 'status' }, entryLabel),
    !open && needsAuth && notifyLogin && h(Toast, {
      text: entryLabel, icon: h(IconClockOutlineRegular, { size: 16 }),
      actions: [{ label: labels.resume, prefix: ' ', onClick: () => setOpen(true) }],
      onDone: () => setNotifyLogin(false),
    }),
    selected && h(Toast, { tone: 'success', text: selected, onDone: () => setSelected(undefined) }),
    h(Modal, {
      open, onClose: dismiss, title, headless: true,
      ...(css.dialog === undefined ? {} : { className: css.dialog }),
    }, h('div', { ref: content, tabIndex: -1, className: css.content },
      h('div', { className: css.header },
        setup && h(AgentMark, { agent: setup.agent }),
        h('h2', null, title),
        h(Button, { size: 'sm', className: css.close, 'aria-label': dismissLabel, title: dismissLabel, onClick: dismiss },
          h(IconCloseOutlineRegular, { size: 16 }))),
      setup ? body : picker)),
  )
}
