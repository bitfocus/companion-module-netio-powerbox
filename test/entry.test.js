import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InstanceBase } from '@companion-module/base'
import * as entry from '../index.js'

test('index.js has the module API 2.x shape: default-exported InstanceBase class and UpgradeScripts', () => {
	assert.equal(typeof entry.default, 'function')
	assert.ok(entry.default.prototype instanceof InstanceBase)
	assert.ok(Array.isArray(entry.UpgradeScripts))
	assert.ok(entry.UpgradeScripts.every((s) => typeof s === 'function'))
})
