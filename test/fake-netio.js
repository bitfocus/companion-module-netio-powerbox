// A fake NETIO PDU serving netio.json on 127.0.0.1, modelled on the JSON API 2.6 document.
// Records every request so tests can prove which methods were used.
import http from 'node:http'

function basic(user, pass) {
	return 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64')
}

/**
 * @param {object} [opts]
 * @param {number} [opts.outputs] number of outputs (4KF has 4)
 * @param {{user:string,pass:string}|null} [opts.read] read credentials, null = open
 * @param {{user:string,pass:string}|null} [opts.write] write credentials, null = open
 * @param {boolean} [opts.metering] include Current/Load/Energy per output
 * @param {object} [opts.fixture] serve this recorded netio.json instead (output State follows commands)
 */
async function startFakeNetio(opts = {}) {
	const n = opts.outputs ?? 4
	const read = opts.read === undefined ? null : opts.read
	const write = opts.write === undefined ? null : opts.write
	const metering = opts.metering ?? true
	const state = {
		outputs: Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Power output ${i + 1}`, state: i % 2 })),
		requests: [],
		failNext: 0, // respond 500 to the next N requests
		hang: false, // never answer (for timeouts)
		getDelayMs: 0, // answer GETs late, with the state as it was when the request arrived
		postDelayMs: 0, // switch at once, but answer POSTs late
		postDelayFor: null, // (command body) => ms, overrides postDelayMs per request
	}

	if (opts.fixture) {
		state.outputs = opts.fixture.Outputs.map((o) => ({ id: o.ID, name: o.Name, state: o.State }))
	}
	const fixtureDoc = () => ({
		...opts.fixture,
		Outputs: opts.fixture.Outputs.map((o) => ({
			...o,
			State: state.outputs.find((x) => x.id === o.ID).state,
		})),
	})
	const doc = () => (opts.fixture ? fixtureDoc() : generatedDoc())
	const generatedDoc = () => ({
		Agent: {
			Model: '4KF',
			DeviceName: 'Fake-PDU',
			SerialNumber: '24A42C000000',
			JSONVer: '2.5',
			Version: '4.0.5',
			NumOutputs: n,
		},
		...(metering
			? { GlobalMeasure: { Voltage: 230.1, Frequency: 50, TotalCurrent: 120, TotalLoad: 25, TotalEnergy: 1000 } }
			: {}),
		Outputs: state.outputs.map((o) => ({
			ID: o.id,
			Name: o.name,
			State: o.state,
			Action: 6,
			Delay: 5000,
			...(metering ? { Current: o.state ? 60 : 0, PowerFactor: 1, Load: o.state ? 12 : 0, Energy: 10 * o.id } : {}),
		})),
	})

	const server = http.createServer((req, res) => {
		let body = ''
		req.on('data', (c) => (body += c))
		req.on('end', () => {
			state.requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body })
			if (state.hang) return
			let delay = req.method === 'GET' ? state.getDelayMs : req.method === 'POST' ? state.postDelayMs : 0
			if (req.method === 'POST' && state.postDelayFor) {
				try {
					delay = state.postDelayFor(JSON.parse(body))
				} catch {
					// malformed body: answered below with 400
				}
			}
			const send = (code, obj) => {
				const text = JSON.stringify(obj) // snapshot now, answer later
				const out = () => {
					if (res.destroyed) return
					res.writeHead(code, { 'Content-Type': 'application/json' })
					res.end(text)
				}
				if (delay > 0) setTimeout(out, delay)
				else out()
			}
			const err = (code, message) => send(code, { errors: [{ code, severity: 'fatal', message }] })
			if (state.failNext > 0) {
				state.failNext--
				return err(500, 'Internal Server Error')
			}
			if (req.url !== '/netio.json') return err(404, 'Not found')
			const auth = req.headers.authorization
			const isWrite = write && auth === basic(write.user, write.pass)
			const isRead = !read || auth === basic(read.user, read.pass) || isWrite
			if (req.method === 'GET') {
				if (!isRead) return err(401, 'Unauthorized')
				return send(200, doc())
			}
			if (req.method === 'POST') {
				if (write && !isWrite) return err(isRead && auth ? 403 : 401, isRead && auth ? 'Forbidden' : 'Unauthorized')
				let cmd
				try {
					cmd = JSON.parse(body)
				} catch {
					return err(400, 'Bad Request')
				}
				if (!cmd || !Array.isArray(cmd.Outputs)) return err(400, 'Bad Request')
				for (const c of cmd.Outputs) {
					const o = state.outputs.find((x) => x.id === c.ID)
					if (!o) return err(400, 'Bad Request')
					if (c.Action === 0 || c.Action === 2) o.state = 0
					else if (c.Action === 1 || c.Action === 3) o.state = 1
					else if (c.Action === 4) o.state = o.state ? 0 : 1
				}
				return send(200, doc())
			}
			return err(400, 'Bad Request')
		})
	})
	await new Promise((r) => server.listen(0, '127.0.0.1', r))
	const port = server.address().port
	return {
		port,
		state,
		get posts() {
			return state.requests.filter((r) => r.method !== 'GET')
		},
		close: () =>
			new Promise((r) => {
				server.closeAllConnections?.()
				server.close(r)
			}),
	}
}

export { startFakeNetio, basic }
