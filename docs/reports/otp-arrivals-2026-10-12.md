# OTP earliest-arrival cross-check

Generation f0324df427ea; weekday 20261013 (America/New_York); seed 15015; 60 OD pairs × 08:00, 12:00, 17:30 = 180 searches.
Priority: 9th St–Congress St → Bellmore, Union, Elizabeth, Times Sq. All times scheduled; per-source fetch times/hashes in prepared.json.
OTP default walking speed 1.35 m/s; transfer slack 300s (OTP **adds** this to physical walking); max 4 transfers; departure window 2h; max journey 6h; max individual walk 900s.
OTP street transfers are precomputed only to 15m and every returned walk is checked again. Deprecated maxWalkDistance is deliberately not used (it has no effect in OTP 2.x). Exact platform endpoint pairs are enumerated; itineraries requiring street access/egress are excluded.

**Agreement within 2 min: 65/152 (42.8%).** 0 additional rule-explained later cases; 106 flagged; 0 unavailable/incomparable; 12 both no route.
Independent validator rejections: 0. Both-no-route and unavailable searches are excluded from the agreement denominator. Every earlier engine arrival is flagged, including differences below 2 min.

A later result is explained only when OTP violates a mapped stricter transfer, the physical walk and 300s baseline fit, and an independently validated diagnostic reroute relaxing those witnessed edges reproduces the OTP arrival within 2 min. This accounts for missed-train headways; summing rule margins cannot explain them. The diagnostic uses separate relaxed rules and never changes the primary network/query/config.

OSM station interiors can be missing. OTP topology may allow street links absent from our network or miss permitted links. The metro extract lacks outer NJ/Long Island streets: endpoint/unlinked-stop errors are recorded. Debug itinerary filtering returns all candidates inside the window; OTP remains a cross-check, not proof of global optimum. Feed transfer shortcuts, shapes and block interlining are omitted; export timings/flags are verified against raw inputs.

| OD | NY clock | Ours arrival | OTP arrival | Ours − OTP s | Result |
|---|---|---|---|---:|---|
| ninth-st-congress → bellmore | 8:00 | 10/13, 09:33:00 | 10/13, 10:25:00 | -3120 | FLAG: ours earlier |
| ninth-st-congress → bellmore | 12:00 | 10/13, 13:52:00 | 10/13, 14:25:00 | -1980 | FLAG: ours earlier |
| ninth-st-congress → bellmore | 17:30 | 10/13, 19:22:00 | 10/13, 19:22:00 | 0 | agreement |
| ninth-st-congress → union-nj | 8:00 | 10/13, 09:26:00 | 10/13, 09:26:00 | 0 | agreement |
| ninth-st-congress → union-nj | 12:00 | 10/13, 13:32:00 | 10/13, 13:32:00 | 0 | agreement |
| ninth-st-congress → union-nj | 17:30 | 10/13, 18:43:00 | 10/13, 18:43:00 | 0 | agreement |
| ninth-st-congress → njt-rail-40 | 8:00 | 10/13, 09:23:45 | 10/13, 09:23:45 | 0 | agreement |
| ninth-st-congress → njt-rail-40 | 12:00 | 10/13, 13:20:15 | 10/13, 13:45:15 | -1500 | FLAG: ours earlier |
| ninth-st-congress → njt-rail-40 | 17:30 | 10/13, 18:27:45 | 10/13, 18:27:45 | 0 | agreement |
| ninth-st-congress → subway-127 | 8:00 | 10/13, 08:38:30 | 10/13, 08:53:30 | -900 | FLAG: ours earlier |
| ninth-st-congress → subway-127 | 12:00 | 10/13, 12:42:00 | 10/13, 12:55:00 | -780 | FLAG: ours earlier |
| ninth-st-congress → subway-127 | 17:30 | 10/13, 18:10:30 | 10/13, 18:22:00 | -690 | FLAG: ours earlier |
| subway-q05 → njt-rail-170 | 8:00 | 10/13, 09:44:00 | 10/13, 09:44:00 | 0 | agreement |
| subway-q05 → njt-rail-170 | 12:00 | 10/13, 14:34:00 | 10/13, 14:34:00 | 0 | agreement |
| subway-q05 → njt-rail-170 | 17:30 | 10/13, 19:07:00 | 10/13, 19:07:00 | 0 | agreement |
| subway-g28 → lirr-68 | 8:00 | 10/13, 09:21:00 | 10/13, 10:40:00 | -4740 | FLAG: ours earlier |
| subway-g28 → lirr-68 | 12:00 | 10/13, 13:40:00 | 10/13, 13:40:00 | 0 | agreement |
| subway-g28 → lirr-68 | 17:30 | 10/13, 18:48:00 | 10/13, 18:48:00 | 0 | agreement |
| subway-a46 → subway-l10 | 8:00 | 10/13, 08:32:30 | 10/13, 08:41:00 | -510 | FLAG: ours earlier |
| subway-a46 → subway-l10 | 12:00 | 10/13, 12:30:30 | 10/13, 12:40:30 | -600 | FLAG: ours earlier |
| subway-a46 → subway-l10 | 17:30 | 10/13, 17:58:30 | 10/13, 18:09:00 | -630 | FLAG: ours earlier |
| subway-n09 → subway-j22 | 8:00 | 10/13, 09:11:00 | 10/13, 09:30:30 | -1170 | FLAG: ours earlier |
| subway-n09 → subway-j22 | 12:00 | 10/13, 13:08:00 | 10/13, 13:24:00 | -960 | FLAG: ours earlier |
| subway-n09 → subway-j22 | 17:30 | 10/13, 18:35:00 | 10/13, 18:52:00 | -1020 | FLAG: ours earlier |
| njt-rail-170 → subway-623 | 8:00 | 10/13, 09:47:30 | 10/13, 10:21:30 | -2040 | FLAG: ours earlier |
| njt-rail-170 → subway-623 | 12:00 | 10/13, 14:32:30 | 10/13, 14:53:00 | -1230 | FLAG: ours earlier |
| njt-rail-170 → subway-623 | 17:30 | 10/13, 23:23:30 | — | — | FLAG: OTP no route |
| subway-g10 → subway-l17 | 8:00 | 10/13, 08:51:00 | 10/13, 09:04:00 | -780 | FLAG: ours earlier |
| subway-g10 → subway-l17 | 12:00 | 10/13, 12:57:30 | 10/13, 13:04:30 | -420 | FLAG: ours earlier |
| subway-g10 → subway-l17 | 17:30 | 10/13, 18:23:30 | 10/13, 18:34:00 | -630 | FLAG: ours earlier |
| njt-rail-126 → njt-rail-111 | 8:00 | — | — | — | both no route |
| njt-rail-126 → njt-rail-111 | 12:00 | — | — | — | both no route |
| njt-rail-126 → njt-rail-111 | 17:30 | — | — | — | both no route |
| grand-central → lirr-187 | 8:00 | 10/13, 09:09:00 | 10/13, 09:09:00 | 0 | agreement |
| grand-central → lirr-187 | 12:00 | 10/13, 13:03:00 | 10/13, 13:03:00 | 0 | agreement |
| grand-central → lirr-187 | 17:30 | 10/13, 18:24:00 | 10/13, 18:24:00 | 0 | agreement |
| ninth-st-congress → subway-r04 | 8:00 | 10/13, 09:01:30 | 10/13, 09:14:00 | -750 | FLAG: ours earlier |
| ninth-st-congress → subway-r04 | 12:00 | 10/13, 13:02:30 | 10/13, 13:21:00 | -1110 | FLAG: ours earlier |
| ninth-st-congress → subway-r04 | 17:30 | 10/13, 18:31:00 | 10/13, 18:43:30 | -750 | FLAG: ours earlier |
| subway-m21 → subway-s29 | 8:00 | — | — | — | both no route |
| subway-m21 → subway-s29 | 12:00 | — | — | — | both no route |
| subway-m21 → subway-s29 | 17:30 | — | — | — | both no route |
| subway-s13 → lirr-66 | 8:00 | — | — | — | both no route |
| subway-s13 → lirr-66 | 12:00 | — | — | — | both no route |
| subway-s13 → lirr-66 | 17:30 | — | — | — | both no route |
| subway-n05 → njt-rail-16 | 8:00 | 10/13, 10:56:45 | 10/13, 10:56:45 | 0 | agreement |
| subway-n05 → njt-rail-16 | 12:00 | 10/13, 16:27:30 | 10/13, 16:27:30 | 0 | agreement |
| subway-n05 → njt-rail-16 | 17:30 | 10/13, 20:40:30 | 10/13, 20:40:30 | 0 | agreement |
| njt-rail-137 → subway-r01 | 8:00 | 10/13, 10:35:00 | 10/13, 10:41:30 | -390 | FLAG: ours earlier |
| njt-rail-137 → subway-r01 | 12:00 | 10/13, 14:24:30 | 10/13, 14:33:30 | -540 | FLAG: ours earlier |
| njt-rail-137 → subway-r01 | 17:30 | 10/13, 20:21:00 | 10/13, 20:31:30 | -630 | FLAG: ours earlier |
| subway-a36 → subway-g14 | 8:00 | 10/13, 08:35:30 | 10/13, 08:39:30 | -240 | FLAG: ours earlier |
| subway-a36 → subway-g14 | 12:00 | 10/13, 12:36:30 | 10/13, 12:38:30 | -120 | FLAG: ours earlier |
| subway-a36 → subway-g14 | 17:30 | 10/13, 18:10:30 | 10/13, 18:13:00 | -150 | FLAG: ours earlier |
| subway-239 → njt-rail-73 | 8:00 | 10/13, 10:22:15 | 10/13, 10:22:15 | 0 | agreement |
| subway-239 → njt-rail-73 | 12:00 | 10/13, 14:18:45 | 10/13, 14:18:45 | 0 | agreement |
| subway-239 → njt-rail-73 | 17:30 | 10/13, 20:05:45 | 10/13, 20:05:45 | 0 | agreement |
| subway-l20 → subway-710 | 8:00 | 10/13, 08:50:00 | 10/13, 09:02:30 | -750 | FLAG: ours earlier |
| subway-l20 → subway-710 | 12:00 | 10/13, 12:46:00 | 10/13, 13:01:00 | -900 | FLAG: ours earlier |
| subway-l20 → subway-710 | 17:30 | 10/13, 18:20:30 | 10/13, 18:37:30 | -1020 | FLAG: ours earlier |
| subway-a16 → subway-121 | 8:00 | 10/13, 08:32:00 | 10/13, 08:36:30 | -270 | FLAG: ours earlier |
| subway-a16 → subway-121 | 12:00 | 10/13, 12:28:30 | 10/13, 12:32:00 | -210 | FLAG: ours earlier |
| subway-a16 → subway-121 | 17:30 | 10/13, 17:55:00 | 10/13, 17:59:00 | -240 | FLAG: ours earlier |
| lirr-21 → subway-f03 | 8:00 | 10/13, 14:54:00 | — | — | FLAG: OTP no route |
| lirr-21 → subway-f03 | 12:00 | 10/13, 14:54:00 | 10/13, 14:54:00 | 0 | agreement |
| lirr-21 → subway-f03 | 17:30 | 10/13, 23:14:30 | — | — | FLAG: OTP no route |
| lirr-223 → subway-g32 | 8:00 | 10/14, 05:04:30 | — | — | FLAG: OTP no route |
| lirr-223 → subway-g32 | 12:00 | 10/14, 05:04:30 | — | — | FLAG: OTP no route |
| lirr-223 → subway-g32 | 17:30 | 10/14, 05:04:30 | — | — | FLAG: OTP no route |
| subway-q03 → lirr-154 | 8:00 | 10/13, 10:14:00 | 10/13, 10:14:00 | 0 | agreement |
| subway-q03 → lirr-154 | 12:00 | 10/13, 14:25:00 | 10/13, 14:25:00 | 0 | agreement |
| subway-q03 → lirr-154 | 17:30 | 10/13, 19:41:00 | 10/13, 19:41:00 | 0 | agreement |
| njt-rail-76 → njt-rail-174 | 8:00 | 10/13, 10:40:30 | 10/13, 10:40:30 | 0 | agreement |
| njt-rail-76 → njt-rail-174 | 12:00 | 10/13, 15:17:00 | 10/13, 15:17:00 | 0 | agreement |
| njt-rail-76 → njt-rail-174 | 17:30 | 10/13, 23:12:45 | — | — | FLAG: OTP no route |
| subway-502 → subway-d07 | 8:00 | 10/13, 08:51:30 | 10/13, 08:59:30 | -480 | FLAG: ours earlier |
| subway-502 → subway-d07 | 12:00 | 10/13, 12:58:00 | 10/13, 13:10:00 | -720 | FLAG: ours earlier |
| subway-502 → subway-d07 | 17:30 | 10/13, 18:25:30 | 10/13, 18:35:00 | -570 | FLAG: ours earlier |
| subway-216 → subway-f02 | 8:00 | 10/13, 09:16:00 | 10/13, 09:22:00 | -360 | FLAG: ours earlier |
| subway-216 → subway-f02 | 12:00 | 10/13, 13:18:00 | 10/13, 13:18:00 | 0 | agreement |
| subway-216 → subway-f02 | 17:30 | 10/13, 18:37:30 | 10/13, 18:52:30 | -900 | FLAG: ours earlier |
| subway-r03 → subway-d31 | 8:00 | 10/13, 09:04:30 | 10/13, 09:05:00 | -30 | FLAG: ours earlier |
| subway-r03 → subway-d31 | 12:00 | 10/13, 12:58:30 | 10/13, 13:05:00 | -390 | FLAG: ours earlier |
| subway-r03 → subway-d31 | 17:30 | 10/13, 18:37:00 | 10/13, 18:37:00 | 0 | agreement |
| newport → subway-d42 | 8:00 | 10/13, 09:11:30 | 10/13, 09:16:30 | -300 | FLAG: ours earlier |
| newport → subway-d42 | 12:00 | 10/13, 13:18:30 | 10/13, 13:27:00 | -510 | FLAG: ours earlier |
| newport → subway-d42 | 17:30 | 10/13, 18:44:00 | 10/13, 18:46:00 | -120 | FLAG: ours earlier |
| lirr-50 → subway-419 | 8:00 | 10/13, 08:31:00 | 10/13, 08:34:30 | -210 | FLAG: ours earlier |
| lirr-50 → subway-419 | 12:00 | 10/13, 12:57:30 | 10/13, 12:57:30 | 0 | agreement |
| lirr-50 → subway-419 | 17:30 | 10/13, 18:02:30 | 10/13, 18:05:30 | -180 | FLAG: ours earlier |
| subway-r01 → subway-b04 | 8:00 | 10/13, 08:26:30 | 10/13, 08:34:00 | -450 | FLAG: ours earlier |
| subway-r01 → subway-b04 | 12:00 | 10/13, 12:22:00 | 10/13, 12:31:30 | -570 | FLAG: ours earlier |
| subway-r01 → subway-b04 | 17:30 | 10/13, 17:54:00 | 10/13, 18:05:30 | -690 | FLAG: ours earlier |
| lirr-113 → subway-g36 | 8:00 | 10/13, 09:46:30 | 10/13, 09:46:30 | 0 | agreement |
| lirr-113 → subway-g36 | 12:00 | 10/13, 14:10:00 | 10/13, 14:24:00 | -840 | FLAG: ours earlier |
| lirr-113 → subway-g36 | 17:30 | 10/13, 19:15:00 | 10/13, 19:15:00 | 0 | agreement |
| subway-302 → njt-rail-171 | 8:00 | 10/13, 11:30:15 | 10/13, 11:30:15 | 0 | agreement |
| subway-302 → njt-rail-171 | 12:00 | 10/13, 14:34:15 | 10/13, 14:34:15 | 0 | agreement |
| subway-302 → njt-rail-171 | 17:30 | 10/13, 20:25:30 | 10/13, 20:25:30 | 0 | agreement |
| subway-402 → subway-614 | 8:00 | 10/13, 08:46:30 | 10/13, 08:52:00 | -330 | FLAG: ours earlier |
| subway-402 → subway-614 | 12:00 | 10/13, 12:50:00 | 10/13, 12:54:00 | -240 | FLAG: ours earlier |
| subway-402 → subway-614 | 17:30 | 10/13, 18:21:30 | 10/13, 18:21:30 | 0 | agreement |
| lirr-48 → lirr-141 | 8:00 | 10/13, 09:19:00 | 10/13, 09:19:00 | 0 | agreement |
| lirr-48 → lirr-141 | 12:00 | 10/13, 19:41:00 | — | — | FLAG: OTP no route |
| lirr-48 → lirr-141 | 17:30 | 10/13, 19:41:00 | 10/13, 19:41:00 | 0 | agreement |
| subway-245 → subway-d12 | 8:00 | 10/13, 09:10:00 | 10/13, 09:14:30 | -270 | FLAG: ours earlier |
| subway-245 → subway-d12 | 12:00 | 10/13, 13:07:00 | 10/13, 13:14:30 | -450 | FLAG: ours earlier |
| subway-245 → subway-d12 | 17:30 | 10/13, 18:45:30 | 10/13, 18:45:30 | 0 | agreement |
| njt-rail-98 → subway-d34 | 8:00 | 10/13, 11:41:30 | 10/13, 11:49:30 | -480 | FLAG: ours earlier |
| njt-rail-98 → subway-d34 | 12:00 | 10/13, 17:48:00 | — | — | FLAG: OTP no route |
| njt-rail-98 → subway-d34 | 17:30 | 10/13, 20:47:00 | 10/13, 20:54:30 | -450 | FLAG: ours earlier |
| njt-rail-106 → lirr-20 | 8:00 | 10/13, 10:15:00 | 10/13, 10:15:00 | 0 | agreement |
| njt-rail-106 → lirr-20 | 12:00 | 10/13, 14:15:00 | 10/13, 14:15:00 | 0 | agreement |
| njt-rail-106 → lirr-20 | 17:30 | 10/13, 20:16:00 | 10/13, 20:16:00 | 0 | agreement |
| njt-rail-42 → subway-138 | 8:00 | 10/13, 09:04:30 | 10/13, 09:13:30 | -540 | FLAG: ours earlier |
| njt-rail-42 → subway-138 | 12:00 | 10/13, 14:06:30 | 10/13, 14:24:30 | -1080 | FLAG: ours earlier |
| njt-rail-42 → subway-138 | 17:30 | 10/13, 23:07:00 | — | — | FLAG: OTP no route |
| subway-221 → subway-709 | 8:00 | 10/13, 08:51:30 | 10/13, 08:58:00 | -390 | FLAG: ours earlier |
| subway-221 → subway-709 | 12:00 | 10/13, 12:52:30 | 10/13, 12:57:30 | -300 | FLAG: ours earlier |
| subway-221 → subway-709 | 17:30 | 10/13, 18:22:00 | 10/13, 18:28:00 | -360 | FLAG: ours earlier |
| subway-g21 → njt-rail-136 | 8:00 | 10/13, 10:44:00 | 10/13, 10:44:00 | 0 | agreement |
| subway-g21 → njt-rail-136 | 12:00 | 10/13, 13:22:00 | 10/13, 13:22:00 | 0 | agreement |
| subway-g21 → njt-rail-136 | 17:30 | 10/13, 19:06:00 | 10/13, 19:06:00 | 0 | agreement |
| njt-rail-30 → lirr-73 | 8:00 | 10/13, 20:27:00 | — | — | FLAG: OTP no route |
| njt-rail-30 → lirr-73 | 12:00 | 10/13, 20:27:00 | — | — | FLAG: OTP no route |
| njt-rail-30 → lirr-73 | 17:30 | 10/14, 20:27:00 | — | — | FLAG: OTP no route |
| lirr-163 → lirr-85 | 8:00 | 10/13, 11:22:00 | 10/13, 11:22:00 | 0 | agreement |
| lirr-163 → lirr-85 | 12:00 | 10/13, 15:31:00 | 10/13, 15:31:00 | 0 | agreement |
| lirr-163 → lirr-85 | 17:30 | 10/13, 19:34:00 | 10/13, 19:34:00 | 0 | agreement |
| subway-d04 → subway-a16 | 8:00 | 10/13, 08:26:00 | 10/13, 08:26:00 | 0 | agreement |
| subway-d04 → subway-a16 | 12:00 | 10/13, 12:28:30 | 10/13, 12:28:30 | 0 | agreement |
| subway-d04 → subway-a16 | 17:30 | 10/13, 17:57:30 | 10/13, 17:57:30 | 0 | agreement |
| subway-f12 → njt-rail-120 | 8:00 | 10/13, 08:58:15 | 10/13, 09:54:30 | -3375 | FLAG: ours earlier |
| subway-f12 → njt-rail-120 | 12:00 | 10/13, 13:09:45 | 10/13, 13:09:45 | 0 | agreement |
| subway-f12 → njt-rail-120 | 17:30 | 10/13, 18:44:45 | 10/13, 18:44:45 | 0 | agreement |
| njt-hblr-42673 → subway-231 | 8:00 | 10/13, 08:58:00 | 10/13, 09:13:30 | -930 | FLAG: ours earlier |
| njt-hblr-42673 → subway-231 | 12:00 | 10/13, 13:03:30 | 10/13, 13:27:30 | -1440 | FLAG: ours earlier |
| njt-hblr-42673 → subway-231 | 17:30 | 10/13, 18:23:30 | 10/13, 18:36:00 | -750 | FLAG: ours earlier |
| njt-rail-101 → subway-a40 | 8:00 | 10/13, 09:18:00 | 10/13, 09:27:00 | -540 | FLAG: ours earlier |
| njt-rail-101 → subway-a40 | 12:00 | 10/13, 14:01:30 | 10/13, 14:17:30 | -960 | FLAG: ours earlier |
| njt-rail-101 → subway-a40 | 17:30 | 10/13, 18:55:30 | 10/13, 19:11:00 | -930 | FLAG: ours earlier |
| subway-a32 → lirr-55 | 8:00 | 10/13, 08:58:00 | 10/13, 08:58:00 | 0 | agreement |
| subway-a32 → lirr-55 | 12:00 | 10/13, 12:53:00 | 10/13, 12:53:00 | 0 | agreement |
| subway-a32 → lirr-55 | 17:30 | 10/13, 18:12:00 | 10/13, 18:22:00 | -600 | FLAG: ours earlier |
| njt-hblr-38229 → subway-120 | 8:00 | 10/13, 08:50:30 | 10/13, 09:06:30 | -960 | FLAG: ours earlier |
| njt-hblr-38229 → subway-120 | 12:00 | 10/13, 13:11:00 | 10/13, 13:35:00 | -1440 | FLAG: ours earlier |
| njt-hblr-38229 → subway-120 | 17:30 | 10/13, 18:35:00 | 10/13, 18:48:00 | -780 | FLAG: ours earlier |
| lirr-205 → subway-m10 | 8:00 | 10/13, 09:39:30 | 10/13, 09:43:30 | -240 | FLAG: ours earlier |
| lirr-205 → subway-m10 | 12:00 | 10/13, 13:43:30 | 10/13, 13:43:30 | 0 | agreement |
| lirr-205 → subway-m10 | 17:30 | 10/13, 19:28:30 | 10/13, 19:28:30 | 0 | agreement |
| subway-g09 → subway-257 | 8:00 | 10/13, 08:57:30 | 10/13, 09:18:30 | -1260 | FLAG: ours earlier |
| subway-g09 → subway-257 | 12:00 | 10/13, 13:14:30 | 10/13, 13:30:30 | -960 | FLAG: ours earlier |
| subway-g09 → subway-257 | 17:30 | 10/13, 18:30:00 | 10/13, 18:46:00 | -960 | FLAG: ours earlier |
| njt-rail-92 → secaucus | 8:00 | 10/13, 09:41:00 | 10/13, 09:41:00 | 0 | agreement |
| njt-rail-92 → secaucus | 12:00 | 10/13, 13:49:00 | 10/13, 13:49:00 | 0 | agreement |
| njt-rail-92 → secaucus | 17:30 | 10/13, 18:46:00 | 10/13, 18:46:00 | 0 | agreement |
| subway-j13 → subway-222 | 8:00 | 10/13, 09:05:00 | 10/13, 09:12:00 | -420 | FLAG: ours earlier |
| subway-j13 → subway-222 | 12:00 | 10/13, 13:19:00 | 10/13, 13:27:30 | -510 | FLAG: ours earlier |
| subway-j13 → subway-222 | 17:30 | 10/13, 18:40:00 | 10/13, 18:49:00 | -540 | FLAG: ours earlier |
| njt-rail-69 → lirr-180 | 8:00 | 10/13, 11:47:00 | 10/13, 12:41:00 | -3240 | FLAG: ours earlier |
| njt-rail-69 → lirr-180 | 12:00 | 10/13, 18:07:00 | — | — | FLAG: OTP no route |
| njt-rail-69 → lirr-180 | 17:30 | 10/13, 20:58:00 | 10/13, 21:25:00 | -1620 | FLAG: ours earlier |
| lirr-124 → subway-110 | 8:00 | 10/13, 10:11:30 | 10/13, 10:15:30 | -240 | FLAG: ours earlier |
| lirr-124 → subway-110 | 12:00 | 10/13, 14:23:00 | 10/13, 14:29:00 | -360 | FLAG: ours earlier |
| lirr-124 → subway-110 | 17:30 | 10/13, 19:26:00 | 10/13, 19:30:00 | -240 | FLAG: ours earlier |
| subway-h11 → lirr-154 | 8:00 | 10/13, 10:14:00 | 10/13, 12:25:00 | -7860 | FLAG: ours earlier |
| subway-h11 → lirr-154 | 12:00 | 10/13, 14:25:00 | — | — | FLAG: OTP no route |
| subway-h11 → lirr-154 | 17:30 | 10/13, 19:41:00 | 10/13, 20:09:00 | -1680 | FLAG: ours earlier |
| lirr-111 → subway-116 | 8:00 | 10/13, 09:54:00 | 10/13, 09:57:30 | -210 | FLAG: ours earlier |
| lirr-111 → subway-116 | 12:00 | 10/13, 14:36:30 | 10/13, 14:42:30 | -360 | FLAG: ours earlier |
| lirr-111 → subway-116 | 17:30 | 10/13, 21:03:30 | 10/13, 21:08:00 | -270 | FLAG: ours earlier |
| njt-rail-98 → subway-a63 | 8:00 | 10/13, 11:43:00 | 10/13, 11:43:00 | 0 | agreement |
| njt-rail-98 → subway-a63 | 12:00 | 10/13, 17:51:00 | — | — | FLAG: OTP no route |
| njt-rail-98 → subway-a63 | 17:30 | 10/13, 20:41:00 | 10/13, 20:54:00 | -780 | FLAG: ours earlier |
| njt-hblr-37004 → njt-rail-161 | 8:00 | 10/13, 09:47:45 | 10/13, 09:47:45 | 0 | agreement |
| njt-hblr-37004 → njt-rail-161 | 12:00 | 10/13, 14:11:30 | 10/13, 14:11:30 | 0 | agreement |
| njt-hblr-37004 → njt-rail-161 | 17:30 | 10/13, 18:54:30 | 10/13, 19:06:00 | -690 | FLAG: ours earlier |
| lirr-101 → njt-rail-124 | 8:00 | — | — | — | both no route |
| lirr-101 → njt-rail-124 | 12:00 | — | — | — | both no route |
| lirr-101 → njt-rail-124 | 17:30 | — | — | — | both no route |

