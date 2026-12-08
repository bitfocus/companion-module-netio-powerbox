# companion-module-netio-powerbox

Bitfocus Companion module for NETIO PowerBOX / PowerPDU, using the NETIO JSON API over HTTP.

See [companion/HELP.md](companion/HELP.md) for setup and usage, [CHANGELOG.md](CHANGELOG.md) for what changed in 3.0.0, and LICENSE.

## Development

```bash
yarn install
yarn test     # node:test against a local fake PDU (test/fake-netio.js); never contacts a real device
yarn lint
yarn build    # companion-module-build -> netio-powerbox-<version>.tgz, unpacked to build/netio-powerbox/ (import that folder in Buttons)
```

Code layout: `index.js` (InstanceBase wiring), `src/netio-client.js` (HTTP / JSON API), `src/controller.js` (polling, status, variables, actions), `src/definitions.js` (config, actions, feedbacks, presets), `src/upgrades.js` (upgrade scripts, append only).
