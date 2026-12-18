import { generateEslintConfig } from '@companion-module/tools/eslint/config.mjs'

const baseConfig = await generateEslintConfig({
	enableTypescript: true,
})

export default [
	...baseConfig,
	{
		// Yarn's own release artifacts, and the compiled tests
		ignores: ['.yarn/**', 'dist-test/**'],
	},
	{
		// node:test's describe() and it() return promises that the runner tracks itself
		files: ['src/**/__tests__/**/*.ts'],
		rules: {
			'@typescript-eslint/no-floating-promises': 'off',
		},
	},
]
