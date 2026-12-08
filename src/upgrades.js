// Upgrade scripts. Append only: never remove or reorder an entry, Companion counts how many have run.
// In module API 2.x the action/feedback options passed here are wrapped: { isExpression, value }.

/** Read an option that may be wrapped ({ isExpression, value }) or, defensively, a raw value. */
function unwrap(opt) {
	if (opt && typeof opt === 'object' && 'isExpression' in opt) return opt
	if (opt === undefined) return undefined
	return { isExpression: false, value: opt }
}

const plain = (value) => ({ isExpression: false, value })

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
		const para = unwrap(action.options.para)
		if (para && !para.isExpression && para.value !== undefined && typeof para.value !== 'string') {
			action.options.para = plain(String(para.value))
			result.updatedActions.push(action)
		}
	}

	for (const feedback of props.feedbacks) {
		if (feedback.feedbackId !== 'outputs') continue
		if (feedback.options.state === undefined) {
			feedback.options.state = plain('on')
			result.updatedFeedbacks.push(feedback)
		}
	}

	return result
}

export const UpgradeScripts = [v300]
