import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, createWriteStream } from 'node:fs'
import { access, chmod, mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { getCACertificates } from 'node:tls'
import { promisify } from 'node:util'
import type { LoginState, OnboardingAgent, OnboardingProfile } from './contract.ts'

export class UnsupportedHost extends Error {}
export class AuthCheckFailed extends Error {}

const COMPONENTS = {
  codex: { bin: 'codex', package: '@openai/codex@0.178.0' },
  'codex-acp': { bin: 'codex-acp', package: '@agentclientprotocol/codex-acp@2.12.1' },
  claude: { bin: 'claude', package: '@anthropic-ai/claude-code@2.1.348' },
  'claude-agent-acp': { bin: 'claude-agent-acp', package: '@agentclientprotocol/claude-agent-acp@0.113.0' },
} as const

const GOOGLE_MANIFEST = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app'
const REGISTRY = 'https://registry.npmjs.org/'
const MAX_RELEASE_BYTES = 250 * 1024 * 1024
const commandOutput = promisify(execFile)

async function executable(file: string): Promise<boolean> {
  try {
    await access(file, constants.X_OK)
    return (await stat(file)).isFile()
  } catch {
    return false
  }
}

export async function findExecutable(bin: string, path: string): Promise<string | undefined> {
  for (const entry of path.split(delimiter)) {
    // Empty and relative PATH entries depend on the current project directory.
    if (!entry.startsWith('/')) continue
    const file = join(entry, bin)
    if (await executable(file)) return file
  }
}

/** Keep host credentials out of vendor installer and login processes. */
export function vendorEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(HOME|USER|LOGNAME|LANG|LC_.*|PATH|XDG_(?:CONFIG|DATA|STATE|CACHE)_HOME|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|https?_proxy|all_proxy|no_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_(?:FILE|DIR))$/.test(key)),
  )
}

function run(file: string, args: string[], signal: AbortSignal, output?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd: homedir(),
      env: vendorEnvironment(),
      signal,
      stdio: ['ignore', output ? 'pipe' : 'ignore', 'ignore'],
    })
    child.once('error', reject)
    const finish = output && child.stdout
      ? pipeline(child.stdout, createWriteStream(output, { flags: 'wx', mode: 0o700 }), { signal })
      : Promise.resolve()
    const exit = new Promise<void>((done, fail) => {
      child.once('close', (code) => code === 0 ? done() : fail(new Error('Vendor command failed')))
    })
    void Promise.all([finish, exit]).then(() => resolve(), reject)
  })
}

function hostTarget(): string {
  if (!['linux', 'darwin'].includes(process.platform) || !['x64', 'arm64'].includes(process.arch))
    throw new UnsupportedHost()
  const arch = process.arch === 'x64' ? 'amd64' : 'arm64'
  const report = process.report.getReport() as { header?: { glibcVersionRuntime?: string } }
  const glibc = report.header?.glibcVersionRuntime !== undefined
  return `${process.platform}_${arch}${process.platform === 'linux' && !glibc ? '_musl' : ''}`
}

// Only retry transient transport or gateway errors, never integrity or origin failures.
async function fetchOk(url: URL, signal: AbortSignal) {
  for (let retry = 0; ; retry++) {
    const response = await fetch(url, { signal, redirect: 'manual' }).catch(() => undefined)
    signal.throwIfAborted()
    if (response?.ok && response.body) return response.body
    await response?.body?.cancel()
    if (retry >= 2 || (response && ![408, 429, 500, 502, 503, 504].includes(response.status)))
      throw new Error('Release download failed')
    await delay(750 * 2 ** retry, undefined, { signal })
  }
}