## Disagreements and unavailable comparisons

### ninth-st-congress → bellmore at 8:00

FLAG: ours earlier; delta -3120s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1576@20261013] njt-hblr:38442 10/13, 08:02:00 → njt-hblr:39348 10/13, 08:08:00; change njt-hblr:39348 → path:781743: walk 240s, required 360s, available 540s (walk); HOB–33 [path:1545884-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 08:17:00 → path:781742 10/13, 08:32:00; change path:781742 → lirr:237: walk 420s, required 600s, available 720s (path-33st-ny-penn); Babylon Branch [lirr:GO202_26_130@20261013] lirr:237 10/13, 08:44:00 → lirr:16 10/13, 09:33:00
OTP: HBLR [njt-hblr:1760~20261013] njt-hblr:38442 10/13, 08:40:00 → njt-hblr:37378 10/13, 08:46:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546100-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 08:57:00 → path:781740 10/13, 09:12:00; walk 33rd Street → Penn Station 609s/584m; Babylon Branch [lirr:GO202_26_134~20261013] lirr:237 10/13, 09:32:00 → lirr:16 10/13, 10:25:00

### ninth-st-congress → bellmore at 12:00

FLAG: ours earlier; delta -1980s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1773@20261013] njt-hblr:38442 10/13, 12:04:00 → njt-hblr:37378 10/13, 12:10:00; change njt-hblr:37378 → path:781728: walk 300s, required 420s, available 600s (walk); JSQ–33 [path:1546124-26B-AllLines-Weekday-02@20261013] path:781728 10/13, 12:20:00 → path:781740 10/13, 12:35:00; change path:781740 → lirr:237: walk 420s, required 600s, available 720s (path-33st-ny-penn); Babylon Branch [lirr:GO202_26_150_1@20261013] lirr:237 10/13, 12:47:00 → lirr:136 10/13, 13:38:00; change lirr:136 → lirr:136: walk 0s, required 300s, available 300s (floor); Babylon Branch [lirr:GO202_26_161_1@20261013] lirr:136 10/13, 13:43:00 → lirr:16 10/13, 13:52:00
OTP: HBLR [njt-hblr:1592~20261013] njt-hblr:38442 10/13, 12:34:00 → njt-hblr:39348 10/13, 12:40:00; walk HOBOKEN TERMINAL LIGHT RAIL STATION → Hoboken 514s/494m; HOB–33 [path:1545909-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 12:58:00 → path:781742 10/13, 13:13:00; walk 33rd Street → Penn Station 609s/584m; Babylon Branch [lirr:GO202_26_156~20261013] lirr:237 10/13, 13:32:00 → lirr:16 10/13, 14:25:00

### ninth-st-congress → njt-rail-40 at 12:00

FLAG: ours earlier; delta -1500s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1774@20261013] njt-hblr:38442 10/13, 12:24:00 → njt-hblr:36994 10/13, 12:36:00; change njt-hblr:36994 → path:781731: walk 240s, required 360s, available 480s (walk); NWK–WTC [path:1546488-26B-AllLines-Weekday-02@20261013] path:781731 10/13, 12:44:00 → path:781719 10/13, 13:05:00; change path:781719 → njt-rail:112: walk 180s, required 300s, available 315s (floor); NJCL [njt-rail:2147554@20261013] njt-rail:112 10/13, 13:10:15 → njt-rail:40 10/13, 13:20:15
OTP: HBLR [njt-hblr:1774~20261013] njt-hblr:38442 10/13, 12:24:00 → njt-hblr:37378 10/13, 12:30:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546126-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 12:44:00 → path:781740 10/13, 12:59:00; walk 33rd Street → Penn Station New York 464s/385m; NEC [njt-rail:2147549~20261013] njt-rail:109 10/13, 13:14:00 → njt-rail:40 10/13, 13:45:15

### ninth-st-congress → subway-127 at 8:00

FLAG: ours earlier; delta -900s; discarded endpoint/walk alternatives 5; validator rejections 0.
RailRouter: HBLR [njt-hblr:1576@20261013] njt-hblr:38442 10/13, 08:02:00 → njt-hblr:39348 10/13, 08:08:00; change njt-hblr:39348 → path:781743: walk 240s, required 360s, available 540s (walk); HOB–33 [path:1545884-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 08:17:00 → path:781742 10/13, 08:32:00; change path:781742 → subway:R17N: walk 120s, required 300s, available 300s (floor); Q [subway:L0S4-Q-1072-S23_046250_Q..N36R@20261013] subway:R17N 10/13, 08:37:00 → subway:R16N 10/13, 08:38:30
OTP: HBLR [njt-hblr:1756~20261013] njt-hblr:38442 10/13, 08:06:00 → njt-hblr:37378 10/13, 08:12:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546092-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 08:25:00 → path:781740 10/13, 08:40:00; walk 33rd Street → 34 St-Herald Sq 361s/123m; W [subway:L0S4-N-1102-S47_051350_N..N72R~20261013] subway:R17N 10/13, 08:52:00 → subway:R16N 10/13, 08:53:30

### ninth-st-congress → subway-127 at 12:00

FLAG: ours earlier; delta -780s; discarded endpoint/walk alternatives 5; validator rejections 0.
RailRouter: HBLR [njt-hblr:1773@20261013] njt-hblr:38442 10/13, 12:04:00 → njt-hblr:37378 10/13, 12:10:00; change njt-hblr:37378 → path:781728: walk 300s, required 420s, available 600s (walk); JSQ–33 [path:1546124-26B-AllLines-Weekday-02@20261013] path:781728 10/13, 12:20:00 → path:781740 10/13, 12:35:00; change path:781740 → subway:R17N: walk 120s, required 300s, available 330s (floor); W [subway:L0S4-N-1102-S47_074150_N..N72R@20261013] subway:R17N 10/13, 12:40:30 → subway:R16N 10/13, 12:42:00
OTP: HBLR [njt-hblr:1773~20261013] njt-hblr:38442 10/13, 12:04:00 → njt-hblr:37378 10/13, 12:10:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; HOB–WTC [path:1545998-26B-AllLines-Weekday-02~20261013] path:781729 10/13, 12:23:00 → path:781747 10/13, 12:30:00; walk World Trade Center → WTC Cortlandt 293s/67m; 1 [subway:L0S4-1-1094-S01_075800_1..N15R~20261013] subway:138N 10/13, 12:41:00 → subway:127N 10/13, 12:55:00

### ninth-st-congress → subway-127 at 17:30

FLAG: ours earlier; delta -690s; discarded endpoint/walk alternatives 5; validator rejections 0.
RailRouter: HBLR [njt-hblr:1610@20261013] njt-hblr:38442 10/13, 17:31:00 → njt-hblr:39348 10/13, 17:37:00; change njt-hblr:39348 → path:781743: walk 240s, required 360s, available 660s (walk); HOB–33 [path:1545936-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 17:48:00 → path:781742 10/13, 18:03:00; change path:781742 → subway:R17N: walk 120s, required 300s, available 360s (floor); W [subway:L0S4-N-1102-S47_106850_N..N72R@20261013] subway:R17N 10/13, 18:09:00 → subway:R16N 10/13, 18:10:30
OTP: HBLR [njt-hblr:1796~20261013] njt-hblr:38442 10/13, 17:35:00 → njt-hblr:37378 10/13, 17:41:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546166-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 17:52:00 → path:781736 10/13, 18:02:42; walk 14th Street → 14 St 523s/364m; 3 [subway:L0S4-3-1094-S01_105200_3..N01R~20261013] subway:132N 10/13, 18:18:00 → subway:127N 10/13, 18:22:00

### subway-g28 → lirr-68 at 8:00

FLAG: ours earlier; delta -4740s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: G [subway:L1S3-G-1056-S04_046050_G..N14R@20261013] subway:G28N 10/13, 08:11:30 → subway:G22N 10/13, 08:17:00; change subway:G22N → subway:F09N: walk 180s, required 300s, available 300s (floor); E [subway:L0S4-E-1078-S01_047850_E..N66R@20261013] subway:F09N 10/13, 08:22:00 → subway:G06N 10/13, 08:44:00; change subway:G06N → lirr:102: walk 300s, required 420s, available 720s (walk); Hempstead Branch [lirr:GO202_26_716@20261013] lirr:102 10/13, 08:56:00 → lirr:68 10/13, 09:21:00
OTP: G [subway:L1S3-G-1056-S04_052200_G..N14R~20261013] subway:G28N 10/13, 09:12:30 → subway:G22N 10/13, 09:17:30; walk Court Sq → Court Sq-23 St 518s/306m; E [subway:L0S4-E-1078-S01_054850_E..N66R~20261013] subway:F09N 10/13, 09:32:30 → subway:G06N 10/13, 09:55:00; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; Hempstead Branch [lirr:GO202_26_718~20261013] lirr:102 10/13, 10:14:00 → lirr:68 10/13, 10:40:00

### subway-a46 → subway-l10 at 8:00

FLAG: ours earlier; delta -510s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_043250_A..S58R@20261013] subway:A46S 10/13, 08:03:30 → subway:A51S 10/13, 08:09:30; change subway:A51S → subway:L22N: walk 180s, required 300s, available 360s (floor); L [subway:L0S4-L-1053-S63_048750_L..N02R@20261013] subway:L22N 10/13, 08:15:30 → subway:L10N 10/13, 08:32:30
OTP: A [subway:L0S4-A-1087-S01_043250_A..S58R~20261013] subway:A46S 10/13, 08:03:30 → subway:A51S 10/13, 08:09:30; walk Broadway Junction → Broadway Junction 552s/376m; L [subway:L0S4-L-1053-S63_049450_L..N01R~20261013] subway:L22N 10/13, 08:24:00 → subway:L10N 10/13, 08:41:00

### subway-a46 → subway-l10 at 12:00

FLAG: ours earlier; delta -600s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_067100_A..S58R@20261013] subway:A46S 10/13, 12:02:00 → subway:A51S 10/13, 12:08:00; change subway:A51S → subway:L22N: walk 180s, required 300s, available 360s (floor); L [subway:L0S4-L-1053-S63_072350_L..N01R@20261013] subway:L22N 10/13, 12:14:00 → subway:L10N 10/13, 12:30:30
OTP: A [subway:L0S4-A-1087-S01_067100_A..S58R~20261013] subway:A46S 10/13, 12:02:00 → subway:A51S 10/13, 12:08:00; walk Broadway Junction → Broadway Junction 552s/376m; L [subway:L0S4-L-1053-S63_073350_L..N01R~20261013] subway:L22N 10/13, 12:24:00 → subway:L10N 10/13, 12:40:30

