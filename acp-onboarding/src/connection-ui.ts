import { createElement as h, useEffect, useRef, useState } from 'react'
import {
  Button,
  IconCheckOutlineMedium,
  IconClockOutlineRegular,
  IconCopyOutlineRegular,
  IconLinkOutlineRegular,
  IconWarningOutlineRegular,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { OnboardingAgent, OnboardingView } from '../../onboarding/contract.ts'
import { agentIcons } from './agent-icons.ts'
import css from './MothershipOnboarding.module.css'

export const vendors = { codex: 'OpenAI', claude: 'Anthropic', antigravity: 'Google' } as const
type Language = 'zh' | 'en'

export function AgentMark({ agent }: { agent: OnboardingAgent }) {
  return h('img', {
    className: css.mark, 'data-agent': agent, src: agentIcons[agent],
    width: 38, height: 38, alt: '', draggable: false, 'aria-hidden': true,
  })
}

export function Progress({ language, step, failed }: { language: Language; step: number; failed: boolean }) {
  const titles = language === 'zh' ? ['准备环境', '账号授权', '切换会话'] : ['Set up', 'Sign in', 'Switch']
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
