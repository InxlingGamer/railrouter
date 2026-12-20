Recorded real agency feeds (2026-10-09) used only to test the GTFS-RT decoder and trip matching.
Not used by production code. Sources: MTA api-endpoint (LIRR, NYCT ACE, NYCT 1-6/S), Port Authority ridepath.json.

Static comparison fixtures added for deterministic offline matching tests:
`network.json.gz`, `lirr.bin.gz`, `subway.bin.gz` are byte-for-byte copies of
`data/build/30131c994a88/network.json.gz` and that generation's
`tt/20261009/{lirr,subway}.bin.gz`. These are real compiled agency data, not
synthetic schedules. LIRR timetable SHA256:
`a640538fa59c96baaf8e76d36baf16fc1b2e6cd9ed8c84803b631792fe64f526`;
subway timetable SHA256:
`da05d0c8c0a98d621ae6e6bf1eb3d9cdf241a327afbe39ac4d0378a327d2df1f`.
The PATH recording remains untouched and is outside C4's matching scope.
