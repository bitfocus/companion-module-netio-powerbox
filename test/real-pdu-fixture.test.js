// Runs the module against a netio.json recorded from a real NETIO PowerBOX 4KF
// (firmware 4.0.5, JSON API 2.5) with one read-only GET. Device name, MAC and serial are blanked.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { InstanceStatus } from '@companion-module/base'
import { parseStatus } from '../src/netio-client.js'
import { NetioController } from '../src/controller.js'
import { startFakeNetio } from './fake-netio.js'

const fixture = JSON.parse(readFileSync(new URL('./fixtures/netio-4kf-fw405.json', import.meta.url)))

test('parseStatus reads the real 4KF document', () => {
	const s = parseStatus(fixture)
	assert.equal(s.agent.Model, '4KF')
	assert.equal(s.agent.Version, '4.0.5')
	assert.equal(s.agent.JSONVer, '2.5')
	assert.deepEqual([...s.outputs.keys()], [1, 2, 3, 4])
	assert.deepEqual(s.outputs.get(3), {
		id: 3,
		name: 'Power output 3',
		state: 1,
		delay: 5000,
		current: 1031,
		load: 211,
		energy: 3397538,
		powerFactor: 0.89,
	})
	assert.equal(s.outputs.get(4).name, 'LAB 2')
	assert.equal(s.outputs.get(4).state, 0)
})

test('controller publishes the real document as variables and switches against it', async (t) => {
	const pdu = await startFakeNetio({ fixture })
	const host = {
		values: {},
		defs: {},
		statuses: [],
		logs: [],
		updateStatus(s, m) {
			this.statuses.push([s, m ?? null])
		},
		log(l, m) {
			this.logs.push([l, m])
		},
		setVariableDefinitions(d) {
			this.defs = d
		},
		setVariableValues(v) {
			Object.assign(this.values, v)
		},
		checkFeedbacks() {},
	}
	const ctrl = new NetioController(host, { timeoutMs: 500 })
	t.after(async () => {
		ctrl.stop()
		await pdu.close()
	})
	ctrl.configure({ ip: '127.0.0.1', port: pdu.port, pollInterval: 500 })
	assert.equal(await ctrl.poll(), true)
	assert.deepEqual(host.statuses.at(-1), [InstanceStatus.Ok, null])
	assert.equal(host.values.model, '4KF')
	assert.equal(host.values.firmware, '4.0.5')
	assert.equal(host.values.num_outputs, 4)
	assert.equal(host.values.voltage, 229.31)
	assert.equal(host.values.total_load, 211)
	assert.equal(host.values.total_current, 1028)
	assert.equal(host.values.output_3_load, 211)
	assert.equal(host.values.output_3_current, 1031)
	assert.equal(host.values.output_4_name, 'LAB 2')
	assert.equal(host.values.output_4_state, false)
	assert.ok(host.defs.output_4_energy)
	assert.equal(host.defs.output_4_state.name, 'Output 4 (LAB 2): on')

	assert.equal(await ctrl.setOutput(4, 4), true)
	assert.equal(host.values.output_4_state, true)
	assert.equal(await ctrl.setOutput(5, 1), false)
	assert.deepEqual(
		pdu.posts.map((p) => JSON.parse(p.body)),
		[{ Outputs: [{ ID: 4, Action: 4 }] }],
	)
})
