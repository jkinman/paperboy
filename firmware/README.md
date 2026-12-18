# firmware

C++ that runs on the paperboy device (Seeed EE05: XIAO ESP32-S3 Plus + 7.5" UC8179
panel), plus the host tests for its pure logic. Read [SPEC.md](SPEC.md) for the
design and [KICKOFF.md](KICKOFF.md) for the decision log; this file is how to
build and test.

## Layout

| Path | What lives there |
|---|---|
| `main/` | The device application (`app_main`) and device-only code |
| `components/` | ESP-IDF components. The pure-logic ones (`frame`, `policy`, …) carry no ESP-IDF includes and are also built on the host |
| `host/` | The plain-CMake + doctest host test project (macOS/Linux) |
| `sdkconfig.defaults*` | Shared and per-variant ESP-IDF config ([SPEC.md](SPEC.md), Toolchain) |
| `partitions.csv` | The fixed-once partition table ([ADR 0010](../docs/adr/0010-frame-store-in-flash.md)) |
| `notes/` | Working notes (refresh timings, measurements) |

## Host tests

Pure-logic components are tested on the host with doctest, with no ESP-IDF
installed. One command:

```sh
firmware/host/run-tests.sh
```

It configures, builds and runs the suite and exits non-zero if any test fails.
To run one case, build once and pass doctest's own filters:

```sh
firmware/host/run-tests.sh
firmware/host/build/paperboy_host_tests --test-case="<name>"
```

## Device build

Needs ESP-IDF **6.1.x** (`idf.py`). CI builds the device in the pinned
`espressif/idf:v6.1.1` image, so a host checkout without ESP-IDF can still run
the host tests above.

```sh
cd firmware
idf.py set-target esp32s3

# prod: the deployed server
idf.py -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.defaults.prod" build

# dev: a local server or tunnel
cp sdkconfig.dev.example sdkconfig.dev   # once
$EDITOR sdkconfig.dev                     # your dev server URL
idf.py -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;sdkconfig.defaults.dev;sdkconfig.dev" build
```

Flash and watch the console (on USB-Serial-JTAG):

```sh
idf.py -p /dev/ttyACM0 flash monitor
```

## Secrets

Never commit Wi-Fi credentials or local/tunnel URLs. `sdkconfig.dev` and the
generated `sdkconfig` are gitignored; only `sdkconfig.dev.example` is tracked.
The prod server URL is deployment config, not repo content, so
`sdkconfig.defaults.prod` carries a placeholder that the release pipeline
replaces.