### subway-a46 → subway-l10 at 17:30

FLAG: ours earlier; delta -630s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_099650_A..S57R@20261013] subway:A46S 10/13, 17:31:30 → subway:A51S 10/13, 17:37:30; change subway:A51S → subway:L22N: walk 180s, required 300s, available 300s (floor); L [subway:L0S4-L-1053-S63_105350_L..N01R@20261013] subway:L22N 10/13, 17:42:30 → subway:L10N 10/13, 17:58:30
OTP: A [subway:L0S4-A-1087-S01_099650_A..S57R~20261013] subway:A46S 10/13, 17:31:30 → subway:A51S 10/13, 17:37:30; walk Broadway Junction → Broadway Junction 552s/376m; L [subway:L0S4-L-1053-S63_106300_L..N01R~20261013] subway:L22N 10/13, 17:53:00 → subway:L10N 10/13, 18:09:00

### subway-n09 → subway-j22 at 8:00

FLAG: ours earlier; delta -1170s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: N [subway:L0S4-N-1102-S47_048450_N..N33R@20261013] subway:N09N 10/13, 08:09:30 → subway:R31N 10/13, 08:36:00; change subway:R31N → lirr:241: walk 300s, required 420s, available 600s (walk); City Terminal Zone [lirr:GO202_26_2854@20261013] lirr:241 10/13, 08:46:00 → lirr:50 10/13, 08:58:00; change lirr:50 → subway:J24N: walk 400s, required 520s, available 600s (walk); J [subway:L1S3-J-1056-S36_051500_J..N41R@20261013] subway:J24N 10/13, 09:08:00 → subway:J22N 10/13, 09:11:00
OTP: N [subway:L0S4-N-1102-S47_048450_N..N33R~20261013] subway:N09N 10/13, 08:09:30 → subway:Q01N 10/13, 08:47:00; walk Canal St → Canal St 336s/74m; J [subway:L1S3-J-1056-S36_053500_J..N41R~20261013] subway:M20N 10/13, 09:00:30 → subway:J22N 10/13, 09:30:30

### subway-n09 → subway-j22 at 12:00

FLAG: ours earlier; delta -960s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: N [subway:L0S4-N-1102-S47_071850_N..N33R@20261013] subway:N09N 10/13, 12:03:30 → subway:R31N 10/13, 12:30:00; change subway:R31N → lirr:241: walk 300s, required 420s, available 540s (walk); City Terminal Zone [lirr:GO202_26_2886@20261013] lirr:241 10/13, 12:39:00 → lirr:50 10/13, 12:51:00; change lirr:50 → subway:J24N: walk 400s, required 520s, available 840s (walk); J [subway:L1S3-J-1056-S36_075000_J..N12X024@20261013] subway:J24N 10/13, 13:05:00 → subway:J22N 10/13, 13:08:00
OTP: N [subway:L0S4-N-1102-S47_071850_N..N33R~20261013] subway:N09N 10/13, 12:03:30 → subway:Q01N 10/13, 12:41:00; walk Canal St → Canal St 336s/74m; J [subway:L1S3-J-1056-S36_077000_J..N12X024~20261013] subway:M20N 10/13, 12:55:00 → subway:J22N 10/13, 13:24:00

### subway-n09 → subway-j22 at 17:30

FLAG: ours earlier; delta -1020s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: N [subway:L0S4-N-1102-S47_105050_N..N33R@20261013] subway:N09N 10/13, 17:35:30 → subway:R31N 10/13, 18:02:00; change subway:R31N → lirr:241: walk 300s, required 420s, available 480s (walk); West Hempstead Branch [lirr:GO202_26_1764@20261013] lirr:241 10/13, 18:10:00 → lirr:50 10/13, 18:22:00; change lirr:50 → subway:J24N: walk 400s, required 520s, available 600s (walk); J [subway:L0S4-J-1056-S12_108100_J..N45R@20261013] subway:J24N 10/13, 18:32:00 → subway:J22N 10/13, 18:35:00
OTP: N [subway:L0S4-N-1102-S47_105050_N..N33R~20261013] subway:N09N 10/13, 17:35:30 → subway:R31N 10/13, 18:02:00; walk Atlantic Av-Barclays Ctr → Atlantic Terminal 459s/329m; City Terminal Zone [lirr:GO202_26_2948~20261013] lirr:241 10/13, 18:20:00 → lirr:50 10/13, 18:32:00; walk East New York → Alabama Av 668s/658m; J [subway:L0S4-J-1056-S12_109800_J..N45R~20261013] subway:J24N 10/13, 18:49:00 → subway:J22N 10/13, 18:52:00

### njt-rail-170 → subway-623 at 8:00

FLAG: ours earlier; delta -2040s; discarded endpoint/walk alternatives 6; validator rejections 0.
RailRouter: Pascack Valley [njt-rail:2132028@20261013] njt-rail:170 10/13, 08:09:30 → njt-rail:63 10/13, 08:55:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 600s (floor); HOB–33 [path:1545890-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 09:05:00 → path:781736 10/13, 09:16:02; change path:781736 → subway:L02S: walk 60s, required 300s, available 358s (floor); L [subway:L0S4-L-1053-S63_056050_L..S01R@20261013] subway:L02S 10/13, 09:22:00 → subway:L03S 10/13, 09:23:30; change subway:L03S → subway:635N: walk 70s, required 300s, available 300s (floor); 6 [subway:L0S4-6-1091-S01_056100_6..N01R@20261013] subway:635N 10/13, 09:28:30 → subway:623N 10/13, 09:47:30
OTP: Pascack Valley [njt-rail:2132027~20261013] njt-rail:170 10/13, 08:27:45 → njt-rail:63 10/13, 09:10:00; walk Hoboken → Hoboken 239s/150m; HOB–WTC [path:1546825-26B-AllLines-Weekday-02~20261013] path:781744 10/13, 09:20:00 → path:781747 10/13, 09:31:00; walk World Trade Center → Fulton St 586s/372m; 4 [subway:L0S4-4-1105-S02_056650_4..N06R~20261013] subway:418N 10/13, 09:46:30 → subway:621N 10/13, 10:08:00; 6 [subway:L0S4-6-1091-S01_059700_6..S03R~20261013] subway:621S 10/13, 10:18:30 → subway:623S 10/13, 10:21:30

### njt-rail-170 → subway-623 at 12:00

FLAG: ours earlier; delta -1230s; discarded endpoint/walk alternatives 3; validator rejections 0.
RailRouter: Pascack Valley [njt-rail:2131665@20261013] njt-rail:170 10/13, 12:43:15 → njt-rail:63 10/13, 13:37:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 360s (floor); HOB–33 [path:1545912-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 13:43:00 → path:781734 10/13, 13:52:32; change path:781734 → subway:D20S: walk 270s, required 390s, available 478s (walk); B [subway:L0S4-B-1088-S07_081300_B..S66R@20261013] subway:D20S 10/13, 14:00:30 → subway:D21S 10/13, 14:03:00; change subway:D21S → subway:637N: walk 160s, required 300s, available 450s (floor); 6X [subway:L0S4-6-1091-S01_084600_6..N02R@20261013] subway:637N 10/13, 14:10:30 → subway:623N 10/13, 14:32:30
OTP: Pascack Valley [njt-rail:2131665~20261013] njt-rail:170 10/13, 12:43:15 → njt-rail:63 10/13, 13:37:00; walk Hoboken → Hoboken 239s/150m; HOB–WTC [path:1546004-26B-AllLines-Weekday-02~20261013] path:781744 10/13, 13:49:00 → path:781747 10/13, 14:00:00; walk World Trade Center → Fulton St 586s/372m; 5 [subway:L0S4-5-1114-S01_083000_5..N66R~20261013] subway:418N 10/13, 14:18:30 → subway:621N 10/13, 14:39:30; 6 [subway:L0S4-6-1091-S01_086900_6..S03R~20261013] subway:621S 10/13, 14:50:00 → subway:623S 10/13, 14:53:00

### njt-rail-170 → subway-623 at 17:30

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Pascack Valley [njt-rail:2131452@20261013] njt-rail:170 10/13, 21:41:30 → njt-rail:144 10/13, 22:19:00; change njt-rail:144 → njt-rail:145: walk 300s, required 420s, available 690s (walk); NEC [njt-rail:2154323@20261013] njt-rail:145 10/13, 22:30:30 → njt-rail:109 10/13, 22:43:00; change njt-rail:109 → subway:R17S: walk 410s, required 530s, available 570s (walk); Q [subway:L0S4-Q-1072-S23_135950_Q..S36R@20261013] subway:R17S 10/13, 22:52:30 → subway:R20S 10/13, 22:55:00; change subway:R20S → subway:635N: walk 140s, required 300s, available 570s (floor); 6 [subway:L2S2-6-1091-S73_137700_6..N04X001@20261013] subway:635N 10/13, 23:04:30 → subway:623N 10/13, 23:23:30
OTP: no compatible route

### subway-g10 → subway-l17 at 8:00

FLAG: ours earlier; delta -780s; discarded endpoint/walk alternatives 8; validator rejections 0.
RailRouter: R [subway:L0S4-R-1097-S01_047650_R..S71R@20261013] subway:G10S 10/13, 08:00:00 → subway:G14S 10/13, 08:07:00; change subway:G14S → subway:G14S: walk 0s, required 300s, available 360s (floor); F [subway:L0S4-F-1081-S01_047300_F..S55R@20261013] subway:G14S 10/13, 08:13:00 → subway:F09S 10/13, 08:20:30; change subway:F09S → subway:G22S: walk 180s, required 300s, available 390s (floor); G [subway:L1S3-G-1056-S04_050700_G..S14R@20261013] subway:G22S 10/13, 08:27:00 → subway:G29S 10/13, 08:35:30; change subway:G29S → subway:L10S: walk 180s, required 300s, available 330s (floor); L [subway:L0S4-L-1053-S63_051100_L..S05R@20261013] subway:L10S 10/13, 08:41:00 → subway:L17S 10/13, 08:51:00
OTP: R [subway:L0S4-R-1097-S01_047650_R..S71R~20261013] subway:G10S 10/13, 08:00:00 → subway:G14S 10/13, 08:07:00; F [subway:L0S4-F-1081-S01_047300_F..S55R~20261013] subway:G14S 10/13, 08:13:00 → subway:D19S 10/13, 08:34:00; walk 14 St → 6 Av 346s/129m; L [subway:L0S4-L-1053-S63_052400_L..S01R~20261013] subway:L02S 10/13, 08:45:30 → subway:L17S 10/13, 09:04:00

### subway-g10 → subway-l17 at 12:00

FLAG: ours earlier; delta -420s; discarded endpoint/walk alternatives 8; validator rejections 0.
RailRouter: M [subway:L0S4-M-1094-S01_072150_M..S24R@20261013] subway:G10S 10/13, 12:05:00 → subway:G14S 10/13, 12:11:30; change subway:G14S → subway:G14S: walk 0s, required 300s, available 510s (floor); F [subway:L1S3-F-1081-S07_072000_F..S54X001@20261013] subway:G14S 10/13, 12:20:00 → subway:F09S 10/13, 12:26:30; change subway:F09S → subway:G22S: walk 180s, required 300s, available 420s (floor); G [subway:L0S4-G-1056-S01_075350_G..S14R@20261013] subway:G22S 10/13, 12:33:30 → subway:G29S 10/13, 12:41:30; change subway:G29S → subway:L10S: walk 180s, required 300s, available 360s (floor); L [subway:L0S4-L-1053-S63_075750_L..S01R@20261013] subway:L10S 10/13, 12:47:30 → subway:L17S 10/13, 12:57:30
OTP: M [subway:L0S4-M-1094-S01_072150_M..S24R~20261013] subway:G10S 10/13, 12:05:00 → subway:M08S 10/13, 13:04:30

### subway-g10 → subway-l17 at 17:30

FLAG: ours earlier; delta -630s; discarded endpoint/walk alternatives 8; validator rejections 0.
RailRouter: R [subway:L0S4-R-1097-S01_105100_R..S71R@20261013] subway:G10S 10/13, 17:34:30 → subway:G14S 10/13, 17:41:00; change subway:G14S → subway:G14S: walk 0s, required 300s, available 390s (floor); F [subway:L0S4-F-1081-S01_104800_F..S55R@20261013] subway:G14S 10/13, 17:47:30 → subway:F09S 10/13, 17:54:30; change subway:F09S → subway:G22S: walk 180s, required 300s, available 330s (floor); G [subway:L0S4-G-1056-S01_108000_G..S14R@20261013] subway:G22S 10/13, 18:00:00 → subway:G29S 10/13, 18:08:00; change subway:G29S → subway:L10S: walk 180s, required 300s, available 330s (floor); L [subway:L0S4-L-1053-S63_108250_L..S01R@20261013] subway:L10S 10/13, 18:13:30 → subway:L17S 10/13, 18:23:30
OTP: M [subway:L0S4-M-1094-S01_098400_M..N24R~20261013] subway:G10N 10/13, 17:32:30 → subway:G08N 10/13, 17:36:00; E [subway:L0S4-E-1078-S01_102400_E..N66R~20261013] subway:G08N 10/13, 17:42:00 → subway:G06N 10/13, 17:51:00; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; City Terminal Zone [lirr:GO202_26_2947~20261013] lirr:102 10/13, 18:05:00 → lirr:50 10/13, 18:13:00; walk East New York → Atlantic Av 268s/175m; L [subway:L0S4-L-1053-S63_109800_L..N01R~20261013] subway:L24N 10/13, 18:25:30 → subway:L17N 10/13, 18:34:00

### ninth-st-congress → subway-r04 at 8:00

FLAG: ours earlier; delta -750s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1576@20261013] njt-hblr:38442 10/13, 08:02:00 → njt-hblr:39348 10/13, 08:08:00; change njt-hblr:39348 → path:781743: walk 240s, required 360s, available 540s (walk); HOB–33 [path:1545884-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 08:17:00 → path:781742 10/13, 08:32:00; change path:781742 → subway:R17N: walk 120s, required 300s, available 450s (floor); N [subway:L0S4-N-1102-S47_046750_N..N33R@20261013] subway:R17N 10/13, 08:39:30 → subway:R04N 10/13, 09:01:30
OTP: HBLR [njt-hblr:1756~20261013] njt-hblr:38442 10/13, 08:06:00 → njt-hblr:37378 10/13, 08:12:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546092-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 08:25:00 → path:781740 10/13, 08:40:00; walk 33rd Street → 34 St-Herald Sq 361s/123m; W [subway:L0S4-N-1102-S47_051350_N..N72R~20261013] subway:R17N 10/13, 08:52:00 → subway:R04N 10/13, 09:14:00

### ninth-st-congress → subway-r04 at 12:00

FLAG: ours earlier; delta -1110s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1773@20261013] njt-hblr:38442 10/13, 12:04:00 → njt-hblr:37378 10/13, 12:10:00; change njt-hblr:37378 → path:781728: walk 300s, required 420s, available 600s (walk); JSQ–33 [path:1546124-26B-AllLines-Weekday-02@20261013] path:781728 10/13, 12:20:00 → path:781740 10/13, 12:35:00; change path:781740 → subway:R17N: walk 120s, required 300s, available 330s (floor); W [subway:L0S4-N-1102-S47_074150_N..N72R@20261013] subway:R17N 10/13, 12:40:30 → subway:R04N 10/13, 13:02:30
OTP: HBLR [njt-hblr:1773~20261013] njt-hblr:38442 10/13, 12:04:00 → njt-hblr:37378 10/13, 12:10:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546125-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 12:32:00 → path:781740 10/13, 12:47:00; walk 33rd Street → 34 St-Herald Sq 361s/123m; W [subway:L0S4-N-1102-S47_076100_N..N72R~20261013] subway:R17N 10/13, 12:59:00 → subway:R04N 10/13, 13:21:00

### ninth-st-congress → subway-r04 at 17:30

FLAG: ours earlier; delta -750s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1610@20261013] njt-hblr:38442 10/13, 17:31:00 → njt-hblr:39348 10/13, 17:37:00; change njt-hblr:39348 → path:781743: walk 240s, required 360s, available 660s (walk); HOB–33 [path:1545936-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 17:48:00 → path:781742 10/13, 18:03:00; change path:781742 → subway:R17N: walk 120s, required 300s, available 360s (floor); W [subway:L0S4-N-1102-S47_106850_N..N72R@20261013] subway:R17N 10/13, 18:09:00 → subway:R04N 10/13, 18:31:00
OTP: HBLR [njt-hblr:1796~20261013] njt-hblr:38442 10/13, 17:35:00 → njt-hblr:37378 10/13, 17:41:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546166-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 17:52:00 → path:781740 10/13, 18:07:00; walk 33rd Street → 34 St-Herald Sq 361s/123m; N [subway:L0S4-N-1102-S47_105050_N..N33R~20261013] subway:R17N 10/13, 18:21:30 → subway:R04N 10/13, 18:43:30

### njt-rail-137 → subway-r01 at 8:00

FLAG: ours earlier; delta -390s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Raritan Valley [njt-rail:2147734@20261013] njt-rail:137 10/13, 08:38:45 → njt-rail:112 10/13, 09:37:00; change njt-rail:112 → njt-rail:112: walk 0s, required 300s, available 360s (floor); NJCL [njt-rail:2147593@20261013] njt-rail:112 10/13, 09:43:00 → njt-rail:109 10/13, 10:01:00; change njt-rail:109 → subway:R17N: walk 410s, required 530s, available 540s (walk); W [subway:L0S4-N-1102-S47_059200_N..N72R@20261013] subway:R17N 10/13, 10:10:00 → subway:R01N 10/13, 10:35:00
OTP: Raritan Valley [njt-rail:2147734~20261013] njt-rail:137 10/13, 08:38:45 → njt-rail:112 10/13, 09:37:00; NJCL [njt-rail:2147593~20261013] njt-rail:112 10/13, 09:43:00 → njt-rail:109 10/13, 10:01:00; walk Penn Station New York → 34 St-Herald Sq 546s/474m; N [subway:L0S4-N-1102-S47_056450_N..N33R~20261013] subway:R17N 10/13, 10:16:00 → subway:R01N 10/13, 10:41:30

### njt-rail-137 → subway-r01 at 12:00

FLAG: ours earlier; delta -540s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Raritan Valley [njt-rail:2147757@20261013] njt-rail:137 10/13, 12:20:00 → njt-rail:112 10/13, 13:20:00; change njt-rail:112 → njt-rail:112: walk 0s, required 300s, available 420s (floor); NEC [njt-rail:2147565@20261013] njt-rail:112 10/13, 13:27:00 → njt-rail:109 10/13, 13:49:00; change njt-rail:109 → subway:R17N: walk 410s, required 530s, available 630s (walk); W [subway:L0S4-N-1102-S47_082100_N..N72R@20261013] subway:R17N 10/13, 13:59:30 → subway:R01N 10/13, 14:24:30
OTP: Raritan Valley [njt-rail:2147757~20261013] njt-rail:137 10/13, 12:20:00 → njt-rail:112 10/13, 13:20:00; NEC [njt-rail:2147565~20261013] njt-rail:112 10/13, 13:27:00 → njt-rail:109 10/13, 13:49:00; walk Penn Station New York → 34 St-Herald Sq 546s/474m; N [subway:L0S4-N-1102-S47_079850_N..N33R~20261013] subway:R17N 10/13, 14:08:30 → subway:R01N 10/13, 14:33:30

### njt-rail-137 → subway-r01 at 17:30

FLAG: ours earlier; delta -630s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Raritan Valley [njt-rail:2147747@20261013] njt-rail:137 10/13, 18:10:45 → njt-rail:112 10/13, 19:11:00; change njt-rail:112 → njt-rail:112: walk 0s, required 300s, available 1020s (floor); NEC [njt-rail:2147671@20261013] njt-rail:112 10/13, 19:28:00 → njt-rail:109 10/13, 19:48:00; change njt-rail:109 → subway:R17N: walk 410s, required 530s, available 540s (walk); W [subway:L0S4-N-1102-S47_117850_N..N72R@20261013] subway:R17N 10/13, 19:57:00 → subway:R01N 10/13, 20:21:00
OTP: Raritan Valley [njt-rail:2147747~20261013] njt-rail:137 10/13, 18:10:45 → njt-rail:112 10/13, 19:11:00; NEC [njt-rail:2147671~20261013] njt-rail:112 10/13, 19:28:00 → njt-rail:109 10/13, 19:48:00; walk Penn Station New York → 34 St-Herald Sq 546s/474m; W [subway:L0S4-N-1102-S47_118950_N..N72R~20261013] subway:R17N 10/13, 20:07:30 → subway:R01N 10/13, 20:31:30

### subway-a36 → subway-g14 at 8:00

FLAG: ours earlier; delta -240s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_042300_A..N55R@20261013] subway:A36N 10/13, 08:02:00 → subway:A32N 10/13, 08:06:30; change subway:A32N → subway:D20N: walk 60s, required 300s, available 300s (floor); FX [subway:L0S4-F-1081-S01_044850_F..N56R@20261013] subway:D20N 10/13, 08:11:30 → subway:G14N 10/13, 08:35:30
OTP: A [subway:L0S4-A-1087-S01_042300_A..N55R~20261013] subway:A36N 10/13, 08:02:00 → subway:A28N 10/13, 08:12:00; E [subway:L0S4-E-1078-S01_048750_E..N66R~20261013] subway:A28N 10/13, 08:20:00 → subway:G14N 10/13, 08:39:30

