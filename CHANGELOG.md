# Changelog

## 3.0.0

- **No write on startup.** The old connection check POSTed the PDU's own `Outputs` back to it on every init and config change. Startup now only reads `netio.json` (GET). Write problems are reported when an action actually fails.
- **State over HTTP.** `netio.json` is polled (default every 2 s, 500 ms minimum, configurable). Status goes Ok / Connection failure / Bad config, and an unreachable PDU is logged once per distinct error instead of on every poll.
- **Variables** per output: state, name, and current / load / energy when the PDU meters them; device name, model, firmware, global measurements.
- **Feedbacks:** "Output is on / off" (same id `outputs`, new `state` option) and "PDU is reachable".
- **Actions:** "Set output" (same id `setOutput` and option ids `output` / `para`) gains Toggle (NETIO action 4) and Short on / Short off (3 / 2) with an optional delay. The output number is validated against the outputs the PDU reports before anything is sent. New "Re-read the PDU status now".
- **Password** is a `secret-text` field stored in Companion's secrets store.
- **New config fields:** JSON API port, poll interval.
- **Upgrade script** moves an existing plaintext password into secrets, converts numeric `para` values saved by the old presets to the dropdown's strings, and gives existing `outputs` feedbacks `state: on`.
- Presets: one toggle button per output, named after the PDU's output names.
- `@companion-module/base` ~1.15.1 (needs Companion 5.1.2+ or a Buttons release that runs 1.15 modules), runtime `node22`, built with `companion-module-build`. Uses Node's built-in `fetch`; axios removed.
- Tests: `yarn test` (node:test against a local fake PDU, no real device needed).
