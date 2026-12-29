# paperboy

A desk e-ink display that shows server-rendered information (calendar, AI usage, and more), managed from a hosted web dashboard.

## Hardware and delivery

**Device**:
One paperboy unit: either physical hardware (an EE05 board and its e-ink panel) or an emulator (a browser Device).
_Avoid_: display, screen, client

**Browser display**:
A full-screen browser view of one existing Device, opened from its row on the Devices page; it mirrors what the Device shows and drives its Next and Mode keys. In the code a browser display's client is a **view** (`createBrowserView`, `/api/v1/view/*`).
_Avoid_: iPad app, kiosk mode

**View link**:
A revocable per-Device credential the signed-in owner mints to open one Device in a browser. It travels in the URL fragment, so it survives Add to Home Screen and outlasts the dashboard session.
_Avoid_: share link, guest link, password

**Emulator**:
A Device that runs in a dashboard browser tab for development and testing.
_Avoid_: simulator, fake device

**Frame**:
The finished bitmap the server produces for one device, ready to put on the panel as-is.
_Avoid_: image, screenshot, render

**Refresh**:
One redraw of the panel. It's always one of three kinds: **full** (4-gray, flashes, clears ghosting), **fast** (whole screen, black and white), or **partial** (one window, black and white).
_Avoid_: update, repaint

**Pairing**:
Linking a new device to the server, once, by typing the code the device shows into the dashboard.
_Avoid_: registration, setup, onboarding

**Wake**:
One run of the firmware from deep sleep back to deep sleep: connect, poll, draw if changed, report if due, sleep. Every poll is a wake.
_Avoid_: boot, cycle, tick

**Poll interval**:
How long the server tells a device to sleep before its next wake. It is short when the device's frame could change soon and longer when nothing can.
_Avoid_: TTL, sleep time, refresh rate

**Interactive window**:
The ~20 s after a key press during which the device stays on Wi‑Fi waiting for more presses, so clicking through a device's layouts is quick. Each press restarts it.
_Avoid_: awake mode, session

**System screen**:
A screen the device draws itself rather than fetching from the server: Wi‑Fi setup, pairing code, offline badge, charge me, battery empty, "press any key to set up". Static art is pre-rendered at build time.
_Avoid_: local UI, error screen

**Charge me**:
The system screen shown when the battery runs low (about 3.3 V). The device keeps polling, more slowly.
_Avoid_: low-battery warning

**Battery empty**:
The system screen shown at cutoff (about 3.1 V). The device then sleeps until a key is pressed and checks the voltage again.
_Avoid_: shutdown, dead battery

**Frame store**:
The ring of slots in flash that holds the last frame the panel showed, so partial refreshes and offline redraws survive deep sleep.
_Avoid_: cache, framebuffer

**Firmware channel**:
Which firmware releases a device receives: stable, or beta (gets new builds first).
_Avoid_: track, ring, branch

## Content

**Layout**:
An arrangement of widgets that fills the 800×480 panel. A device has an ordered list of layouts; the device's next button steps through them in order and wraps around at the end.
_Avoid_: page, screen, template, rotation

**Cycling**:
The state in which a device moves through its ordered layouts on a timer.
_Avoid_: auto mode, slideshow

**Pinned**:
The state in which a device stays on one layout until the button is pressed.
_Avoid_: static mode, locked, paused

**Quiet hours**:
One nightly range on Settings (on/off, start and end, in the Settings timezone). During it the device keeps its last frame and the server tells it to sleep until the range ends. Buttons still work, and the device's layout and mode are untouched.
_Avoid_: night mode, do not disturb, sleep schedule

**Widget**:
One block on a layout that presents data from one or more sources, e.g. the calendar or the usage bars.
_Avoid_: tile, card, component

**Source**:
A data feed the server collects on a schedule, e.g. a calendar or a provider's usage figures.
_Avoid_: integration, provider, plugin

## Usage

**Allowance**:
An amount of AI usage that refills at each reset, e.g. Claude's weekly limit, or a weekly budget the user sets for prepaid credit.
_Avoid_: quota, limit, credits

**Reset**:
The moment an allowance refills.
_Avoid_: renewal, rollover

**Balance**:
Prepaid credit with no reset, e.g. OpenRouter credit. Without a budget, it's measured against the last top-up.
_Avoid_: credits, funds, wallet

**Budget**:
A weekly amount the user assigns to a balance, so it behaves like an allowance that resets on Monday.
_Avoid_: cap, limit

**Gauge**:
How much of an allowance or balance is left, always shown as remaining, never as used.
_Avoid_: meter, usage bar, quota bar

**Week marker**:
The arrow on a weekly gauge that shows how much of the week is left before the reset, on the same scale as the gauge.
_Avoid_: pace line, time bar

**Burn rate**:
How fast a gauge is falling, worked out from recent readings.
_Avoid_: velocity, consumption

**Projection**:
When a gauge will hit empty at the current burn rate, compared with the next reset.
_Avoid_: forecast, estimate, ETA

## Agents

**Agent session**:
One running coding-agent conversation (e.g. a Claude Code session) on one of the user's machines. It is always in one state: working, waiting for you, or idle.
_Avoid_: agent, job, task, run

**Attention request**:
An agent session's request for the human (a permission or idle prompt). Every layout shows it until the session resumes, except during quiet hours.
_Avoid_: alert, notification, ping

## Collection

**Reporter**:
The helper on the user's computers that pushes data only available locally (e.g. Claude Code plan limits) to the server.
_Avoid_: agent, collector