### subway-a36 → subway-g14 at 12:00

FLAG: ours earlier; delta -120s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_065800_A..N55R@20261013] subway:A36N 10/13, 12:00:00 → subway:A32N 10/13, 12:04:30; change subway:A32N → subway:D20N: walk 60s, required 300s, available 510s (floor); F [subway:L1S3-F-1081-S07_067900_F..N54R@20261013] subway:D20N 10/13, 12:13:00 → subway:G14N 10/13, 12:36:30
OTP: A [subway:L0S4-A-1087-S01_065800_A..N55R~20261013] subway:A36N 10/13, 12:00:00 → subway:A27N 10/13, 12:11:00; E [subway:L2S2-E-1078-S10_072750_E..N66R~20261013] subway:A27N 10/13, 12:20:30 → subway:G14N 10/13, 12:38:30

### subway-a36 → subway-g14 at 17:30

FLAG: ours earlier; delta -150s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_099850_A..N55R@20261013] subway:A36N 10/13, 17:36:00 → subway:A32N 10/13, 17:40:30; change subway:A32N → subway:D20N: walk 60s, required 300s, available 360s (floor); F [subway:L1S3-F-1081-S07_101600_F..N54R@20261013] subway:D20N 10/13, 17:46:30 → subway:G14N 10/13, 18:10:30
OTP: A [subway:L0S4-A-1087-S01_099850_A..N55R~20261013] subway:A36N 10/13, 17:36:00 → subway:A28N 10/13, 17:46:00; E [subway:L0S4-E-1078-S01_106150_E..N66R~20261013] subway:A28N 10/13, 17:53:30 → subway:G14N 10/13, 18:13:00

### subway-l20 → subway-710 at 8:00

FLAG: ours earlier; delta -750s; discarded endpoint/walk alternatives 28; validator rejections 0.
RailRouter: L [subway:L0S4-L-1053-S63_047100_L..N01R@20261013] subway:L20N 10/13, 08:05:30 → subway:L10N 10/13, 08:20:00; change subway:L10N → subway:G29N: walk 180s, required 300s, available 300s (floor); G [subway:L1S3-G-1056-S04_047700_G..N14R@20261013] subway:G29N 10/13, 08:25:00 → subway:G22N 10/13, 08:33:30; change subway:G22N → subway:719N: walk 140s, required 300s, available 300s (floor); 7 [subway:L0S4-7-1064-S01_050500_7..N98R@20261013] subway:719N 10/13, 08:38:30 → subway:710N 10/13, 08:50:00
OTP: L [subway:L0S4-L-1053-S63_045900_L..S01R~20261013] subway:L20S 10/13, 08:03:00 → subway:L24S 10/13, 08:06:30; walk Atlantic Av → East New York 268s/175m; City Terminal Zone [lirr:GO202_26_2846~20261013] lirr:50 10/13, 08:22:00 → lirr:102 10/13, 08:31:00; Long Beach Branch [lirr:GO202_26_829~20261013] lirr:102 10/13, 08:37:00 → lirr:214 10/13, 08:48:00; walk Woodside → 61 St-Woodside 386s/314m; 7 [subway:L0S4-7-1064-S01_051750_7..N97R~20261013] subway:712N 10/13, 09:00:00 → subway:710N 10/13, 09:02:30

### subway-l20 → subway-710 at 12:00

FLAG: ours earlier; delta -900s; discarded endpoint/walk alternatives 28; validator rejections 0.
RailRouter: L [subway:L0S4-L-1053-S63_070850_L..N01R@20261013] subway:L20N 10/13, 12:02:00 → subway:L10N 10/13, 12:16:00; change subway:L10N → subway:G29N: walk 180s, required 300s, available 300s (floor); G [subway:L0S4-G-1056-S01_071400_G..N14R@20261013] subway:G29N 10/13, 12:21:00 → subway:G22N 10/13, 12:29:00; change subway:G22N → subway:719N: walk 140s, required 300s, available 300s (floor); 7 [subway:L0S4-7-1064-S01_074100_7..N97R@20261013] subway:719N 10/13, 12:34:00 → subway:710N 10/13, 12:46:00
OTP: L [subway:L0S4-L-1053-S63_070850_L..N01R~20261013] subway:L20N 10/13, 12:02:00 → subway:L10N 10/13, 12:16:00; walk Lorimer St → Metropolitan Av 458s/255m; G [subway:L0S4-G-1056-S01_072200_G..N14R~20261013] subway:G29N 10/13, 12:29:00 → subway:G22N 10/13, 12:37:00; walk Court Sq → Court Sq 383s/150m; 7 [subway:L0S4-7-1064-S01_075600_7..N97R~20261013] subway:719N 10/13, 12:49:00 → subway:710N 10/13, 13:01:00

### subway-l20 → subway-710 at 17:30

FLAG: ours earlier; delta -1020s; discarded endpoint/walk alternatives 30; validator rejections 0.
RailRouter: L [subway:L0S4-L-1053-S63_103000_L..S01R@20261013] subway:L20S 10/13, 17:35:00 → subway:L24S 10/13, 17:39:00; change subway:L24S → lirr:50: walk 60s, required 300s, available 300s (floor); West Hempstead Branch [lirr:GO202_26_1762@20261013] lirr:50 10/13, 17:44:00 → lirr:102 10/13, 17:53:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 540s (floor); Long Beach Branch [lirr:GO202_26_865@20261013] lirr:102 10/13, 18:02:00 → lirr:214 10/13, 18:10:00; change lirr:214 → subway:712N: walk 240s, required 360s, available 450s (walk); 7 [subway:L0S4-7-1064-S01_107350_7..N98R@20261013] subway:712N 10/13, 18:17:30 → subway:710N 10/13, 18:20:30
OTP: L [subway:L0S4-L-1053-S63_104650_L..N01R~20261013] subway:L20N 10/13, 17:38:00 → subway:L10N 10/13, 17:51:30; walk Lorimer St → Metropolitan Av 458s/255m; G [subway:L0S4-G-1056-S01_105800_G..N14R~20261013] subway:G29N 10/13, 18:05:30 → subway:G22N 10/13, 18:13:30; walk Court Sq → Court Sq 383s/150m; 7 [subway:L0S4-7-1064-S01_109150_7..N97R~20261013] subway:719N 10/13, 18:25:00 → subway:710N 10/13, 18:37:30

### subway-a16 → subway-121 at 8:00

FLAG: ours earlier; delta -270s; discarded endpoint/walk alternatives 10; validator rejections 0.
RailRouter: C [subway:L0S4-C-1059-S10_047800_C..S04R@20261013] subway:A16S 10/13, 08:10:00 → subway:A24S 10/13, 08:21:00; change subway:A24S → subway:125N: walk 60s, required 300s, available 330s (floor); 1 [subway:L0S4-1-1094-S01_048550_1..N16R@20261013] subway:125N 10/13, 08:26:30 → subway:121N 10/13, 08:32:00
OTP: C [subway:L0S4-C-1059-S10_047800_C..S04R~20261013] subway:A16S 10/13, 08:10:00 → subway:A19S 10/13, 08:14:00; walk 96 St → 96 St 898s/772m; 1 [subway:L0S4-1-1094-S01_048600_1..S15R~20261013] subway:120S 10/13, 08:34:30 → subway:121S 10/13, 08:36:30

### subway-a16 → subway-121 at 12:00

FLAG: ours earlier; delta -210s; discarded endpoint/walk alternatives 7; validator rejections 0.
RailRouter: C [subway:L0S4-C-1059-S10_071650_C..S04R@20261013] subway:A16S 10/13, 12:07:00 → subway:A24S 10/13, 12:18:00; change subway:A24S → subway:125N: walk 60s, required 300s, available 300s (floor); 1 [subway:L0S4-1-1094-S01_072200_1..N15R@20261013] subway:125N 10/13, 12:23:00 → subway:121N 10/13, 12:28:30
OTP: B [subway:L0S4-B-1088-S07_071700_B..S66R~20261013] subway:A16S 10/13, 12:03:30 → subway:A19S 10/13, 12:07:30; walk 96 St → 96 St 898s/772m; 1 [subway:L0S4-1-1094-S01_072100_1..S15R~20261013] subway:120S 10/13, 12:30:00 → subway:121S 10/13, 12:32:00

### subway-a16 → subway-121 at 17:30

FLAG: ours earlier; delta -240s; discarded endpoint/walk alternatives 8; validator rejections 0.
RailRouter: B [subway:L0S4-B-1088-S07_102750_B..S65R@20261013] subway:A16S 10/13, 17:32:30 → subway:A24S 10/13, 17:43:30; change subway:A24S → subway:125N: walk 60s, required 300s, available 330s (floor); 1 [subway:L0S4-1-1094-S01_104700_1..N15R@20261013] subway:125N 10/13, 17:49:00 → subway:121N 10/13, 17:55:00
OTP: B [subway:L0S4-B-1088-S07_102750_B..S65R~20261013] subway:A16S 10/13, 17:32:30 → subway:A19S 10/13, 17:36:30; walk 96 St → 96 St 898s/772m; 1 [subway:L0S4-1-1094-S01_104900_1..S15R~20261013] subway:120S 10/13, 17:57:00 → subway:121S 10/13, 17:59:00

### lirr-21 → subway-f03 at 8:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montauk Branch [lirr:GO202_26_13_1@20261013] lirr:21 10/13, 13:06:00 → lirr:102 10/13, 14:29:00; change lirr:102 → subway:G06S: walk 300s, required 420s, available 450s (walk); E [subway:L2S2-E-1078-S10_087200_E..S71R@20261013] subway:G06S 10/13, 14:36:30 → subway:F06S 10/13, 14:42:00; change subway:F06S → subway:F06N: walk 0s, required 300s, available 390s (floor); F [subway:L1S3-F-1081-S07_080100_F..N54R@20261013] subway:F06N 10/13, 14:48:30 → subway:F03N 10/13, 14:54:00
OTP: no compatible route

### lirr-21 → subway-f03 at 17:30

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montauk Branch [lirr:GO202_26_47@20261013] lirr:21 10/13, 21:31:00 → lirr:102 10/13, 22:45:00; change lirr:102 → subway:G06S: walk 300s, required 420s, available 450s (walk); E [subway:L3S1-E-1078-S05_137100_E..S04R@20261013] subway:G06S 10/13, 22:52:30 → subway:F07S 10/13, 23:00:30; change subway:F07S → subway:F07N: walk 60s, required 300s, available 420s (floor); F [subway:L0S4-F-1081-S01_129400_F..N20R@20261013] subway:F07N 10/13, 23:07:30 → subway:F03N 10/13, 23:14:30
OTP: no compatible route

### lirr-223 → subway-g32 at 8:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Greenport Service [lirr:GO202_26_957@20261013] lirr:223 10/13, 21:53:00 → lirr:179 10/13, 22:18:00; change lirr:179 → lirr:179: walk 0s, required 300s, available 300s (floor); Ronkonkoma Branch [lirr:GO202_26_1987@20261013] lirr:179 10/13, 22:23:00 → lirr:237 10/13, 23:42:00; change lirr:237 → subway:A28S: walk 360s, required 480s, available 510s (walk); A [subway:L0S4-A-1087-S01_139600_A..S05R@20261013] subway:A28S 10/13, 23:50:30 → subway:A42S 10/14, 00:10:30; change subway:A42S → subway:A42N: walk 60s, required 300s, available 17220s (floor); G [subway:L1S4-G-1056-S04_028300_G..N14R@20261014] subway:A42N 10/14, 04:57:30 → subway:G32N 10/14, 05:04:30
OTP: no compatible route

### lirr-223 → subway-g32 at 12:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Greenport Service [lirr:GO202_26_957@20261013] lirr:223 10/13, 21:53:00 → lirr:179 10/13, 22:18:00; change lirr:179 → lirr:179: walk 0s, required 300s, available 300s (floor); Ronkonkoma Branch [lirr:GO202_26_1987@20261013] lirr:179 10/13, 22:23:00 → lirr:237 10/13, 23:42:00; change lirr:237 → subway:A28S: walk 360s, required 480s, available 510s (walk); A [subway:L0S4-A-1087-S01_139600_A..S05R@20261013] subway:A28S 10/13, 23:50:30 → subway:A42S 10/14, 00:10:30; change subway:A42S → subway:A42N: walk 60s, required 300s, available 17220s (floor); G [subway:L1S4-G-1056-S04_028300_G..N14R@20261014] subway:A42N 10/14, 04:57:30 → subway:G32N 10/14, 05:04:30
OTP: no compatible route

### lirr-223 → subway-g32 at 17:30

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Greenport Service [lirr:GO202_26_957@20261013] lirr:223 10/13, 21:53:00 → lirr:179 10/13, 22:18:00; change lirr:179 → lirr:179: walk 0s, required 300s, available 300s (floor); Ronkonkoma Branch [lirr:GO202_26_1987@20261013] lirr:179 10/13, 22:23:00 → lirr:237 10/13, 23:42:00; change lirr:237 → subway:A28S: walk 360s, required 480s, available 510s (walk); A [subway:L0S4-A-1087-S01_139600_A..S05R@20261013] subway:A28S 10/13, 23:50:30 → subway:A42S 10/14, 00:10:30; change subway:A42S → subway:A42N: walk 60s, required 300s, available 17220s (floor); G [subway:L1S4-G-1056-S04_028300_G..N14R@20261014] subway:A42N 10/14, 04:57:30 → subway:G32N 10/14, 05:04:30
OTP: no compatible route

### njt-rail-76 → njt-rail-174 at 17:30

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Gladstone [njt-rail:2154230@20261013] njt-rail:76 10/13, 20:26:30 → njt-rail:63 10/13, 21:40:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 1020s (floor); HOB–33 [path:1545960-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 21:57:00 → path:781742 10/13, 22:12:00; change path:781742 → njt-rail:109: walk 420s, required 600s, available 720s (path-33st-ny-penn); NJCL [njt-rail:2147703@20261013] njt-rail:109 10/13, 22:24:00 → njt-rail:174 10/13, 23:12:45
OTP: no compatible route

### subway-502 → subway-d07 at 8:00

FLAG: ours earlier; delta -480s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_047800_5..S04R@20261013] subway:502S 10/13, 08:00:30 → subway:416S 10/13, 08:29:30; change subway:416S → subway:416N: walk 60s, required 300s, available 330s (floor); 4 [subway:L0S4-4-1105-S02_046850_4..N06R@20261013] subway:416N 10/13, 08:35:00 → subway:414N 10/13, 08:39:30; change subway:414N → subway:D11N: walk 60s, required 300s, available 300s (floor); B [subway:L0S4-B-1088-S07_045200_B..N65R@20261013] subway:D11N 10/13, 08:44:30 → subway:D07N 10/13, 08:51:30
OTP: 5 [subway:L0S4-5-1114-S01_047800_5..S04R~20261013] subway:502S 10/13, 08:00:30 → subway:222S 10/13, 08:25:30; walk 149 St-Hostos → 149 St-Hostos 331s/68m; 4 [subway:L0S4-4-1105-S02_046850_4..N06R~20261013] subway:415N 10/13, 08:36:30 → subway:414N 10/13, 08:39:30; walk 161 St-Yankee Stadium → 161 St-Yankee Stadium 274s/21m; D [subway:L0S4-D-1085-S01_045550_D..N07R~20261013] subway:D11N 10/13, 08:52:30 → subway:D07N 10/13, 08:59:30

### subway-502 → subway-d07 at 12:00

