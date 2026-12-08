import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InstanceStatus } from '@companion-module/base'
import { NetioController, pollIntervalMs, resolveCredentials } from '../src/controller.js'
import { startFakeNetio, basic } from './fake-netio.js'

/** Records what the controller tells Companion. */
function fakeHost() {
	return {
		statuses: [],
		logs: [],
		defs: {},
		values: {},
		feedbackChecks: 0,
		layoutChanges: 0,
		updateStatus(s, m) {
			this.statuses.push([s, m ?? null])
		},
		log(level, msg) {
			this.logs.push([level, msg])
		},
		setVariableDefinitions(d) {
			this.defs = d
		},
		setVariableValues(v) {
			Object.assign(this.values, v)
		},
		checkFeedbacks() {
			this.feedbackChecks++
		},
		onOutputsChanged() {
			this.layoutChanges++
		},
		get lastStatus() {
			return this.statuses[this.statuses.length - 1]
		},
	}
}

async function waitFor(fn, ms = 3000) {
	const end = Date.now() + ms
	while (Date.now() < end) {
		if (fn()) return
		await new Promise((r) => setTimeout(r, 10))
	}
	throw new Error('timed out waiting for condition')
}

function setup(t, pduOpts, config = {}, secrets = {}) {
	return startFakeNetio(pduOpts).then((pdu) => {
		const host = fakeHost()
		const ctrl = new NetioController(host, { timeoutMs: 300 })
		t.after(async () => {
			ctrl.stop()
			await pdu.close()
		})
		ctrl.configure({ ip: '127.0.0.1', port: pdu.port, pollInterval: 500, ...config }, secrets)
		return { pdu, host, ctrl }
	})
}

test('pollIntervalMs clamps to sane bounds', () => {
	assert.equal(pollIntervalMs(undefined), 2000)
	assert.equal(pollIntervalMs('abc'), 2000)
	assert.equal(pollIntervalMs(10), 500)
	assert.equal(pollIntervalMs(1500), 1500)
	assert.equal(pollIntervalMs(10_000_000), 60000)
})

test('resolveCredentials prefers secrets and falls back to an old plain config password', () => {
	assert.deepEqual(resolveCredentials({ useAuth: false, username: 'u', password: 'p' }, {}), {
		username: '',
		password: '',
	})
	assert.deepEqual(resolveCredentials({ useAuth: true, username: 'u' }, { password: 's' }), {
		username: 'u',
		password: 's',
	})
	assert.deepEqual(resolveCredentials({ useAuth: true, username: 'u', password: 'old' }, {}), {
		username: 'u',
		password: 'old',
	})
})

test('startup is read-only: only GET requests, status Ok, variables published', async (t) => {
	const { pdu, host, ctrl } = await setup(t)
	await waitFor(() => ctrl.connected)
	// let a few polls run
	await new Promise((r) => setTimeout(r, 1200))
	assert.ok(pdu.state.requests.length >= 2, 'polled more than once')
	assert.deepEqual(new Set(pdu.state.requests.map((r) => r.method)), new Set(['GET']))
	assert.equal(pdu.posts.length, 0)
	assert.deepEqual(host.lastStatus, [InstanceStatus.Ok, null])
	assert.equal(host.values.connected, true)
	assert.equal(host.values.model, '4KF')
	assert.equal(host.values.firmware, '4.0.5')
	assert.equal(host.values.output_1_state, false)
	assert.equal(host.values.output_2_state, true)
	assert.equal(host.values.output_2_name, 'Power output 2')
	assert.equal(host.values.output_2_current, 60)
	assert.equal(host.values.output_2_load, 12)
	assert.equal(host.values.output_3_energy, 30)
	assert.equal(host.values.voltage, 230.1)
	assert.deepEqual(host.defs.output_2_state, { name: 'Output 2 (Power output 2): on' })
	const ids = Object.keys(host.defs)
	assert.ok(ids.includes('output_4_state') && ids.includes('output_4_load'))
	assert.equal(host.layoutChanges >= 1, true)
	assert.equal(ctrl.outputIsOn(2), true)
	assert.equal(ctrl.outputIsOn(1), false)
	assert.equal(ctrl.outputIsOn(9), null)
})

test('no metering fields -> no current/load/energy variables', async (t) => {
	const { host, ctrl } = await setup(t, { metering: false })
	await waitFor(() => ctrl.connected)
	const ids = Object.keys(host.defs)
	assert.ok(ids.includes('output_1_state'))
	assert.ok(!ids.some((id) => /_(current|load|energy)$/.test(id)))
	assert.ok(!ids.includes('voltage'))
})

