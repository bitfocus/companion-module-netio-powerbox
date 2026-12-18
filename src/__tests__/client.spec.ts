import assert from 'node:assert/strict'
import { after, afterEach, before, describe, it } from 'node:test'
import { InstanceStatus } from '@companion-module/base'
import { NetioApiError, NetioClient, type NetioClientOptions } from '../api/client.js'
import { NetioOutputAction, NetioState } from '../api/types.js'
import { basicAuth, startFakeNetio, type FakeNetio } from './fake-netio.js'

function clientFor(fake: FakeNetio, options: Partial<NetioClientOptions> = {}): NetioClient {
	return new NetioClient({
		host: '127.0.0.1',
		port: fake.port,
		useHttps: false,
		username: '',
		password: '',
		timeout: 1000,
		...options,
	})
}

async function failure(promise: Promise<unknown>): Promise<NetioApiError> {
	try {
		await promise
	} catch (error) {
		assert.ok(error instanceof NetioApiError, `expected a NetioApiError, got ${String(error)}`)
		return error
	}
	assert.fail('expected the request to fail')
}

describe('NetioClient', () => {
	let fake: FakeNetio

	before(async () => {
		fake = await startFakeNetio()
	})
	afterEach(() => {
		fake.requests.length = 0
		fake.hang = false
		fake.failNextWith = null
		fake.rawBody = null
	})
	after(async () => {
		await fake.close()
	})

	it('reads the recorded 4KF document with a GET', async () => {
		const status = await clientFor(fake).read()

		assert.equal(status.Agent.Model, '4KF')
		assert.equal(status.Agent.JSONVer, '2.5')
		assert.equal(status.Outputs.length, 4)
		assert.deepEqual(
			fake.requests.map((request) => request.method),
			['GET'],
		)
		assert.equal(fake.requests[0].authorization, undefined)
	})

	it('writes commands with a POST and returns the updated document', async () => {
		const status = await clientFor(fake).write([{ ID: 4, Action: NetioOutputAction.On }])

		assert.equal(status.Outputs.find((output) => output.ID === 4)?.State, NetioState.On)
		assert.equal(fake.requests.length, 1)
		assert.equal(fake.requests[0].method, 'POST')
		assert.deepEqual(JSON.parse(fake.requests[0].body), { Outputs: [{ ID: 4, Action: NetioOutputAction.On }] })
	})

	it('maps a 500 to a connection failure', async () => {
		fake.failNextWith = 500
		const error = await failure(clientFor(fake).read())

		assert.equal(error.kind, 'server')
		assert.equal(error.instanceStatus, InstanceStatus.ConnectionFailure)
	})

	it('maps a 400 to a rejected request', async () => {
		const error = await failure(clientFor(fake).write([{ ID: 99, Action: NetioOutputAction.On }]))

		assert.equal(error.kind, 'request')
		assert.equal(error.httpStatus, 400)
	})

	it('rejects a JSON document that is not netio.json', async () => {
		fake.rawBody = JSON.stringify({ hello: 'world' })
		const error = await failure(clientFor(fake).read())

		assert.equal(error.kind, 'protocol')
	})

	it('rejects a body that is not JSON', async () => {
		fake.rawBody = '<html>not json</html>'
		const error = await failure(clientFor(fake).read())

		assert.equal(error.kind, 'protocol')
	})

	it('reports a timeout when the device does not answer', async () => {
		fake.hang = true
		const error = await failure(clientFor(fake, { timeout: 200 }).read())

		assert.equal(error.kind, 'timeout')
		assert.equal(error.instanceStatus, InstanceStatus.ConnectionFailure)
	})

	it('passes a caller abort through as an abort, not a failure', async () => {
		fake.hang = true
		const abort = new AbortController()
		const request = clientFor(fake).read(abort.signal)
		setTimeout(() => abort.abort(), 50)

		await assert.rejects(request, (error: Error) => error.name === 'AbortError')
	})

	it('reports a network failure when nothing is listening', async () => {
		const closed = await startFakeNetio()
		const port = closed.port
		await closed.close()

		const error = await failure(clientFor({ ...fake, port }).read())
		assert.equal(error.kind, 'network')
		assert.equal(error.instanceStatus, InstanceStatus.ConnectionFailure)
	})
})

describe('NetioClient authentication', () => {
	const readOnly = { user: 'netio', pass: 'read-pass' }
	const readWrite = { user: 'netio', pass: 'write-pass' }
	let fake: FakeNetio

	before(async () => {
		fake = await startFakeNetio({ read: readOnly, write: readWrite })
	})
	after(async () => {
		await fake.close()
	})

	it('sends Basic credentials', async () => {
		await clientFor(fake, { username: readOnly.user, password: readOnly.pass }).read()

		assert.equal(fake.requests.at(-1)?.authorization, basicAuth(readOnly))
	})

	it('maps a 401 to an authentication failure', async () => {
		const error = await failure(clientFor(fake, { username: 'netio', password: 'wrong' }).read())

		assert.equal(error.kind, 'auth')
		assert.equal(error.instanceStatus, InstanceStatus.AuthenticationFailure)
	})

	it('maps a 403 on a write with read-only credentials to insufficient permissions', async () => {
		const client = clientFor(fake, { username: readOnly.user, password: readOnly.pass })
		const error = await failure(client.write([{ ID: 1, Action: NetioOutputAction.Off }]))

		assert.equal(error.kind, 'forbidden')
		assert.equal(error.instanceStatus, InstanceStatus.InsufficientPermissions)
	})

	it('reads and writes with the write credentials', async () => {
		const client = clientFor(fake, { username: readWrite.user, password: readWrite.pass })

		await client.read()
		const status = await client.write([{ ID: 1, Action: NetioOutputAction.Toggle }])
		assert.equal(status.Outputs.length, 4)
	})
})
