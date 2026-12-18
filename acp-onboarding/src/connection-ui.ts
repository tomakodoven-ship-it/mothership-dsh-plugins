import { createElement as h, useEffect, useRef, useState } from 'react'
import {
  Button,
  IconCheckOutlineMedium,
  IconChevronRightOutlineRegular,
  IconUserOutlineRegular,
  IconGlobeOutlineRegular,
  IconCodeOutlineRegular,
  IconRefreshOutlineRegular,
  IconEyeOutlineRegular,
  IconEyeOffOutlineRegular,
  IconClockOutlineRegular,
  IconCopyOutlineRegular,
  IconLinkOutlineRegular,
  IconWarningOutlineRegular,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { invalidField, canReuse } from '../../onboarding/contract.ts'
import type { ApiInput, InvalidField, LoginState, OnboardingAgent, OnboardingView } from '../../onboarding/contract.ts'
import { agentIcons } from './agent-icons.ts'
import css from './MothershipOnboarding.module.css'

type Language = 'zh' | 'en'

export function AgentMark({ agent }: { agent: OnboardingAgent }) {
  return h('img', {
    className: css.mark, 'data-agent': agent, src: agentIcons[agent],
    width: 38, height: 38, alt: '', draggable: false, 'aria-hidden': true,
  })
}

export function Progress({ language, step, failed }: { language: Language; step: number; failed: boolean }) {
  const titles = language === 'zh' ? ['准备环境', '连接方式', '切换会话'] : ['Set up', 'Connect', 'Switch']
  return h('ol', { className: css.steps }, titles.map((title, index) => {
    const state = index < step ? 'done' : index > step ? 'next' : failed ? 'failed' : 'current'
    return h('li', { key: title, 'data-state': state, 'aria-current': index === step ? 'step' : undefined },
      h('span', { className: css.number, 'aria-hidden': true },
        state === 'done' ? h(IconCheckOutlineMedium, { size: 14 }) : state === 'failed' ? '!' : index + 1),
      title)
  }))
}

function TimeLeft({ expiresAt, language }: { expiresAt: number; language: Language }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  return h('span', { className: css.time, role: 'timer', 'data-urgent': seconds <= 60 },
    h(IconClockOutlineRegular, { size: 14 }), language === 'zh' ? '剩余 ' : 'Time left ',
    Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'))
}

const authLabels = {
  zh: {
    device: '在 OpenAI 授权页粘贴设备码，完成后这里会自动连接。',
    code: '在新标签页登录，复制授权码后回到这里粘贴。',
    deviceCode: '设备码', copy: '复制', copied: '已复制', copyFailed: '请选中设备码，手动复制后再去授权。',
    open: '打开授权页', copyOpen: '复制设备码并前往授权', reopen: '重新打开授权页',
    pending: '等待授权', codeTitle: '授权码', placeholder: '粘贴授权码', submit: '连接',
    invalid: '请粘贴完整的授权码，不要包含空格或换行。',
    privacy: '授权码仅用于本次登录，不会进入聊天记录。',
  },
  en: {
    device: 'Paste this code on the OpenAI page. We’ll connect automatically after you sign in.',
    code: 'Sign in in a new tab, then copy the authorization code and paste it here.',
    deviceCode: 'Device code', copy: 'Copy', copied: 'Copied', copyFailed: 'Select and copy the device code manually before signing in.',
    open: 'Open sign-in page', copyOpen: 'Copy code and sign in', reopen: 'Reopen sign-in page',
    pending: 'Waiting for sign-in', codeTitle: 'Authorization code', placeholder: 'Paste authorization code', submit: 'Connect',
    invalid: 'Paste a complete code without spaces or line breaks.',
    privacy: 'The code is only used for sign-in and stays out of chat history.',
  },
}

interface AuthProps {
  language: Language
  view: OnboardingView
  working: boolean
  submit: (value: string) => void
}

export function Authorization({ language, view, working, submit }: AuthProps) {
  const labels = authLabels[language]
  const [copied, setCopied] = useState<boolean>()
  const [opened, setOpened] = useState(false)
  const [valid, setValid] = useState<boolean>()
  const input = useRef<HTMLInputElement>(null)
  const link = useRef<HTMLAnchorElement>(null)
  const { deviceCode, url } = view
  useEffect(() => {
    const anchor = link.current
    if (!anchor) return
    const doc = anchor.ownerDocument
    if (doc.hasFocus() && doc.activeElement === doc.body) anchor.focus({ preventScroll: true })
  }, [])
  if (!url) return null
  const copyCode = () => {
    if (deviceCode) void writeClipboard(deviceCode).then(setCopied, () => setCopied(false))
  }
  // Keep the browser's native new-tab behavior, even when clipboard permissions are denied.
  const autoCopy = deviceCode && copied === undefined
  return h('div', { className: css.authorization },
    h('div', { className: css.authTitle },
      h('strong', { role: 'status' }, labels.pending),
      view.expiresAt && h(TimeLeft, { language, expiresAt: view.expiresAt })),
    h('p', { className: css.hint }, deviceCode ? labels.device : labels.code),
    deviceCode && h('div', { className: css.device },
      h('code', { 'aria-label': labels.deviceCode }, deviceCode),
      h(Button, { size: 'sm', variant: 'outline', onClick: copyCode },
        h(copied ? IconCheckOutlineMedium : IconCopyOutlineRegular, { size: 14 }),
        h('span', { role: 'status' }, copied ? labels.copied : labels.copy))),
    copied === false && h('p', { className: css.error, role: 'alert' }, labels.copyFailed),
    h('a', {
      ref: link, className: css.authLink, href: url, target: '_blank', rel: 'noreferrer noopener',
      'data-modal-autofocus': '', 'data-primary': !!deviceCode,
      onClick: () => {
        if (autoCopy) copyCode()
        setOpened(true)
        input.current?.focus({ preventScroll: true })
      },
    }, autoCopy ? labels.copyOpen : opened ? labels.reopen : labels.open, h(IconLinkOutlineRegular, { size: 15 })),
    view.acceptsCode && h('form', {
      className: css.codeForm,
      onSubmit: (event: { preventDefault(): void; stopPropagation(): void }) => {
        event.preventDefault()
        event.stopPropagation()
        const value = input.current?.value.trim()
        if (working || !value || !valid) return
        submit(value)
      },
    },
    h('label', { className: css.codeLabel }, labels.codeTitle, h('input', {
      ref: input, type: 'password', required: true, autoComplete: 'off', spellCheck: false,
      disabled: working, placeholder: labels.placeholder, 'aria-invalid': valid === false,
      onChange: (event: { currentTarget: HTMLInputElement }) => {
        const value = event.currentTarget.value.trim()
        setValid(value ? value.length <= 4096 && !/[\x00-\x20\x7f]/.test(value) : undefined)
      },
      onPaste: (event: { stopPropagation(): void }) => event.stopPropagation(),
    })),
    h(Button, { type: 'submit', variant: 'primary', disabled: working || !valid }, labels.submit),
    valid === false
      ? h('p', { className: css.error, role: 'alert' }, h(IconWarningOutlineRegular, { size: 14 }), labels.invalid)
      : h('p', { className: css.caption }, labels.privacy)),
  )
}

const connectionLabels = {
  zh: {
    account: '官方账号登录', api: '官方 API Key', gateway: '自定义网关',
    reuse: '沿用工作台 CLI', later: '稍后配置', done: '完成', standalone: '默认 CLI 未登录', neutral: '默认 CLI 状态未知', checked: '刚刚检测',
    provider: '使用 CLI 当前的网关和计费方式', local: '使用 CLI 当前的凭据和计费方式',
    ready: 'CLI 已就绪', empty: '未检测到凭据', unknown: '暂时无法确认凭据', recheck: '重新检测',
    agy: '使用工作台的 Google 账号，可能影响其他会话',
    base: '网关地址', model: '模型 ID', key: 'API Key', bearer: '使用 Bearer Token',
    test: '测试并连接', testing: '正在测试…', cancel: '取消测试', back: '返回', current: '当前使用',
    privacy: '密钥保存在当前工作台。测试会发送一条简短消息，可能计费。CLI 可能为标题等任务调用其他模型。',
    route: '换账号或网关后，可新建会话或确认交接摘要。',
    address: '请填写 HTTPS 地址。本机回环地址可使用 HTTP。',
    path: '请去掉地址末尾的请求路径，只保留基础地址。',
    invalidModel: '请填写网关提供的模型 ID，不含空格。', invalidKey: '请输入有效密钥，不含空格或换行。',
    edit: '填写服务商提供的模型 ID', reveal: '显示密钥', hide: '隐藏密钥', destination: '请求地址',
  },
  en: {
    account: 'Sign in with provider', api: 'Official API key', gateway: 'Custom gateway',
    reuse: 'Use workbench CLI', later: 'Set up later', done: 'Done', standalone: 'Default CLI signed out', neutral: 'Default CLI status unknown', checked: 'Just checked',
    provider: 'Use the CLI gateway and billing', local: 'Use the CLI credentials and billing',
    ready: 'CLI ready', empty: 'No credentials found', unknown: 'Unable to check credentials', recheck: 'Check again',
    agy: 'Google sign-in on this host may affect other sessions',
    base: 'Base URL', model: 'Model ID', key: 'API key', bearer: 'Use a bearer token',
    test: 'Test and connect', testing: 'Testing…', cancel: 'Cancel test', back: 'Back', current: 'In use',
    privacy: 'Keys stay on this host. The short test message may incur charges. The CLI may use other models for tasks such as titles.',
    route: 'Start a new session or review the handoff before switching accounts or services.',
    address: 'Use HTTPS or a loopback HTTP address.', path: 'Remove the request path and enter only the base URL.',
    invalidModel: 'Enter a model ID without spaces.', invalidKey: 'Enter a key without spaces or line breaks.',
    edit: 'Model ID from your provider', reveal: 'Show key', hide: 'Hide key', destination: 'Request URL',
  },
}

interface ChoiceProps {
  agent: OnboardingAgent
  language: Language
  saved: { id: string; name: string }[]
  current: string | undefined
  login: LoginState | undefined
  busy: boolean
  testing: boolean
  error: string
  recheck(): Promise<LoginState>
  clearError(): void
  use(id?: string): void
  account(): void
  submit(value: string): void
  cancelTest(): void
  later(): void
  history: boolean
}

export function ConnectionChoices(props: ChoiceProps) {
  const { agent, language, saved, current, login, use, account, submit, later, history, busy, testing, error, clearError } = props
  const t = connectionLabels[language]
  const [mode, setMode] = useState<ApiInput['mode']>()
  const [scanning, setScanning] = useState(false)
  const [checked, setChecked] = useState<LoginState>()
  useEffect(() => {
    if (!checked || canReuse(checked)) return
    const timer = setTimeout(() => setChecked(undefined), 2500)
    return () => clearTimeout(timer)
  }, [checked])
  const detected = checked ?? login
  async function refresh() {
    setScanning(true)
    try { setChecked(await props.recheck()) } finally { setScanning(false) }
  }
  const [invalid, setInvalid] = useState<InvalidField>()
  const [show, setShow] = useState(false)
  const [address, setAddress] = useState('')
  const credential = useRef<HTMLInputElement>(null)
  const tried = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  useEffect(() => {
    if (!busy && !testing) setSubmitting(false)
  }, [busy, testing])
  const gateway = mode === 'gateway'
  const claude = agent === 'claude'
  const agy = agent === 'antigravity'
  const endpoint = claude ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'
  const protocol = claude ? 'Anthropic Messages' : 'OpenAI Responses'
  const path = claude ? '/v1/messages' : '/responses'
  const vendor = claude ? 'api.anthropic.com' : 'api.openai.com'
  const disabled = busy || testing
  function edit(next?: ApiInput['mode']) {
    clearError()
    tried.current = false
    setInvalid(undefined)
    setShow(false)
    setAddress('')
    setMode(next)
  }
  if (mode && !agy) {
    const destination = gateway ? address.trim().replace(/\/+$/, '') : endpoint
    const problem = invalid ? { address: t.address, path: t.path, model: t.invalidModel, key: t.invalidKey }[invalid] : error
    const badAddress = invalid === 'address' || invalid === 'path'
    const validAddress = destination && invalidField({ mode, base: destination, key: 'x', model: 'x' }) === undefined
    return h('form', {
      className: css.authorization, noValidate: true, autoComplete: 'off',
      onInput: () => { setInvalid(undefined); if (error) clearError() },
      onSubmit: (event: { preventDefault(): void; stopPropagation(): void; currentTarget: HTMLFormElement }) => {
        event.preventDefault()
        event.stopPropagation()
        if (disabled) return
        const form = event.currentTarget
        const data = new FormData(form)
        const field = (key: string) => String(data.get(key) ?? '').trim()
        const input: ApiInput = { mode, key: field('credential'), model: field('model'),
          ...(gateway ? { base: field('url'), bearer: data.has('bearer') } : {}) }
        const issue = invalidField(input)
        setInvalid(issue)
        if (issue) {
          const name = issue === 'model' ? 'model' : issue === 'key' ? 'credential' : 'url'
          form.querySelector<HTMLInputElement>('[name="' + name + '"]')?.focus()
          return
        }
        setShow(false)
        tried.current = true
        setSubmitting(true)
        submit(JSON.stringify(input))
      },
    },
      h('div', { className: css.authTitle }, h('strong', null, t[mode]), h('span', { className: css.caption }, protocol)),
      gateway && h('label', { className: css.codeLabel }, t.base,
        h('input', { type: 'url', name: 'url', placeholder: claude ? 'https://example.com' : 'https://example.com/v1', required: true, maxLength: 1024,
          value: address, disabled, 'aria-invalid': badAddress, onChange: (e: { currentTarget: HTMLInputElement }) => {
            if (tried.current && credential.current) credential.current.value = ''
            tried.current = false
            setAddress(e.currentTarget.value)
          }, spellCheck: false, autoComplete: 'off', 'data-modal-autofocus': '', autoFocus: true })),
      !badAddress && h('div', { className: css.caption }, validAddress ? t.destination + ' · ' + destination + path
        : t.destination + ' · ' + t.base + ' + ' + path),
      h('label', { className: css.codeLabel }, t.model,
        h('input', { name: 'model', required: true, maxLength: 192, autoFocus: !gateway, autoComplete: 'off',
          'aria-invalid': invalid === 'model', disabled, placeholder: t.edit, spellCheck: false })),
      h('div', { className: css.secret },
        h('label', { className: css.codeLabel }, t.key,
          h('input', { ref: credential, name: 'credential', type: show ? 'text' : 'password', required: true, maxLength: 4096,
            'aria-invalid': invalid === 'key', disabled, autoComplete: 'new-password', spellCheck: false,
            onPaste: (e: { stopPropagation(): void }) => e.stopPropagation() })),
        h('button', { type: 'button', className: css.reveal, 'aria-label': show ? t.hide : t.reveal, disabled,
          onClick: () => setShow(!show) }, h(show ? IconEyeOffOutlineRegular : IconEyeOutlineRegular, { size: 16 }))),
      claude && gateway && h('label', { className: css.hint }, h('input', { type: 'checkbox', name: 'bearer', disabled }), ' ', t.bearer),
      problem && !testing && h('p', { className: css.error, role: 'alert' }, problem),
      h('p', { className: css.caption }, t.privacy),
      h('div', { className: css.footer },
        h(Button, { type: 'button', disabled: busy, variant: 'ghost', onClick: testing ? props.cancelTest : () => edit() },
          testing ? t.cancel : t.back),
        h(Button, { type: 'submit', disabled, variant: 'primary' },
          (submitting || testing) && h('span', { className: css.spinner }), submitting || testing ? t.testing : t.test)))
  }
  function option(id: string, title: string, detail: string, icon: typeof IconLinkOutlineRegular, select: () => void, selected = false) {
    return h('button', { type: 'button', key: id, className: css.connection, onClick: select,
      disabled, 'data-current': selected, 'data-modal-autofocus': '' },
      h('span', { className: css.methodIcon }, h(icon, { size: 17 })),
      h('span', { className: css.methodText }, h('strong', null, title), h('span', { className: css.caption }, detail)),
      selected ? h(IconCheckOutlineMedium, { size: 16 }) : h(IconChevronRightOutlineRegular, { size: 15 }))
  }
  const separate = saved.length > 0
  const status = canReuse(detected) ? t.ready : separate
    ? detected === 'signed-out' ? t.standalone : t.neutral
    : t.ready + ' · ' + (detected === 'signed-out' ? t.empty : t.unknown)
  return h('div', { className: css.authorization },
    h('div', { className: css.cliState, 'data-auth': canReuse(detected) || (separate ? 'neutral' : false) },
      h('span', { role: 'status' }, status),
      !canReuse(detected) && h(Button, { size: 'sm', variant: 'ghost', disabled: disabled || scanning, onClick: () => void refresh() },
        scanning ? h('span', { className: css.spinner }) : h(IconRefreshOutlineRegular, { size: 13 }),
        checked && !scanning ? t.checked : t.recheck)),
    error && h('p', { className: css.error, role: 'alert' }, error),
    (saved.length > 0 || canReuse(detected)) && h('div', { className: css.methods },
      saved.map(({ id, name }) => {
        const [, host, model] = name.split(' · ')
        return option(id, host ?? name, [id === current && t.current, model, saved.length > 1 && id.slice(-4) !== model && id.slice(-4)].filter(Boolean).join(' · '),
          IconLinkOutlineRegular, id === current ? later : () => use(id), id === current)
      }),
      canReuse(detected) && option('cli', t.reuse, detected === 'provider' ? t.provider : t.local,
        IconCodeOutlineRegular, current === agent + '-acp' ? later : () => use(), current === agent + '-acp')),
    h('div', { className: css.methods },
      option('account', t.account, agy ? t.agy : claude ? 'Claude.ai' : 'ChatGPT', IconUserOutlineRegular, account),
      !agy && option('api', t.api, vendor, IconCodeOutlineRegular, () => edit('api')),
      !agy && option('gateway', t.gateway, language === 'zh' ? '填写兼容 ' + protocol + ' 的服务地址' : protocol + ' · Base URL', IconGlobeOutlineRegular, () => edit('gateway'))),
    history && h('p', { className: css.caption }, t.route),
    h(Button, { variant: 'ghost', disabled, onClick: later }, separate || canReuse(detected) ? t.done : t.later))
}
