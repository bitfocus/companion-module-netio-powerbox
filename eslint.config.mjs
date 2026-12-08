import { generateEslintConfig } from '@companion-module/tools/eslint/config.mjs'

const base = await generateEslintConfig({})

export default [
	...base,
	{
		// package.json has "type": "module", so .js files are ES modules (the preset only marks *.mjs)
		files: ['**/*.js'],
		languageOptions: { sourceType: 'module' },
	},
	{ ignores: ['pkg/**', 'build/**'] },
]
