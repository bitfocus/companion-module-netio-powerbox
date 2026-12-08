# NETIO PowerBOX / PowerPDU

Switches and monitors the power outputs of NETIO PowerBOX / PowerPDU devices through the NETIO **JSON API** (M2M API, JSON over HTTP).

## Setting up the PDU

In the PDU's web interface open **M2M API Protocols > JSON API**:

- **Enable JSON API**, and note the port (default 80).
- **Enable READ-ONLY** and **Enable WRITE** as needed. Each has its own username and password, separate from the admin login.
- To switch outputs from Companion, use a user with **WRITE** access. A read-only user shows output state, but switching fails with "Forbidden".
- Do not keep the factory default `netio` / `netio`. Empty username and password means no authentication.

## Configuration

| Field                                    | Meaning                                                                    |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| PDU IP address or host name              | Address of the PDU. `address:port` also works and overrides the port field |
| JSON API port                            | Port set in the JSON API settings (default 80)                             |
| Poll interval                            | How often `netio.json` is read, in ms (default 2000, min 500, max 60000)   |
| Use authentication / Username / Password | JSON API user. The password is stored as a secret.                         |

Starting or reconfiguring the connection only **reads** the PDU (HTTP GET). Nothing is written until an action runs.

## Actions

| Action                                          | Description                                                                                                                                                                                                                                                          |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Set output on / off / toggle / short on-off** | On, Off, Toggle, Short on (on, then off after the delay), Short off (off, then on after the delay, e.g. power-cycle). The delay is in ms; 0 uses the delay set on the PDU. The output number is checked against the outputs the PDU reports before anything is sent. |
| **Re-read the PDU status now**                  | Reads `netio.json` immediately.                                                                                                                                                                                                                                      |

## Feedbacks

| Feedback               | Description                                                                                                                                                                             |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Output is on / off** | True while the PDU reports the output in the chosen state. False while the PDU cannot be read. There is no Inverted checkbox, so an unreachable PDU never looks "off": use State "off". |
| **PDU is reachable**   | True while polling succeeds.                                                                                                                                                            |

## Variables

- `connected`, `device_name`, `model`, `firmware`, `num_outputs`
- Per output: `output_N_state` (true/false), `output_N_name`
- When the PDU meters per output: `output_N_current` (mA), `output_N_load` (W), `output_N_energy` (Wh)
- When the PDU reports global measurements: `voltage`, `frequency`, `total_current`, `total_load`, `total_energy`

## Presets

One toggle button per output, with the "Output is on" feedback. Presets appear after the first successful read.

## Status

- **OK**: the PDU answers.
- **Connection failure**: timeout, refused, unreachable (logged once per distinct error, not on every poll).
- **Authentication failure**: wrong username or password (401).
- **Bad config**: no IP, or the JSON API is disabled on the PDU (404).
- **Insufficient permissions**: the last switching command was refused because the user is read-only (403).
- **Warning**: the last switching command failed for another reason.

The last two are cleared by the next successful command or a config change.

A switching command that gets no answer within 10 seconds is **not** reported as failed, because the PDU may have switched and answered late (a second toggle would switch it back). The log says the outcome is unknown, and the module re-reads the PDU so the feedbacks show the real state.
