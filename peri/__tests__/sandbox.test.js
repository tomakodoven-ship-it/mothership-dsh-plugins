import test from 'node:test'
import assert from 'node:assert/strict'
import { confinePeri } from '../dist/0.3.3/sandbox.js'
import { filePolicy } from '../dist/0.3.3/runtime.js'

const argv = ['/opt/peri', 'acp', '--cwd', '/project', '--settings-stdin']
const linux = { platform: 'linux', release: '6.8.0-149-generic' }
const launcher = '/opt/dsh/bin/landlock-run'
const signal = new AbortController().signal
const session = { id: 's', snapshotEvents: () => [] }
const policy = filePolicy(session, '/project', '/private/home')
const prefix = [launcher, '--ro', '/', '--rw', '/dev/null', '--rw', '/tmp']
const wrapped = [...prefix, '--rw', '/project', '--rw', '/private/home', '--', ...argv]
const partial = { enforcement: 'partial', argv: wrapped }

function run(result, host = linux, policyArg = policy) {
  const sandbox = { async confine(command, requested, cancellation) {
    assert.deepEqual(command, argv)
    assert.equal(requested, policyArg)
    assert.equal(cancellation, signal)
    if (result instanceof Error) throw result
    return result
  } }
  return confinePeri(sandbox, argv, policyArg, signal, host)
}

test('full keeps the exact DSH invocation without a warning, even on older hosts', async () => {
  const command = ['bwrap', '--', ...argv]
  const result = await run({ enforcement: 'full', argv: command }, { ...linux, release: '5.15.0', requireFull: true })
  assert.equal(result.argv, command)
  assert.equal(result.warning, undefined)
})

test('Ubuntu 6.8 Landlock partial keeps the wrapper and warns about limited enforcement', async () => {
  const result = await run(partial)
  assert.equal(result.argv, wrapped)
  assert.match(result.warning, /Landlock.*partial/)
  assert.match(result.warning, /6\.8\.0-149-generic/)
  assert.match(result.warning, /ioctl/i)
})

test('read-only keeps the private HOME grant and rejects a workspace grant', async () => {
  const ro = filePolicy({ ...session, snapshotEvents: () => [{type: 'sandbox/mode', data: {mode: 'read-only'}}] },
    '/project', '/private/home')
  const command = [...prefix, '--rw', '/private/home', '--', ...argv]
  assert.equal((await run({ ...partial, argv: command }, linux, ro)).argv, command)
  await assert.rejects(run(partial, linux, ro), /partial/)
})

test('strict policy, non-Linux, older or unrecognized kernels reject partial', async () => {
  for (const host of [{ requireFull: true }, { platform: 'win32' }, { release: '5.15.0-208-generic' },
    { release: '6.6.80' }, { release: 'unknown' }]) {
    await assert.rejects(run(partial, { ...linux, ...host }), /enforcement=partial/)
  }
})

test('unknown, missing or changed sandbox commands never run under partial', async () => {
  for (const command of [undefined, argv, ['other', ...wrapped.slice(1)], ['landlock-run', ...wrapped.slice(1)],
    [...wrapped, '--extra'], [launcher, '--rw', '/', '--', ...argv]]) {
    await assert.rejects(run({ ...partial, argv: command }), /enforcement=partial/)
  }
  await assert.rejects(run({ ...partial, enforcement: 'none' }), /enforcement=none/)
  await assert.rejects(run({}), /enforcement=unknown/)
})

test('unavailable and other sandbox errors remain fatal and distinct', async () => {
  const missing = Object.assign(new Error('missing'), { code: 'SANDBOX_UNAVAILABLE' })
  await assert.rejects(run(missing), /SANDBOX_UNAVAILABLE.*linux/)
  const other = new Error('invalid root')
  await assert.rejects(run(other), error => error === other)
})