FLAG: ours earlier; delta -720s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_072050_5..S03R@20261013] subway:502S 10/13, 12:03:00 → subway:222S 10/13, 12:30:30; change subway:222S → subway:415N: walk 60s, required 300s, available 540s (floor); 4 [subway:L0S4-4-1105-S02_071400_4..N06R@20261013] subway:415N 10/13, 12:39:30 → subway:414N 10/13, 12:42:30; change subway:414N → subway:D11N: walk 60s, required 300s, available 510s (floor); D [subway:L1S3-D-1085-S10_069900_D..N08X006@20261013] subway:D11N 10/13, 12:51:00 → subway:D07N 10/13, 12:58:00
OTP: 5 [subway:L0S4-5-1114-S01_072050_5..S03R~20261013] subway:502S 10/13, 12:03:00 → subway:222S 10/13, 12:30:30; walk 149 St-Hostos → 149 St-Hostos 331s/68m; 4 [subway:L0S4-4-1105-S02_072200_4..N06R~20261013] subway:415N 10/13, 12:47:30 → subway:414N 10/13, 12:50:30; walk 161 St-Yankee Stadium → 161 St-Yankee Stadium 274s/21m; B [subway:L0S4-B-1088-S07_071200_B..N65R~20261013] subway:D11N 10/13, 13:03:00 → subway:D07N 10/13, 13:10:00

### subway-502 → subway-d07 at 17:30

FLAG: ours earlier; delta -570s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_104950_5..S03R@20261013] subway:502S 10/13, 17:31:30 → subway:222S 10/13, 17:58:00; change subway:222S → subway:415N: walk 60s, required 300s, available 450s (floor); 4 [subway:L0S4-4-1105-S02_103450_4..N34R@20261013] subway:415N 10/13, 18:05:30 → subway:414N 10/13, 18:08:30; change subway:414N → subway:D11N: walk 60s, required 300s, available 600s (floor); B [subway:L0S4-B-1088-S07_102750_B..N65R@20261013] subway:D11N 10/13, 18:18:30 → subway:D07N 10/13, 18:25:30
OTP: 5 [subway:L0S4-5-1114-S01_104950_5..S03R~20261013] subway:502S 10/13, 17:31:30 → subway:222S 10/13, 17:58:00; walk 149 St-Hostos → 149 St-Hostos 331s/68m; 4 [subway:L0S4-4-1105-S02_103800_4..N64R~20261013] subway:415N 10/13, 18:09:00 → subway:414N 10/13, 18:12:00; walk 161 St-Yankee Stadium → 161 St-Yankee Stadium 274s/21m; B [subway:L0S4-B-1088-S07_103700_B..N65R~20261013] subway:D11N 10/13, 18:28:00 → subway:D07N 10/13, 18:35:00

### subway-216 → subway-f02 at 8:00

FLAG: ours earlier; delta -360s; discarded endpoint/walk alternatives 15; validator rejections 0.
RailRouter: 2 [subway:L2S2-2-1101-S13_045450_2..S05R@20261013] subway:216S 10/13, 08:00:30 → subway:127S 10/13, 08:33:30; change subway:127S → subway:D16N: walk 300s, required 420s, available 450s (walk); F [subway:L0S4-F-1081-S01_046350_F..N54R@20261013] subway:D16N 10/13, 08:41:00 → subway:F02N 10/13, 09:16:00
OTP: 2 [subway:L2S2-2-1101-S13_045450_2..S05R~20261013] subway:216S 10/13, 08:00:30 → subway:127S 10/13, 08:33:30; walk Times Sq-42 St → 42 St-Bryant Pk 509s/291m; F [subway:L0S4-F-1081-S01_046950_F..N54R~20261013] subway:D16N 10/13, 08:47:00 → subway:F02N 10/13, 09:22:00

### subway-216 → subway-f02 at 17:30

FLAG: ours earlier; delta -900s; discarded endpoint/walk alternatives 32; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_103250_5..S03R@20261013] subway:216S 10/13, 17:30:30 → subway:629S 10/13, 17:55:30; change subway:629S → subway:629S: walk 0s, required 300s, available 300s (floor); 6 [subway:L0S4-6-1091-S01_104600_6..S03R@20261013] subway:629S 10/13, 18:00:30 → subway:630S 10/13, 18:02:30; change subway:630S → subway:F11N: walk 180s, required 300s, available 330s (floor); F [subway:L1S3-F-1081-S07_102500_F..N54R@20261013] subway:F11N 10/13, 18:08:00 → subway:F02N 10/13, 18:37:30
OTP: 5 [subway:L0S4-5-1114-S01_104000_5..S03R~20261013] subway:216S 10/13, 17:38:00 → subway:629S 10/13, 18:03:00; walk 59 St → Lexington Av/59 St 347s/90m; R [subway:L0S4-R-1097-S01_103400_R..N93R~20261013] subway:R11N 10/13, 18:17:00 → subway:G21N 10/13, 18:23:00; F [subway:L0S4-F-1081-S01_104050_F..N54R~20261013] subway:G21N 10/13, 18:28:00 → subway:F02N 10/13, 18:52:30

### subway-r03 → subway-d31 at 8:00

FLAG: ours earlier; delta -30s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: W [subway:L0S4-N-1102-S47_048450_N..S72R@20261013] subway:R03S 10/13, 08:06:00 → subway:R14S 10/13, 08:24:30; change subway:R14S → subway:D14S: walk 230s, required 350s, available 360s (walk); B [subway:L0S4-B-1088-S07_047200_B..S65R@20261013] subway:D14S 10/13, 08:30:30 → subway:D31S 10/13, 09:04:30
OTP: W [subway:L0S4-N-1102-S47_048450_N..S72R~20261013] subway:R03S 10/13, 08:06:00 → subway:R14S 10/13, 08:24:30; Q [subway:L0S4-Q-1072-S23_050000_Q..S36R~20261013] subway:R14S 10/13, 08:29:30 → subway:D31S 10/13, 09:05:00

### subway-r03 → subway-d31 at 12:00

FLAG: ours earlier; delta -390s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: W [subway:L0S4-N-1102-S47_072050_N..S72R@20261013] subway:R03S 10/13, 12:02:00 → subway:R17S 10/13, 12:25:00; change subway:R17S → subway:D17S: walk 60s, required 300s, available 300s (floor); B [subway:L0S4-B-1088-S07_070800_B..S65R@20261013] subway:D17S 10/13, 12:30:00 → subway:D31S 10/13, 12:58:30
OTP: N [subway:L0S4-N-1102-S47_072350_N..S34R~20261013] subway:R03S 10/13, 12:05:00 → subway:R14S 10/13, 12:24:00; Q [subway:L0S4-Q-1072-S23_074150_Q..S36R~20261013] subway:R14S 10/13, 12:30:30 → subway:D31S 10/13, 13:05:00

### newport → subway-d42 at 8:00

