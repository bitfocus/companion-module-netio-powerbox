import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NetioClient, splitHostPort } from '../src/netio-client.js'

test('splitHostPort', () => {
	assert.deepEqual(splitHostPort('192.0.2.10'), { host: '192.0.2.10', port: undefined })
	assert.deepEqual(splitHostPort(' 192.0.2.10:8080 '), { host: '192.0.2.10', port: 8080 })
	assert.deepEqual(splitHostPort('pdu.local:81'), { host: 'pdu.local', port: 81 })
	assert.deepEqual(splitHostPort('fe80::1'), { host: 'fe80::1', port: undefined })
	assert.deepEqual(splitHostPort('[fe80::1]:8080'), { host: 'fe80::1', port: 8080 })
	assert.deepEqual(splitHostPort('10.0.0.1:99999'), { host: '10.0.0.1:99999', port: undefined })
	assert.deepEqual(splitHostPort(''), { host: '', port: undefined })
})

test('URL brackets only real IPv6 addresses', () => {
	assert.equal(new NetioClient({ host: '192.0.2.10' }).url, 'http://192.0.2.10/netio.json')
	assert.equal(new NetioClient({ host: '192.0.2.10', port: 8080 }).url, 'http://192.0.2.10:8080/netio.json')
	assert.equal(new NetioClient({ host: 'fe80::1' }).url, 'http://[fe80::1]/netio.json')
})
