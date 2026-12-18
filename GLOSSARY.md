# paperboy

A desk e-ink display that shows server-rendered information (calendar, AI usage, and more), managed from a web dashboard on a home server.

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

**Reporter**:
The helper on the user's computers that pushes data only available locally (e.g. Claude Code plan limits) to the server.
_Avoid_: agent, collector