async function installAgy(directory: string, target: string, signal: AbortSignal) {
  const manifest = await new Response(await fetchOk(new URL(`/manifests/${target}.json`, GOOGLE_MANIFEST), signal)).json() as {
    url?: string
    sha512?: string
  }
  const archiveUrl = new URL(manifest.url ?? '')
  if (archiveUrl.origin !== 'https://storage.googleapis.com' ||
      !archiveUrl.pathname.startsWith('/antigravity-public/antigravity-cli/') ||
      !archiveUrl.pathname.endsWith('.tar.gz') || !/^[a-f0-9]{128}$/i.test(manifest.sha512 ?? ''))
    throw new Error('Unrecognized Google release')
  const archive = join(directory, 'dist.tar.gz')
  const body = await fetchOk(archiveUrl, signal)
  let bytes = 0
  const hash = createHash('sha512')
  await pipeline(
    // Undici supplies a standard Web stream. Node and DOM define different BYOB generic types.
    Readable.fromWeb(body as unknown as import('node:stream/web').ReadableStream<Uint8Array>),
    new Transform({
      transform(data: Buffer, _encoding, callback) {
        bytes += data.length
        if (bytes > MAX_RELEASE_BYTES) return callback(new Error('Release archive exceeds size limit'))
        hash.update(data)
        callback(null, data)
      },
    }),
    createWriteStream(archive, { flags: 'wx', mode: 0o600 }),
    { signal },
  )
  if (hash.digest('hex') !== manifest.sha512!.toLowerCase()) throw new Error('Release checksum mismatch')
  const file = join(directory, 'agy')
  await run('tar', ['-xOzf', archive, 'antigravity'], signal, file)
  await chmod(file, 0o700)
  await run(file, ['--version'], signal)
  await rm(archive)
}

const home = homedir()
const installRoot = join(home, '.local', 'share', 'mothership-acp')
const hostPath = [process.env.PATH ?? '', join(home, '.local', 'bin')].join(delimiter)

function componentPaths(name: keyof typeof COMPONENTS | 'agy') {
  const entry = name === 'agy' ? undefined : COMPONENTS[name]
  const bin = entry?.bin ?? 'agy'
  const destination = join(installRoot, entry?.package.split('/').at(-1) ?? 'agy')
  const relativeBin = entry ? join('node_modules', '.bin', bin) : bin
  return { entry, bin, destination, relativeBin, installed: join(destination, relativeBin) }
}

async function existingComponent(name: keyof typeof COMPONENTS | 'agy', signal: AbortSignal) {
  const { bin, installed } = componentPaths(name)
  const found = await findExecutable(bin, hostPath)
  if (found && await supportsVendorFlags(found, name, signal)) return found
  if (await executable(installed)) return installed
  if (name === 'codex') {
    // The pinned codex-acp package already installs its compatible official CLI.
    // Only consider the plugin's own tree, never a workspace node_modules directory.
    const bundled = join(dirname(componentPaths('codex-acp').installed), 'codex')
    if (await executable(bundled) && await supportsVendorFlags(bundled, 'codex', signal)) return bundled
  }
}

