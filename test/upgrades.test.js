'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { UpgradeScripts } = require('../src/upgrades')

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

test('v3.0.0 converts numeric para to the dropdown string and leaves others alone', () => {
	const actions = [
		{ id: 'a', controlId: 'c', actionId: 'setOutput', options: { output: 2, para: 1 } },
		{ id: 'b', controlId: 'c', actionId: 'setOutput', options: { output: '3', para: '0' } },
		{ id: 'c', controlId: 'c', actionId: 'other', options: { para: 1 } },
	]
	const res = run({ config: null, actions })
	assert.deepEqual(
		res.updatedActions.map((a) => [a.id, a.options]),
		[['a', { output: 2, para: '1' }]],
	)
})

test('v3.0.0 gives existing "outputs" feedbacks state "on"', () => {
	const feedbacks = [
		{ id: 'f1', controlId: 'c', feedbackId: 'outputs', options: { output: 1 }, isInverted: false },
		{ id: 'f2', controlId: 'c', feedbackId: 'outputs', options: { output: 2, state: 'off' }, isInverted: false },
	]
	const res = run({ config: null, feedbacks })
	assert.deepEqual(
		res.updatedFeedbacks.map((f) => [f.id, f.options]),
		[['f1', { output: 1, state: 'on' }]],
	)
})