test('polling picks up state changed outside the module', async (t) => {
	const { pdu, host, ctrl } = await setup(t)
	await waitFor(() => ctrl.connected)
	const checks = host.feedbackChecks
	pdu.state.outputs[0].state = 1
	await waitFor(() => host.values.output_1_state === true)
	assert.ok(host.feedbackChecks > checks)
	assert.equal(pdu.posts.length, 0)
})

test('unreachable PDU: ConnectionFailure, logged once, recovers to Ok', async (t) => {
	const { pdu, host, ctrl } = await setup(t)
	await waitFor(() => ctrl.connected)
	pdu.state.hang = true
	await waitFor(() => host.lastStatus[0] === InstanceStatus.ConnectionFailure)
	assert.equal(host.values.connected, false)
	assert.equal(ctrl.outputIsOn(1), null)
	// several failing polls
	const before = pdu.state.requests.length
	await waitFor(() => pdu.state.requests.length >= before + 3, 5000)
	const errLogs = host.logs.filter(([l]) => l === 'warn' || l === 'error')
	assert.equal(errLogs.length, 1, `expected one error log, got ${JSON.stringify(errLogs)}`)
	pdu.state.hang = false
	await waitFor(() => host.lastStatus[0] === InstanceStatus.Ok, 5000)
	assert.ok(host.logs.some(([l, m]) => l === 'info' && /reachable again/.test(m)))
})

test('connection refused is reported, not thrown', async (t) => {
	const pdu = await startFakeNetio()
	const port = pdu.port
	await pdu.close()
	const host = fakeHost()
	const ctrl = new NetioController(host, { timeoutMs: 300 })
	t.after(() => ctrl.stop())
	ctrl.configure({ ip: '127.0.0.1', port, pollInterval: 500 })
	await waitFor(() => host.lastStatus[0] === InstanceStatus.ConnectionFailure)
	assert.match(host.lastStatus[1], /refused/i)
})

test('no IP -> BadConfig and no requests', () => {
	const host = fakeHost()
	const ctrl = new NetioController(host)
	ctrl.configure({ ip: '' })
	assert.equal(host.lastStatus[0], InstanceStatus.BadConfig)
	assert.equal(ctrl.client, null)
})

test('auth: Basic credentials sent; wrong password -> AuthenticationFailure (401)', async (t) => {
	const creds = { user: 'companion', pass: 'test-only-pass' }
	const { pdu, host, ctrl } = await setup(
		t,
		{ read: creds, write: creds },
		{ useAuth: true, username: 'companion' },
		{ password: 'wrong' },
	)
	await waitFor(() => host.lastStatus[0] === InstanceStatus.AuthenticationFailure)
	assert.match(host.lastStatus[1], /Unauthorized/)
	assert.equal(pdu.state.requests[0].auth, basic('companion', 'wrong'))

	ctrl.configure(
		{ ip: '127.0.0.1', port: pdu.port, pollInterval: 500, useAuth: true, username: 'companion' },
		{ password: 'test-only-pass' },
	)
	await waitFor(() => ctrl.connected)
	assert.deepEqual(host.lastStatus, [InstanceStatus.Ok, null])
})

test('auth off -> no Authorization header', async (t) => {
	const { pdu, ctrl } = await setup(t, {}, { useAuth: false, username: 'x', password: 'y' })
	await waitFor(() => ctrl.connected)
	assert.equal(pdu.state.requests[0].auth, undefined)
})

test('actions: on, off, toggle, short on/off with delay send the right JSON', async (t) => {
	const { pdu, host, ctrl } = await setup(t)
	await waitFor(() => ctrl.connected)
	assert.equal(await ctrl.setOutput(1, 1), true)
	assert.equal(host.values.output_1_state, true, 'state applied from the POST answer')
	assert.equal(await ctrl.setOutput('2', 0), true)
	assert.equal(await ctrl.setOutput(3, 4), true)
	assert.equal(await ctrl.setOutput(4, 3, 1500), true)
	assert.equal(await ctrl.setOutput(4, 2, 0), true)
	const bodies = pdu.posts.map((p) => JSON.parse(p.body))
	assert.deepEqual(bodies, [
		{ Outputs: [{ ID: 1, Action: 1 }] },
		{ Outputs: [{ ID: 2, Action: 0 }] },
		{ Outputs: [{ ID: 3, Action: 4 }] },
		{ Outputs: [{ ID: 4, Action: 3, Delay: 1500 }] },
		{ Outputs: [{ ID: 4, Action: 2 }] },
	])
	assert.equal(pdu.state.outputs[2].state, 1, 'output 3 toggled from off to on')
})

