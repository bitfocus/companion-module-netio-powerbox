'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const definitions = require('../src/definitions')

function fakeCtrl() {
	return {
		calls: [],
		connected: true,
		outputs: new Map([
			[1, { id: 1, name: 'Camera', state: 1 }],
			[2, { id: 2, name: 'Switch', state: 0 }],
		]),
		async setOutput(...args) {
			this.calls.push(args)
			return true
		},
		async poll() {
			this.calls.push(['poll'])
		},
		outputIsOn(id) {
			if (!this.connected) return null
			const o = this.outputs.get(Number(id))
			return o ? o.state === 1 : null
		},
	}
}

test('config: password is a secret-text field; legacy ids kept', () => {
	const fields = definitions.configFields()
	const byId = Object.fromEntries(fields.map((f) => [f.id, f]))
	assert.equal(byId.password.type, 'secret-text')
	for (const id of ['ip', 'useAuth', 'username', 'password', 'port', 'pollInterval']) assert.ok(byId[id], id)
	assert.equal(byId.pollInterval.default, 2000)
})

test('setOutput keeps option ids output/para and maps para to NETIO actions', async () => {
	const ctrl = fakeCtrl()
	const a = definitions.actions(ctrl).setOutput
	assert.deepEqual(
		a.options.map((o) => o.id),
		['output', 'para', 'delay'],
	)
	assert.deepEqual(
		a.options[1].choices.map((c) => c.id),
		['1', '0', '4', '3', '2'],
	)
	await a.callback({ options: { output: 2, para: '4', delay: 0 } })
	await a.callback({ options: { output: 1, para: '3', delay: 1500 } })
	assert.deepEqual(ctrl.calls, [
		[2, 4, 0],
		[1, 3, 1500],
	])
	assert.equal(a.options[2].isVisible({ para: '2' }), true)
	assert.equal(a.options[2].isVisible({ para: '1' }), false)
})

test('outputs feedback: on/off, missing state means on, false when disconnected', () => {
	const ctrl = fakeCtrl()
	const fb = definitions.feedbacks(ctrl).outputs
	assert.equal(fb.callback({ options: { output: 1 } }), true)
	assert.equal(fb.callback({ options: { output: 1, state: 'off' } }), false)
	assert.equal(fb.callback({ options: { output: 2, state: 'off' } }), true)
	assert.equal(fb.callback({ options: { output: 9, state: 'off' } }), false)
	ctrl.connected = false
	assert.equal(fb.callback({ options: { output: 2, state: 'off' } }), false)
})

test('presets: one toggle button per reported output', () => {
	const presets = definitions.presets(fakeCtrl())
	assert.deepEqual(Object.keys(presets), ['toggle_1', 'toggle_2'])
	assert.deepEqual(presets.toggle_1.steps[0].down[0], {
		actionId: 'setOutput',
		options: { output: 1, para: '4', delay: 0 },
	})
	assert.equal(presets.toggle_2.style.text, '2: Switch')
})
