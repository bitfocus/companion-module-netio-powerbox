import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as definitions from '../src/definitions.js'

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
	// 2.x: visibility is an expression, and the field it references cannot itself be an expression
	assert.equal(a.options[1].disableAutoExpression, true)
	assert.equal(a.options[2].isVisibleExpression, "$(options:para) == '2' || $(options:para) == '3'")
	assert.equal(a.options[2].isVisible, undefined)
})

test('outputs feedback: on/off, missing state means on, false when disconnected, no built-in invert', () => {
	const ctrl = fakeCtrl()
	const fb = definitions.feedbacks(ctrl).outputs
	assert.equal(fb.showInvert, false)
	assert.equal(fb.callback({ options: { output: 1 } }), true)
	assert.equal(fb.callback({ options: { output: 1, state: 'off' } }), false)
	assert.equal(fb.callback({ options: { output: 2, state: 'off' } }), true)
	assert.equal(fb.callback({ options: { output: 9, state: 'off' } }), false)
	ctrl.connected = false
	assert.equal(fb.callback({ options: { output: 2, state: 'off' } }), false)
})

test('presets: one toggle button per reported output, listed in an Outputs section', () => {
	const { sections, presets } = definitions.presets(fakeCtrl())
	assert.deepEqual(sections, [{ id: 'outputs', name: 'Outputs', definitions: ['toggle_1', 'toggle_2'] }])
	assert.deepEqual(Object.keys(presets), ['toggle_1', 'toggle_2'])
	assert.equal(presets.toggle_1.type, 'simple')
	assert.deepEqual(presets.toggle_1.steps[0].down[0], {
		actionId: 'setOutput',
		options: { output: 1, para: '4', delay: 0 },
	})
	assert.equal(presets.toggle_2.style.text, '2: Switch')
})

test('presets: none before the PDU has been read', () => {
	const ctrl = fakeCtrl()
	ctrl.outputs = new Map()
	assert.deepEqual(definitions.presets(ctrl), { sections: [], presets: {} })
})

test('config: auth fields are shown by expression on a non-expression checkbox', () => {
	const byId = Object.fromEntries(definitions.configFields().map((f) => [f.id, f]))
	assert.equal(byId.useAuth.disableAutoExpression, true)
	assert.equal(byId.username.isVisibleExpression, '$(options:useAuth)')
	assert.equal(byId.password.isVisibleExpression, '$(options:useAuth)')
	assert.equal(byId.ip.regex, undefined, 'host names allowed')
	for (const f of definitions.configFields()) assert.equal(typeof f.width, 'number', f.id)
})
