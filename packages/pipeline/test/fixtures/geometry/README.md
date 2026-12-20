# Synthetic geometry fixtures

All files here are synthetic, invented solely for tests; they are not agency data.
`shapes.json` covers straight track, curved track, a second pass through the origin,
and an implausible detour. `feed.zip` is a tiny GTFS feed with rail and forbidden bus
trips, out-of-order shape rows, a non-passenger timing point, and a pass-through stop.
Shape distance units are deliberately arbitrary (10 per edge) to test interpolation
without assuming metres. Production code never imports these fixtures.
