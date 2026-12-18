# Firmware facts for the EE05 + UC8179 build (2026-12-18)

Research input for the firmware kickoff. Scope: toolchain, ESP32-S3 deep sleep, wake + Wi-Fi + TLS cost, UC8179 partial refresh, the EE05 pin map, and OTA. The sources are primary wherever possible: Espressif source and datasheet, Seeed's library source, and GxEPD2 source. Anything not verified is marked **UNVERIFIED**.

Source versions read: ESP-IDF **v5.5.7** tag (some checks repeated on v6.1.1), ESP32-S3 datasheet **v2.2** (2026-03-05), Seeed_GFX `0dfdd71` (2026-09-04), Seeed_GFX2 `0a70447` (2026-12-18), GxEPD2 1.6.9 (`de82887`), GxEPD2_4G 1.0.9, and arduino-esp32 `master` variants.

## Summary

| # | Question | Answer | Confidence |
|---|---|---|---|
| 1a | Official PlatformIO vs pioarduino | **The official `espressif32` platform now tracks current releases.** v8.0.0 (2026-10-19) added Arduino 3.3.12. v9.0.0 (2026-11-30) ships Arduino **4.0.0** and ESP-IDF **6.1.1**. pioarduino is no longer *required*. It still carries a `seeed_xiao_esp32_s3_plus` board file, which the official platform lacks (it only has `seeed_xiao_esp32s3`). | Verified (release notes, board dirs) |
| 1b | Current ESP-IDF stable | GitHub's "latest" release is **v6.1.1** (2026-11-16). The newest tag is **v5.5.7** (2026-12-16, maintenance). v6.2-beta1 is a prerelease. | Verified (GitHub releases API) |
| 1c | Host tests on macOS | Yes. The IDF `linux` target is a **preview** target and works on macOS (its docs say so). A plain CMake/Unity (or PlatformIO `native`) build of pure-logic modules is simpler and has no IDF dependency. | Verified (IDF docs); PIO native not re-read |
| 2a | RTC memory | **8 KB RTC FAST + 8 KB RTC SLOW**, both retained in deep sleep. `RTC_DATA_ATTR` goes to SLOW by default. A small tail of FAST is reserved by IDF. | Verified (datasheet, linker script) |
| 2b | PSRAM in deep sleep | **Lost.** Deep sleep keeps only RTC memory and peripherals. There is no PSRAM retention option in deep sleep (light sleep can keep it powered). | Verified (IDF low-power docs) |
| 2c | Deep-sleep current | Chip: **7 µA** (RTC memory only) / **8 µA** (RTC memory + RTC peripherals, e.g. ext1 with RTC pull-ups). Board-level EE05 figure: **UNVERIFIED**, measure it. | Chip verified (datasheet Table 5-10) |
| 2d | ext1 ANY_LOW on GPIO2/3/8 | **Yes.** GPIO0–21 are RTC_GPIO0–21. S3 ext1 supports `ESP_EXT1_WAKEUP_ANY_LOW`; `ALL_LOW` is ESP32-only. | Verified (datasheet, `esp_sleep.h`) |
| 2e | Wake → `app_main` | No Espressif number found (**UNVERIFIED**). The big lever: **`CONFIG_SPIRAM_MEMTEST` defaults to y and costs ~1 s per 4 MB**, so ~2 s per wake on 8 MB. Turn it off. | Lever verified (IDF docs, Kconfig) |
| 3a | Wake → Wi-Fi → HTTPS → sleep time/energy | No credible measured S3 figure found (**UNVERIFIED**). Datasheet: RX 88 mA, TX peak 283–340 mA. Estimate ~1–3 s awake at ~80–120 mA average ≈ **0.03–0.1 mAh per wake** (my arithmetic). | Estimate only |
| 3b | TLS session resumption | **Yes, within one boot.** `esp_http_client_config_t.save_client_session` and `esp_tls_get_client_session()` with `CONFIG_ESP_TLS_CLIENT_SESSION_TICKETS`. **Across deep sleep: not built in.** Serialise the session with mbedTLS `mbedtls_ssl_session_save()`/`_load()` into RTC memory, through raw esp-tls (`esp_tls_cfg_t.client_session`). | API verified; persistence path is my design, **UNVERIFIED** in practice |
| 4a | Partial refresh needs old image? | **Yes.** UC8179 KW mode picks the waveform from each pixel's (old DTM1, new DTM2) pair. N2OCP copies new→old after each refresh, but only while the controller keeps its RAM. | Verified via driver source; datasheet not readable |
| 4b | RAM retained through DSLP / power cut? | **No** for deep sleep (DSLP, 07h A5h): Seeed_GFX2 says so explicitly, and GxEPD2 and the Good Display spec agree. Cutting `PWR_EN` necessarily loses it too. So after every MCU deep-sleep cycle the firmware must re-send the old plane. | Verified (library source), datasheet secondary |
| 4c | Window only or whole frame? | **Window only** when using partial-in (91h) + partial window (90h): Seeed_GFX2 pushes just the window's old bytes. GxEPD2 instead refreshes full-screen differentially (`usePartialUpdateWindow = false`, "for better image"). | Verified (source) |
| 5 | EE05 pins | **SCK GPIO7 (D8), MOSI GPIO9 (D10), CS GPIO44, DC GPIO10, RST GPIO38, BUSY GPIO4, PWR_EN GPIO43**, MISO unused. Keys GPIO2/3/8; BAT_ADC GPIO1 (ADC1_CH0); ADC_EN GPIO39. | Verified (Seeed_GFX + Seeed_GFX2 source, Seeed wiki for keys); ADC pins from secondary + schematic nets |
| 6a | App rollback | `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE` + `esp_ota_mark_app_valid_cancel_rollback()` / `esp_ota_mark_app_invalid_rollback_and_reboot()`. | Verified (Kconfig, header) |
| 6b | Signed apps without secure boot on S3 | **Yes.** `CONFIG_SECURE_SIGNED_APPS_NO_SECURE_BOOT` (depends only on `!SECURE_BOOT`), RSA-3072 scheme (S3 has `SOC_SECURE_BOOT_V2_RSA`). | Verified (Kconfig, soc_caps) |

