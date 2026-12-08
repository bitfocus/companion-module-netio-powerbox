# Changelog

## 3.0.0

- **No write on startup.** The old connection check POSTed the PDU's own `Outputs` back to it on every init and config change. Startup now only reads `netio.json` (GET). Write problems are reported when an action actually fails.
- **State over HTTP.** `netio.json` is polled (default every 2 s, 500 ms minimum, configurable). Status goes Ok / Connection failure / Authentication failure / Bad config, and an unreachable PDU is logged once per distinct error instead of on every poll.
- **Variables** per output: state, name, and current / load / energy when the PDU meters them; device name, model, firmware, global measurements.
- **Feedbacks:** "Output is on / off" (same id `outputs`, new `state` option) and "PDU is reachable". "Output is on / off" no longer shows Companion's built-in "Inverted" checkbox: an inverted feedback is true while the PDU cannot be read, so the output would look off. Use State "off" instead; it is false while the PDU cannot be read.
- **Actions:** "Set output" (same id `setOutput` and option ids `output` / `para`) gains Toggle (NETIO action 4) and Short on / Short off (3 / 2) with an optional delay. The output number is validated against the outputs the PDU reports before anything is sent. New "Re-read the PDU status now".
- **Password** is a `secret-text` field stored in Companion's secrets store.
- **New config fields:** JSON API port, poll interval.
- **Upgrade script** moves an existing plaintext password into secrets, converts numeric `para` values saved by the old presets to the dropdown's strings, and gives existing `outputs` feedbacks `state: on`, or `state: off` if they had the old Inverted box ticked.
- Presets: one toggle button per output, named after the PDU's output names.
- **Module API 2.x:** `@companion-module/base` ~2.2.2 (Companion 5.1+ / Bitfocus Buttons with 2.2 support), `@companion-module/tools` 3.x, runtime `node22`. The module is now ESM, default-exports its class and exports `UpgradeScripts`. Option fields can be expressions, except the action dropdown, which controls whether the delay field is shown.
- Status: wrong login is reported as Authentication failure, a read-only user as Insufficient permissions.
- The IP field accepts host names (no IP-only regex). `address:port` keeps working as in 2.2.1 and is split into IP and port by the upgrade script; the upgrade also converts the old text outlet number (`'1'`) to a number, or to an expression if it held variables (base helper `FixupNumericOrVariablesValueToExpressions`).
- Status reads and commands are kept in order: a read or a command answer that is older than what is shown is not applied, only one read runs at a time, and reconfiguring re-checks feedbacks at once.
- A command with no answer within 10 s is logged as "outcome unknown" and the state is re-read, instead of being reported as a failure.
- Uses Node's built-in `fetch`; axios removed.
- Tests: `yarn test` (node:test against a local fake PDU, no real device needed), including a `netio.json` recorded from a real 4KF on firmware 4.0.5 / JSON API 2.5.
