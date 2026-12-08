// Config fields, actions, feedbacks and presets (module API 2.x). Ids and option ids of setOutput/outputs are kept from v2.x of this module.
import { combineRgb } from '@companion-module/base'
import { ACTION } from './netio-client.js'
import { DEFAULT_POLL_MS, MIN_POLL_MS, MAX_POLL_MS } from './controller.js'

function configFields() {
	return [
		{
			type: 'textinput',
			id: 'ip',
			label: 'PDU IP address or host name',
			width: 6,
			minLength: 1,
			default: '',
		},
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
		{
			type: 'checkbox',
			id: 'useAuth',
			label: 'Use authentication',
			width: 4,
			default: false,
			disableAutoExpression: true,
		},
		{
			type: 'textinput',
			id: 'username',
			label: 'Username',
			width: 4,
			default: '',
			isVisibleExpression: '$(options:useAuth)',
		},
		{
			type: 'secret-text',
			id: 'password',
			label: 'Password',
			width: 4,
			default: '',
			isVisibleExpression: '$(options:useAuth)',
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
				{ type: 'number', label: 'Output', id: 'output', default: 1, min: 1, max: 64, asInteger: true },
				{
					type: 'dropdown',
					label: 'Action',
					id: 'para',
					choices: SET_CHOICES,
					default: String(ACTION.ON),
					// the delay field's visibility depends on this, so it cannot be an expression
					disableAutoExpression: true,
				},
				{
					type: 'number',
					label: 'Short on/off delay in ms (0 = use the delay set on the PDU)',
					id: 'delay',
					default: 0,
					min: 0,
					max: 86400000,
					asInteger: true,
					isVisibleExpression: `$(options:para) == '${ACTION.SHORT_OFF}' || $(options:para) == '${ACTION.SHORT_ON}'`,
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
			// No built-in "Inverted" checkbox: it would turn "unknown" (PDU unreachable) into true, so an
			// inverted "is on" would show the output as off. Use the State option for "is off" instead.
			showInvert: false,
			options: [
				{ type: 'number', label: 'Output', id: 'output', default: 1, min: 1, max: 64, asInteger: true },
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

/** Presets for module API 2.x: a section listing the preset ids, plus the definitions. */
function presets(ctrl) {
	const definitions = {}
	for (const o of ctrl.outputs.values()) {
		const text = `${o.id}: ${o.name}`
		definitions[`toggle_${o.id}`] = {
			type: 'simple',
			name: `Toggle output ${text}`,
			style: { text, size: 'auto', color: combineRgb(255, 255, 255), bgcolor: combineRgb(0, 0, 0) },
			steps: [
				{
					down: [{ actionId: 'setOutput', options: { output: o.id, para: String(ACTION.TOGGLE), delay: 0 } }],
					up: [],
				},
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
	const ids = Object.keys(definitions)
	const sections = ids.length ? [{ id: 'outputs', name: 'Outputs', definitions: ids }] : []
	return { sections, presets: definitions }
}

export { configFields, actions, feedbacks, presets }
