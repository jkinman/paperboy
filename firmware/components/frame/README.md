# frame

Validate a frame response: parse its headers (`X-Paperboy-Format`,
`-Refresh`, `-Window`, `-Next`, `-Fw`, `ETag`), gzip-decode the body when
`Content-Encoding: gzip`, and check the decoded length against the format and
window ([`protocol/SPEC.md`](../../../protocol/SPEC.md), Frame response headers
and Frame body; [firmware/SPEC.md](../../SPEC.md), Modules).

A pure-logic component: no ESP-IDF includes, so the host test project builds it
too and its tests run against the files in [`protocol/fixtures/`](../../../protocol/fixtures).

## Vendored inflate: puff

`src/puff.c` and `src/puff.h` are a verbatim copy of **puff**, Mark Adler's
reference inflate from zlib's `contrib/puff` (version 2.3, 21 Jan 2013):

- <https://github.com/madler/zlib/tree/master/contrib/puff>

They carry the zlib-style licence in their header comments (do not remove it).
`frame.cpp` adds the gzip (RFC 1952) framing and trailer CRC-32 check around
`puff()`; do not edit the vendored files — take a new upstream copy instead.

| File | SHA-256 |
|---|---|
| `src/puff.c` | `4247d373526e74d9ec5ae7a81dee201133d0679f500db9726fe6e54963e7d5ae` |
| `src/puff.h` | `969b7be2a930db0cdcb19b0e5b29ae6741f5a8f663b6dba6d647e12ec60cfa8e` |
