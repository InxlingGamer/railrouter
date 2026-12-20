# Synthetic cases

`cases.ts` contains deliberately synthetic protobuf byte arrays, a tiny two-agency
network and DST-end service-day timetable, trip-update builders and assertions.
They are test-only. It also registers assertions against the separate recorded
real snapshots. Production modules never import anything under `test/fixtures`.
The Vitest wrappers beside production code and the offline Node runner register
the exact same assertions from this module.
