// Bitfocus Companion / Buttons module for NETIO PowerBOX / PowerPDU, using the NETIO JSON API over HTTP.
// Module API 2.x: Companion imports the default-exported class and the UpgradeScripts export.
import { InstanceBase } from '@companion-module/base'
import { NetioController } from './src/controller.js'
import * as definitions from './src/definitions.js'

export { UpgradeScripts } from './src/upgrades.js'

export default class NetioInstance extends InstanceBase {
	async init(config, _isFirstInit, secrets) {
		this.ctrl = new NetioController(this)
		this.setActionDefinitions(definitions.actions(this.ctrl))
		this.setFeedbackDefinitions(definitions.feedbacks(this.ctrl))
		this.onOutputsChanged()
		this.applyConfig(config, secrets)
	}

	async configUpdated(config, secrets) {
		this.applyConfig(config, secrets)
	}

	applyConfig(config, secrets) {
		this.config = config || {}
		// Starting a connection only reads netio.json (GET); nothing is written to the PDU until an action runs.
		this.ctrl.configure(this.config, secrets || {})
	}

	async destroy() {
		this.ctrl?.dispose()
	}

	getConfigFields() {
		return definitions.configFields()
	}

	/** Called by the controller when the PDU reports a different set of outputs or names. */
	onOutputsChanged() {
		const { sections, presets } = definitions.presets(this.ctrl)
		this.setPresetDefinitions(sections, presets)
	}
}
