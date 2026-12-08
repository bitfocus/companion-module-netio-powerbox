// Upgrade scripts. Append only: never remove or reorder an entry, Companion counts how many have run.
// In module API 2.x the action/feedback options passed here are wrapped: { isExpression, value }.
import { FixupNumericOrVariablesValueToExpressions } from '@companion-module/base'
import { splitHostPort } from './netio-client.js'

/** Read an option that may be wrapped ({ isExpression, value }) or, defensively, a raw value. */
function unwrap(opt) {
	if (opt && typeof opt === 'object' && 'isExpression' in opt) return opt
	if (opt === undefined) return undefined
	return { isExpression: false, value: opt }
}

const plain = (value) => ({ isExpression: false, value })

/**
 * 2.2.1 saved `output` as a string ('1' by default) that could hold variables (it was run through
 * parseVariablesInString). The base helper turns numeric strings into numbers and variable strings into
 * expressions. Returns the converted option, or undefined if nothing changed.
 */
function numericOutput(opt) {
	const o = unwrap(opt)
	const fixed = FixupNumericOrVariablesValueToExpressions(o)
	if (!fixed || (fixed.isExpression === o.isExpression && fixed.value === o.value)) return undefined
	return fixed
}

/**
 * v3.0.0
 * - config: move the plaintext `password` into the secrets store (it is now a `secret-text` field);
 *   fill in the new `port` and `pollInterval` fields.
 * - config: "ip:port" in the IP field (2.2.1 built the URL from it) is split into `ip` and `port`.
 * - setOutput action: `para` was saved as a number by the old presets (1/0) but the dropdown uses strings.
 * - setOutput action and outputs feedback: `output` string -> number, or an expression if it held variables.
 * - outputs feedback: gained a `state` option and no longer shows the built-in "Inverted" checkbox;
 *   existing feedbacks get state "on", or "off" if they were inverted.
 */
function v300(_context, props) {
	const result = { updatedConfig: null, updatedSecrets: null, updatedActions: [], updatedFeedbacks: [] }

	if (props.config) {
		const config = { ...props.config }
		let changed = false
		if (Object.prototype.hasOwnProperty.call(config, 'password')) {
			const secrets = { ...(props.secrets || {}) }
			if (!secrets.password && config.password) secrets.password = config.password
			delete config.password
			result.updatedSecrets = secrets
			changed = true
		}
		if (typeof config.ip === 'string') {
			const { host, port } = splitHostPort(config.ip)
			if (port !== undefined) {
				config.ip = host
				config.port = port
				changed = true
			}
		}
		if (config.port === undefined) {
			config.port = 80
			changed = true
		}
		if (config.pollInterval === undefined) {
			config.pollInterval = 2000
			changed = true
		}
		if (changed) result.updatedConfig = config
	}

	for (const action of props.actions) {
		if (action.actionId !== 'setOutput') continue
		let changed = false
		const para = unwrap(action.options.para)
		if (para && !para.isExpression && para.value !== undefined && typeof para.value !== 'string') {
			action.options.para = plain(String(para.value))
			changed = true
		}
		const output = numericOutput(action.options.output)
		if (output) {
			action.options.output = output
			changed = true
		}
		if (changed) result.updatedActions.push(action)
	}

	for (const feedback of props.feedbacks) {
		if (feedback.feedbackId !== 'outputs') continue
		let changed = false
		if (feedback.options.state === undefined) {
			// The built-in "Inverted" checkbox is now hidden for this feedback; a plain inverted
			// "is on" becomes State "off". An expression in it cannot be converted and is left alone.
			const inv = unwrap(feedback.isInverted)
			const inverted = !!inv && !inv.isExpression && inv.value === true
			feedback.options.state = plain(inverted ? 'off' : 'on')
			if (inverted) feedback.isInverted = plain(false)
			changed = true
		}
		const output = numericOutput(feedback.options.output)
		if (output) {
			feedback.options.output = output
			changed = true
		}
		if (changed) result.updatedFeedbacks.push(feedback)
	}

	return result
}

export const UpgradeScripts = [v300]
