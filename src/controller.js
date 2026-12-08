// Polls a NETIO PDU over the JSON API and turns the result into Companion status, variables and feedback state.
// Kept free of InstanceBase so it can be tested against a fake host and a fake PDU.
import { InstanceStatus } from '@companion-module/base'
import { ACTION, NetioClient, describeError } from './netio-client.js'

const DEFAULT_POLL_MS = 2000
const MIN_POLL_MS = 500
const MAX_POLL_MS = 60000

/** Clamp the configured poll interval (milliseconds). */
function pollIntervalMs(value) {
	const n = Number(value)
	if (!Number.isFinite(n) || n <= 0) return DEFAULT_POLL_MS
	return Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, Math.round(n)))
}

/** Password from the secrets store, falling back to a not-yet-upgraded plain config value. */
function resolveCredentials(config = {}, secrets = {}) {
	if (!config.useAuth) return { username: '', password: '' }
	const password = (secrets && secrets.password) || config.password || ''
	return { username: config.username || '', password }
}

const ACTION_LABEL = {
	[ACTION.OFF]: 'off',
	[ACTION.ON]: 'on',
	[ACTION.SHORT_OFF]: 'short off',
	[ACTION.SHORT_ON]: 'short on',
	[ACTION.TOGGLE]: 'toggle',
}

class NetioController {
	/**
	 * @param {object} host the instance (or a fake): updateStatus, log, setVariableDefinitions, setVariableValues,
	 *   checkFeedbacks; optional onOutputsChanged() called when the set of outputs (or metered fields) changes.
	 * @param {object} [opts] { fetchImpl, timeoutMs }
	 */
	constructor(host, opts = {}) {
		this.host = host
		this.opts = opts
		this.client = null
		this.timer = null
		this.running = false
		this.generation = 0
		this.connected = false
		/** @type {Map<number, object>} */
		this.outputs = new Map()
		this.agent = {}
		this.global = null
		this.lastError = null
		this.writeError = null
		this.writeStatus = InstanceStatus.UnknownWarning
		this.status = null
		this.layoutKey = ''
		this.values = {}
		this.pollMs = DEFAULT_POLL_MS
	}

	/** (Re)configure and start polling. Only GET requests are made here. */
	configure(config = {}, secrets = {}) {
		this.stop()
		this.generation++
		this.outputs = new Map()
		this.agent = {}
		this.global = null
		this.connected = false
		this.lastError = null
		this.writeError = null
		this.writeStatus = InstanceStatus.UnknownWarning
		this.status = null
		this.layoutKey = ''
		this.values = {}
		this.publishLayout()

		const host = String(config.ip || '').trim()
		if (!host) {
			this.client = null
			this.setStatus(InstanceStatus.BadConfig, 'No IP address set')
			return
		}
		const { username, password } = resolveCredentials(config, secrets)
		this.client = new NetioClient({
			host,
			port: Number(config.port) || 80,
			username,
			password,
			timeoutMs: this.opts.timeoutMs ?? 3000,
			fetchImpl: this.opts.fetchImpl,
		})
		this.pollMs = pollIntervalMs(config.pollInterval)
		this.setStatus(InstanceStatus.Connecting)
		this.running = true
		this.schedule(0)
	}

	stop() {
		this.running = false
		if (this.timer) clearTimeout(this.timer)
		this.timer = null
	}

	schedule(ms) {
		if (!this.running) return
		if (this.timer) clearTimeout(this.timer)
		const gen = this.generation
		this.timer = setTimeout(async () => {
			this.timer = null
			await this.poll()
			if (gen === this.generation) this.schedule(this.pollMs)
		}, ms)
	}

	/** One read of netio.json. Never throws. Returns true on success. */
	async poll() {
		if (!this.client) return false
		const gen = this.generation
		try {
			const status = await this.client.read()
			if (gen !== this.generation) return false
			this.apply(status)
			return true
		} catch (err) {
			if (gen !== this.generation) return false
			this.onReadError(err)
			return false
		}
	}