test('actions: output not reported by the PDU is rejected without a POST', async (t) => {
	const { pdu, host, ctrl } = await setup(t)
	await waitFor(() => ctrl.connected)
	assert.equal(await ctrl.setOutput(5, 1), false)
	assert.equal(await ctrl.setOutput('abc', 1), false)
	assert.equal(await ctrl.setOutput(0, 1), false)
	assert.equal(await ctrl.setOutput(1, 9), false)
	assert.equal(pdu.posts.length, 0)
	assert.ok(host.logs.some(([l, m]) => l === 'error' && /Output 5 does not exist.*1, 2, 3, 4/.test(m)))
})

test('actions: read-only user -> 403 logged with hint, status InsufficientPermissions, cleared after a good write', async (t) => {
	const reader = { user: 'reader', pass: 'r-test' }
	const writer = { user: 'writer', pass: 'w-test' }
	const { pdu, host, ctrl } = await setup(
		t,
		{ read: reader, write: writer },
		{ useAuth: true, username: 'reader' },
		{ password: 'r-test' },
	)
	await waitFor(() => ctrl.connected)
	assert.equal(await ctrl.setOutput(1, 1), false)
	assert.ok(host.logs.some(([l, m]) => l === 'error' && /Forbidden/.test(m) && /write access/.test(m)))
	assert.equal(host.lastStatus[0], InstanceStatus.InsufficientPermissions)
	assert.equal(pdu.state.outputs[0].state, 0, 'nothing switched')
	// polling keeps the warning visible
	await new Promise((r) => setTimeout(r, 700))
	assert.equal(host.lastStatus[0], InstanceStatus.InsufficientPermissions)

	ctrl.client.username = 'writer'
	ctrl.client.password = 'w-test'
	assert.equal(await ctrl.setOutput(1, 1), true)
	assert.deepEqual(host.lastStatus, [InstanceStatus.Ok, null])
})

test('actions while the PDU is down are not sent and say why', async (t) => {
	const { pdu, host, ctrl } = await setup(t)
	await waitFor(() => ctrl.connected)
	pdu.state.hang = true
	await waitFor(() => !ctrl.connected)
	const posts = pdu.posts.length
	assert.equal(await ctrl.setOutput(1, 1), false)
	assert.equal(pdu.posts.length, posts)
	assert.ok(host.logs.some(([l, m]) => l === 'error' && /not reachable/.test(m)))
})

test('reconfigure stops the old poller', async (t) => {
	const a = await startFakeNetio()
	const b = await startFakeNetio()
	const host = fakeHost()
	const ctrl = new NetioController(host, { timeoutMs: 300 })
	t.after(async () => {
		ctrl.stop()
		await a.close()
		await b.close()
	})
	ctrl.configure({ ip: '127.0.0.1', port: a.port, pollInterval: 500 })
	await waitFor(() => ctrl.connected)
	ctrl.configure({ ip: '127.0.0.1', port: b.port, pollInterval: 500 })
	const countA = a.state.requests.length
	await new Promise((r) => setTimeout(r, 1200))
	assert.ok(a.state.requests.length <= countA + 1, 'old PDU no longer polled')
	assert.ok(b.state.requests.length >= 2)
})

