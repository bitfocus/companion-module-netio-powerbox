import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type {
	CompanionMigrationAction,
	CompanionMigrationFeedback,
	CompanionStaticUpgradeProps,
	JsonValue,
} from '@companion-module/base'
import { DEFAULT_CONFIG, type ModuleConfig, type ModuleSecrets } from '../config.js'
import { UpgradeScripts } from '../upgrades.js'
import { NetioOutputAction } from '../api/types.js'

const upgradeFromLegacyModule = UpgradeScripts[0]

const value = <T extends JsonValue>(v: T) => ({ value: v, isExpression: false as const })

function legacyAction(output: JsonValue, para: JsonValue): CompanionMigrationAction {
	return { id: 'a1', controlId: 'bank:1', actionId: 'setOutput', options: { output: value(output), para: value(para) } }
}

function legacyFeedback(output: JsonValue, isInverted = false): CompanionMigrationFeedback {
	return {
		id: 'f1',
		controlId: 'bank:1',
		feedbackId: 'outputs',
		options: { output: value(output) },
		isInverted: value(isInverted),
	}
}

function upgrade(props: Partial<CompanionStaticUpgradeProps<ModuleConfig, ModuleSecrets>>) {
	return upgradeFromLegacyModule(
		{ currentConfig: DEFAULT_CONFIG },
		{ config: null, secrets: null, actions: [], feedbacks: [], ...props },
	)
}

describe('upgrade from the original JavaScript module', () => {
	it('moves ip to host and the password into secrets', () => {
		const result = upgrade({ config: { ip: '192.0.2.10', password: 'secret' } as unknown as ModuleConfig })

		assert.deepEqual(result.updatedConfig, { ...DEFAULT_CONFIG, host: '192.0.2.10' })
		assert.deepEqual(result.updatedSecrets, { password: 'secret' })
		assert.equal('password' in (result.updatedConfig ?? {}), false)
	})

	it('leaves secrets alone when there was no password', () => {
		const result = upgrade({ config: { ip: '192.0.2.10' } as unknown as ModuleConfig })

		assert.equal(result.updatedSecrets, null)
	})

	it('keeps settings that are already in the new format', () => {
		const config: ModuleConfig = { ...DEFAULT_CONFIG, host: 'pdu.example', port: 8080, pollInterval: 5000 }
		const result = upgrade({ config })

		assert.deepEqual(result.updatedConfig, config)
	})

	it('converts setOutput to output_action', () => {
		const result = upgrade({ actions: [legacyAction('3', '0'), legacyAction(2, '1')] })

		assert.deepEqual(
			result.updatedActions.map((action) => [action.actionId, action.options.output, action.options.action]),
			[
				['output_action', value(3), value(NetioOutputAction.Off)],
				['output_action', value(2), value(NetioOutputAction.On)],
			],
		)
		assert.deepEqual(result.updatedActions[0].options.overrideDelay, value(false))
	})

	it('turns a variable in the output number into an expression', () => {
		const result = upgrade({ actions: [legacyAction('$(internal:custom_pdu_output)', '1')] })

		assert.deepEqual(result.updatedActions[0].options.output, {
			value: '$(internal:custom_pdu_output)',
			isExpression: true,
		})
	})

	it('converts the outputs feedback to output_state and keeps it inverted', () => {
		const result = upgrade({ feedbacks: [legacyFeedback('4', true)] })

		assert.equal(result.updatedFeedbacks.length, 1)
		const feedback = result.updatedFeedbacks[0]
		assert.equal(feedback.feedbackId, 'output_state')
		assert.deepEqual(feedback.options, { output: value(4) })
		assert.deepEqual(feedback.isInverted, value(true))
	})

	it('does not touch actions and feedbacks it does not know', () => {
		const other: CompanionMigrationAction = { id: 'a2', controlId: 'bank:2', actionId: 'output_action', options: {} }
		const result = upgrade({ actions: [other] })

		assert.deepEqual(result.updatedActions, [])
	})
})