	onReadError(err) {
		const msg = describeError(err)
		const wasConnected = this.connected
		this.connected = false
		// Log once per distinct problem, not on every poll.
		if (msg !== this.lastError) {
			this.host.log(wasConnected ? 'warn' : 'error', `Cannot read the PDU: ${msg}`)
			this.lastError = msg
		}
		let status = InstanceStatus.ConnectionFailure
		if (err && err.status === 401) status = InstanceStatus.AuthenticationFailure
		else if (err && err.status === 404) status = InstanceStatus.BadConfig
		this.setStatus(status, msg)
		this.publishValues()
		if (wasConnected) this.host.checkFeedbacks('outputs', 'connected')
	}

	/** Apply a parsed status document (from a GET, or the answer to a POST). */
	apply(status) {
		if (this.lastError) this.host.log('info', 'PDU reachable again')
		this.lastError = null
		const wasConnected = this.connected
		this.connected = true

		let stateChanged = !wasConnected
		for (const [id, o] of status.outputs) {
			const prev = this.outputs.get(id)
			if (!prev || prev.state !== o.state) stateChanged = true
		}
		if (status.outputs.size !== this.outputs.size) stateChanged = true
		this.outputs = status.outputs
		this.agent = status.agent || {}
		this.global = status.global

		this.publishLayout()
		this.publishValues()
		if (this.writeError) this.setStatus(this.writeStatus, this.writeError)
		else this.setStatus(InstanceStatus.Ok)
		if (stateChanged) this.host.checkFeedbacks('outputs', 'connected')
	}

	setStatus(status, msg = null) {
		const key = `${status}|${msg ?? ''}`
		if (key === this.status) return
		this.status = key
		this.host.updateStatus(status, msg)
	}

	/** Which metered fields this PDU reports (only some models meter per output). */
	meteredFields() {
		const fields = []
		for (const f of ['current', 'load', 'energy']) {
			for (const o of this.outputs.values()) {
				if (o[f] !== undefined) {
					fields.push(f)
					break
				}
			}
		}
		return fields
	}

	/** Variable definitions follow the outputs the PDU reports; redefine only when that set changes. */
	publishLayout() {
		const metered = this.meteredFields()
		const ids = [...this.outputs.keys()].sort((a, b) => a - b)
		const names = ids.map((id) => this.outputs.get(id).name)
		const key = JSON.stringify([ids, names, metered, this.global ? 1 : 0])
		if (key === this.layoutKey) return
		this.layoutKey = key

		const defs = [
			{ variableId: 'connected', name: 'Connected to the PDU' },
			{ variableId: 'device_name', name: 'Device name' },
			{ variableId: 'model', name: 'Model' },
			{ variableId: 'firmware', name: 'Firmware version' },
			{ variableId: 'num_outputs', name: 'Number of outputs' },
		]
		if (this.global) {
			defs.push(
				{ variableId: 'voltage', name: 'Voltage (V)' },
				{ variableId: 'frequency', name: 'Frequency (Hz)' },
				{ variableId: 'total_current', name: 'Total current (mA)' },
				{ variableId: 'total_load', name: 'Total load (W)' },
				{ variableId: 'total_energy', name: 'Total energy (Wh)' },
			)
		}
		for (const id of ids) {
			const label = `Output ${id} (${this.outputs.get(id).name})`
			defs.push({ variableId: `output_${id}_state`, name: `${label}: on` })
			defs.push({ variableId: `output_${id}_name`, name: `${label}: name` })
			if (metered.includes('current')) defs.push({ variableId: `output_${id}_current`, name: `${label}: current (mA)` })
			if (metered.includes('load')) defs.push({ variableId: `output_${id}_load`, name: `${label}: load (W)` })
			if (metered.includes('energy')) defs.push({ variableId: `output_${id}_energy`, name: `${label}: energy (Wh)` })
		}
		// module API 2.x: definitions are an object keyed by variable id
		this.host.setVariableDefinitions(Object.fromEntries(defs.map((d) => [d.variableId, { name: d.name }])))
		this.values = {}
		if (this.host.onOutputsChanged) this.host.onOutputsChanged()
	}