test('a read that started before a command does not overwrite the state the command returned', async (t) => {
	const { pdu, host, ctrl } = await setup(t, {}, { pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	assert.equal(host.values.output_1_state, false)
	pdu.state.getDelayMs = 300
	const slowRead = ctrl.poll() // GET arrives now (output 1 off), answers in 300 ms
	await new Promise((r) => setTimeout(r, 50))
	assert.equal(await ctrl.setOutput(1, 1), true)
	assert.equal(host.values.output_1_state, true)
	await slowRead
	assert.equal(host.values.output_1_state, true, 'stale GET answer was dropped')
	assert.equal(ctrl.outputIsOn(1), true)
})

test('concurrent polls share one GET', async (t) => {
	const { pdu, ctrl } = await setup(t, {}, { pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	pdu.state.getDelayMs = 100
	const before = pdu.state.requests.length
	const results = await Promise.all([ctrl.poll(), ctrl.poll(), ctrl.poll()])
	assert.deepEqual(results, [true, true, true])
	assert.equal(pdu.state.requests.length - before, 1)
})

test('poll({ fresh: true }) waits out a read in flight and reads again', async (t) => {
	const { pdu, ctrl } = await setup(t, {}, { pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	pdu.state.getDelayMs = 100
	const before = pdu.state.requests.length
	const first = ctrl.poll()
	await ctrl.poll({ fresh: true })
	await first
	assert.equal(pdu.state.requests.length - before, 2)
})

test('reconfigure re-checks feedbacks at once, so an unreachable new address does not show old state', async (t) => {
	const { host, ctrl } = await setup(t)
	await waitFor(() => ctrl.connected)
	assert.equal(ctrl.outputIsOn(2), true)
	const checks = host.feedbackChecks
	ctrl.configure({ ip: '127.0.0.1', port: 1, pollInterval: 500 })
	assert.ok(host.feedbackChecks > checks)
	assert.equal(ctrl.outputIsOn(2), null)
	assert.equal(ctrl.connected, false)
	assert.equal(host.values.connected, false)
})

test('dispose drops the answer of a read still in flight', async (t) => {
	const { pdu, host, ctrl } = await setup(t, {}, { pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	pdu.state.getDelayMs = 150
	pdu.state.outputs[0].state = 1
	const p = ctrl.poll()
	await new Promise((r) => setTimeout(r, 20))
	const statuses = host.statuses.length
	const values = { ...host.values }
	ctrl.dispose()
	await p
	assert.equal(host.statuses.length, statuses)
	assert.deepEqual(host.values, values)
	assert.equal(await ctrl.setOutput(1, 0), false, 'no commands after dispose')
	assert.equal(pdu.posts.length, 0)
})

test('a command answered too late is not reported as failed; the state is re-read', async (t) => {
	const pdu = await startFakeNetio()
	const host = fakeHost()
	const ctrl = new NetioController(host, { timeoutMs: 300, writeTimeoutMs: 150 })
	t.after(async () => {
		ctrl.stop()
		await pdu.close()
	})
	ctrl.configure({ ip: '127.0.0.1', port: pdu.port, pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	pdu.state.postDelayMs = 400
	assert.equal(await ctrl.setOutput(1, 4), false)
	assert.ok(host.logs.some(([l, m]) => l === 'warn' && /outcome is unknown/.test(m)))
	assert.ok(!host.logs.some(([l]) => l === 'error'))
	assert.deepEqual(host.lastStatus, [InstanceStatus.Ok, null], 'no warning that invites a retry')
	assert.equal(host.values.output_1_state, true, 're-read shows the PDU did switch')
})

test('"ip:port" in the IP field is used (module 2.2.1 accepted it)', async (t) => {
	const pdu = await startFakeNetio()
	const host = fakeHost()
	const ctrl = new NetioController(host, { timeoutMs: 300 })
	t.after(async () => {
		ctrl.stop()
		await pdu.close()
	})
	ctrl.configure({ ip: `127.0.0.1:${pdu.port}`, port: 1, pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	assert.equal(ctrl.client.url, `http://127.0.0.1:${pdu.port}/netio.json`)
})

test('answers to two quick commands arriving in reverse order do not leave a stale state', async (t) => {
	const { pdu, host, ctrl } = await setup(t, {}, { pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	assert.equal(host.values.output_1_state, false)
	assert.equal(host.values.output_2_state, true)
	// Command A (output 1) is answered late, with the state from before command B ran.
	pdu.state.postDelayFor = (cmd) => (cmd.Outputs[0].ID === 1 ? 200 : 0)
	const a = ctrl.setOutput(1, 4)
	await new Promise((r) => setTimeout(r, 30))
	assert.equal(await ctrl.setOutput(2, 4), true)
	assert.equal(host.values.output_2_state, false)
	assert.equal(await a, true)
	assert.equal(host.values.output_1_state, true)
	assert.equal(host.values.output_2_state, false, "A's older answer did not bring output 2 back on")
	assert.equal(ctrl.outputIsOn(2), false)
})

test('after dispose, commands and polls are dropped without logging', async (t) => {
	const { pdu, host, ctrl } = await setup(t, {}, { pollInterval: 60000 })
	await waitFor(() => ctrl.connected)
	ctrl.dispose()
	const logs = host.logs.length
	assert.equal(await ctrl.setOutput(1, 1), false)
	assert.equal(await ctrl.poll(), false)
	assert.equal(host.logs.length, logs)
	assert.equal(pdu.posts.length, 0)
})
