// HTTP client for the NETIO JSON API ("M2M API", JSON over HTTP, protocol 2.x).
// Reference: NETIO "JSON over HTTP NETIO M2M API protocols", version 2.6 (netio-products.com).
//   GET  http://<ip>/netio.json  -> status document (Agent, GlobalMeasure, Outputs[], Inputs[] ...)
//   POST http://<ip>/netio.json  {"Outputs":[{"ID":1,"Action":1}]} -> 200 + status document
// Credentials use HTTP Basic auth. The PDU can have separate read and write users.
import { isIPv6 } from 'node:net'

/** NETIO output action codes (JSON API "Action" tag). */
const ACTION = Object.freeze({
	OFF: 0,
	ON: 1,
	SHORT_OFF: 2,
	SHORT_ON: 3,
	TOGGLE: 4,
	NO_CHANGE: 5,
	IGNORE: 6,
})

const STATUS_TEXT = {
	400: 'Bad request: the PDU rejected the command',
	401: 'Unauthorized: wrong username or password',
	403: 'Forbidden: this user has read-only access',
	404: 'Not found: the JSON API is not enabled on the PDU (M2M API Protocols > JSON API)',
	500: 'PDU internal error, or the PDU is still starting',
}

class NetioError extends Error {
	/**
	 * @param {string} message
	 * @param {{ status?: number, code?: string }} [info]
	 */
	constructor(message, info = {}) {
		super(message)
		this.name = 'NetioError'
		this.status = info.status
		this.code = info.code
	}
}

/** True for a fetch abort caused by our own timeout. */
function isTimeout(err) {
	return !!err && (err.name === 'TimeoutError' || err.name === 'AbortError')
}

/**
 * Split "host:port" (as the old module accepted in its IP field) into host and port.
 * IPv6 addresses are left alone; "[v6]:port" is split.
 * @returns {{ host: string, port: number|undefined }}
 */
function splitHostPort(value) {
	const s = String(value || '').trim()
	const v6 = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(s)
	if (v6) return { host: v6[1], port: v6[2] ? Number(v6[2]) : undefined }
	if (isIPv6(s)) return { host: s, port: undefined }
	const m = /^([^:]+):(\d{1,5})$/.exec(s)
	if (m && Number(m[2]) >= 1 && Number(m[2]) <= 65535) return { host: m[1], port: Number(m[2]) }
	return { host: s, port: undefined }
}

/** Turn a fetch/network/HTTP failure into a short, stable message (stable so repeats can be suppressed). */
function describeError(err) {
	if (err instanceof NetioError) return err.message
	const cause = err && err.cause
	const code = (cause && cause.code) || (err && err.code)
	if (isTimeout(err)) return 'Timed out waiting for the PDU'
	if (code === 'ECONNREFUSED') return 'Connection refused (wrong IP or port?)'
	if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'Host unreachable'
	if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Host name not found'
	if (code === 'ECONNRESET') return 'Connection reset by the PDU'
	if (code) return `Network error (${code})`
	return (err && err.message) || String(err)
}

/**
 * Normalise a netio.json status document.
 * @returns {{ agent: object, global: object|null, outputs: Map<number, object> }}
 */
function parseStatus(json) {
	if (!json || typeof json !== 'object' || !Array.isArray(json.Outputs)) {
		throw new NetioError('The PDU answered, but not with a NETIO status document (no "Outputs")')
	}
	const outputs = new Map()
	for (const o of json.Outputs) {
		const id = Number(o && o.ID)
		if (!Number.isInteger(id)) continue
		outputs.set(id, {
			id,
			name: typeof o.Name === 'string' ? o.Name : `Output ${id}`,
			state: o.State === 1 || o.State === '1' ? 1 : 0,
			delay: num(o.Delay),
			current: num(o.Current), // mA
			load: num(o.Load), // W
			energy: num(o.Energy), // Wh (resettable)
			powerFactor: num(o.PowerFactor),
		})
	}
	return { agent: json.Agent || {}, global: json.GlobalMeasure || null, outputs }
}

function num(v) {
	return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

class NetioClient {
	/**
	 * @param {object} opts
	 * @param {string} opts.host IP address or host name
	 * @param {number} [opts.port] HTTP port, default 80
	 * @param {string} [opts.username] empty = no authentication
	 * @param {string} [opts.password]
	 * @param {number} [opts.timeoutMs] timeout for reads (GET)
	 * @param {number} [opts.writeTimeoutMs] timeout for commands (POST); longer, a late answer is not a failure
	 * @param {typeof fetch} [opts.fetchImpl]
	 */
	constructor({
		host,
		port = 80,
		username = '',
		password = '',
		timeoutMs = 3000,
		writeTimeoutMs = 10000,
		fetchImpl = globalThis.fetch,
	}) {
		this.host = String(host || '').trim()
		this.port = Number(port) || 80
		this.username = username || ''
		this.password = password || ''
		this.timeoutMs = timeoutMs
		this.writeTimeoutMs = writeTimeoutMs
		this.fetch = fetchImpl
	}

	get url() {
		const host = isIPv6(this.host) ? `[${this.host}]` : this.host
		return `http://${host}${this.port === 80 ? '' : `:${this.port}`}/netio.json`
	}

	headers(withBody) {
		const h = { Accept: 'application/json' }
		if (withBody) h['Content-Type'] = 'application/json'
		if (this.username || this.password) {
			h.Authorization = 'Basic ' + Buffer.from(`${this.username}:${this.password}`).toString('base64')
		}
		return h
	}

	async request(method, body) {
		const res = await this.fetch(this.url, {
			method,
			headers: this.headers(body !== undefined),
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(method === 'GET' ? this.timeoutMs : this.writeTimeoutMs),
		})
		const text = await res.text()
		if (!res.ok) {
			throw new NetioError(STATUS_TEXT[res.status] || `HTTP ${res.status} ${res.statusText || ''}`.trim(), {
				status: res.status,
			})
		}
		try {
			return text ? JSON.parse(text) : null
		} catch {
			throw new NetioError('The PDU answered with something that is not JSON')
		}
	}

	/** Read the status document (GET only). */
	async read() {
		return parseStatus(await this.request('GET'))
	}

	/**
	 * Send output commands (POST). Returns the parsed status the PDU answers with, or null if it sent none.
	 * @param {{ID:number, Action:number, Delay?:number}[]} commands
	 */
	async setOutputs(commands) {
		const json = await this.request('POST', { Outputs: commands })
		try {
			return parseStatus(json)
		} catch {
			return null
		}
	}
}

export { ACTION, NetioClient, NetioError, describeError, isTimeout, parseStatus, splitHostPort }
