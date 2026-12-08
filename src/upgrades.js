'use strict'
// Upgrade scripts. Append only: never remove or reorder an entry, Companion counts how many have run.

/**
 * v3.0.0
 * - config: move the plaintext `password` into the secrets store (it is now a `secret-text` field);
 *   fill in the new `port` and `pollInterval` fields.
 * - setOutput action: `para` was saved as a number by the old presets (1/0) but the dropdown uses strings.
 * - outputs feedback: gained a `state` option; existing feedbacks mean "is on".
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
		const para = action.options.para
		if (para !== undefined && typeof para !== 'string') {
			action.options.para = String(para)
			result.updatedActions.push(action)
		}
	}

	for (const feedback of props.feedbacks) {
		if (feedback.feedbackId !== 'outputs') continue
		if (feedback.options.state === undefined) {
			feedback.options.state = 'on'
			result.updatedFeedbacks.push(feedback)
		}
	}

	return result
}

module.exports = { UpgradeScripts: [v300] }
