import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UpgradeScripts } from '../src/upgrades.js'

const run = (props) =>
	UpgradeScripts[0]({ currentConfig: props.config || {} }, { secrets: null, actions: [], feedbacks: [], ...props })

test('there is exactly one upgrade script (append-only from here)', () => {
	assert.equal(UpgradeScripts.length, 1)
})

test('v3.0.0 moves the plaintext password into secrets and fills new fields', () => {
	const res = run({
		config: { ip: '192.0.2.10', useAuth: true, username: 'companion', password: 'old-test-pass' },
	})
	assert.deepEqual(res.updatedConfig, {
		ip: '192.0.2.10',
		useAuth: true,
		username: 'companion',
		port: 80,
		pollInterval: 2000,
	})
	assert.deepEqual(res.updatedSecrets, { password: 'old-test-pass' })
})

test('v3.0.0 keeps an existing secret password', () => {
	const res = run({ config: { ip: 'x', password: 'plain' }, secrets: { password: 'secret' } })
	assert.deepEqual(res.updatedSecrets, { password: 'secret' })
	assert.equal(res.updatedConfig.password, undefined)
})

test('v3.0.0 is a no-op on already-upgraded config', () => {
	const res = run({ config: { ip: 'x', port: 8080, pollInterval: 1000 } })
	assert.equal(res.updatedConfig, null)
	assert.equal(res.updatedSecrets, null)
})

test('v3.0.0 handles config: null (only actions/feedbacks to upgrade)', () => {
	const res = run({ config: null })
	assert.equal(res.updatedConfig, null)
})

const v = (value) => ({ isExpression: false, value })

test('v3.0.0 converts numeric para to the dropdown string and leaves others alone', () => {
	const actions = [
		{ id: 'a', controlId: 'c', actionId: 'setOutput', options: { output: v(2), para: v(1) } },
		{ id: 'b', controlId: 'c', actionId: 'setOutput', options: { output: v('3'), para: v('0') } },
		{ id: 'c', controlId: 'c', actionId: 'other', options: { para: v(1) } },
		{ id: 'd', controlId: 'c', actionId: 'setOutput', options: { para: { isExpression: true, value: '1 + 0' } } },
	]
	const res = run({ config: null, actions })
	assert.deepEqual(
		res.updatedActions.map((a) => [a.id, a.options]),
		[
			['a', { output: v(2), para: v('1') }],
			['b', { output: v(3), para: v('0') }],
		],
	)
})

test('v3.0.0 converts the old string output ("1") to a number in actions and feedbacks', () => {
	const res = run({
		config: null,
		actions: [
			{ id: 'a', controlId: 'c', actionId: 'setOutput', options: { output: v(' 4 '), para: v('1') } },
			{ id: 'x', controlId: 'c', actionId: 'setOutput', options: { output: v('abc'), para: v('1') } },
			{
				id: 'e',
				controlId: 'c',
				actionId: 'setOutput',
				options: { output: { isExpression: true, value: '2' }, para: v('1') },
			},
		],
		feedbacks: [{ id: 'f', controlId: 'c', feedbackId: 'outputs', options: { output: v('1'), state: v('on') } }],
	})
	assert.deepEqual(
		res.updatedActions.map((a) => [a.id, a.options.output]),
		[['a', v(4)]],
	)
	assert.deepEqual(
		res.updatedFeedbacks.map((f) => [f.id, f.options.output]),
		[['f', v(1)]],
	)
})

test('v3.0.0 splits "ip:port" from the IP field into ip and port', () => {
	assert.deepEqual(run({ config: { ip: '192.0.2.10:8080' } }).updatedConfig, {
		ip: '192.0.2.10',
		port: 8080,
		pollInterval: 2000,
	})
	assert.equal(run({ config: { ip: 'fe80::1', port: 80, pollInterval: 2000 } }).updatedConfig, null)
})

test('v3.0.0 also copes with unwrapped option values', () => {
	const actions = [{ id: 'a', controlId: 'c', actionId: 'setOutput', options: { output: 2, para: 0 } }]
	const res = run({ config: null, actions })
	assert.deepEqual(res.updatedActions[0].options.para, v('0'))
})

test('v3.0.0 gives existing "outputs" feedbacks state "on"', () => {
	const feedbacks = [
		{ id: 'f1', controlId: 'c', feedbackId: 'outputs', options: { output: v(1) } },
		{ id: 'f2', controlId: 'c', feedbackId: 'outputs', options: { output: v(2), state: v('off') } },
	]
	const res = run({ config: null, feedbacks })
	assert.deepEqual(
		res.updatedFeedbacks.map((f) => [f.id, f.options]),
		[['f1', { output: v(1), state: v('on') }]],
	)
})
