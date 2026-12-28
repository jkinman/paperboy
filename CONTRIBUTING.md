# Contributing to paperboy

Thanks for your interest. paperboy is an open-source e-ink desk display: ESP32-S3 firmware, a TypeScript/Node server, a web dashboard, and a reporter. It's a personal project built in the open, and outside contributions are welcome.

## Setup

You need Node 26 and pnpm. From the repo root:

```sh
pnpm install
pnpm test        # every package
pnpm typecheck
```

Run one test file with `pnpm vitest run web/test/<file>`. Tests live in `web/test/`.

## House rules

- **No code comments.** Names and tests explain the code; rules go in specs and ADRs.
- **Specs** live in [`docs/`](docs/) (start at [`docs/specs.md`](docs/specs.md)), and **decision records** in [`docs/adr/`](docs/adr/).
- **Golden frames** pin the rendered screens, in [`web/test/golden-frames/`](web/test/golden-frames/). Only change them on purpose, when that change is the point of the work, and regenerate them with `pnpm update-goldens`.
- **No personal email addresses** in any file.
- **Don't change the device wire protocol** without a spec and an ADR.

## Branch and pull requests

`main` is protected: changes land only through pull requests, never direct pushes or force pushes.

1. Branch from `main`.
2. Make the change, with tests.
3. Run the full `pnpm test` and `pnpm typecheck` before pushing.
4. Open a pull request against `main` with a clear title and body.

AI-assisted contributions are welcome. Whoever opens the PR owns it: the author reviews and tests the change themselves before asking for review, and stands behind every line.

## Where to look

| Folder | What's in it |
|---|---|
| [`web/`](web/) | Server, dashboard, emulator and browser display |
| [`firmware/`](firmware/) | ESP32-S3 firmware |
| [`protocol/`](protocol/) | The contract between the device and the server |
| [`hardware/`](hardware/) | Parts, wiring and datasheets |
| [`cad/`](cad/) | The 3D-printed case |
| [`docs/`](docs/) | Specs and decision records |

Start with [`docs/specs.md`](docs/specs.md) for how the parts fit together, and [`GLOSSARY.md`](GLOSSARY.md) for the words we use.

## Security

Please don't report security issues in public issues. See [`SECURITY.md`](SECURITY.md).

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
