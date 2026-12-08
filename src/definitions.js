'use strict'
// Config fields, actions, feedbacks and presets. Ids and option ids of setOutput/outputs are kept from v2.x.
const { Regex, combineRgb } = require('@companion-module/base')
const { ACTION } = require('./netio-client')
const { DEFAULT_POLL_MS, MIN_POLL_MS, MAX_POLL_MS } = require('./controller')

function configFields() {
	return [
		{ type: 'textinput', id: 'ip', label: 'PDU IP address', width: 6, regex: Regex.IP, default: '' },
		{
			type: 'number',
			id: 'port',
			label: 'JSON API port',
			width: 3,
			min: 1,
			max: 65535,
			default: 80,
		},
		{
			type: 'number',
			id: 'pollInterval',
			label: `Poll interval (ms, ${MIN_POLL_MS}–${MAX_POLL_MS})`,
			width: 3,
			min: MIN_POLL_MS,
			max: MAX_POLL_MS,
			default: DEFAULT_POLL_MS,
		},
		{
			type: 'static-text',
			id: 'authInfo',
			label: 'Authentication',
			width: 12,
			value:
				'Use the JSON API user from the PDU web interface (M2M API Protocols > JSON API), not the admin login. ' +
				'To switch outputs the user needs WRITE access. Do not keep the factory default netio/netio.',
		},
		{ type: 'checkbox', id: 'useAuth', label: 'Use authentication', width: 4, default: false },
		{
			type: 'textinput',
			id: 'username',
			label: 'Username',
			width: 4,
			default: '',
			isVisible: (options) => !!options.useAuth,
		},
		{
			type: 'secret-text',
			id: 'password',
			label: 'Password',
			width: 4,
			default: '',
			isVisible: (options) => !!options.useAuth,
		},
	]
}

const SET_CHOICES = [
	{ id: String(ACTION.ON), label: 'On' },
	{ id: String(ACTION.OFF), label: 'Off' },
	{ id: String(ACTION.TOGGLE), label: 'Toggle' },
	{ id: String(ACTION.SHORT_ON), label: 'Short on (on, then off after the delay)' },
	{ id: String(ACTION.SHORT_OFF), label: 'Short off (off, then on after the delay, e.g. power-cycle)' },
]

function actions(ctrl) {
	return {
		setOutput: {
			name: 'Set output on / off / toggle / short on-off',
			options: [
				{ type: 'number', label: 'Output', id: 'output', default: 1, min: 1, max: 64 },
				{ type: 'dropdown', label: 'Action', id: 'para', choices: SET_CHOICES, default: String(ACTION.ON) },
				{
					type: 'number',
					label: 'Short on/off delay in ms (0 = use the delay set on the PDU)',
					id: 'delay',
					default: 0,
					min: 0,
					max: 86400000,
					isVisible: (options) => options.para === '2' || options.para === '3',
				},
			],
			callback: async ({ options }) => {
				await ctrl.setOutput(options.output, Number(options.para), options.delay)
			},
		},
		refresh: {
			name: 'Re-read the PDU status now',
			options: [],
			callback: async () => {
				await ctrl.poll()
			},
		},
	}
}

function feedbacks(ctrl) {
	return {
		outputs: {
			type: 'boolean',
			name: 'Output is on / off',
			description: 'True while the PDU reports the output in this state. False while the PDU cannot be read.',
			defaultStyle: { bgcolor: combineRgb(255, 255, 0), color: combineRgb(0, 0, 0) },
			options: [
				{ type: 'number', label: 'Output', id: 'output', default: 1, min: 1, max: 64 },
				{
					type: 'dropdown',
					label: 'State',
					id: 'state',
					default: 'on',
					choices: [
						{ id: 'on', label: 'On' },
						{ id: 'off', label: 'Off' },
					],
				},
			],
			callback: ({ options }) => {
				const on = ctrl.outputIsOn(options.output)
				if (on === null) return false
				return options.state === 'off' ? !on : on
			},
		},
		connected: {
			type: 'boolean',
			name: 'PDU is reachable',
			defaultStyle: { bgcolor: combineRgb(0, 0, 160), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => ctrl.connected,
		},
	}
}

function presets(ctrl) {
	const out = {}
	for (const o of ctrl.outputs.values()) {
		const text = `${o.id}: ${o.name}`
		out[`toggle_${o.id}`] = {
			type: 'button',
			category: 'Outputs',
			name: `Toggle output ${text}`,
			style: { text, size: 'auto', color: combineRgb(255, 255, 255), bgcolor: combineRgb(0, 0, 0) },
			steps: [
				{ down: [{ actionId: 'setOutput', options: { output: o.id, para: String(ACTION.TOGGLE), delay: 0 } }], up: [] },
			],
			feedbacks: [
				{
					feedbackId: 'outputs',
					options: { output: o.id, state: 'on' },
					style: { bgcolor: combineRgb(255, 255, 0), color: combineRgb(0, 0, 0) },
				},
			],
		}
	}
	return out
}

module.exports = { configFields, actions, feedbacks, presets }
