import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { InstanceStatus } from '@companion-module/base'
import NetioInstance from '../main.js'
import { DEFAULT_CONFIG, type ModuleConfig } from '../config.js'
import { NetioOutputAction, NetioState } from '../api/types.js'
import { startFakeNetio, type FakeNetio } from './fake-netio.js'

/** Stands in for Companion: records what the module reports, ignores the rest. */
function fakeContext() {
	const recorded = {
		statuses: [] as { status: InstanceStatus; message: string | null }[],
		variableValues: {} as Record<string, unknown>,
		checkedFeedbacks: [] as string[],
	}
	const handlers: Record<string, unknown> = {
		_isInstanceContext: true,
		id: 'test',
		label: 'netio',
		updateStatus: (status: InstanceStatus, message: string | null) => recorded.statuses.push({ status, message }),
		setVariableValues: (values: Record<string, unknown>) => Object.assign(recorded.variableValues, values),
		checkFeedbacks: (types: string[]) => recorded.checkedFeedbacks.push(...types),
	}
	const context = new Proxy(handlers, {
		get: (target, property: string) => (property in target ? target[property] : () => undefined),
	})
	return { context, recorded }
}

async function waitFor(condition: () => boolean, what: string): Promise<void> {
	const deadline = Date.now() + 2000
	while (!condition()) {
		if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`)
		await new Promise((resolve) => setTimeout(resolve, 10))
	}
}

describe('NetioInstance', () => {
	let fake: FakeNetio
	let instance: NetioInstance
	let recorded: ReturnType<typeof fakeContext>['recorded']

	const configFor = (overrides: Partial<ModuleConfig> = {}): ModuleConfig => ({
		...DEFAULT_CONFIG,
		host: '127.0.0.1',
		port: fake.port,
		pollInterval: 60000,
		...overrides,
	})
	const lastStatus = () => recorded.statuses.at(-1)?.status

	beforeEach(async () => {
		fake = await startFakeNetio()
		const created = fakeContext()
		recorded = created.recorded
		instance = new NetioInstance(created.context)
	})
	afterEach(async () => {
		await instance.destroy()
		await fake.close()
	})

	it('only reads the device on startup', async () => {
		await instance.init(configFor(), true, { password: '' })
		await waitFor(() => lastStatus() === InstanceStatus.Ok, 'the first poll')

		assert.deepEqual(
			fake.requests.map((request) => request.method),
			['GET'],
		)
		assert.equal(instance.deviceStatus?.Agent.Model, '4KF')
		assert.ok(Object.keys(recorded.variableValues).length > 0, 'variables are set')
	})

	it('applies the answer to a command without waiting for the next poll', async () => {
		await instance.init(configFor(), true, { password: '' })
		await waitFor(() => instance.deviceStatus !== null, 'the first poll')
		recorded.checkedFeedbacks.length = 0

		await instance.sendOutputCommands([{ ID: 4, Action: NetioOutputAction.On }])

		assert.equal(fake.requests.at(-1)?.method, 'POST')
		assert.equal(instance.deviceStatus?.Outputs.find((output) => output.ID === 4)?.State, NetioState.On)
		assert.ok(recorded.checkedFeedbacks.includes('output_state'))
	})

	it('does not send a command for an output the device does not have', async () => {
		await instance.init(configFor(), true, { password: '' })
		await waitFor(() => instance.deviceStatus !== null, 'the first poll')

		await instance.sendOutputCommands([{ ID: 9, Action: NetioOutputAction.On }])

		assert.equal(
			fake.requests.some((request) => request.method === 'POST'),
			false,
		)
	})

	it('reports bad credentials as an authentication failure', async () => {
		await fake.close()
		fake = await startFakeNetio({ read: { user: 'netio', pass: 'right' } })

		await instance.init(configFor({ useAuth: true, username: 'netio' }), true, { password: 'wrong' })
		await waitFor(() => lastStatus() === InstanceStatus.AuthenticationFailure, 'an authentication failure')
	})

	it('reports a missing address as bad config without contacting anything', async () => {
		await instance.init(configFor({ host: '' }), true, { password: '' })

		assert.equal(lastStatus(), InstanceStatus.BadConfig)
		assert.equal(fake.requests.length, 0)
	})

	it('keeps polling at the configured interval', async () => {
		await instance.init(configFor({ pollInterval: 100 }), true, { password: '' })
		await waitFor(() => fake.requests.length >= 3, 'three polls')

		assert.ok(fake.requests.every((request) => request.method === 'GET'))
	})
})
