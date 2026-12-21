/**
 * A fake NETIO device serving `netio.json` on 127.0.0.1, for tests.
 *
 * It answers GET with the status document and POST by applying the commands
 * and answering with the updated document, like the real JSON API. Every
 * request is recorded so tests can check what was sent.
 */
import { readFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { NetioOutputAction, NetioState, type NetioOutputCommand, type NetioStatus } from '../api/types.js'

export interface Credentials {
	user: string
	pass: string
}

export interface FakeNetioOptions {
	/** Document to serve. Output states follow the commands received. Defaults to the recorded 4KF. */
	status?: NetioStatus
	/** Credentials needed to read, or null for open read access. */
	read?: Credentials | null
	/** Credentials needed to write, or null for open write access. They also allow reading. */
	write?: Credentials | null
}

export interface RecordedRequest {
	method: string
	url: string
	authorization: string | undefined
	body: string
}

export interface FakeNetio {
	port: number
	/** The live document. Change it to change what the next request sees. */
	status: NetioStatus
	requests: RecordedRequest[]
	/** Delay before answering a GET, in ms. The answer holds the state from when the request arrived. */
	getDelayMs: number
	/** Never answer, to test timeouts. */
	hang: boolean
	/** Answer the next request with this HTTP status and no document. */
	failNextWith: number | null
	/** Answer with this body instead of the document. */
	rawBody: string | null
	close(): Promise<void>
}

/** A `netio.json` recorded from a NETIO PowerBOX 4KF (firmware 4.0.5, JSON API 2.5), with its name, MAC and serial blanked. */
export function loadRecorded4KF(): NetioStatus {
	return JSON.parse(readFileSync(new URL('../../src/__tests__/fixtures/netio-4kf-fw405.json', import.meta.url), 'utf8'))
}

export function basicAuth(credentials: Credentials): string {
	return `Basic ${Buffer.from(`${credentials.user}:${credentials.pass}`).toString('base64')}`
}

export async function startFakeNetio(options: FakeNetioOptions = {}): Promise<FakeNetio> {
	const read = options.read ?? null
	const write = options.write ?? null

	const fake: Omit<FakeNetio, 'port' | 'close'> = {
		status: structuredClone(options.status ?? loadRecorded4KF()),
		requests: [],
		getDelayMs: 0,
		hang: false,
		failNextWith: null,
		rawBody: null,
	}

	const server = http.createServer((req, res) => {
		let body = ''
		req.on('data', (chunk: Buffer) => (body += chunk.toString()))
		req.on('end', () => {
			fake.requests.push({
				method: req.method ?? '',
				url: req.url ?? '',
				authorization: req.headers.authorization,
				body,
			})
			if (fake.hang) return

			const send = (code: number, payload: unknown, delayMs = 0): void => {
				// Serialise now, so a delayed answer holds the state from when the request arrived.
				const text = fake.rawBody ?? JSON.stringify(payload)
				const answer = (): void => {
					if (res.destroyed) return
					res.writeHead(code, { 'Content-Type': 'application/json' })
					res.end(text)
				}
				if (delayMs > 0) setTimeout(answer, delayMs)
				else answer()
			}

			if (fake.failNextWith !== null) {
				const code = fake.failNextWith
				fake.failNextWith = null
				res.writeHead(code).end()
				return
			}
			if (req.url !== '/netio.json') {
				res.writeHead(404).end()
				return
			}

			const authorization = req.headers.authorization
			const canWrite = !write || authorization === basicAuth(write)
			const canRead = !read || authorization === basicAuth(read) || (write !== null && canWrite)

			if (req.method === 'GET') {
				if (!canRead) return void res.writeHead(401).end()
				return send(200, fake.status, fake.getDelayMs)
			}

			if (req.method === 'POST') {
				if (!canWrite) return void res.writeHead(authorization && canRead ? 403 : 401).end()

				let commands: NetioOutputCommand[]
				try {
					commands = (JSON.parse(body) as { Outputs: NetioOutputCommand[] }).Outputs
					if (!Array.isArray(commands)) throw new Error('no Outputs')
				} catch {
					return void res.writeHead(400).end()
				}

				for (const command of commands) {
					const output = fake.status.Outputs.find((candidate) => candidate.ID === command.ID)
					if (!output) return void res.writeHead(400).end()
					output.State = applyAction(output.State, command.Action)
				}
				return send(200, fake.status)
			}

			res.writeHead(400).end()
		})
	})

	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

	return Object.assign(fake, {
		port: (server.address() as AddressInfo).port,
		close: async () =>
			new Promise<void>((resolve) => {
				server.closeAllConnections()
				server.close(() => resolve())
			}),
	})
}

/** The state an output ends up in. Short actions are treated as their first half. */
function applyAction(state: NetioState, action: NetioOutputAction): NetioState {
	switch (action) {
		case NetioOutputAction.Off:
		case NetioOutputAction.ShortOff:
			return NetioState.Off
		case NetioOutputAction.On:
		case NetioOutputAction.ShortOn:
			return NetioState.On
		case NetioOutputAction.Toggle:
			return state === NetioState.On ? NetioState.Off : NetioState.On
		default:
			return state
	}
}
