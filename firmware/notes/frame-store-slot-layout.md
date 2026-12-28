# Frame store slot layout

The on-flash format `firmware/components/framestore` reads and writes
(ADR [0010](../../docs/adr/0010-frame-store-in-flash.md)). It is fixed: a future
firmware must read the slots an older one wrote, so change it only with a way to
tell the two apart.

The store owns one raw partition (`framestore` in `partitions.csv`). It is a
ring of slots, each the same size and each owning whole 4 KB sectors, so erasing
the next slot never touches its neighbour.

## Slot

Byte offsets from the start of the slot. All integers are little-endian.

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic, bytes `P`,`B`,`F`,`S` (`0x53464250`) |
| 4 | 4 | sequence number, one higher than the previous slot |
| 8 | 1 | format: 1 = `gray2`, 2 = `bw1` (protocol/SPEC.md, Frame body) |
| 9 | 3 | reserved, zero |
| 12 | 4 | body length in bytes (96,000 for `gray2`, 48,000 for `bw1` at 800×480) |
| 16 | 4 | CRC-32 (IEEE 802.3) of the header with this field zeroed, then the body |
| 20 | 64 | ETag, NUL padded (up to 63 characters) |
| 84 | — | the frame body, packed as in protocol/SPEC.md |

Slot size is the header plus a `gray2` body, rounded up to a whole number of
sectors: 98,304 bytes (24 sectors) at 800×480. The 2 MB partition holds 21.

## The ring

- **Save** erases the slot after the newest header (torn or not) and writes
  there with `sequence + 1`. Erases therefore walk the ring, spreading flash
  wear (ADR 0010: ~4 years at one change a minute, worst case).
- **Load** reads the headers, walks candidates newest first and returns the first
  whose CRC checks out. A torn write — a bad CRC, or a header written but a body
  still erased — fails the check and the slot before it wins.
- An all-`0xFF` header is an erased slot: the store has no frame, as on first
  boot.
