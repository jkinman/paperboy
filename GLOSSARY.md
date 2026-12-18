# paperboy

A desk e-ink display that shows server-rendered information (calendar, AI usage, and more), managed from a hosted web dashboard.

## Hardware and delivery

**Device**:
One physical paperboy unit: an EE05 board and its e-ink panel.
_Avoid_: display, screen, client

**Frame**:
The finished bitmap the server produces for one device, ready to put on the panel as-is.
_Avoid_: image, screenshot, render

**Refresh**:
One redraw of the panel. It's always one of three kinds: **full** (4-gray, flashes, clears ghosting), **fast** (whole screen, black and white), or **partial** (one window, black and white).
_Avoid_: update, repaint

**Pairing**:
Linking a new device to the server, once, by typing the code the device shows into the dashboard.
_Avoid_: registration, setup, onboarding

## Content

**Layout**:
An arrangement of widgets that fills the 800×480 panel. The device's button moves between layouts.
_Avoid_: page, screen, template

**Rotation**:
A device's ordered list of layouts. The next-layout button steps through it and wraps around at the end.
_Avoid_: playlist, carousel, pages

**Cycling**:
The state in which a device moves through its rotation on a timer.
_Avoid_: auto mode, slideshow

**Pinned**:
The state in which a device stays on one layout until the button is pressed.
_Avoid_: static mode, locked, paused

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