Things the hardware docs should know about (details in §5): **GPIO43/44 are UART0 TX/RX**, and **GPIO3 is a strapping pin**.

---

## 1. Toolchain

### Official PlatformIO platform is current again
- `platformio/platform-espressif32` releases (GitHub API, read 2026-12-18):
  - v6.12.0 (2025-07-31) added ESP-IDF 5.5. v6.13.0 (2026-02-26) added ESP-IDF 5.5.3.
  - v7.0.0 (2026-04-30) added ESP-IDF 6.0.
  - **v8.0.0 (2026-10-19): "Added support for Arduino core v3.3.12"**, plus ESP-IDF 6.1 (v7.1.0). This is the first official release with Arduino 3.x.
  - **v9.0.0 (2026-11-30): "Added support for Arduino core v4.0.0" and "ESP-IDF v6.1.1"**. Supported frameworks: Arduino v4.0.0 (based on IDF v6.1.1), ESP-IDF v6.1.1.
  - Source: <https://github.com/platformio/platform-espressif32/releases>
- Before v8, Arduino 3.x was officially unsupported ([platformio/platform-espressif32#1225](https://github.com/platformio/platform-espressif32/issues/1225)), which is why the community fork [pioarduino/platform-espressif32](https://github.com/pioarduino/platform-espressif32/releases) exists. pioarduino's latest are `61.04.00` (Arduino 4.0.0 / IDF 6.1.1, 2026-11-19) and `55.03.313` (Arduino 3.3.13 / IDF 5.5.6, 2026-11-17).
- Board definitions: the official platform's `boards/` has `seeed_xiao_esp32s3.json` but **no `seeed_xiao_esp32_s3_plus`**. pioarduino has `seeed_xiao_esp32_s3_plus.json`. The Plus has 16 MB flash and 8 MB OPI PSRAM, so on the official platform a custom board JSON or overrides (flash size, `memory_type`/PSRAM) are needed.
- arduino-esp32 releases: **4.0.0** (2026-11-19, stable), 3.3.13 (2026-11-17). The 3.x line is still maintained. <https://github.com/espressif/arduino-esp32/releases>
- Seeed's own docs point Arduino users at **Seeed_GFX2** with board "XIAO ESP32S3 Plus" and "OPI PSRAM" enabled. Source: <https://wiki.seeedstudio.com/epaper_ee05/> (read via fetch).

### ESP-IDF stable version
From `gh api repos/espressif/esp-idf/releases`:

| Tag | Date | Note |
|---|---|---|
| v5.5.7 | 2026-12-16 | newest tag, 5.5 maintenance |
| v6.2-beta1 | 2026-12-08 | prerelease |
| v5.4.5 | 2026-11-27 | |
| **v6.1.1** | 2026-11-16 | GitHub "latest release" |
| v6.0.3 | 2026-09-02 | |

**Current stable is v6.1.1** (the newest feature line). v5.5.x is the line Arduino 3.3.x builds on.

### Host-side unit tests on macOS
- ESP-IDF docs, *Running ESP-IDF Applications on Host* (`docs/en/api-guides/host-apps.rst`, v5.5.7 and v6.1.1): "Running ESP-IDF applications on host is currently still an experimental feature". The POSIX/Linux simulator "is available on ESP-IDF as a **preview** target" (`idf.py --preview set-target linux`), and "despite the name, the FreeRTOS POSIX/Linux simulator currently also works on macOS". Only some components are ported, and CMock is the other option. <https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/host-apps.html>
- For *pure logic* (protocol parsing, scheduling, frame diffing), a plain CMake or PlatformIO `native` environment with Unity needs no IDF at all and is the simpler choice. (PlatformIO `native`/unit-testing docs were not re-read this session.)

## 2. ESP32-S3 deep sleep

### RTC memory
- Datasheet v2.2 §4.1.2: "RTC FAST memory: **8 KB** SRAM … It can retain data in Deep-sleep mode" and "RTC SLOW Memory: **8 KB** SRAM … It can retain data in Deep-sleep mode".
- Linker script `components/esp_system/ld/esp32s3/memory.ld.in` (v5.5.7):
  - `rtc_iram_seg … len = 0x2000 - RESERVE_RTC_MEM` (FAST, "Persists over deep sleep"; the tail is reserved for RTC timer data and optional bootloader data).
  - `rtc_slow_seg … len = 0x2000` (minus `CONFIG_ULP_COPROC_RESERVE_MEM` if ULP is used).
  - `RTC_DATA_ATTR` maps to `rtc_data_location`, which is SLOW unless `CONFIG_ESP32S3_RTCDATA_IN_FAST_MEM` is set.
- `RTC_NOINIT_ATTR` uses the same RTC regions but isn't zeroed on boot. Deep-sleep stub docs: "Data in RTC memory is initialized whenever the SoC restarts, except when waking from Deep-sleep." <https://docs.espressif.com/projects/esp-idf/en/v5.5.5/esp32s3/api-guides/deep-sleep-stub.html>
- **Implication:** a 48 KB 1-bit "previous frame" **cannot** live in RTC memory. Keep it in flash (a dedicated partition or file) or re-derive it, e.g. keep the last frame's hash in RTC and the last frame in flash, or re-download it.

### PSRAM
- IDF *Low Power Modes* doc (`low-power-mode-soc.rst`, v5.5.7): "Deep-sleep mode is designed to achieve better power performance by retaining **only RTC/LP memory and peripherals** during sleep, while all other modules are shut down." For light sleep it notes "cutting power to PSRAM would result in data loss".
- **Answer: PSRAM content is lost in deep sleep. There is no retention option** (only light sleep can keep PSRAM powered).

### Current
Datasheet v2.2 Table 5-10, "Current Consumption in Low-Power Modes":

| Mode | Condition | Typ |
|---|---|---|
| Light-sleep | VDD_SPI and Wi-Fi powered down | 240 µA (+140 µA for 8 MB octal PSRAM at 3.3 V) |
| Deep-sleep | RTC memory and RTC peripherals powered up | **8 µA** |
| Deep-sleep | RTC memory powered up, RTC peripherals down | **7 µA** |
| Power off | CHIP_PU low | 1 µA |

These are chip-only. The XIAO module (buck regulator, charger, LED) and EE05 (TPS22916 load switches, key pull-ups, dividers) add to them. **Board-level sleep current is UNVERIFIED.** Seeed forum users report anywhere from ~14 µA to 100+ µA on the plain XIAO ESP32S3 ([thread](https://forum.seeedstudio.com/t/xiao-esp32s3-deep-sleep-current/267058)). Measure the real board.

### ext1 on GPIO2 / GPIO3 / GPIO8
- Datasheet Table 2-6 "RTC Functions": pins GPIO0…GPIO21 are **RTC_GPIO0…RTC_GPIO21**. GPIO2, 3 and 8 are RTC IOs (also `SOC_RTCIO_PIN_COUNT 22` in `soc_caps.h`).
- `components/esp_hw_support/include/esp_sleep.h` (v5.5.7): `ESP_EXT1_WAKEUP_ALL_LOW / ANY_HIGH` exist only under `#if CONFIG_IDF_TARGET_ESP32`. All other targets get `ESP_EXT1_WAKEUP_ANY_LOW = 0, ESP_EXT1_WAKEUP_ANY_HIGH = 1`, with `ALL_LOW` deprecated: "no longer supported after ESP32".
  - `esp_sleep_enable_ext1_wakeup()` "will be deprecated in release/v6.0"; use `esp_sleep_enable_ext1_wakeup_io(mask, ESP_EXT1_WAKEUP_ANY_LOW)`.
- `sleep_modes.rst`: ext1 "supports wakeup even when the RTC peripheral is powered down … ESP-IDF will automatically lock the state of the wakeup pin". Use `esp_sleep_get_ext1_wakeup_status()` to see which key woke the chip, and call `rtc_gpio_deinit()` before reusing the pins as digital GPIO.
- The EE05 keys have external 10 kΩ pull-ups to 3.3 V and are active low ([Seeed wiki](https://wiki.seeedstudio.com/epaper_ee05/)), so `ANY_LOW` over mask `(1<<2)|(1<<3)|(1<<8)` is the right config. No internal pulls are needed, which may allow the 7 µA mode.
- **Answer: yes.**

### Wake → `app_main`
- No official Espressif figure for S3 deep-sleep wake-to-`app_main` was found (**UNVERIFIED**). The deep-sleep stub doc only says the wake "is much longer, compared to Light-sleep … as ROM and RAM are both powered down … and the CPU needs more time for SPI booting".
- Documented levers (`docs/en/api-guides/performance/speed.rst`, "Improving Startup Time", v5.5.7):
  - **`CONFIG_SPIRAM_MEMTEST`**: "can have a large impact on startup time (approximately **1 second per 4 MB** of memory tested)". The Kconfig default is **`y`**, so roughly 2 s per wake on 8 MB PSRAM. **Disable it.**
  - `CONFIG_BOOTLOADER_SKIP_VALIDATE_IN_DEEP_SLEEP`: "allows a faster wake from sleep" (a security compromise only with Secure Boot).
  - Log levels (`CONFIG_BOOTLOADER_LOG_LEVEL`, `CONFIG_LOG_DEFAULT_LEVEL`) have "a large impact"; `CONFIG_RTC_CLK_CAL_CYCLES=0` saves a little.
  - The example `examples/system/startup_time` has a tuned `sdkconfig.defaults` (QIO flash, WARN logs, skip validate on power-on).
- Measure with `esp_timer_get_time()` at `app_main` entry plus a scope on a GPIO.

## 3. Wi-Fi + TLS wake cost

### Time and energy
- No primary or credible measured end-to-end figure for **ESP32-S3** wake → Wi-Fi (cached BSSID/channel) → HTTPS GET → sleep was found. **UNVERIFIED.**
- Secondary data points:
  - The [RaftCore PR #37](https://github.com/robdobsn/RaftCore/pull/37) reports Wi-Fi start → IP in **170–200 ms** with fast reconnect (stored BSSID/channel), on a different chip (ESP32-C5). Its deep-sleep fast-wake path is noted as not hardware-tested.
  - Hobby blogs claim stored BSSID+channel cuts reconnect from ~3 s to under 0.5–1 s. These aren't controlled.
- Datasheet v2.2 Table 5-7 (3.3 V, 25 °C):
  - TX peak 340 mA (802.11b @21 dBm), 291 mA (11g @19 dBm), 283 mA (HT20 MCS7 @18.5 dBm).
  - RX **88 mA** (HT20).
  - Modem-sleep at 240 MHz: 33–92 mA, depending on load.
- **Estimate (mine, not measured):**
  - Assume ~1–3 s awake at ~80–120 mA average. That's 0.03–0.1 mAh per wake, or **~40–145 mAh/day at 1440 wakes/day**, consistent with the SPEC's 70–120 mAh/day guess.
  - The TLS full handshake (RSA/ECDHE on the S3 at 240 MHz) is likely the biggest single CPU cost after association. Resumption mainly saves the certificate verify and key exchange. **UNVERIFIED magnitude.**
  - The panel refresh (~1.5–3 s on refresh wakes) adds panel current on top, **UNVERIFIED**.

### TLS session resumption support (verified in source, v5.5.7, same in v6.1.1)
- `components/esp-tls/Kconfig`: `ESP_TLS_CLIENT_SESSION_TICKETS` ("Enable client session tickets … RFC5077"), which depends on `MBEDTLS_CLIENT_SSL_SESSION_TICKETS` (default **y**).
- `esp_tls.h`:
  - `typedef struct esp_tls_client_session { mbedtls_ssl_session saved_session; } esp_tls_client_session_t;`
  - `esp_tls_cfg_t.client_session`
  - `esp_tls_get_client_session(esp_tls_t*)`: "can be passed again in the esp_tls_cfg_t structure … for session resumption"
  - `esp_tls_free_client_session()`
- `esp_http_client.h`: `bool save_client_session` in `esp_http_client_config_t`. In `esp_http_client.c` the client saves the ticket after connect (`ESP_TRANSPORT_SESSION_TICKET_SAVE`) and reuses it on the next connect of the **same client handle** (`…_USE`). `esp_transport_ssl_session_ticket_operation()` is the transport-level API.
- **Across deep sleep:** nothing in IDF persists the session.
  - `mbedtls_ssl_session` contains pointers (ticket buffer, and peer cert if `MBEDTLS_SSL_KEEP_PEER_CERTIFICATE`, default **y** in v5.5.7, **n** in v6.1.1), so raw-copying the struct into RTC memory is not safe.
  - mbedTLS (3.6.8, as bundled in v5.5.7) provides `mbedtls_ssl_session_save()` / `mbedtls_ssl_session_load()`, documented as "On client, this can be used for saving session data, potentially in non-volatile storage, for resuming later". So the workable path is raw esp-tls: after the handshake, `esp_tls_get_client_session()` → `mbedtls_ssl_session_save()` into an `RTC_DATA_ATTR` buffer; on wake, `mbedtls_ssl_session_load()` → `cfg.client_session`.
  - Serialized size has to fit the 8 KB RTC SLOW budget. It is probably a few hundred bytes without the peer cert, **UNVERIFIED**.
  - `esp_http_client` doesn't expose a way to inject a saved session (only `save_client_session`), so it needs esp-tls directly or a custom transport. **UNVERIFIED in practice.**
- **Server side, UNVERIFIED:** whether the Vercel edge issues session tickets that a reconnect ~60 s later can resume (TLS 1.2 tickets vs TLS 1.3 PSK; `MBEDTLS_SSL_PROTO_TLS1_3` is default **n** in both v5.5.7 and v6.1.1). Check with `openssl s_client -sess_out/-sess_in` against the real host.

## 4. UC8179 partial refresh

The UC8179 datasheet itself could not be read: the Good Display CDN returned 403 and Waveshare's copy didn't extract. The findings below come from the vendor driver code (Seeed, Good Display demo via GxEPD2) plus panel-spec descriptions surfaced by search. **Treat register-bit semantics as UNVERIFIED against the datasheet.**

### Old image (DTM1) and N2OCP
- In B/W (KW) mode, DTM1 (`0x10`) holds the **old** frame and DTM2 (`0x13`) the **new** frame. The LUT applied per pixel is chosen by the (old, new) pair: LUTWW/LUTKW/LUTWK/LUTKK, registers `0x21–0x24`.
  - Seeed_GFX2 `Driver_UC8179.h`: `#define UC8179_DTM1 0x10 // Display update - old data`, `#define UC8179_DTM2 0x13 // … new data`.
- CDI register `0x50` bit **N2OCP** makes the controller copy new→old after a refresh.
  - GxEPD2 `_InitDisplay`: `_writeData(0x29); // LUTKW, N2OCP: copy new to old`.
  - GxEPD2's header says "set current and previous buffers equal … done by controller (N2OCP)".
  - Seeed's partial path writes `0x50 0xA9 0x07`.
- So the controller keeps "old" for you **as long as its RAM survives**.

### RAM through deep sleep or power cut: not retained
- **Seeed_GFX2** (`Driver_UC8179.cpp`, `pushNewColors`): "Partial session: the differential waveform needs the real 'old' window in DTM1 as well as the new window in DTM2 … pushing new-only here (as the original library did) **ghosts once the controller RAM was lost to deep sleep**."
  - It keeps a 48 KB `_oldCache` of the last displayed 1-bpp frame in MCU RAM and streams the window's old bytes to DTM1 before each partial update (`pushOldWindow()`).
- **GxEPD2** added `init(…, initial)` "for re-init after processor deep sleep wakeup" and `writeImageToPrevious()` / `writeImagePartToPrevious()` (v1.6.6/1.6.8 changelog) so callers can restore the previous buffer.
  - It also forces the first refresh after init to be full: "initial refresh needs to be full update … as the screen content may differ from the 'previous buffer' content".
- `hibernate()` in both libraries sends `0x02` (power off), then `0x07 0xA5` (deep sleep). Wake is by hardware reset (RST) plus a full re-init.
- Panel-maker specs (Waveshare/Good Display, via search) list deep sleep at ~1–5 µA with "RAM data not retained". This is **secondary, UNVERIFIED** against the UC8179 PDF.
- Cutting `PWR_EN` removes VCC from the controller, so the RAM is necessarily lost. Re-init and re-send both planes after power-up.
- **Firmware implication:** the ESP32 also loses PSRAM in deep sleep (§2), so the old frame must come from **flash** (or be re-fetched) on every wake that does a partial or fast refresh. Alternatively keep the panel powered and in power-off (`0x02`, not `0x07`), so RAM is retained, at the cost of the controller's standby current (**UNVERIFIED** figure).

### Window only or whole frame?
- **Seeed_GFX / Seeed_GFX2 partial path:**
  1. `0x50 A9 07`, `0x91` (partial in), `0x90 x0 x1 y0 y1 01` (window).
  2. Push **only the window's** old bytes to `0x10` (GFX2) and new bytes to `0x13`.
  3. `0x12` (refresh).
  - Partial init: `0x00 0x1F` (LUT from OTP, KW), `0x04` (power on), `0xE0 0x02` (TSFIX), **`0xE5 0x6E`** (force temperature 110, which selects the OTP's fast partial waveform).
  - The window's x is 8-pixel aligned.
- **GxEPD2_750_GDEY075T7:**
  - Writes image data inside `0x91 … 0x92`, windowed, but by default refreshes **full screen** (`usePartialUpdateWindow = false; // set false for better image`). It relies on the differential LUT so unchanged pixels don't flash.
  - Partial from OTP: `0xE0 0x02`, `0xE5 0x6E`. Fast full: `0xE5 0x5A` (90).
  - Measured times in the header: full refresh 1200 ms, partial 450 ms, power on 140 ms, power off 42 ms.
- **Answer:** in partial-in mode the controller only needs old+new data **for the window**. A full-screen differential refresh needs the whole old frame.

### 4-gray
- 4-gray uses **both planes as the two bit-planes of a 2-bpp pixel**, not old/new:
  - Seeed_GFX2 `pushGrayColors` writes one bit of each pixel to `0x10` and the other to `0x13`.
  - Gray init: `0x00 0x3F` (LUT **from registers**), `0x50 0x10 0x07`, `0xE3 0x88`, `0x52 0x00`, then `LUT_*_GRAY` tables to `0x20–0x24`.
  - Seeed also has an OTP gray path (`UC8179_INIT_GRAY_OTP`, `0x06 27 27 18 17`) that it probes for.
- GxEPD2_4G `_Init_4G`: `0x00 0x3f // 4G update LUT from registers`, `0x50 0x31`, register LUTs, and both planes cleared to 0xFF.
  - README: "on GDEY075T7 grey level partial window update looks bad (greys out remainder) … disabled by default".
- **Consequence:** after a 4-gray refresh DTM1 does *not* hold a valid 1-bit "previous" image. The next 1-bit partial or fast update must re-send the old plane explicitly (a 1-bit render of what's on screen), or do a full refresh.

## 5. EE05 pin map

| Signal | GPIO | XIAO pin | Source |
|---|---|---|---|
| SCK | **7** | D8 | Seeed_GFX `EPaper_Board_Pins_Setups.h` (`TFT_SCLK D8`), Seeed_GFX2 `esp32DisplayPins()`; D8=7 per arduino-esp32 `variants/XIAO_ESP32S3_Plus/pins_arduino.h` |
| MOSI | **9** | D10 | same (`TFT_MOSI D10`; D10=9) |
| MISO | — | — | `TFT_MISO -1` (panel is write-only; note GPIO8 = XIAO's default MISO = Key3) |
| CS | **44** | D7 | `#define TFT_CS 44 // D7` |
| DC | **10** | D16 | `#define TFT_DC 10 // D16` |
| RST | **38** | D11 | `#define TFT_RST 38 // D11` |
| BUSY | **4** | D3 | `#define TFT_BUSY 4 // D3` |
| PWR_EN (panel 3V3 switch) | **43** | D6 | `#define TFT_ENABLE 43 //D6`; Seeed_GFX2 passes 43 as the enable pin |
| Key1 / Key2 / Key3 | **2 / 3 / 8** | D1 / D2 / D9 | Seeed wiki: "mapped to D1 (GPIO2), D2 (GPIO3) and D9 (GPIO8) … 10k external pull-up (active LOW)" |
| BAT_ADC | **1** (ADC1_CH0) | D0 | FrameOS EE05 page ("2:1 divider on GPIO 1, switched on by GPIO 39"); the schematic has `BAT_ADC` and `ADC_EN` nets; D0=1, D12=39 per the variant file |
| ADC_EN | **39** | D12 | same |

- Seeed_GFX2 `XIAO_ePaper_Board_Configs.h` (EE05 = `esp32DisplayPins(10, -1)` → CS 44, DC 10, RST 38, MOSI D10, SCLK D8, BUSY 4, enable 43). A comment there says the S3 path is "aligned with the hardware-verified Seeed_GFX ePaper setups". SPI runs at **10 MHz** write / 4 MHz read on HSPI.
- The Seeed_GFX2 example `Custom_Demo.ino` for the EE05 7.5" panel: `Bus_SPI bus(44, 10, 38, D10, -1, D8, 10000000);`.
- Schematic: <https://files.seeedstudio.com/wiki/Epaper/EE05/XIAO_ePaper_Display_Board_Ex05_V1.0.pdf> (KiCad, v1.0, 2025-12-17).
  - Its text has the nets `SPI0_SCL`, `SPI0_MOSI`, `SPI0_CS`, `EDP_DC`, `EDP_RES`, `EDP_BUSY`, `PWR_EN`, `ADC_EN`, `BAT_ADC` and TPS22916 switches U4/U5/U9.
  - The net-to-pin mapping couldn't be extracted from the PDF text, so the GPIO numbers above rest on Seeed's library code (primary vendor source) and agree with the reference map already in `hardware/wiring.md`.
- The ADC pins (GPIO1/GPIO39) rest on FrameOS plus schematic net names, **not** on a Seeed pin table. Confirm with a meter.

**Pin hazards (datasheet v2.2, inference for our board):**
- **GPIO43/44 are UART0 TX/RX** (datasheet §2.3.4: "GPIO43, GPIO44 : UART0 interface").
  - By default (§3.3) the ROM prints boot messages to UART0, so **PWR_EN (GPIO43) will toggle during every boot/wake** until the app takes the pin. Expect a brief panel power glitch on wake.
  - Also, the IDF/Arduino console must not use UART0: use USB-Serial-JTAG (`CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG`).
  - ROM UART printing can be disabled via eFuse/register (TRM "Chip Boot Control"). **Not tested.**
- **GPIO3 (Key2) is a strapping pin** for JTAG source selection. With default eFuses (`EFUSE_STRAP_JTAG_SEL = 0`) GPIO3 is "Ignored" (Table 3-5), so holding Key2 during reset is harmless.
- GPIO39 (ADC_EN) is MTCK, a JTAG pin. That's fine as long as pad JTAG isn't used; USB-JTAG is the default.

## 6. OTA

- **Rollback**
  - `components/bootloader/Kconfig.app_rollback` (v5.5.7): `config BOOTLOADER_APP_ROLLBACK_ENABLE` "Enable app rollback support", default n. The new app boots in `ESP_OTA_IMG_PENDING_VERIFY`. "If during the first boot a new app the power goes out or the WDT works, then roll back will happen."
  - `esp_ota_ops.h`: `esp_ota_mark_app_valid_cancel_rollback()`, `esp_ota_mark_app_invalid_rollback()`, `esp_ota_mark_app_invalid_rollback_and_reboot()`.
  - `BOOTLOADER_APP_ANTI_ROLLBACK` (eFuse security version) is separate and optional.
  - **Deep-sleep caveat (inference):** mark the app valid only after a full good cycle (Wi-Fi + successful poll + draw). If the device deep-sleeps before that, the next wake is a fresh boot of a still-`PENDING_VERIFY` image, and the bootloader then treats it as failed and rolls back. **Verify this behaviour on hardware.**
- **Signed apps without hardware secure boot**
  - `components/bootloader/Kconfig.projbuild`: `config SECURE_SIGNED_APPS_NO_SECURE_BOOT` "Require signed app images", `depends on !SECURE_BOOT`. "uses the same app signature scheme as hardware secure boot, but … does not prevent the bootloader from being physically updated … secured against remote network access, but not physical access."
  - Scheme choice: `SECURE_SIGNED_APPS_RSA_SCHEME` "RSA-3072" depends on `SECURE_BOOT_V2_RSA_SUPPORTED && (SECURE_SIGNED_APPS_NO_SECURE_BOOT || …)`. The ESP32-S3 `soc_caps.h` has `SOC_SECURE_BOOT_V2_RSA 1`.
  - **Supported on S3.** No eFuses are burned, so it is reversible in development.

## Not verified / follow-ups
- UC8179 datasheet text (DSLP RAM retention, N2OCP bit position, partial-window semantics): the CDN returned 403. Get the PDF from Good Display directly and confirm.
- Board-level deep-sleep current of EE05 + XIAO S3 Plus: measure it.
- Wake → `app_main` and wake → HTTPS → sleep timings and energy on the real board: measure with a power profiler.
- Whether the server (Vercel) resumes TLS sessions after ~60 s, and the serialized session size.
- PlatformIO `native` test docs not re-read; official-platform support for the XIAO S3 *Plus* board file is missing (custom JSON needed).
