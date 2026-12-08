// Buttons imports a module as a folder, not a .tgz. Unpack the built package into
// build/<id>/ (companion/manifest.json, main.js, package.json) so that folder can be imported.
import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'))
const tgz = `${name}-${version}.tgz`
if (!existsSync(tgz)) throw new Error(`${tgz} not found: run companion-module-build first`)
rmSync('build', { recursive: true, force: true })
mkdirSync('build')
execFileSync('tar', ['xzf', tgz, '-C', 'build'])
const manifest = JSON.parse(readFileSync(`build/${name}/companion/manifest.json`, 'utf8'))
console.log(
	`Unpacked to build/${name}/ (module ${manifest.id} ${manifest.version}, API ${manifest.runtime.apiVersion}). Import that folder in Buttons.`,
)
