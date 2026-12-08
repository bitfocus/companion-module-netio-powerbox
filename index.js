'use strict'
// Bitfocus Companion / Buttons module for NETIO PowerBOX / PowerPDU, using the NETIO JSON API over HTTP.
const { InstanceBase, runEntrypoint } = require('@companion-module/base')
const { NetioController } = require('./src/controller')
const { UpgradeScripts } = require('./src/upgrades')
const definitions = require('./src/definitions')

class NetioInstance extends InstanceBase {
	async init(config, _isFirstInit, secrets) {
		this.ctrl = new NetioController(this)
		this.setActionDefinitions(definitions.actions(this.ctrl))
		this.setFeedbackDefinitions(definitions.feedbacks(this.ctrl))
		this.setPresetDefinitions({})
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
		this.ctrl?.stop()
	}

	getConfigFields() {
		return definitions.configFields()
	}

	/** Called by the controller when the PDU reports a different set of outputs or names. */
	onOutputsChanged() {
		this.setPresetDefinitions(definitions.presets(this.ctrl))
	}
}

runEntrypoint(NetioInstance, UpgradeScripts)