	publishValues() {
		const a = this.agent || {}
		const g = this.global || {}
		const v = {
			connected: this.connected,
			device_name: a.DeviceName,
			model: a.Model,
			firmware: a.Version,
			num_outputs: a.NumOutputs ?? (this.outputs.size || undefined),
		}
		if (this.global) {
			v.voltage = g.Voltage
			v.frequency = g.Frequency
			v.total_current = g.TotalCurrent
			v.total_load = g.TotalLoad
			v.total_energy = g.TotalEnergy
		}
		for (const o of this.outputs.values()) {
			v[`output_${o.id}_state`] = o.state === 1
			v[`output_${o.id}_name`] = o.name
			if (o.current !== undefined) v[`output_${o.id}_current`] = o.current
			if (o.load !== undefined) v[`output_${o.id}_load`] = o.load
			if (o.energy !== undefined) v[`output_${o.id}_energy`] = o.energy
		}
		const changed = {}
		let any = false
		for (const [k, val] of Object.entries(v)) {
			if (this.values[k] !== val) {
				changed[k] = val
				any = true
			}
		}
		Object.assign(this.values, changed)
		if (any) this.host.setVariableValues(changed)
	}

	/** Feedback helper: true/false for a known output while connected, null when unknown. */
	outputIsOn(id) {
		if (!this.connected) return null
		const o = this.outputs.get(Number(id))
		return o ? o.state === 1 : null
	}

	/**
	 * Switch one output. Validates the output against what the PDU reports before sending anything.
	 * @param {number|string} output output ID
	 * @param {number} action ACTION code (0..4)
	 * @param {number} [delayMs] only for short on/off; 0/empty = the PDU's configured delay
	 * @returns {Promise<boolean>} true if the PDU accepted the command
	 */
	async setOutput(output, action, delayMs) {
		if (!this.client) {
			this.host.log('error', 'Not configured: no IP address')
			return false
		}
		const id = Number.parseInt(String(output).trim(), 10)
		if (!Number.isInteger(id) || id < 1) {
			this.host.log('error', `"${output}" is not a valid output number`)
			return false
		}
		action = Number(action)
		if (!(action in ACTION_LABEL)) {
			this.host.log('error', `Unknown output action ${action}`)
			return false
		}
		if (!this.connected || this.outputs.size === 0) await this.poll()
		if (!this.connected) {
			this.host.log(
				'error',
				`Output ${id} not switched: the PDU is not reachable (${this.lastError || 'unknown error'})`,
			)
			return false
		}
		if (!this.outputs.has(id)) {
			const known = [...this.outputs.keys()].sort((a, b) => a - b).join(', ')
			this.host.log('error', `Output ${id} does not exist on this PDU (it reports outputs ${known})`)
			return false
		}
		const cmd = { ID: id, Action: action }
		const delay = Number(delayMs)
		if ((action === ACTION.SHORT_ON || action === ACTION.SHORT_OFF) && Number.isFinite(delay) && delay > 0) {
			cmd.Delay = Math.round(delay)
		}
		const gen = this.generation
		try {
			const status = await this.client.setOutputs([cmd])
			if (gen !== this.generation) return true
			this.writeError = null
			if (status) this.apply(status)
			else await this.poll()
			this.host.log('debug', `Output ${id}: ${ACTION_LABEL[action]}`)
			return true
		} catch (err) {
			if (gen !== this.generation) return false
			const msg = describeError(err)
			const hint =
				err && err.status === 403 ? ' (give the configured user write access in the PDU JSON API settings)' : ''
			this.writeError = `Switching failed: ${msg}`
			this.writeStatus =
				err && err.status === 403 ? InstanceStatus.InsufficientPermissions : InstanceStatus.UnknownWarning
			this.host.log('error', `Output ${id} ${ACTION_LABEL[action]} failed: ${msg}${hint}`)
			this.setStatus(this.writeStatus, this.writeError)
			return false
		}
	}
}

export { NetioController, pollIntervalMs, resolveCredentials, DEFAULT_POLL_MS, MIN_POLL_MS, MAX_POLL_MS }