async function component(name: keyof typeof COMPONENTS | 'agy', target: string, signal: AbortSignal) {
  const existing = await existingComponent(name, signal)
  if (existing) return existing
  const { entry, destination, relativeBin, installed } = componentPaths(name)
  await mkdir(installRoot, { mode: 0o700, recursive: true })
  const staging = await mkdtemp(join(installRoot, '.install-'))
  try {
    if (entry) {
      await run('npm', ['install', '--prefix', staging, '--registry', REGISTRY, '--no-audit', '--no-fund', '--userconfig=/dev/null', `--globalconfig=${join(staging, 'global.npmrc')}`, '--save-exact', entry.package], signal)
    } else {
      await installAgy(staging, target, signal)
    }
    if (!await executable(join(staging, relativeBin))) throw new Error('Installed CLI is missing')
    signal.throwIfAborted()
    await rename(staging, destination).catch(async (error: unknown) => {
      // Another Host process using the same HOME may have published this version first.
      if (!await executable(installed)) throw error
    })
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
  return installed
}

async function supportsVendorFlags(file: string, name: string, signal: AbortSignal) {
  const checks = {
    codex: { args: ['login', '--help'], option: '--device-auth' },
    claude: { args: ['auth', 'login', '--help'], option: '--claudeai' },
    agy: { args: ['acp', '--help'], option: '--login' },
  }
  const check = checks[name as keyof typeof checks]
  if (!check) return true
  try {
    const { stdout } = await commandOutput(file, check.args, {
      cwd: homedir(), env: vendorEnvironment(), signal, timeout: 5000, maxBuffer: 64 * 1024,
    })
    return stdout.includes(check.option)
  } catch {
    signal.throwIfAborted()
    return false
  }
}

/** Claude's ACP adapter can create a session before it has an authenticated provider. */
export async function claudeLoggedIn(cli: string, profile: OnboardingProfile, signal: AbortSignal) {
  let output: string
  try {
    const { stdout } = await commandOutput(cli, ['auth', 'status', '--json'], {
      cwd: homedir(), env: { ...vendorEnvironment(), PATH: profile.path,
        ...(profile.caFile ? { SSL_CERT_FILE: profile.caFile } : {}) },
      timeout: 10000, maxBuffer: 64 * 1024, signal,
    })
    output = stdout
  } catch (error) {
    signal.throwIfAborted()
    if (!error || typeof error !== 'object' || !('stdout' in error) || typeof error.stdout !== 'string')
      throw new AuthCheckFailed()
    // The official CLI returns JSON and status 1 when it has no login.
    output = error.stdout
  }
  try {
    const state: unknown = JSON.parse(output)
    if (typeof state === 'object' && state !== null && 'loggedIn' in state && typeof state.loggedIn === 'boolean')
      return state.loggedIn
  } catch {
    // Only the status flag is surfaced across the plugin boundary.
  }
  throw new AuthCheckFailed()
}

// CLI status is distinct from the ACP handshake. Keep all raw account details on the Host.
async function signedIn(agent: OnboardingAgent, cli: string, profile: OnboardingProfile, signal: AbortSignal) {
  if (agent === 'claude') return claudeLoggedIn(cli, profile, signal)
  const args = agent === 'codex' ? ['login', 'status'] : ['login', '--status']
  try {
    await commandOutput(cli, args, {
      cwd: homedir(), env: { ...vendorEnvironment(), PATH: profile.path,
        ...(profile.caFile ? { SSL_CERT_FILE: profile.caFile } : {}) },
      timeout: 10000, maxBuffer: 64 * 1024, signal,
    })
    return true
  } catch (cause) {
    signal.throwIfAborted()
    const error = cause as { code?: number; stdout?: string; stderr?: string }
    if (error.code === 1 && /not (?:logged|signed) in/i.test([error.stdout, error.stderr].join(' '))) return false
    throw new AuthCheckFailed()
  }
}

export async function inspectLogin(agent: OnboardingAgent): Promise<LoginState> {
  try {
    const signal = AbortSignal.timeout(12000)
    const cli = await existingComponent(agent === 'antigravity' ? 'agy' : agent, signal)
    if (!cli) return 'not-installed'
    const caFile = agent === 'antigravity' ? await certificateFile() : undefined
    const profile = { command: cli, args: [], path: [dirname(cli), hostPath].join(delimiter),
      ...(caFile ? { caFile } : {}) }
    return await signedIn(agent, cli, profile, signal) ? 'signed-in' : 'signed-out'
  } catch {
    return 'unknown'
  }
}

/** Node's official roots also support native vendor CLIs on slim images lacking a system bundle. */
let ca: Promise<string | undefined> | undefined
function certificateFile() {
  return ca ??= resolveCertificateFile().catch(error => {
    ca = undefined
    throw error
  })
}

async function resolveCertificateFile() {
  if (process.env.SSL_CERT_FILE) return process.env.SSL_CERT_FILE
  for (const standardPath of ['/etc/ssl/certs/ca-certificates.crt', '/etc/ssl/cert.pem']) {
    try {
      await access(standardPath, constants.R_OK)
      return
    } catch {
      // Probe the next standard CA location.
    }
  }
  const path = join(installRoot, 'node-ca.pem')
  await mkdir(installRoot, { recursive: true, mode: 0o700 })
  const staging = await mkdtemp(join(installRoot, '.ca-'))
  try {
    await writeFile(join(staging, 'ca.pem'), getCACertificates('bundled').join('\n'), { mode: 0o600 })
    await rename(join(staging, 'ca.pem'), path)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
  return path
}

export async function installAgent(agent: OnboardingAgent, signal: AbortSignal): Promise<{
  cli: string
  profile: OnboardingProfile
}> {
  const target = hostTarget()
  // Install the adapter first so its CLI can be reused. Large npm extractions
  // must not overlap on a 1 GiB Mothership workbench.
  const command = await component(agent === 'antigravity' ? 'agy'
    : agent === 'codex' ? 'codex-acp' : 'claude-agent-acp', target, signal)
  const cli = agent === 'antigravity' ? command : await component(agent, target, signal)
  const caFile = await certificateFile()
  signal.throwIfAborted()
  const profile: OnboardingProfile = {
    command,
    args: agent === 'antigravity' ? ['acp'] : [],
    path: [...new Set([dirname(cli), dirname(command), hostPath])].join(delimiter),
    ...(caFile === undefined ? {} : { caFile }),
  }
  profile.loginRequired = !await signedIn(agent, cli, profile, signal)
  return { cli, profile }
}