FLAG: ours earlier; delta -300s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: JSQ–33 [path:1546086-26B-AllLines-Weekday-02@20261013] path:781728 10/13, 08:01:00 → path:781736 10/13, 08:11:42; change path:781736 → subway:D19S: walk 130s, required 300s, available 378s (floor); F [subway:L0S4-F-1081-S01_045700_F..S54R@20261013] subway:D19S 10/13, 08:18:00 → subway:D42S 10/13, 09:11:30
OTP: JSQ–33 [path:1546086-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 08:01:00 → path:781734 10/13, 08:10:12; walk 9th Street → W 4 St-Wash Sq 507s/263m; F [subway:L0S4-F-1081-S01_046100_F..S54R~20261013] subway:D20S 10/13, 08:24:00 → subway:D42S 10/13, 09:16:30

### newport → subway-d42 at 12:00

FLAG: ours earlier; delta -510s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HOB–WTC [path:1545997-26B-AllLines-Weekday-02@20261013] path:781729 10/13, 12:08:00 → path:781747 10/13, 12:15:00; change path:781747 → subway:R25N: walk 360s, required 480s, available 480s (walk); R [subway:L0S4-R-1097-S01_070700_R..N93R@20261013] subway:R25N 10/13, 12:23:00 → subway:R23N 10/13, 12:27:30; change subway:R23N → subway:Q01S: walk 180s, required 300s, available 330s (floor); Q [subway:L0S4-Q-1072-S23_073300_Q..S36R@20261013] subway:Q01S 10/13, 12:33:00 → subway:D42S 10/13, 13:18:30
OTP: JSQ–33 [path:1546123-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 12:08:00 → path:781740 10/13, 12:23:00; walk 33rd Street → 34 St-Herald Sq 361s/123m; Q [subway:L0S4-Q-1072-S23_074150_Q..S36R~20261013] subway:R17S 10/13, 12:35:00 → subway:D42S 10/13, 13:27:00

### newport → subway-d42 at 17:30

FLAG: ours earlier; delta -120s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: JSQ–33 [path:1546163-26B-AllLines-Weekday-02@20261013] path:781728 10/13, 17:37:00 → path:781734 10/13, 17:46:12; change path:781734 → subway:D20S: walk 270s, required 390s, available 438s (walk); B [subway:L0S4-B-1088-S07_102750_B..S65R@20261013] subway:D20S 10/13, 17:53:30 → subway:D35S 10/13, 18:24:30; change subway:D35S → subway:D35S: walk 0s, required 300s, available 360s (floor); Q [subway:L0S4-Q-1072-S23_105700_Q..S36R@20261013] subway:D35S 10/13, 18:30:30 → subway:D42S 10/13, 18:44:00
OTP: JSQ–33 [path:1546162-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 17:32:00 → path:781734 10/13, 17:41:12; walk 9th Street → W 4 St-Wash Sq 507s/263m; F [subway:L0S4-F-1081-S01_103300_F..S54R~20261013] subway:D20S 10/13, 17:55:30 → subway:D42S 10/13, 18:46:00

### lirr-50 → subway-419 at 8:00

FLAG: ours earlier; delta -210s; discarded endpoint/walk alternatives 2; validator rejections 0.
RailRouter: Long Beach Branch [lirr:GO202_26_899@20261013] lirr:50 10/13, 08:01:00 → lirr:241 10/13, 08:13:00; change lirr:241 → subway:235N: walk 300s, required 420s, available 480s (walk); 5 [subway:L0S4-5-1114-S01_048050_5..N66R@20261013] subway:235N 10/13, 08:21:00 → subway:419N 10/13, 08:31:00
OTP: Long Beach Branch [lirr:GO202_26_899~20261013] lirr:50 10/13, 08:01:00 → lirr:241 10/13, 08:13:00; walk Atlantic Terminal → Atlantic Av-Barclays Ctr 298s/193m; 5 [subway:L0S4-5-1114-S01_049450_5..N65R~20261013] subway:235N 10/13, 08:24:30 → subway:419N 10/13, 08:34:30

### lirr-50 → subway-419 at 17:30

FLAG: ours earlier; delta -180s; discarded endpoint/walk alternatives 2; validator rejections 0.
RailRouter: City Terminal Zone [lirr:GO202_26_2939@20261013] lirr:50 10/13, 17:32:00 → lirr:241 10/13, 17:44:00; change lirr:241 → subway:235N: walk 300s, required 420s, available 510s (walk); 5 [subway:L0S4-5-1114-S01_106250_5..N86R@20261013] subway:235N 10/13, 17:52:30 → subway:419N 10/13, 18:02:30
OTP: City Terminal Zone [lirr:GO202_26_2939~20261013] lirr:50 10/13, 17:32:00 → lirr:241 10/13, 17:44:00; walk Atlantic Terminal → Atlantic Av-Barclays Ctr 298s/193m; 4 [subway:L0S4-4-1105-S02_106550_4..N06R~20261013] subway:235N 10/13, 17:55:30 → subway:419N 10/13, 18:05:30

### subway-r01 → subway-b04 at 8:00

FLAG: ours earlier; delta -450s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: W [subway:L0S4-N-1102-S47_048450_N..S72R@20261013] subway:R01S 10/13, 08:04:30 → subway:R08S 10/13, 08:12:00; change subway:R08S → subway:G20S: walk 380s, required 500s, available 720s (walk); M [subway:L0S4-M-1094-S01_048500_M..S24R@20261013] subway:G20S 10/13, 08:24:00 → subway:B04S 10/13, 08:26:30
OTP: W [subway:L0S4-N-1102-S47_048450_N..S72R~20261013] subway:R01S 10/13, 08:04:30 → subway:R08S 10/13, 08:12:00; walk 39 Av-Dutch Kills → 36 St 634s/406m; M [subway:L0S4-M-1094-S01_049250_M..S24R~20261013] subway:G20S 10/13, 08:31:30 → subway:B04S 10/13, 08:34:00

### subway-r01 → subway-b04 at 12:00

FLAG: ours earlier; delta -570s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: N [subway:L0S4-N-1102-S47_072350_N..S34R@20261013] subway:R01S 10/13, 12:03:30 → subway:R08S 10/13, 12:11:00; change subway:R08S → subway:G20S: walk 380s, required 500s, available 510s (walk); M [subway:L0S4-M-1094-S01_072150_M..S24R@20261013] subway:G20S 10/13, 12:19:30 → subway:B04S 10/13, 12:22:00
OTP: N [subway:L0S4-N-1102-S47_072350_N..S34R~20261013] subway:R01S 10/13, 12:03:30 → subway:R08S 10/13, 12:11:00; walk 39 Av-Dutch Kills → 36 St 634s/406m; M [subway:L0S4-M-1094-S01_073100_M..S24R~20261013] subway:G20S 10/13, 12:29:00 → subway:B04S 10/13, 12:31:30

### subway-r01 → subway-b04 at 17:30

FLAG: ours earlier; delta -690s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: N [subway:L0S4-N-1102-S47_105550_N..S34R@20261013] subway:R01S 10/13, 17:35:30 → subway:R08S 10/13, 17:43:00; change subway:R08S → subway:G20S: walk 380s, required 500s, available 510s (walk); M [subway:L0S4-M-1094-S01_105350_M..S24R@20261013] subway:G20S 10/13, 17:51:30 → subway:B04S 10/13, 17:54:00
OTP: N [subway:L0S4-N-1102-S47_105550_N..S34R~20261013] subway:R01S 10/13, 17:35:30 → subway:R08S 10/13, 17:43:00; walk 39 Av-Dutch Kills → 36 St 634s/406m; M [subway:L0S4-M-1094-S01_106500_M..S24R~20261013] subway:G20S 10/13, 18:03:00 → subway:B04S 10/13, 18:05:30

### lirr-113 → subway-g36 at 12:00

FLAG: ours earlier; delta -840s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Long Beach Branch [lirr:GO202_26_853@20261013] lirr:113 10/13, 12:44:00 → lirr:102 10/13, 13:15:00; change lirr:102 → subway:G06S: walk 300s, required 420s, available 420s (walk); E [subway:L2S2-E-1078-S10_079750_E..S71R@20261013] subway:G06S 10/13, 13:22:00 → subway:F09S 10/13, 13:42:30; change subway:F09S → subway:G22S: walk 180s, required 300s, available 600s (floor); G [subway:L0S4-G-1056-S01_083250_G..S14R@20261013] subway:G22S 10/13, 13:52:30 → subway:G36S 10/13, 14:10:00
OTP: Long Beach Branch [lirr:GO202_26_853~20261013] lirr:113 10/13, 12:44:00 → lirr:237 10/13, 13:37:00; walk Penn Station → 34 St-Penn Station 628s/588m; A [subway:L0S4-A-1087-S01_080700_A..S57R~20261013] subway:A28S 10/13, 13:55:30 → subway:A42S 10/13, 14:13:30; G [subway:L0S4-G-1056-S01_084650_G..N14R~20261013] subway:A42N 10/13, 14:22:30 → subway:G36N 10/13, 14:24:00

### subway-402 → subway-614 at 8:00

FLAG: ours earlier; delta -330s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 4 [subway:L0S4-4-1105-S02_047950_4..S34R@20261013] subway:402S 10/13, 08:01:30 → subway:621S 10/13, 08:26:30; change subway:621S → subway:621N: walk 60s, required 300s, available 480s (floor); 6 [subway:L0S4-6-1091-S01_048350_6..N03R@20261013] subway:621N 10/13, 08:34:30 → subway:614N 10/13, 08:46:30
OTP: 4 [subway:L0S4-4-1105-S02_048300_4..S34R~20261013] subway:402S 10/13, 08:05:00 → subway:621S 10/13, 08:30:00; 6 [subway:L0S4-6-1091-S01_049050_6..N01R~20261013] subway:621N 10/13, 08:41:30 → subway:614N 10/13, 08:52:00

### subway-402 → subway-614 at 12:00

FLAG: ours earlier; delta -240s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 4 [subway:L0S4-4-1105-S02_072350_4..S06R@20261013] subway:402S 10/13, 12:05:30 → subway:621S 10/13, 12:31:30; change subway:621S → subway:621N: walk 60s, required 300s, available 480s (floor); 6 [subway:L0S4-6-1091-S01_073000_6..N03R@20261013] subway:621N 10/13, 12:39:30 → subway:614N 10/13, 12:50:00
OTP: 4 [subway:L0S4-4-1105-S02_072350_4..S06R~20261013] subway:402S 10/13, 12:05:30 → subway:621S 10/13, 12:31:30; 6 [subway:L0S4-6-1091-S01_073400_6..N01R~20261013] subway:621N 10/13, 12:43:30 → subway:614N 10/13, 12:54:00

### lirr-48 → lirr-141 at 12:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montauk Branch [lirr:GO202_26_18@20261013] lirr:48 10/13, 19:16:00 → lirr:141 10/13, 19:41:00
OTP: no compatible route

### subway-245 → subway-d12 at 8:00

FLAG: ours earlier; delta -270s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_048050_5..N66R@20261013] subway:245N 10/13, 08:04:00 → subway:235N 10/13, 08:20:30; change subway:235N → subway:R31N: walk 130s, required 300s, available 540s (floor); D [subway:L0S4-D-1085-S01_047500_D..N07R@20261013] subway:R31N 10/13, 08:29:30 → subway:D12N 10/13, 09:10:00
OTP: 5 [subway:L0S4-5-1114-S01_048050_5..N66R~20261013] subway:245N 10/13, 08:04:00 → subway:235N 10/13, 08:20:30; walk Atlantic Av-Barclays Ctr → Atlantic Av-Barclays Ctr 454s/176m; D [subway:L0S4-D-1085-S01_047950_D..N07R~20261013] subway:R31N 10/13, 08:34:00 → subway:D12N 10/13, 09:14:30

### subway-245 → subway-d12 at 12:00

FLAG: ours earlier; delta -450s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_071900_5..N66R@20261013] subway:245N 10/13, 12:02:30 → subway:235N 10/13, 12:17:00; change subway:235N → subway:R31N: walk 130s, required 300s, available 570s (floor); D [subway:L1S3-D-1085-S10_071650_D..N08X006@20261013] subway:R31N 10/13, 12:26:30 → subway:D12N 10/13, 13:07:00
OTP: 5 [subway:L0S4-5-1114-S01_071900_5..N66R~20261013] subway:245N 10/13, 12:02:30 → subway:235N 10/13, 12:17:00; walk Atlantic Av-Barclays Ctr → Atlantic Av-Barclays Ctr 454s/176m; D [subway:L1S3-D-1085-S10_072450_D..N08X006~20261013] subway:R31N 10/13, 12:34:30 → subway:D12N 10/13, 13:14:30

### njt-rail-98 → subway-d34 at 8:00

FLAG: ours earlier; delta -480s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2147982@20261013] njt-rail:98 10/13, 09:09:15 → njt-rail:63 10/13, 10:30:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 780s (floor); HOB–33 [path:1545900-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 10:43:00 → path:781742 10/13, 10:58:00; change path:781742 → subway:R17S: walk 120s, required 300s, available 540s (floor); Q [subway:L0S4-Q-1072-S23_065350_Q..S36R@20261013] subway:R17S 10/13, 11:07:00 → subway:D34S 10/13, 11:41:30
OTP: Montclair-Boonton [njt-rail:2147982~20261013] njt-rail:98 10/13, 09:09:15 → njt-rail:63 10/13, 10:30:00; walk Hoboken → Hoboken 239s/150m; HOB–33 [path:1545900-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 10:43:00 → path:781742 10/13, 10:58:00; walk 33rd Street → 34 St-Herald Sq 361s/123m; Q [subway:L0S4-Q-1072-S23_066150_Q..S36R~20261013] subway:R17S 10/13, 11:15:00 → subway:D34S 10/13, 11:49:30

### njt-rail-98 → subway-d34 at 12:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2147981@20261013] njt-rail:98 10/13, 15:17:45 → njt-rail:33 10/13, 15:22:00; change njt-rail:33 → njt-rail:33: walk 0s, required 300s, available 390s (floor); Morris & Essex [njt-rail:2147391@20261013] njt-rail:33 10/13, 15:28:30 → njt-rail:63 10/13, 16:46:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 360s (floor); HOB–33 [path:1545929-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 16:52:00 → path:781734 10/13, 17:01:32; change path:781734 → subway:D20S: walk 270s, required 390s, available 448s (walk); B [subway:L0S4-B-1088-S07_098300_B..S65R@20261013] subway:D20S 10/13, 17:09:00 → subway:D35S 10/13, 17:40:00; change subway:D35S → subway:D35N: walk 0s, required 300s, available 330s (floor); Q [subway:L0S4-Q-1072-S23_105050_Q..N36R@20261013] subway:D35N 10/13, 17:45:30 → subway:D34N 10/13, 17:48:00
OTP: no compatible route

### njt-rail-98 → subway-d34 at 17:30

FLAG: ours earlier; delta -450s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2147502@20261013] njt-rail:98 10/13, 18:22:15 → njt-rail:33 10/13, 18:26:45; change njt-rail:33 → njt-rail:33: walk 0s, required 300s, available 585s (floor); Morris & Essex [njt-rail:2147396@20261013] njt-rail:33 10/13, 18:36:30 → njt-rail:63 10/13, 19:45:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 420s (floor); HOB–33 [path:1545950-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 19:52:00 → path:781742 10/13, 20:07:00; change path:781742 → subway:R17S: walk 120s, required 300s, available 300s (floor); Q [subway:L0S4-Q-1072-S23_119850_Q..S36R@20261013] subway:R17S 10/13, 20:12:00 → subway:D34S 10/13, 20:47:00
OTP: Montclair-Boonton [njt-rail:2148213~20261013] njt-rail:98 10/13, 17:50:00 → njt-rail:33 10/13, 17:54:15; Morris & Essex [njt-rail:2147425~20261013] njt-rail:33 10/13, 18:28:00 → njt-rail:63 10/13, 19:41:00; walk Hoboken → Hoboken 239s/150m; HOB–33 [path:1545950-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 19:52:00 → path:781742 10/13, 20:07:00; walk 33rd Street → 34 St-Herald Sq 361s/123m; Q [subway:L0S4-Q-1072-S23_120550_Q..S36R~20261013] subway:R17S 10/13, 20:20:00 → subway:D34S 10/13, 20:54:30

### njt-rail-42 → subway-138 at 8:00

FLAG: ours earlier; delta -540s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Pascack Valley [njt-rail:2132020@20261013] njt-rail:42 10/13, 08:06:00 → njt-rail:63 10/13, 08:35:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 360s (floor); HOB–33 [path:1545887-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 08:41:00 → path:781732 10/13, 08:49:02; change path:781732 → subway:133S: walk 380s, required 500s, available 508s (walk); 1 [subway:L0S4-1-1094-S01_050900_1..S17R@20261013] subway:133S 10/13, 08:57:30 → subway:138S 10/13, 09:04:30
OTP: Pascack Valley [njt-rail:2132020~20261013] njt-rail:42 10/13, 08:06:00 → njt-rail:144 10/13, 08:22:00; NEC [njt-rail:2147624~20261013] njt-rail:145 10/13, 08:37:00 → njt-rail:109 10/13, 08:49:00; walk Penn Station New York → 34 St-Penn Station 283s/152m; 1 [subway:L0S4-1-1094-S01_049800_1..S15R~20261013] subway:128S 10/13, 09:00:30 → subway:138S 10/13, 09:13:30

### njt-rail-42 → subway-138 at 12:00

FLAG: ours earlier; delta -1080s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Pascack Valley [njt-rail:2131665@20261013] njt-rail:42 10/13, 13:08:15 → njt-rail:63 10/13, 13:37:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 360s (floor); HOB–33 [path:1545912-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 13:43:00 → path:781732 10/13, 13:51:02; change path:781732 → subway:133S: walk 380s, required 500s, available 568s (walk); 1 [subway:L0S4-1-1094-S01_079250_1..S15R@20261013] subway:133S 10/13, 14:00:30 → subway:138S 10/13, 14:06:30
OTP: Pascack Valley [njt-rail:2131665~20261013] njt-rail:42 10/13, 13:08:15 → njt-rail:63 10/13, 13:37:00; walk Hoboken → Hoboken 239s/150m; HOB–WTC [path:1546004-26B-AllLines-Weekday-02~20261013] path:781744 10/13, 13:49:00 → path:781747 10/13, 14:00:00; walk World Trade Center → WTC Cortlandt 293s/67m; 1 [subway:L0S4-1-1094-S01_084750_1..N15R~20261013] subway:138N 10/13, 14:10:30 → subway:137N 10/13, 14:11:30; 1 [subway:L0S4-1-1094-S01_081050_1..S15R~20261013] subway:137S 10/13, 14:23:30 → subway:138S 10/13, 14:24:30

### njt-rail-42 → subway-138 at 17:30

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Pascack Valley [njt-rail:2131452@20261013] njt-rail:42 10/13, 22:00:30 → njt-rail:144 10/13, 22:19:00; change njt-rail:144 → njt-rail:145: walk 300s, required 420s, available 690s (walk); NEC [njt-rail:2154323@20261013] njt-rail:145 10/13, 22:30:30 → njt-rail:109 10/13, 22:43:00; change njt-rail:109 → subway:128S: walk 300s, required 420s, available 690s (walk); 1 [subway:L0S4-1-1094-S01_133450_1..S15R@20261013] subway:128S 10/13, 22:54:30 → subway:138S 10/13, 23:07:00
OTP: no compatible route

### subway-221 → subway-709 at 8:00

FLAG: ours earlier; delta -390s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_045750_5..S09R@20261013] subway:221S 10/13, 08:04:30 → subway:629S 10/13, 08:23:00; change subway:629S → subway:R11N: walk 70s, required 300s, available 360s (floor); W [subway:L0S4-N-1102-S47_048150_N..N72R@20261013] subway:R11N 10/13, 08:29:00 → subway:R09N 10/13, 08:33:00; change subway:R09N → subway:718N: walk 0s, required 300s, available 300s (floor); 7 [subway:L0S4-7-1064-S01_050300_7..N97R@20261013] subway:718N 10/13, 08:38:00 → subway:709N 10/13, 08:51:30
OTP: 5 [subway:L0S4-5-1114-S01_045750_5..S09R~20261013] subway:221S 10/13, 08:04:30 → subway:631S 10/13, 08:26:30; walk Grand Central-42 St → Grand Central-42 St 313s/78m; 7 [subway:L0S4-7-1064-S01_051100_7..N97R~20261013] subway:723N 10/13, 08:37:00 → subway:709N 10/13, 08:58:00

### subway-221 → subway-709 at 12:00

FLAG: ours earlier; delta -300s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_069600_5..S03R@20261013] subway:221S 10/13, 12:04:30 → subway:631S 10/13, 12:23:30; change subway:631S → subway:723N: walk 80s, required 300s, available 480s (floor); 7 [subway:L0S4-7-1064-S01_074600_7..N97R@20261013] subway:723N 10/13, 12:31:30 → subway:709N 10/13, 12:52:30
OTP: 5 [subway:L0S4-5-1114-S01_069600_5..S03R~20261013] subway:221S 10/13, 12:04:30 → subway:631S 10/13, 12:23:30; walk Grand Central-42 St → Grand Central-42 St 313s/78m; 7 [subway:L0S4-7-1064-S01_075100_7..N97R~20261013] subway:723N 10/13, 12:36:30 → subway:709N 10/13, 12:57:30

### subway-221 → subway-709 at 17:30

FLAG: ours earlier; delta -360s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: 5 [subway:L0S4-5-1114-S01_102750_5..S03R@20261013] subway:221S 10/13, 17:34:00 → subway:631S 10/13, 17:53:00; change subway:631S → subway:723N: walk 80s, required 300s, available 390s (floor); 7 [subway:L0S4-7-1064-S01_107350_7..N98R@20261013] subway:723N 10/13, 17:59:30 → subway:709N 10/13, 18:22:00
OTP: 5 [subway:L0S4-5-1114-S01_102750_5..S03R~20261013] subway:221S 10/13, 17:34:00 → subway:631S 10/13, 17:53:00; walk Grand Central-42 St → Grand Central-42 St 313s/78m; 7 [subway:L0S4-7-1064-S01_107950_7..N97R~20261013] subway:723N 10/13, 18:05:30 → subway:709N 10/13, 18:28:00

### njt-rail-30 → lirr-73 at 8:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Morris & Essex [njt-rail:2147369@20261013] njt-rail:30 10/13, 10:31:00 → njt-rail:63 10/13, 11:20:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 480s (floor); HOB–33 [path:1545903-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 11:28:00 → path:781742 10/13, 11:43:00; change path:781742 → lirr:237: walk 420s, required 600s, available 1080s (path-33st-ny-penn); Ronkonkoma Branch [lirr:GO202_26_1950@20261013] lirr:237 10/13, 12:01:00 → lirr:179 10/13, 13:22:00; change lirr:179 → lirr:179: walk 0s, required 300s, available 20460s (floor); Greenport Service [lirr:GO202_26_956@20261013] lirr:179 10/13, 19:03:00 → lirr:73 10/13, 20:27:00
OTP: no compatible route

### njt-rail-30 → lirr-73 at 12:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Morris & Essex [njt-rail:2147389@20261013] njt-rail:30 10/13, 14:22:30 → njt-rail:63 10/13, 15:20:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 720s (floor); HOB–33 [path:1545921-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 15:32:00 → path:781742 10/13, 15:47:00; change path:781742 → lirr:237: walk 420s, required 600s, available 840s (path-33st-ny-penn); Ronkonkoma Branch [lirr:GO202_26_1966@20261013] lirr:237 10/13, 16:01:00 → lirr:179 10/13, 17:20:00; change lirr:179 → lirr:179: walk 0s, required 300s, available 6180s (floor); Greenport Service [lirr:GO202_26_956@20261013] lirr:179 10/13, 19:03:00 → lirr:73 10/13, 20:27:00
OTP: no compatible route

### njt-rail-30 → lirr-73 at 17:30

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Morris & Essex [njt-rail:2147397@20261013] njt-rail:30 10/13, 19:24:00 → njt-rail:63 10/13, 20:21:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 660s (floor); HOB–33 [path:1545954-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 20:32:00 → path:781742 10/13, 20:47:00; change path:781742 → lirr:237: walk 420s, required 600s, available 840s (path-33st-ny-penn); Ronkonkoma Branch [lirr:GO202_26_1980@20261013] lirr:237 10/13, 21:01:00 → lirr:179 10/13, 22:25:00; change lirr:179 → lirr:179: walk 0s, required 300s, available 74280s (floor); Greenport Service [lirr:GO202_26_956@20261014] lirr:179 10/14, 19:03:00 → lirr:73 10/14, 20:27:00
OTP: no compatible route

### subway-f12 → njt-rail-120 at 8:00

FLAG: ours earlier; delta -3375s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: F [subway:L0S4-F-1081-S01_044900_F..S54R@20261013] subway:F12S 10/13, 08:01:00 → subway:D17S 10/13, 08:06:30; change subway:D17S → path:781742: walk 120s, required 300s, available 390s (floor); HOB–33 [path:1545787-26B-AllLines-Weekday-02@20261013] path:781742 10/13, 08:13:00 → path:781743 10/13, 08:28:00; change path:781743 → njt-rail:63: walk 180s, required 300s, available 420s (floor); Main/Port Jervis [njt-rail:2131909@20261013] njt-rail:63 10/13, 08:35:00 → njt-rail:120 10/13, 08:58:15
OTP: F [subway:L0S4-F-1081-S01_046950_F..N54R~20261013] subway:F12N 10/13, 08:51:00 → subway:F11N 10/13, 08:52:30; F [subway:L0S4-F-1081-S01_051200_F..S54R~20261013] subway:F11S 10/13, 09:02:30 → subway:D17S 10/13, 09:09:30; walk 34 St-Herald Sq → Penn Station New York 554s/496m; NEC [njt-rail:2147518~20261013] njt-rail:109 10/13, 09:25:00 → njt-rail:145 10/13, 09:35:00; Main/Port Jervis [njt-rail:2131886~20261013] njt-rail:144 10/13, 09:42:00 → njt-rail:120 10/13, 09:54:30

### njt-hblr-42673 → subway-231 at 8:00

FLAG: ours earlier; delta -930s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1329@20261013] njt-hblr:42673 10/13, 08:10:00 → njt-hblr:36994 10/13, 08:30:00; change njt-hblr:36994 → path:781730: walk 240s, required 360s, available 390s (walk); NWK–WTC [path:1546242-26B-AllLines-Weekday-02@20261013] path:781730 10/13, 08:36:30 → path:781750 10/13, 08:41:00; change path:781750 → subway:228S: walk 350s, required 470s, available 540s (walk); 3 [subway:L0S4-3-1094-S01_049800_3..S06R@20261013] subway:228S 10/13, 08:50:00 → subway:231S 10/13, 08:58:00
OTP: HBLR [njt-hblr:1329~20261013] njt-hblr:42673 10/13, 08:10:00 → njt-hblr:36994 10/13, 08:30:00; walk EXCHANGE PLACE LIGHT RAIL STATION → Exchange Place 313s/232m; NWK–WTC [path:1546243-26B-AllLines-Weekday-02~20261013] path:781730 10/13, 08:41:30 → path:781750 10/13, 08:46:00; walk World Trade Center → Park Place 663s/475m; 2 [subway:L2S2-2-1101-S13_047750_2..S06R~20261013] subway:228S 10/13, 09:05:30 → subway:231S 10/13, 09:13:30

### njt-hblr-42673 → subway-231 at 12:00

FLAG: ours earlier; delta -1440s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1341@20261013] njt-hblr:42673 10/13, 12:11:00 → njt-hblr:36994 10/13, 12:31:00; change njt-hblr:36994 → path:781730: walk 240s, required 360s, available 600s (walk); HOB–WTC [path:1545999-26B-AllLines-Weekday-02@20261013] path:781730 10/13, 12:41:00 → path:781747 10/13, 12:45:00; change path:781747 → subway:228S: walk 350s, required 470s, available 630s (walk); 2 [subway:L2S2-2-1101-S13_070850_2..S01R@20261013] subway:228S 10/13, 12:55:30 → subway:231S 10/13, 13:03:30
OTP: HBLR [njt-hblr:1341~20261013] njt-hblr:42673 10/13, 12:11:00 → njt-hblr:36994 10/13, 12:31:00; walk EXCHANGE PLACE LIGHT RAIL STATION → Exchange Place 313s/232m; HOB–WTC [path:1546000-26B-AllLines-Weekday-02~20261013] path:781730 10/13, 12:56:00 → path:781747 10/13, 13:00:00; walk World Trade Center → Park Place 663s/475m; 2 [subway:L2S2-2-1101-S13_074150_2..S09R~20261013] subway:228S 10/13, 13:19:30 → subway:231S 10/13, 13:27:30

### njt-hblr-42673 → subway-231 at 17:30

FLAG: ours earlier; delta -750s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1361@20261013] njt-hblr:42673 10/13, 17:35:00 → njt-hblr:36994 10/13, 17:55:00; change njt-hblr:36994 → path:781730: walk 240s, required 360s, available 390s (walk); NWK–WTC [path:1546300-26B-AllLines-Weekday-02@20261013] path:781730 10/13, 18:01:30 → path:781750 10/13, 18:06:00; change path:781750 → subway:228S: walk 350s, required 470s, available 570s (walk); 2 [subway:L0S4-2-1101-S01_103100_2..S01R@20261013] subway:228S 10/13, 18:15:30 → subway:231S 10/13, 18:23:30
OTP: HBLR [njt-hblr:1361~20261013] njt-hblr:42673 10/13, 17:35:00 → njt-hblr:36994 10/13, 17:55:00; walk EXCHANGE PLACE LIGHT RAIL STATION → Exchange Place 313s/232m; HOB–WTC [path:1546027-26B-AllLines-Weekday-02~20261013] path:781730 10/13, 18:06:00 → path:781747 10/13, 18:10:00; walk World Trade Center → Park Place 663s/475m; 3 [subway:L0S4-3-1094-S01_107800_3..S06R~20261013] subway:228S 10/13, 18:28:00 → subway:231S 10/13, 18:36:00

### njt-rail-101 → subway-a40 at 8:00

FLAG: ours earlier; delta -540s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Gladstone [njt-rail:2147417@20261013] njt-rail:101 10/13, 08:00:15 → njt-rail:63 10/13, 08:42:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 420s (floor); HOB–33 [path:1545888-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 08:49:00 → path:781734 10/13, 08:58:32; change path:781734 → subway:A32S: walk 270s, required 390s, available 628s (walk); A [subway:L0S4-A-1087-S01_051450_A..S57R@20261013] subway:A32S 10/13, 09:09:00 → subway:A40S 10/13, 09:18:00
OTP: Gladstone [njt-rail:2147417~20261013] njt-rail:101 10/13, 08:00:15 → njt-rail:63 10/13, 08:42:00; walk Hoboken → Hoboken 239s/150m; HOB–WTC [path:1545981-26B-AllLines-Weekday-02~20261013] path:781744 10/13, 08:56:00 → path:781747 10/13, 09:07:00; walk World Trade Center → Fulton St 679s/473m; A [subway:L0S4-A-1087-S01_052350_A..S57R~20261013] subway:A38S 10/13, 09:24:00 → subway:A40S 10/13, 09:27:00

### njt-rail-101 → subway-a40 at 12:00

FLAG: ours earlier; delta -960s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Gladstone [njt-rail:2148012@20261013] njt-rail:101 10/13, 12:34:30 → njt-rail:63 10/13, 13:29:00; change njt-rail:63 → path:781744: walk 180s, required 300s, available 300s (floor); HOB–WTC [path:1546003-26B-AllLines-Weekday-02@20261013] path:781744 10/13, 13:34:00 → path:781747 10/13, 13:45:00; change path:781747 → subway:A36S: walk 420s, required 540s, available 720s (walk); A [subway:L0S4-A-1087-S01_079900_A..S58R@20261013] subway:A36S 10/13, 13:57:00 → subway:A40S 10/13, 14:01:30
OTP: Gladstone [njt-rail:2148012~20261013] njt-rail:101 10/13, 12:34:30 → njt-rail:63 10/13, 13:29:00; walk Hoboken → Hoboken 239s/150m; HOB–33 [path:1545912-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 13:43:00 → path:781734 10/13, 13:52:32; walk 9th Street → W 4 St-Wash Sq 507s/263m; A [subway:L0S4-A-1087-S01_081500_A..S58R~20261013] subway:A32S 10/13, 14:08:30 → subway:A40S 10/13, 14:17:30

### njt-rail-101 → subway-a40 at 17:30

FLAG: ours earlier; delta -930s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Gladstone [njt-rail:2148028@20261013] njt-rail:101 10/13, 17:33:00 → njt-rail:63 10/13, 18:24:00; change njt-rail:63 → path:781744: walk 180s, required 300s, available 420s (floor); HOB–WTC [path:1546031-26B-AllLines-Weekday-02@20261013] path:781744 10/13, 18:31:00 → path:781747 10/13, 18:42:00; change path:781747 → subway:A38S: walk 480s, required 600s, available 630s (walk); A [subway:L0S4-A-1087-S01_109200_A..S58R@20261013] subway:A38S 10/13, 18:52:30 → subway:A40S 10/13, 18:55:30
OTP: Gladstone [njt-rail:2148028~20261013] njt-rail:101 10/13, 17:33:00 → njt-rail:63 10/13, 18:24:00; walk Hoboken → Hoboken 239s/150m; HOB–33 [path:1545942-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 18:36:00 → path:781734 10/13, 18:45:32; walk 9th Street → W 4 St-Wash Sq 507s/263m; A [subway:L0S4-A-1087-S01_110800_A..S57R~20261013] subway:A32S 10/13, 19:01:30 → subway:A40S 10/13, 19:11:00

### subway-a32 → lirr-55 at 17:30

FLAG: ours earlier; delta -600s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: F [subway:L1S3-F-1081-S07_099900_F..N54R@20261013] subway:D20N 10/13, 17:30:30 → subway:D16N 10/13, 17:37:30; change subway:D16N → subway:724N: walk 180s, required 300s, available 390s (floor); 7X [subway:L0S4-7-1064-S01_105950_7..N26R@20261013] subway:724N 10/13, 17:44:00 → subway:723N 10/13, 17:45:30; change subway:723N → lirr:349: walk 480s, required 600s, available 690s (walk); Far Rockaway Branch [lirr:GO202_26_2770@20261013] lirr:349 10/13, 17:57:00 → lirr:55 10/13, 18:12:00
OTP: C [subway:L0S4-C-1059-S10_102850_C..N04R~20261013] subway:A32N 10/13, 17:45:30 → subway:A28N 10/13, 17:51:30; walk 34 St-Penn Station → Penn Station 628s/588m; Babylon Branch [lirr:GO202_26_1172~20261013] lirr:237 10/13, 18:07:00 → lirr:55 10/13, 18:22:00

### njt-hblr-38229 → subway-120 at 8:00

FLAG: ours earlier; delta -960s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1387@20261013] njt-hblr:38229 10/13, 08:00:00 → njt-hblr:36994 10/13, 08:15:00; change njt-hblr:36994 → path:781730: walk 240s, required 360s, available 360s (walk); HOB–WTC [path:1545976-26B-AllLines-Weekday-02@20261013] path:781730 10/13, 08:21:00 → path:781747 10/13, 08:25:00; change path:781747 → subway:228N: walk 350s, required 470s, available 480s (walk); 2 [subway:L2S2-2-1101-S13_047850_2..N01R@20261013] subway:228N 10/13, 08:33:00 → subway:120N 10/13, 08:50:30
OTP: HBLR [njt-hblr:1387~20261013] njt-hblr:38229 10/13, 08:00:00 → njt-hblr:36994 10/13, 08:15:00; walk EXCHANGE PLACE LIGHT RAIL STATION → Exchange Place 313s/232m; NWK–WTC [path:1546240-26B-AllLines-Weekday-02~20261013] path:781730 10/13, 08:26:30 → path:781750 10/13, 08:31:00; walk World Trade Center → Park Place 663s/475m; 3 [subway:L0S4-3-1094-S01_048900_3..N01R~20261013] subway:228N 10/13, 08:48:30 → subway:120N 10/13, 09:06:30

### njt-hblr-38229 → subway-120 at 12:00

FLAG: ours earlier; delta -1440s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1341@20261013] njt-hblr:38229 10/13, 12:13:00 → njt-hblr:36994 10/13, 12:31:00; change njt-hblr:36994 → path:781730: walk 240s, required 360s, available 600s (walk); HOB–WTC [path:1545999-26B-AllLines-Weekday-02@20261013] path:781730 10/13, 12:41:00 → path:781747 10/13, 12:45:00; change path:781747 → subway:228N: walk 350s, required 470s, available 540s (walk); 3 [subway:L0S4-3-1094-S01_073550_3..N01R@20261013] subway:228N 10/13, 12:54:00 → subway:120N 10/13, 13:11:00
OTP: HBLR [njt-hblr:1341~20261013] njt-hblr:38229 10/13, 12:13:00 → njt-hblr:37378 10/13, 12:38:00; walk NEWPORT LIGHT RAIL STATION → Newport 305s/213m; JSQ–33 [path:1546127-26B-AllLines-Weekday-02~20261013] path:781728 10/13, 12:56:00 → path:781736 10/13, 13:06:42; walk 14th Street → 14 St 523s/364m; 3 [subway:L0S4-3-1094-S01_075950_3..N01R~20261013] subway:132N 10/13, 13:23:30 → subway:120N 10/13, 13:35:00

### njt-hblr-38229 → subway-120 at 17:30

FLAG: ours earlier; delta -780s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1361@20261013] njt-hblr:38229 10/13, 17:37:00 → njt-hblr:36994 10/13, 17:55:00; change njt-hblr:36994 → path:781730: walk 240s, required 360s, available 390s (walk); NWK–WTC [path:1546300-26B-AllLines-Weekday-02@20261013] path:781730 10/13, 18:01:30 → path:781750 10/13, 18:06:00; change path:781750 → subway:228N: walk 350s, required 470s, available 660s (walk); 2 [subway:L0S4-2-1101-S01_106300_2..N01R@20261013] subway:228N 10/13, 18:17:00 → subway:120N 10/13, 18:35:00
OTP: HBLR [njt-hblr:1361~20261013] njt-hblr:38229 10/13, 17:37:00 → njt-hblr:36994 10/13, 17:55:00; walk EXCHANGE PLACE LIGHT RAIL STATION → Exchange Place 313s/232m; HOB–WTC [path:1546027-26B-AllLines-Weekday-02~20261013] path:781730 10/13, 18:06:00 → path:781747 10/13, 18:10:00; walk World Trade Center → Park Place 663s/475m; 2 [subway:L0S4-2-1101-S01_107650_2..N01R~20261013] subway:228N 10/13, 18:30:30 → subway:120N 10/13, 18:48:00

### lirr-205 → subway-m10 at 8:00

FLAG: ours earlier; delta -240s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: Port Jefferson Branch [lirr:GO202_26_1623@20261013] lirr:205 10/13, 08:19:00 → lirr:102 10/13, 08:50:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 840s (floor); Hempstead Branch [lirr:GO202_26_727@20261013] lirr:102 10/13, 09:04:00 → lirr:50 10/13, 09:12:00; change lirr:50 → subway:L24N: walk 60s, required 300s, available 420s (floor); L [subway:L0S4-L-1053-S63_055100_L..N01R@20261013] subway:L24N 10/13, 09:19:00 → subway:L17N 10/13, 09:29:00; change subway:L17N → subway:M08N: walk 90s, required 300s, available 390s (floor); M [subway:L0S4-M-1094-S01_056850_M..N24R@20261013] subway:M08N 10/13, 09:35:30 → subway:M10N 10/13, 09:39:30
OTP: Port Jefferson Branch [lirr:GO202_26_1623~20261013] lirr:205 10/13, 08:19:00 → lirr:102 10/13, 08:50:00; walk Jamaica → Sutphin Blvd-Archer Av-JFK Airport 335s/219m; J [subway:L1S3-J-1056-S36_054100_J..S12R~20261013] subway:G06S 10/13, 09:02:00 → subway:M11S 10/13, 09:33:30; M [subway:L0S4-M-1094-S01_052050_M..S24R~20261013] subway:M11S 10/13, 09:41:30 → subway:M10S 10/13, 09:43:30

### subway-g09 → subway-257 at 8:00

FLAG: ours earlier; delta -1260s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: R [subway:L0S4-R-1097-S01_039400_R..N93R@20261013] subway:G09N 10/13, 08:00:30 → subway:G08N 10/13, 08:02:30; change subway:G08N → subway:G08N: walk 0s, required 300s, available 450s (floor); E [subway:L0S4-E-1078-S01_045250_E..N66R@20261013] subway:G08N 10/13, 08:10:00 → subway:G06N 10/13, 08:18:30; change subway:G06N → lirr:102: walk 300s, required 420s, available 630s (walk); City Terminal Zone [lirr:GO202_26_2861@20261013] lirr:102 10/13, 08:29:00 → lirr:50 10/13, 08:37:00; change lirr:50 → subway:L24S: walk 60s, required 300s, available 390s (floor); L [subway:L0S4-L-1053-S63_049600_L..S01R@20261013] subway:L24S 10/13, 08:43:30 → subway:L26S 10/13, 08:46:00; change subway:L26S → subway:254S: walk 180s, required 300s, available 360s (floor); 3 [subway:L0S4-3-1094-S01_046800_3..S07R@20261013] subway:254S 10/13, 08:52:00 → subway:257S 10/13, 08:57:30
OTP: R [subway:L0S4-R-1097-S01_040300_R..N93R~20261013] subway:G09N 10/13, 08:09:30 → subway:G08N 10/13, 08:11:30; E [subway:L0S4-E-1078-S01_046100_E..N66R~20261013] subway:G08N 10/13, 08:17:30 → subway:G06N 10/13, 08:26:00; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; City Terminal Zone [lirr:GO202_26_2863~20261013] lirr:102 10/13, 08:37:00 → lirr:50 10/13, 08:45:00; walk East New York → Atlantic Av 268s/175m; L [subway:L0S4-L-1053-S63_050800_L..S01R~20261013] subway:L24S 10/13, 08:55:30 → subway:L26S 10/13, 08:58:00; walk Livonia Av → Junius St 474s/231m; 3 [subway:L0S4-3-1094-S01_048800_3..S06R~20261013] subway:254S 10/13, 09:13:30 → subway:257S 10/13, 09:18:30

### subway-g09 → subway-257 at 12:00

FLAG: ours earlier; delta -960s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: M [subway:L0S4-M-1094-S01_067150_M..N24R@20261013] subway:G09N 10/13, 12:23:00 → subway:G08N 10/13, 12:25:00; change subway:G08N → subway:G08N: walk 0s, required 300s, available 390s (floor); E [subway:L2S2-E-1078-S10_071450_E..N66R@20261013] subway:G08N 10/13, 12:31:30 → subway:G06N 10/13, 12:39:30; change subway:G06N → lirr:102: walk 300s, required 420s, available 450s (walk); City Terminal Zone [lirr:GO202_26_2903@20261013] lirr:102 10/13, 12:47:00 → lirr:50 10/13, 12:56:00; change lirr:50 → subway:L24S: walk 60s, required 300s, available 300s (floor); L [subway:L0S4-L-1053-S63_075250_L..S01R@20261013] subway:L24S 10/13, 13:01:00 → subway:L26S 10/13, 13:04:00; change subway:L26S → subway:254S: walk 180s, required 300s, available 330s (floor); 3 [subway:L0S4-3-1094-S01_072550_3..S06R@20261013] subway:254S 10/13, 13:09:30 → subway:257S 10/13, 13:14:30
OTP: R [subway:L0S4-R-1097-S01_065050_R..N93R~20261013] subway:G09N 10/13, 12:18:30 → subway:G08N 10/13, 12:20:30; E [subway:L2S2-E-1078-S10_070900_E..N66R~20261013] subway:G08N 10/13, 12:25:30 → subway:G06N 10/13, 12:33:30; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; City Terminal Zone [lirr:GO202_26_2903~20261013] lirr:102 10/13, 12:47:00 → lirr:50 10/13, 12:56:00; walk East New York → Atlantic Av 268s/175m; L [subway:L0S4-L-1053-S63_075750_L..S01R~20261013] subway:L24S 10/13, 13:05:30 → subway:L26S 10/13, 13:08:30; walk Livonia Av → Junius St 474s/231m; 3 [subway:L0S4-3-1094-S01_074150_3..S06R~20261013] subway:254S 10/13, 13:25:30 → subway:257S 10/13, 13:30:30

### subway-g09 → subway-257 at 17:30

FLAG: ours earlier; delta -960s; discarded endpoint/walk alternatives 4; validator rejections 0.
RailRouter: R [subway:L0S4-R-1097-S01_096300_R..N93R@20261013] subway:G09N 10/13, 17:30:00 → subway:G08N 10/13, 17:32:00; change subway:G08N → subway:G08N: walk 0s, required 300s, available 390s (floor); E [subway:L0S4-E-1078-S01_102100_E..N66R@20261013] subway:G08N 10/13, 17:38:30 → subway:G06N 10/13, 17:47:30; change subway:G06N → lirr:102: walk 300s, required 420s, available 510s (walk); Far Rockaway Branch [lirr:GO202_26_2765@20261013] lirr:102 10/13, 17:56:00 → lirr:50 10/13, 18:04:00; change lirr:50 → subway:L24S: walk 60s, required 300s, available 390s (floor); L [subway:L0S4-L-1053-S63_106150_L..S01R@20261013] subway:L24S 10/13, 18:10:30 → subway:L26S 10/13, 18:13:30; change subway:L26S → subway:254S: walk 180s, required 300s, available 720s (floor); 3 [subway:L0S4-3-1094-S01_104000_3..S06R@20261013] subway:254S 10/13, 18:25:30 → subway:257S 10/13, 18:30:00
OTP: M [subway:L0S4-M-1094-S01_098400_M..N24R~20261013] subway:G09N 10/13, 17:34:00 → subway:G08N 10/13, 17:36:00; E [subway:L0S4-E-1078-S01_102400_E..N66R~20261013] subway:G08N 10/13, 17:42:00 → subway:G06N 10/13, 17:51:00; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; City Terminal Zone [lirr:GO202_26_2947~20261013] lirr:102 10/13, 18:05:00 → lirr:50 10/13, 18:13:00; walk East New York → Atlantic Av 268s/175m; L [subway:L0S4-L-1053-S63_107550_L..S01R~20261013] subway:L24S 10/13, 18:24:30 → subway:L26S 10/13, 18:27:30; walk Livonia Av → Junius St 474s/231m; 3 [subway:L0S4-3-1094-S01_105600_3..S06R~20261013] subway:254S 10/13, 18:41:30 → subway:257S 10/13, 18:46:00

### subway-j13 → subway-222 at 8:00

FLAG: ours earlier; delta -420s; discarded endpoint/walk alternatives 7; validator rejections 0.
RailRouter: J [subway:L0S4-J-1056-S12_043300_J..N41R@20261013] subway:J13N 10/13, 08:01:00 → subway:G06N 10/13, 08:06:30; change subway:G06N → lirr:102: walk 300s, required 420s, available 510s (walk); Babylon Branch [lirr:GO202_26_1233@20261013] lirr:102 10/13, 08:15:00 → lirr:349 10/13, 08:35:00; change lirr:349 → subway:631N: walk 480s, required 600s, available 810s (walk); 4 [subway:L0S4-4-1105-S02_049600_4..N06R@20261013] subway:631N 10/13, 08:48:30 → subway:415N 10/13, 09:05:00
OTP: J [subway:L0S4-J-1056-S12_043300_J..N41R~20261013] subway:J13N 10/13, 08:01:00 → subway:G06N 10/13, 08:06:30; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; Babylon Branch [lirr:GO202_26_129~20261013] lirr:102 10/13, 08:18:00 → lirr:237 10/13, 08:39:00; walk Penn Station → 34 St-Penn Station 360s/269m; 2 [subway:L2S2-2-1101-S13_048500_2..N01R~20261013] subway:128N 10/13, 08:50:00 → subway:222N 10/13, 09:12:00

### subway-j13 → subway-222 at 12:00

FLAG: ours earlier; delta -510s; discarded endpoint/walk alternatives 13; validator rejections 0.
RailRouter: J [subway:L1S3-J-1056-S36_068000_J..N12X024@20261013] subway:J13N 10/13, 12:09:00 → subway:G06N 10/13, 12:17:30; change subway:G06N → lirr:102: walk 300s, required 420s, available 510s (walk); Port Jefferson Branch [lirr:GO202_26_1535@20261013] lirr:102 10/13, 12:26:00 → lirr:237 10/13, 12:45:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 720s (walk); 2 [subway:L2S2-2-1101-S13_073550_2..N09R@20261013] subway:128N 10/13, 12:57:00 → subway:222N 10/13, 13:19:00
OTP: J [subway:L1S3-J-1056-S36_068000_J..N12X024~20261013] subway:J13N 10/13, 12:09:00 → subway:G06N 10/13, 12:17:30; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; Ronkonkoma Branch [lirr:GO202_26_1935~20261013] lirr:102 10/13, 12:31:00 → lirr:237 10/13, 12:51:00; walk Penn Station → 34 St-Penn Station 360s/269m; 2 [subway:L2S2-2-1101-S13_074400_2..N01R~20261013] subway:128N 10/13, 13:05:30 → subway:222N 10/13, 13:27:30

### subway-j13 → subway-222 at 17:30

FLAG: ours earlier; delta -540s; discarded endpoint/walk alternatives 10; validator rejections 0.
RailRouter: J [subway:L1S3-J-1056-S36_100500_J..N45R@20261013] subway:J13N 10/13, 17:34:30 → subway:G06N 10/13, 17:40:00; change subway:G06N → lirr:102: walk 300s, required 420s, available 540s (walk); Ronkonkoma Branch [lirr:GO202_26_1967@20261013] lirr:102 10/13, 17:49:00 → lirr:237 10/13, 18:08:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 540s (walk); 2 [subway:L0S4-2-1101-S01_105400_2..N01R@20261013] subway:128N 10/13, 18:17:00 → subway:222N 10/13, 18:40:00
OTP: J [subway:L1S3-J-1056-S36_100500_J..N45R~20261013] subway:J13N 10/13, 17:34:30 → subway:G06N 10/13, 17:40:00; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; Babylon Branch [lirr:GO202_26_1161~20261013] lirr:102 10/13, 17:55:00 → lirr:237 10/13, 18:13:00; walk Penn Station → 34 St-Penn Station 360s/269m; 2 [subway:L0S4-2-1101-S01_106300_2..N01R~20261013] subway:128N 10/13, 18:26:00 → subway:222N 10/13, 18:49:00

### njt-rail-69 → lirr-180 at 8:00

FLAG: ours earlier; delta -3240s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2147982@20261013] njt-rail:69 10/13, 09:23:30 → njt-rail:63 10/13, 10:30:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 780s (floor); HOB–33 [path:1545900-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 10:43:00 → path:781742 10/13, 10:58:00; change path:781742 → lirr:237: walk 420s, required 600s, available 660s (path-33st-ny-penn); Port Jefferson Branch [lirr:GO202_26_1524@20261013] lirr:237 10/13, 11:09:00 → lirr:102 10/13, 11:30:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 360s (floor); Far Rockaway Branch [lirr:GO202_26_2724@20261013] lirr:102 10/13, 11:36:00 → lirr:180 10/13, 11:47:00
OTP: Montclair-Boonton [njt-rail:2147982~20261013] njt-rail:69 10/13, 09:23:30 → njt-rail:63 10/13, 10:30:00; walk Hoboken → Hoboken 239s/150m; HOB–33 [path:1545900-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 10:43:00 → path:781742 10/13, 10:58:00; walk 33rd Street → Penn Station 609s/584m; Long Beach Branch [lirr:GO202_26_824~20261013] lirr:237 10/13, 11:44:00 → lirr:211 10/13, 12:16:00; Far Rockaway Branch [lirr:GO202_26_2751~20261013] lirr:211 10/13, 12:38:00 → lirr:180 10/13, 12:41:00

### njt-rail-69 → lirr-180 at 12:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2147981@20261013] njt-rail:69 10/13, 15:04:00 → njt-rail:33 10/13, 15:22:00; change njt-rail:33 → njt-rail:33: walk 0s, required 300s, available 390s (floor); Morris & Essex [njt-rail:2147391@20261013] njt-rail:33 10/13, 15:28:30 → njt-rail:63 10/13, 16:46:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 360s (floor); HOB–33 [path:1545929-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 16:52:00 → path:781742 10/13, 17:07:00; change path:781742 → lirr:237: walk 420s, required 600s, available 1620s (path-33st-ny-penn); Long Beach Branch [lirr:GO202_26_868@20261013] lirr:237 10/13, 17:34:00 → lirr:180 10/13, 18:07:00
OTP: no compatible route

### njt-rail-69 → lirr-180 at 17:30

FLAG: ours earlier; delta -1620s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2147502@20261013] njt-rail:69 10/13, 18:07:30 → njt-rail:33 10/13, 18:26:45; change njt-rail:33 → njt-rail:33: walk 0s, required 300s, available 585s (floor); Morris & Essex [njt-rail:2147396@20261013] njt-rail:33 10/13, 18:36:30 → njt-rail:63 10/13, 19:45:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 420s (floor); HOB–33 [path:1545950-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 19:52:00 → path:781742 10/13, 20:07:00; change path:781742 → lirr:237: walk 420s, required 600s, available 840s (path-33st-ny-penn); Ronkonkoma Branch [lirr:GO202_26_1978@20261013] lirr:237 10/13, 20:21:00 → lirr:102 10/13, 20:42:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 300s (floor); Far Rockaway Branch [lirr:GO202_26_2784@20261013] lirr:102 10/13, 20:47:00 → lirr:180 10/13, 20:58:00
OTP: Montclair-Boonton [njt-rail:2147502~20261013] njt-rail:69 10/13, 18:07:30 → njt-rail:33 10/13, 18:26:45; Morris & Essex [njt-rail:2147396~20261013] njt-rail:33 10/13, 18:36:30 → njt-rail:63 10/13, 19:45:00; walk Hoboken → Hoboken 239s/150m; HOB–33 [path:1545951-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 20:02:00 → path:781742 10/13, 20:17:00; walk 33rd Street → Penn Station 609s/584m; Long Beach Branch [lirr:GO202_26_886~20261013] lirr:237 10/13, 20:52:00 → lirr:180 10/13, 21:25:00

### lirr-124 → subway-110 at 8:00

FLAG: ours earlier; delta -240s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: West Hempstead Branch [lirr:GO202_26_1715@20261013] lirr:124 10/13, 08:52:00 → lirr:237 10/13, 09:34:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 420s (walk); 1 [subway:L0S4-1-1094-S01_056600_1..N20R@20261013] subway:128N 10/13, 09:41:00 → subway:110N 10/13, 10:11:30
OTP: West Hempstead Branch [lirr:GO202_26_1715~20261013] lirr:124 10/13, 08:52:00 → lirr:237 10/13, 09:34:00; walk Penn Station → 34 St-Penn Station 360s/269m; 1 [subway:L0S4-1-1094-S01_057000_1..N15R~20261013] subway:128N 10/13, 09:45:00 → subway:110N 10/13, 10:15:30

### lirr-124 → subway-110 at 12:00

FLAG: ours earlier; delta -360s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: West Hempstead Branch [lirr:GO202_26_1753@20261013] lirr:124 10/13, 12:58:00 → lirr:102 10/13, 13:20:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 300s (floor); Port Jefferson Branch [lirr:GO202_26_1553@20261013] lirr:102 10/13, 13:25:00 → lirr:237 10/13, 13:44:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 510s (walk); 1 [subway:L0S4-1-1094-S01_081750_1..N15R@20261013] subway:128N 10/13, 13:52:30 → subway:110N 10/13, 14:23:00
OTP: West Hempstead Branch [lirr:GO202_26_1753~20261013] lirr:124 10/13, 12:58:00 → lirr:102 10/13, 13:20:00; Port Jefferson Branch [lirr:GO202_26_1553~20261013] lirr:102 10/13, 13:25:00 → lirr:237 10/13, 13:44:00; walk Penn Station → 34 St-Penn Station 360s/269m; 1 [subway:L0S4-1-1094-S01_082350_1..N15R~20261013] subway:128N 10/13, 13:58:30 → subway:110N 10/13, 14:29:00

### lirr-124 → subway-110 at 17:30

FLAG: ours earlier; delta -240s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: West Hempstead Branch [lirr:GO202_26_1761@20261013] lirr:124 10/13, 17:55:00 → lirr:102 10/13, 18:17:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 600s (floor); Babylon Branch [lirr:GO202_26_175@20261013] lirr:102 10/13, 18:27:00 → lirr:237 10/13, 18:46:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 540s (walk); 1 [subway:L0S4-1-1094-S01_111950_1..N15R@20261013] subway:128N 10/13, 18:55:00 → subway:110N 10/13, 19:26:00
OTP: West Hempstead Branch [lirr:GO202_26_1761~20261013] lirr:124 10/13, 17:55:00 → lirr:102 10/13, 18:17:00; Babylon Branch [lirr:GO202_26_175~20261013] lirr:102 10/13, 18:27:00 → lirr:237 10/13, 18:46:00; walk Penn Station → 34 St-Penn Station 360s/269m; 1 [subway:L0S4-1-1094-S01_112350_1..N15R~20261013] subway:128N 10/13, 18:59:00 → subway:110N 10/13, 19:30:00

### subway-h11 → lirr-154 at 8:00

FLAG: ours earlier; delta -7860s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_048200_A..N85R@20261013] subway:H11N 10/13, 08:02:00 → subway:A51N 10/13, 08:42:30; change subway:A51N → lirr:50: walk 380s, required 500s, available 930s (walk); City Terminal Zone [lirr:GO202_26_2854@20261013] lirr:50 10/13, 08:58:00 → lirr:102 10/13, 09:07:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 480s (floor); Oyster Bay Branch [lirr:GO202_26_512@20261013] lirr:102 10/13, 09:15:00 → lirr:154 10/13, 10:14:00
OTP: A [subway:L0S4-A-1087-S01_057500_A..N55R~20261013] subway:H11N 10/13, 09:35:00 → subway:A51N 10/13, 10:14:00; walk Broadway Junction → Broadway Junction 532s/354m; J [subway:L1S3-J-1056-S36_060000_J..N12X024~20261013] subway:J27N 10/13, 10:31:00 → subway:G06N 10/13, 11:00:30; walk Sutphin Blvd-Archer Av-JFK Airport → Jamaica 334s/219m; Oyster Bay Branch [lirr:GO202_26_516~20261013] lirr:102 10/13, 11:28:00 → lirr:154 10/13, 12:25:00

### subway-h11 → lirr-154 at 12:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_072150_A..N55R@20261013] subway:H11N 10/13, 12:01:30 → subway:A51N 10/13, 12:42:30; change subway:A51N → lirr:50: walk 380s, required 500s, available 510s (walk); City Terminal Zone [lirr:GO202_26_2886@20261013] lirr:50 10/13, 12:51:00 → lirr:102 10/13, 13:00:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 1680s (floor); Oyster Bay Branch [lirr:GO202_26_552@20261013] lirr:102 10/13, 13:28:00 → lirr:154 10/13, 14:25:00
OTP: no compatible route

### subway-h11 → lirr-154 at 17:30

FLAG: ours earlier; delta -1680s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: A [subway:L0S4-A-1087-S01_105050_A..N55R@20261013] subway:H11N 10/13, 17:30:30 → subway:A51N 10/13, 18:10:00; change subway:A51N → lirr:50: walk 380s, required 500s, available 720s (walk); West Hempstead Branch [lirr:GO202_26_1764@20261013] lirr:50 10/13, 18:22:00 → lirr:102 10/13, 18:30:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 660s (floor); Oyster Bay Branch [lirr:GO202_26_566@20261013] lirr:102 10/13, 18:41:00 → lirr:154 10/13, 19:41:00
OTP: A [subway:L0S4-A-1087-S01_106550_A..N55R~20261013] subway:H11N 10/13, 17:45:30 → subway:A51N 10/13, 18:24:00; walk Broadway Junction → East New York 701s/690m; City Terminal Zone [lirr:GO202_26_2950~20261013] lirr:50 10/13, 18:41:00 → lirr:102 10/13, 18:50:00; Oyster Bay Branch [lirr:GO202_26_568~20261013] lirr:102 10/13, 19:10:00 → lirr:154 10/13, 20:09:00

### lirr-111 → subway-116 at 8:00

FLAG: ours earlier; delta -210s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Port Jefferson Branch [lirr:GO202_26_621@20261013] lirr:111 10/13, 08:02:00 → lirr:102 10/13, 08:56:00; change lirr:102 → lirr:102: walk 0s, required 300s, available 600s (floor); Babylon Branch [lirr:GO202_26_133@20261013] lirr:102 10/13, 09:06:00 → lirr:237 10/13, 09:25:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 540s (walk); 1 [subway:L0S4-1-1094-S01_055900_1..N15R@20261013] subway:128N 10/13, 09:34:00 → subway:116N 10/13, 09:54:00
OTP: Port Jefferson Branch [lirr:GO202_26_621~20261013] lirr:111 10/13, 08:02:00 → lirr:102 10/13, 08:56:00; Babylon Branch [lirr:GO202_26_133~20261013] lirr:102 10/13, 09:06:00 → lirr:237 10/13, 09:25:00; walk Penn Station → 34 St-Penn Station 360s/269m; 1 [subway:L0S4-1-1094-S01_056250_1..N15R~20261013] subway:128N 10/13, 09:37:30 → subway:116N 10/13, 09:57:30

### lirr-111 → subway-116 at 12:00

FLAG: ours earlier; delta -360s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Port Jefferson Branch [lirr:GO202_26_653@20261013] lirr:111 10/13, 12:36:00 → lirr:91 10/13, 12:55:00; change lirr:91 → lirr:91: walk 0s, required 300s, available 360s (floor); Port Jefferson Branch [lirr:GO202_26_1555@20261013] lirr:91 10/13, 13:01:00 → lirr:237 10/13, 14:08:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 510s (walk); 1 [subway:L0S4-1-1094-S01_084150_1..N15R@20261013] subway:128N 10/13, 14:16:30 → subway:116N 10/13, 14:36:30
OTP: Port Jefferson Branch [lirr:GO202_26_653~20261013] lirr:111 10/13, 12:36:00 → lirr:91 10/13, 12:55:00; Port Jefferson Branch [lirr:GO202_26_1555~20261013] lirr:91 10/13, 13:01:00 → lirr:237 10/13, 14:08:00; walk Penn Station → 34 St-Penn Station 360s/269m; 1 [subway:L0S4-1-1094-S01_084750_1..N15R~20261013] subway:128N 10/13, 14:22:30 → subway:116N 10/13, 14:42:30

### lirr-111 → subway-116 at 17:30

FLAG: ours earlier; delta -270s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Port Jefferson Branch [lirr:GO202_26_661@20261013] lirr:111 10/13, 19:03:00 → lirr:91 10/13, 19:22:00; change lirr:91 → lirr:91: walk 0s, required 300s, available 360s (floor); Port Jefferson Branch [lirr:GO202_26_1575@20261013] lirr:91 10/13, 19:28:00 → lirr:237 10/13, 20:35:00; change lirr:237 → subway:128N: walk 300s, required 420s, available 540s (walk); 1 [subway:L0S4-1-1094-S01_122900_1..N15R@20261013] subway:128N 10/13, 20:44:00 → subway:116N 10/13, 21:03:30
OTP: Port Jefferson Branch [lirr:GO202_26_661~20261013] lirr:111 10/13, 19:03:00 → lirr:91 10/13, 19:22:00; Port Jefferson Branch [lirr:GO202_26_1575~20261013] lirr:91 10/13, 19:28:00 → lirr:237 10/13, 20:35:00; walk Penn Station → 34 St-Penn Station 360s/269m; 1 [subway:L0S4-1-1094-S01_123350_1..N15R~20261013] subway:128N 10/13, 20:48:30 → subway:116N 10/13, 21:08:00

### njt-rail-98 → subway-a63 at 12:00

FLAG: OTP no route; delta N/As; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2147981@20261013] njt-rail:98 10/13, 15:17:45 → njt-rail:33 10/13, 15:22:00; change njt-rail:33 → njt-rail:33: walk 0s, required 300s, available 390s (floor); Morris & Essex [njt-rail:2147391@20261013] njt-rail:33 10/13, 15:28:30 → njt-rail:63 10/13, 16:46:00; change njt-rail:63 → path:781743: walk 180s, required 300s, available 360s (floor); HOB–33 [path:1545929-26B-AllLines-Weekday-02@20261013] path:781743 10/13, 16:52:00 → path:781734 10/13, 17:01:32; change path:781734 → subway:A32S: walk 270s, required 390s, available 688s (walk); A [subway:L0S4-A-1087-S01_099650_A..S57R@20261013] subway:A32S 10/13, 17:13:00 → subway:A63S 10/13, 17:51:00
OTP: no compatible route

### njt-rail-98 → subway-a63 at 17:30

FLAG: ours earlier; delta -780s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: Montclair-Boonton [njt-rail:2148213@20261013] njt-rail:98 10/13, 17:50:00 → njt-rail:34 10/13, 18:01:45; change njt-rail:34 → njt-rail:34: walk 0s, required 300s, available 1170s (floor); Morris & Essex [njt-rail:2147425@20261013] njt-rail:34 10/13, 18:21:15 → njt-rail:63 10/13, 19:41:00; change njt-rail:63 → path:781744: walk 180s, required 300s, available 480s (floor); HOB–WTC [path:1546038-26B-AllLines-Weekday-02@20261013] path:781744 10/13, 19:49:00 → path:781747 10/13, 20:00:00; change path:781747 → subway:A38S: walk 480s, required 600s, available 600s (walk); A [subway:L0S4-A-1087-S01_117150_A..S57R@20261013] subway:A38S 10/13, 20:10:00 → subway:A63S 10/13, 20:41:00
OTP: Montclair-Boonton [njt-rail:2148213~20261013] njt-rail:98 10/13, 17:50:00 → njt-rail:33 10/13, 17:54:15; Morris & Essex [njt-rail:2147425~20261013] njt-rail:33 10/13, 18:28:00 → njt-rail:63 10/13, 19:41:00; walk Hoboken → Hoboken 239s/150m; HOB–33 [path:1545950-26B-AllLines-Weekday-02~20261013] path:781743 10/13, 19:52:00 → path:781734 10/13, 20:01:32; walk 9th Street → W 4 St-Wash Sq 507s/263m; A [subway:L0S4-A-1087-S01_118300_A..S57R~20261013] subway:A32S 10/13, 20:17:00 → subway:A63S 10/13, 20:54:00

### njt-hblr-37004 → njt-rail-161 at 17:30

FLAG: ours earlier; delta -690s; discarded endpoint/walk alternatives 0; validator rejections 0.
RailRouter: HBLR [njt-hblr:1361@20261013] njt-hblr:37004 10/13, 17:41:00 → njt-hblr:39348 10/13, 18:07:00; change njt-hblr:39348 → njt-rail:63: walk 240s, required 360s, available 480s (walk); Montclair-Boonton [njt-rail:2154233@20261013] njt-rail:63 10/13, 18:15:00 → njt-rail:161 10/13, 18:54:30
OTP: HBLR [njt-hblr:1362~20261013] njt-hblr:37004 10/13, 17:45:00 → njt-hblr:39348 10/13, 18:11:00; walk HOBOKEN TERMINAL LIGHT RAIL STATION → Hoboken 374s/466m; Montclair-Boonton [njt-rail:2154194~20261013] njt-rail:63 10/13, 18:33:00 → njt-rail:161 10/13, 19:06:00

