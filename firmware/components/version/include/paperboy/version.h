#pragma once

namespace paperboy {

// The firmware version as a semver string, e.g. "0.1.0". Sent to the server as
// `fw` in the protocol (protocol/SPEC.md) and named in `X-Paperboy-Fw`.
//
// The value is fixed at build time from the PAPERBOY_FW_VERSION compile
// definition; the release pipeline (firmware/SPEC.md, Releases) sets it from the
// git tag. Without it the fallback in src/version.cpp applies.
const char* version();

}  // namespace paperboy
