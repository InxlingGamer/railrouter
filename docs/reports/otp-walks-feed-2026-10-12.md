# OTP walk check

Generation 2331fce0557e; date 20261013; OTP default walk speed explicitly set to 1.35 m/s.
20 curated definitions expanded in both directions; 30 longest inferred undirected links in major complexes and 72 MTA feed transfer links, checked both ways.

374 directed comparisons; 92 too optimistic; 96 much shorter; 6 unavailable. Flags use **>20% OR >60 s** longer; shorter uses the symmetric thresholds. Missing paths are not agreement.

Station interiors, paid areas, mezzanines, elevators and deep platforms are often missing from OSM. OTP can snap to a street or route outside; a much shorter result does not justify reducing an interior walk. Platform coordinates can coincide even though stairs take time. Review every flag before changing config. Distances and durations are OTP outputs, not straight-line estimates. No config changes were made.

## Config review candidates

Proposed increases to review after checking the actual interior/entrance route. The candidate rounds the longest flagged OTP observation up to 30s; it is a proposal, not a measured timetable value or an automatic replacement. Do not reduce any walk from this street-only check.

| Curated definition | Current s | Longest flagged OTP s | Candidate for review s |
|---|---:|---:|---:|


## Curated walks

| Pair (directed platforms) | Curated/estimate s | OTP s | OTP distance m | OTP − ours s | Flag |
|---|---:|---:|---:|---:|---|
| #1 njt-hblr:39348 → path:781743 | 420 | 394 | 494 | -26 | OK |
| #1 path:781743 → njt-hblr:39348 | 420 | 394 | 494 | -26 | OK |
| #1 njt-hblr:39348 → path:781744 | 420 | 394 | 494 | -26 | OK |
| #1 path:781744 → njt-hblr:39348 | 420 | 394 | 494 | -26 | OK |
| #2 njt-hblr:39348 → njt-rail:63 | 390 | 374 | 466 | -16 | OK |
| #2 njt-rail:63 → njt-hblr:39348 | 390 | 374 | 466 | -16 | OK |
| #3 path:781743 → njt-rail:63 | 180 | 119 | 150 | -61 | MUCH SHORTER (interiors?) |
| #3 njt-rail:63 → path:781743 | 180 | 119 | 150 | -61 | MUCH SHORTER (interiors?) |
| #3 path:781744 → njt-rail:63 | 180 | 119 | 150 | -61 | MUCH SHORTER (interiors?) |
| #3 njt-rail:63 → path:781744 | 180 | 119 | 150 | -61 | MUCH SHORTER (interiors?) |
| #4 njt-hblr:36994 → path:781730 | 240 | 193 | 232 | -47 | OK |
| #4 path:781730 → njt-hblr:36994 | 240 | 195 | 236 | -45 | OK |
| #4 njt-hblr:36994 → path:781731 | 240 | 193 | 232 | -47 | OK |
| #4 path:781731 → njt-hblr:36994 | 240 | 195 | 236 | -45 | OK |
| #5 njt-hblr:37378 → path:781728 | 300 | 185 | 213 | -115 | MUCH SHORTER (interiors?) |
| #5 path:781728 → njt-hblr:37378 | 300 | 185 | 213 | -115 | MUCH SHORTER (interiors?) |
| #5 njt-hblr:37378 → path:781729 | 300 | 185 | 213 | -115 | MUCH SHORTER (interiors?) |
| #5 path:781729 → njt-hblr:37378 | 300 | 185 | 213 | -115 | MUCH SHORTER (interiors?) |
| #6 njt-rail:112 → path:781718 | 180 | 142 | 180 | -38 | MUCH SHORTER (interiors?) |
| #6 path:781718 → njt-rail:112 | 180 | 142 | 180 | -38 | MUCH SHORTER (interiors?) |
| #6 njt-rail:112 → path:781719 | 180 | 142 | 180 | -38 | MUCH SHORTER (interiors?) |
| #6 path:781719 → njt-rail:112 | 180 | 142 | 180 | -38 | MUCH SHORTER (interiors?) |
| #7 njt-rail:109 → lirr:237 | 300 | 211 | 260 | -89 | MUCH SHORTER (interiors?) |
| #7 lirr:237 → njt-rail:109 | 300 | 211 | 260 | -89 | MUCH SHORTER (interiors?) |
| #8 njt-rail:109 → subway:128N | 300 | 163 | 152 | -137 | MUCH SHORTER (interiors?) |
| #8 subway:128N → njt-rail:109 | 300 | 163 | 152 | -137 | MUCH SHORTER (interiors?) |
| #8 njt-rail:109 → subway:128S | 300 | 163 | 152 | -137 | MUCH SHORTER (interiors?) |
| #8 subway:128S → njt-rail:109 | 300 | 163 | 152 | -137 | MUCH SHORTER (interiors?) |
| #8 lirr:237 → subway:128N | 300 | 240 | 269 | -60 | OK |
| #8 subway:128N → lirr:237 | 300 | 240 | 269 | -60 | OK |
| #8 lirr:237 → subway:128S | 300 | 240 | 269 | -60 | OK |
| #8 subway:128S → lirr:237 | 300 | 240 | 269 | -60 | OK |
| #9 njt-rail:109 → subway:A28N | 510 | 298 | 327 | -212 | MUCH SHORTER (interiors?) |
| #9 subway:A28N → njt-rail:109 | 510 | 298 | 327 | -212 | MUCH SHORTER (interiors?) |
| #9 njt-rail:109 → subway:A28S | 510 | 298 | 327 | -212 | MUCH SHORTER (interiors?) |
| #9 subway:A28S → njt-rail:109 | 510 | 298 | 327 | -212 | MUCH SHORTER (interiors?) |
| #9 lirr:237 → subway:A28N | 510 | 508 | 588 | -2 | OK |
| #9 subway:A28N → lirr:237 | 510 | 508 | 588 | -2 | OK |
| #9 lirr:237 → subway:A28S | 510 | 508 | 588 | -2 | OK |
| #9 subway:A28S → lirr:237 | 510 | 508 | 588 | -2 | OK |
| #10 path:781740 → njt-rail:109 | 630 | 344 | 385 | -286 | MUCH SHORTER (interiors?) |
| #10 njt-rail:109 → path:781740 | 630 | 344 | 385 | -286 | MUCH SHORTER (interiors?) |
| #10 path:781740 → lirr:237 | 630 | 489 | 584 | -141 | MUCH SHORTER (interiors?) |
| #10 lirr:237 → path:781740 | 630 | 489 | 584 | -141 | MUCH SHORTER (interiors?) |
| #10 path:781740 → subway:128N | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 subway:128N → path:781740 | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 path:781740 → subway:128S | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 subway:128S → path:781740 | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 path:781740 → subway:A28N | 630 | 620 | 717 | -10 | OK |
| #10 subway:A28N → path:781740 | 630 | 615 | 714 | -15 | OK |
| #10 path:781740 → subway:A28S | 630 | 620 | 717 | -10 | OK |
| #10 subway:A28S → path:781740 | 630 | 615 | 714 | -15 | OK |
| #10 path:781742 → njt-rail:109 | 630 | 344 | 385 | -286 | MUCH SHORTER (interiors?) |
| #10 njt-rail:109 → path:781742 | 630 | 344 | 385 | -286 | MUCH SHORTER (interiors?) |
| #10 path:781742 → lirr:237 | 630 | 489 | 584 | -141 | MUCH SHORTER (interiors?) |
| #10 lirr:237 → path:781742 | 630 | 489 | 584 | -141 | MUCH SHORTER (interiors?) |
| #10 path:781742 → subway:128N | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 subway:128N → path:781742 | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 path:781742 → subway:128S | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 subway:128S → path:781742 | 630 | 303 | 353 | -327 | MUCH SHORTER (interiors?) |
| #10 path:781742 → subway:A28N | 630 | 620 | 717 | -10 | OK |
| #10 subway:A28N → path:781742 | 630 | 615 | 714 | -15 | OK |
| #10 path:781742 → subway:A28S | 630 | 620 | 717 | -10 | OK |
| #10 subway:A28S → path:781742 | 630 | 615 | 714 | -15 | OK |
| #11 path:781740 → subway:D17N | 210 | 181 | 178 | -29 | OK |
| #11 subway:D17N → path:781740 | 210 | 181 | 178 | -29 | OK |
| #11 path:781740 → subway:D17S | 210 | 181 | 178 | -29 | OK |
| #11 subway:D17S → path:781740 | 210 | 181 | 178 | -29 | OK |
| #11 path:781740 → subway:R17N | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #11 subway:R17N → path:781740 | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #11 path:781740 → subway:R17S | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #11 subway:R17S → path:781740 | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #11 path:781742 → subway:D17N | 210 | 181 | 178 | -29 | OK |
| #11 subway:D17N → path:781742 | 210 | 181 | 178 | -29 | OK |
| #11 path:781742 → subway:D17S | 210 | 181 | 178 | -29 | OK |
| #11 subway:D17S → path:781742 | 210 | 181 | 178 | -29 | OK |
| #11 path:781742 → subway:R17N | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #11 subway:R17N → path:781742 | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #11 path:781742 → subway:R17S | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #11 subway:R17S → path:781742 | 210 | 121 | 123 | -89 | MUCH SHORTER (interiors?) |
| #12 path:781747 → subway:E01N | 390 | 362 | 366 | -28 | OK |
| #12 subway:E01N → path:781747 | 390 | 361 | 364 | -29 | OK |
| #12 path:781747 → subway:E01S | 390 | 362 | 366 | -28 | OK |
| #12 subway:E01S → path:781747 | 390 | 361 | 364 | -29 | OK |
| #12 path:781750 → subway:E01N | 390 | 362 | 366 | -28 | OK |
| #12 subway:E01N → path:781750 | 390 | 361 | 364 | -29 | OK |
| #12 path:781750 → subway:E01S | 390 | 362 | 366 | -28 | OK |
| #12 subway:E01S → path:781750 | 390 | 361 | 364 | -29 | OK |
| #13 path:781747 → subway:138N | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #13 subway:138N → path:781747 | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #13 path:781747 → subway:138S | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #13 subway:138S → path:781747 | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #13 path:781750 → subway:138N | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #13 subway:138N → path:781750 | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #13 path:781750 → subway:138S | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #13 subway:138S → path:781750 | 300 | 53 | 67 | -247 | MUCH SHORTER (interiors?) |
| #14 path:781747 → subway:R25N | 360 | 257 | 278 | -103 | MUCH SHORTER (interiors?) |
| #14 subway:R25N → path:781747 | 360 | 258 | 278 | -102 | MUCH SHORTER (interiors?) |
| #14 path:781747 → subway:R25S | 360 | 257 | 278 | -103 | MUCH SHORTER (interiors?) |
| #14 subway:R25S → path:781747 | 360 | 258 | 278 | -102 | MUCH SHORTER (interiors?) |
| #14 path:781750 → subway:R25N | 360 | 257 | 278 | -103 | MUCH SHORTER (interiors?) |
| #14 subway:R25N → path:781750 | 360 | 258 | 278 | -102 | MUCH SHORTER (interiors?) |
| #14 path:781750 → subway:R25S | 360 | 257 | 278 | -103 | MUCH SHORTER (interiors?) |
| #14 subway:R25S → path:781750 | 360 | 258 | 278 | -102 | MUCH SHORTER (interiors?) |
| #15 path:781747 → subway:229N | 480 | 539 | 607 | 59 | OK |
| #15 subway:229N → path:781747 | 480 | 539 | 607 | 59 | OK |
| #15 path:781747 → subway:229S | 480 | 539 | 607 | 59 | OK |
| #15 subway:229S → path:781747 | 480 | 539 | 607 | 59 | OK |
| #15 path:781747 → subway:418N | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 subway:418N → path:781747 | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 path:781747 → subway:418S | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 subway:418S → path:781747 | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 path:781747 → subway:A38N | 480 | 439 | 473 | -41 | OK |
| #15 subway:A38N → path:781747 | 480 | 442 | 475 | -38 | OK |
| #15 path:781747 → subway:A38S | 480 | 439 | 473 | -41 | OK |
| #15 subway:A38S → path:781747 | 480 | 442 | 475 | -38 | OK |
| #15 path:781747 → subway:M22N | 480 | 448 | 490 | -32 | OK |
| #15 subway:M22N → path:781747 | 480 | 448 | 490 | -32 | OK |
| #15 path:781747 → subway:M22S | 480 | 448 | 490 | -32 | OK |
| #15 subway:M22S → path:781747 | 480 | 448 | 490 | -32 | OK |
| #15 path:781750 → subway:229N | 480 | 539 | 607 | 59 | OK |
| #15 subway:229N → path:781750 | 480 | 539 | 607 | 59 | OK |
| #15 path:781750 → subway:229S | 480 | 539 | 607 | 59 | OK |
| #15 subway:229S → path:781750 | 480 | 539 | 607 | 59 | OK |
| #15 path:781750 → subway:418N | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 subway:418N → path:781750 | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 path:781750 → subway:418S | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 subway:418S → path:781750 | 480 | 346 | 372 | -134 | MUCH SHORTER (interiors?) |
| #15 path:781750 → subway:A38N | 480 | 439 | 473 | -41 | OK |
| #15 subway:A38N → path:781750 | 480 | 442 | 475 | -38 | OK |
| #15 path:781750 → subway:A38S | 480 | 439 | 473 | -41 | OK |
| #15 subway:A38S → path:781750 | 480 | 442 | 475 | -38 | OK |
| #15 path:781750 → subway:M22N | 480 | 448 | 490 | -32 | OK |
| #15 subway:M22N → path:781750 | 480 | 448 | 490 | -32 | OK |
| #15 path:781750 → subway:M22S | 480 | 448 | 490 | -32 | OK |
| #15 subway:M22S → path:781750 | 480 | 448 | 490 | -32 | OK |
| #16 lirr:102 → subway:G06N | 300 | 215 | 219 | -85 | MUCH SHORTER (interiors?) |
| #16 subway:G06N → lirr:102 | 300 | 214 | 219 | -86 | MUCH SHORTER (interiors?) |
| #16 lirr:102 → subway:G06S | 300 | 215 | 219 | -85 | MUCH SHORTER (interiors?) |
| #16 subway:G06S → lirr:102 | 300 | 214 | 219 | -86 | MUCH SHORTER (interiors?) |
| #17 lirr:241 → subway:235N | 300 | 178 | 193 | -122 | MUCH SHORTER (interiors?) |
| #17 subway:235N → lirr:241 | 300 | 178 | 193 | -122 | MUCH SHORTER (interiors?) |
| #17 lirr:241 → subway:235S | 300 | 178 | 193 | -122 | MUCH SHORTER (interiors?) |
| #17 subway:235S → lirr:241 | 300 | 178 | 193 | -122 | MUCH SHORTER (interiors?) |
| #17 lirr:241 → subway:D24N | 300 | 118 | 136 | -182 | MUCH SHORTER (interiors?) |
| #17 subway:D24N → lirr:241 | 300 | 118 | 136 | -182 | MUCH SHORTER (interiors?) |
| #17 lirr:241 → subway:D24S | 300 | 118 | 136 | -182 | MUCH SHORTER (interiors?) |
| #17 subway:D24S → lirr:241 | 300 | 118 | 136 | -182 | MUCH SHORTER (interiors?) |
| #17 lirr:241 → subway:R31N | 300 | 339 | 329 | 39 | OK |
| #17 subway:R31N → lirr:241 | 300 | 339 | 329 | 39 | OK |
| #17 lirr:241 → subway:R31S | 300 | 339 | 329 | 39 | OK |
| #17 subway:R31S → lirr:241 | 300 | 339 | 329 | 39 | OK |
| #18 lirr:349 → subway:631N | 480 | 415 | 499 | -65 | MUCH SHORTER (interiors?) |
| #18 subway:631N → lirr:349 | 480 | 415 | 499 | -65 | MUCH SHORTER (interiors?) |
| #18 lirr:349 → subway:631S | 480 | 415 | 499 | -65 | MUCH SHORTER (interiors?) |
| #18 subway:631S → lirr:349 | 480 | 415 | 499 | -65 | MUCH SHORTER (interiors?) |
| #18 lirr:349 → subway:723N | 480 | 446 | 539 | -34 | OK |
| #18 subway:723N → lirr:349 | 480 | 446 | 539 | -34 | OK |
| #18 lirr:349 → subway:723S | 480 | 446 | 539 | -34 | OK |
| #18 subway:723S → lirr:349 | 480 | 446 | 539 | -34 | OK |
| #18 lirr:349 → subway:901N | 480 | 435 | 529 | -45 | OK |
| #18 subway:901N → lirr:349 | 480 | 435 | 529 | -45 | OK |
| #18 lirr:349 → subway:901S | 480 | 435 | 529 | -45 | OK |
| #18 subway:901S → lirr:349 | 480 | 435 | 529 | -45 | OK |
| #19 lirr:214 → subway:712N | 240 | 266 | 314 | 26 | OK |
| #19 subway:712N → lirr:214 | 240 | 267 | 314 | 27 | OK |
| #19 lirr:214 → subway:712S | 240 | 266 | 314 | 26 | OK |
| #19 subway:712S → lirr:214 | 240 | 267 | 314 | 27 | OK |
| #20 njt-rail:144 → njt-rail:145 | 300 | — | — | — | UNAVAILABLE: WALKING_BETTER_THAN_TRANSIT: Origin is within a trivial distance of the destination. |
| #20 njt-rail:145 → njt-rail:144 | 300 | — | — | — | UNAVAILABLE: WALKING_BETTER_THAN_TRANSIT: Origin is within a trivial distance of the destination. |

## Inferred walks

Only seven undirected inferred links lie wholly within the named major complexes in this bundle; most internal platform links have source `feed`. To reach the requested top 30, this table includes inferred street links incident to those complexes. Longest walkSec first; both directions checked.

| Pair (directed platforms) | Curated/estimate s | OTP s | OTP distance m | OTP − ours s | Flag |
|---|---:|---:|---:|---:|---|
| Wall St → Fulton St: subway:230N → subway:418N | 430 | 397 | 507 | -33 | OK |
| Fulton St → Wall St: subway:418N → subway:230N | 430 | 398 | 507 | -32 | OK |
| Wall St → Fulton St: subway:230N → subway:418S | 430 | 397 | 507 | -33 | OK |
| Fulton St → Wall St: subway:418S → subway:230N | 430 | 398 | 507 | -32 | OK |
| Wall St → Fulton St: subway:230N → subway:A38N | 430 | 381 | 466 | -49 | OK |
| Fulton St → Wall St: subway:A38N → subway:230N | 430 | 382 | 466 | -48 | OK |
| Wall St → Fulton St: subway:230N → subway:A38S | 430 | 381 | 466 | -49 | OK |
| Fulton St → Wall St: subway:A38S → subway:230N | 430 | 382 | 466 | -48 | OK |
| Wall St → Fulton St: subway:230S → subway:418N | 430 | 397 | 507 | -33 | OK |
| Fulton St → Wall St: subway:418N → subway:230S | 430 | 398 | 507 | -32 | OK |
| Wall St → Fulton St: subway:230S → subway:418S | 430 | 397 | 507 | -33 | OK |
| Fulton St → Wall St: subway:418S → subway:230S | 430 | 398 | 507 | -32 | OK |
| Wall St → Fulton St: subway:230S → subway:A38N | 430 | 381 | 466 | -49 | OK |
| Fulton St → Wall St: subway:A38N → subway:230S | 430 | 382 | 466 | -48 | OK |
| Wall St → Fulton St: subway:230S → subway:A38S | 430 | 381 | 466 | -49 | OK |
| Fulton St → Wall St: subway:A38S → subway:230S | 430 | 382 | 466 | -48 | OK |
| Atlantic Terminal / Barclays Center → Fulton St: lirr:241 → subway:G36N | 420 | 399 | 479 | -21 | OK |
| Fulton St → Atlantic Terminal / Barclays Center: subway:G36N → lirr:241 | 420 | 399 | 479 | -21 | OK |
| Atlantic Terminal / Barclays Center → Fulton St: lirr:241 → subway:G36S | 420 | 399 | 479 | -21 | OK |
| Fulton St → Atlantic Terminal / Barclays Center: subway:G36S → lirr:241 | 420 | 399 | 479 | -21 | OK |
| World Trade Center → Chambers St: path:781747 → subway:A36N | 420 | 482 | 541 | 62 | TOO OPTIMISTIC |
| Chambers St → World Trade Center: subway:A36N → path:781747 | 420 | 478 | 537 | 58 | OK |
| World Trade Center → Chambers St: path:781747 → subway:A36S | 420 | 482 | 541 | 62 | TOO OPTIMISTIC |
| Chambers St → World Trade Center: subway:A36S → path:781747 | 420 | 478 | 537 | 58 | OK |
| World Trade Center → Chambers St: path:781750 → subway:A36N | 420 | 482 | 541 | 62 | TOO OPTIMISTIC |
| Chambers St → World Trade Center: subway:A36N → path:781750 | 420 | 478 | 537 | 58 | OK |
| World Trade Center → Chambers St: path:781750 → subway:A36S | 420 | 482 | 541 | 62 | TOO OPTIMISTIC |
| Chambers St → World Trade Center: subway:A36S → path:781750 | 420 | 478 | 537 | 58 | OK |
| Fulton St → City Hall: subway:418N → subway:R24N | 420 | 410 | 402 | -10 | OK |
| City Hall → Fulton St: subway:R24N → subway:418N | 420 | 401 | 402 | -19 | OK |
| Fulton St → City Hall: subway:418N → subway:R24S | 420 | 410 | 402 | -10 | OK |
| City Hall → Fulton St: subway:R24S → subway:418N | 420 | 401 | 402 | -19 | OK |
| Fulton St → City Hall: subway:418S → subway:R24N | 420 | 410 | 402 | -10 | OK |
| City Hall → Fulton St: subway:R24N → subway:418S | 420 | 401 | 402 | -19 | OK |
| Fulton St → City Hall: subway:418S → subway:R24S | 420 | 410 | 402 | -10 | OK |
| City Hall → Fulton St: subway:R24S → subway:418S | 420 | 401 | 402 | -19 | OK |
| Penn Station → 28 St: lirr:237 → subway:129N | 410 | 552 | 626 | 142 | TOO OPTIMISTIC |
| 28 St → Penn Station: subway:129N → lirr:237 | 410 | 552 | 626 | 142 | TOO OPTIMISTIC |
| Penn Station → 28 St: lirr:237 → subway:129S | 410 | 552 | 626 | 142 | TOO OPTIMISTIC |
| 28 St → Penn Station: subway:129S → lirr:237 | 410 | 552 | 626 | 142 | TOO OPTIMISTIC |
| Penn Station → 34 St–Herald Sq: njt-rail:109 → subway:D17N | 410 | 429 | 492 | 19 | OK |
| 34 St–Herald Sq → Penn Station: subway:D17N → njt-rail:109 | 410 | 434 | 496 | 24 | OK |
| Penn Station → 34 St–Herald Sq: njt-rail:109 → subway:D17S | 410 | 429 | 492 | 19 | OK |
| 34 St–Herald Sq → Penn Station: subway:D17S → njt-rail:109 | 410 | 434 | 496 | 24 | OK |
| Penn Station → 34 St–Herald Sq: njt-rail:109 → subway:R17N | 410 | 426 | 474 | 16 | OK |
| 34 St–Herald Sq → Penn Station: subway:R17N → njt-rail:109 | 410 | 426 | 474 | 16 | OK |
| Penn Station → 34 St–Herald Sq: njt-rail:109 → subway:R17S | 410 | 426 | 474 | 16 | OK |
| 34 St–Herald Sq → Penn Station: subway:R17S → njt-rail:109 | 410 | 426 | 474 | 16 | OK |
| Fulton St → Wall St: subway:418N → subway:419N | 400 | 374 | 385 | -26 | OK |
| Wall St → Fulton St: subway:419N → subway:418N | 400 | 374 | 385 | -26 | OK |
| Fulton St → Wall St: subway:418N → subway:419S | 400 | 374 | 385 | -26 | OK |
| Wall St → Fulton St: subway:419S → subway:418N | 400 | 374 | 385 | -26 | OK |
| Fulton St → Wall St: subway:418S → subway:419N | 400 | 374 | 385 | -26 | OK |
| Wall St → Fulton St: subway:419N → subway:418S | 400 | 374 | 385 | -26 | OK |
| Fulton St → Wall St: subway:418S → subway:419S | 400 | 374 | 385 | -26 | OK |
| Wall St → Fulton St: subway:419S → subway:418S | 400 | 374 | 385 | -26 | OK |
| Fulton St → Wall St: subway:229N → subway:230N | 390 | 299 | 372 | -91 | MUCH SHORTER (interiors?) |
| Wall St → Fulton St: subway:230N → subway:229N | 390 | 299 | 371 | -91 | MUCH SHORTER (interiors?) |
| Fulton St → Wall St: subway:229N → subway:230S | 390 | 299 | 372 | -91 | MUCH SHORTER (interiors?) |
| Wall St → Fulton St: subway:230S → subway:229N | 390 | 299 | 371 | -91 | MUCH SHORTER (interiors?) |

## Feed walks

MTA `transfers.txt` minimums between platforms at different coordinates, one platform pair per parent-station pair, both directions. The engine requires max(300, walk + 120) s, so a feed walk of 180 s or less is already held to 300 s. OTP routes via OSM street entrances where in-system passageways are unmapped, so a longer OTP time is a prompt to check the station, not a measurement.

| Pair (directed platforms) | Curated/estimate s | OTP s | OTP distance m | OTP − ours s | Flag |
|---|---:|---:|---:|---:|---|
| Chambers St → Cortlandt St: subway:A36N → subway:R25N | 420 | 476 | 454 | 56 | OK |
| Cortlandt St → Chambers St: subway:R25N → subway:A36N | 420 | 476 | 454 | 56 | OK |
| Park Place → Cortlandt St: subway:228N → subway:R25N | 350 | 375 | 366 | 25 | OK |
| Cortlandt St → Park Place: subway:R25N → subway:228N | 350 | 375 | 366 | 25 | OK |
| Times Sq-42 St → 42 St-Port Authority Bus Terminal: subway:127N → subway:A27N | 300 | 357 | 381 | 57 | OK |
| 42 St-Port Authority Bus Terminal → Times Sq-42 St: subway:A27N → subway:127N | 300 | 338 | 377 | 38 | OK |
| 14 St → 14 St: subway:132N → subway:D19N | 300 | 366 | 474 | 66 | TOO OPTIMISTIC |
| 14 St → 14 St: subway:D19N → subway:132N | 300 | 369 | 479 | 69 | TOO OPTIMISTIC |
| 59 St → Lexington Av/63 St: subway:629N → subway:B08N | 300 | 312 | 305 | 12 | OK |
| Lexington Av/63 St → 59 St: subway:B08N → subway:629N | 300 | 312 | 305 | 12 | OK |
| Grand Central → Grand Central: subway:723N → subway:901N | 300 | 287 | 328 | -13 | OK |
| Grand Central → Grand Central: subway:901N → subway:723N | 300 | 287 | 328 | -13 | OK |
| Times Sq-42 St → 42 St-Port Authority Bus Terminal: subway:902N → subway:A27N | 300 | 439 | 480 | 139 | TOO OPTIMISTIC |
| 42 St-Port Authority Bus Terminal → Times Sq-42 St: subway:A27N → subway:902N | 300 | 444 | 484 | 144 | TOO OPTIMISTIC |
| 42 St-Port Authority Bus Terminal → Times Sq-42 St: subway:A27N → subway:R16N | 300 | 443 | 472 | 143 | TOO OPTIMISTIC |
| Times Sq-42 St → 42 St-Port Authority Bus Terminal: subway:R16N → subway:A27N | 300 | 443 | 472 | 143 | TOO OPTIMISTIC |
| Fulton St → Fulton St: subway:229N → subway:418N | 290 | 277 | 357 | -13 | OK |
| Fulton St → Fulton St: subway:418N → subway:229N | 290 | 277 | 357 | -13 | OK |
| Lexington Av/63 St → Lexington Av/59 St: subway:B08N → subway:R11N | 260 | 280 | 287 | 20 | OK |
| Lexington Av/59 St → Lexington Av/63 St: subway:R11N → subway:B08N | 260 | 280 | 287 | 20 | OK |
| World Trade Center → Cortlandt St: subway:E01N → subway:R25N | 240 | 291 | 272 | 51 | TOO OPTIMISTIC |
| Cortlandt St → World Trade Center: subway:R25N → subway:E01N | 240 | 292 | 274 | 52 | TOO OPTIMISTIC |
| Canal St → Canal St: subway:M20N → subway:R23N | 240 | 224 | 231 | -16 | OK |
| Canal St → Canal St: subway:R23N → subway:M20N | 240 | 224 | 231 | -16 | OK |
| Chambers St → World Trade Center: subway:A36N → subway:E01N | 210 | 423 | 410 | 213 | TOO OPTIMISTIC |
| World Trade Center → Chambers St: subway:E01N → subway:A36N | 210 | 423 | 410 | 213 | TOO OPTIMISTIC |
| Atlantic Terminal / Barclays Center → Atlantic Terminal / Barclays Center: subway:D24N → subway:R31N | 200 | 238 | 213 | 38 | OK |
| Atlantic Terminal / Barclays Center → Atlantic Terminal / Barclays Center: subway:R31N → subway:D24N | 200 | 238 | 213 | 38 | OK |
| 14 St → 6 Av: subway:132N → subway:L02N | 180 | 293 | 372 | 113 | TOO OPTIMISTIC |
| 6 Av → 14 St: subway:L02N → subway:132N | 180 | 294 | 374 | 114 | TOO OPTIMISTIC |
| Borough Hall → Court St: subway:232N → subway:R28N | 180 | 189 | 198 | 9 | OK |
| Court St → Borough Hall: subway:R28N → subway:232N | 180 | 189 | 198 | 9 | OK |
| Junius St → Livonia Av: subway:254N → subway:L26N | 180 | 228 | 230 | 48 | TOO OPTIMISTIC |
| Livonia Av → Junius St: subway:L26N → subway:254N | 180 | 234 | 231 | 54 | TOO OPTIMISTIC |
| Fulton St → Fulton St: subway:418N → subway:M22N | 180 | 210 | 226 | 30 | OK |
| Fulton St → Fulton St: subway:M22N → subway:418N | 180 | 207 | 224 | 27 | OK |
| Borough Hall → Court St: subway:423N → subway:R28N | 180 | 287 | 324 | 107 | TOO OPTIMISTIC |
| Court St → Borough Hall: subway:R28N → subway:423N | 180 | 288 | 320 | 108 | TOO OPTIMISTIC |
| 51 St → Lexington Av/53 St: subway:630N → subway:F11N | 180 | 335 | 347 | 155 | TOO OPTIMISTIC |
| Lexington Av/53 St → 51 St: subway:F11N → subway:630N | 180 | 337 | 350 | 157 | TOO OPTIMISTIC |
| Grand Central → Grand Central: subway:631N → subway:901N | 180 | 229 | 249 | 49 | TOO OPTIMISTIC |
| Grand Central → Grand Central: subway:901N → subway:631N | 180 | 229 | 249 | 49 | TOO OPTIMISTIC |
| 5 Av → 42 St-Bryant Pk: subway:724N → subway:D16N | 180 | 234 | 281 | 54 | TOO OPTIMISTIC |
| 42 St-Bryant Pk → 5 Av: subway:D16N → subway:724N | 180 | 234 | 281 | 54 | TOO OPTIMISTIC |
| Times Sq-42 St → 42 St-Port Authority Bus Terminal: subway:725N → subway:A27N | 180 | 341 | 379 | 161 | TOO OPTIMISTIC |
| 42 St-Port Authority Bus Terminal → Times Sq-42 St: subway:A27N → subway:725N | 180 | 324 | 373 | 144 | TOO OPTIMISTIC |
| Broadway Junction → Broadway Junction: subway:A51N → subway:L22N | 180 | 312 | 376 | 132 | TOO OPTIMISTIC |
| Broadway Junction → Broadway Junction: subway:L22N → subway:A51N | 180 | 312 | 376 | 132 | TOO OPTIMISTIC |
| 62 St → New Utrecht Av: subway:B16N → subway:N04N | 180 | 213 | 215 | 33 | OK |
| New Utrecht Av → 62 St: subway:N04N → subway:B16N | 180 | 213 | 215 | 33 | OK |
| Court Sq-23 St → Court Sq: subway:F09N → subway:G22N | 180 | 283 | 311 | 103 | TOO OPTIMISTIC |
| Court Sq → Court Sq-23 St: subway:G22N → subway:F09N | 180 | 278 | 306 | 98 | TOO OPTIMISTIC |
| Metropolitan Av → Lorimer St: subway:G29N → subway:L10N | 180 | 218 | 255 | 38 | TOO OPTIMISTIC |
| Lorimer St → Metropolitan Av: subway:L10N → subway:G29N | 180 | 218 | 255 | 38 | TOO OPTIMISTIC |
| Canal St → Canal St: subway:Q01N → subway:R23N | 180 | 193 | 185 | 13 | OK |
| Canal St → Canal St: subway:R23N → subway:Q01N | 180 | 193 | 185 | 13 | OK |
| Fulton St → Fulton St: subway:418N → subway:A38N | 170 | 190 | 225 | 20 | OK |
| Fulton St → Fulton St: subway:A38N → subway:418N | 170 | 190 | 225 | 20 | OK |
| Canal St → Canal St: subway:639N → subway:R23N | 170 | 184 | 197 | 14 | OK |
| Canal St → Canal St: subway:R23N → subway:639N | 170 | 184 | 197 | 14 | OK |
| Bleecker St → Broadway-Lafayette St: subway:637N → subway:D21N | 160 | 204 | 200 | 44 | TOO OPTIMISTIC |
| Broadway-Lafayette St → Bleecker St: subway:D21N → subway:637N | 160 | 204 | 200 | 44 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:902N → subway:R16N | 160 | 255 | 277 | 95 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:R16N → subway:902N | 160 | 289 | 300 | 129 | TOO OPTIMISTIC |
| Broadway Junction → Broadway Junction: subway:A51N → subway:J27N | 160 | 292 | 354 | 132 | TOO OPTIMISTIC |
| Broadway Junction → Broadway Junction: subway:J27N → subway:A51N | 160 | 292 | 354 | 132 | TOO OPTIMISTIC |
| Fulton St → Fulton St: subway:229N → subway:M22N | 150 | 181 | 172 | 31 | TOO OPTIMISTIC |
| Fulton St → Fulton St: subway:M22N → subway:229N | 150 | 181 | 172 | 31 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:725N → subway:902N | 150 | 263 | 268 | 113 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:902N → subway:725N | 150 | 263 | 268 | 113 | TOO OPTIMISTIC |
| 4 Av-9 St → 4 Av-9 St: subway:F23N → subway:R33N | 150 | 338 | 363 | 188 | TOO OPTIMISTIC |
| 4 Av-9 St → 4 Av-9 St: subway:R33N → subway:F23N | 150 | 338 | 363 | 188 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:127N → subway:902N | 140 | 256 | 255 | 116 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:902N → subway:127N | 140 | 256 | 255 | 116 | TOO OPTIMISTIC |
| Fulton St → Fulton St: subway:229N → subway:A38N | 140 | 135 | 145 | -5 | OK |
| Fulton St → Fulton St: subway:A38N → subway:229N | 140 | 135 | 145 | -5 | OK |
| 14 St-Union Sq → 14 St-Union Sq: subway:635N → subway:R20N | 140 | 362 | 374 | 222 | TOO OPTIMISTIC |
| 14 St-Union Sq → 14 St-Union Sq: subway:R20N → subway:635N | 140 | 364 | 374 | 224 | TOO OPTIMISTIC |
| Court Sq → Court Sq: subway:719N → subway:G22N | 140 | 149 | 155 | 9 | OK |
| Court Sq → Court Sq: subway:G22N → subway:719N | 140 | 143 | 150 | 3 | OK |
| Broadway Junction → Broadway Junction: subway:J27N → subway:L22N | 140 | 146 | 178 | 6 | OK |
| Broadway Junction → Broadway Junction: subway:L22N → subway:J27N | 140 | 146 | 178 | 6 | OK |
| Park Place → Chambers St: subway:228N → subway:A36N | 130 | 170 | 153 | 40 | TOO OPTIMISTIC |
| Chambers St → Park Place: subway:A36N → subway:228N | 130 | 170 | 153 | 40 | TOO OPTIMISTIC |
| Atlantic Terminal / Barclays Center → Atlantic Terminal / Barclays Center: subway:235N → subway:R31N | 130 | 214 | 176 | 84 | TOO OPTIMISTIC |
| Atlantic Terminal / Barclays Center → Atlantic Terminal / Barclays Center: subway:R31N → subway:235N | 130 | 214 | 176 | 84 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:725N → subway:R16N | 130 | 160 | 141 | 30 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:R16N → subway:725N | 130 | 162 | 143 | 32 | TOO OPTIMISTIC |
| Franklin Av → Franklin Av: subway:A45N → subway:S01N | 130 | 134 | 156 | 4 | OK |
| Franklin Av → Franklin Av: subway:S01N → subway:A45N | 130 | 134 | 156 | 4 | OK |
| Court Sq → Court Sq-23 St: subway:719N → subway:F09N | 120 | 159 | 180 | 39 | TOO OPTIMISTIC |
| Court Sq-23 St → Court Sq: subway:F09N → subway:719N | 120 | 159 | 180 | 39 | TOO OPTIMISTIC |
| 14 St → 6 Av: subway:D19N → subway:L02N | 120 | 106 | 129 | -14 | OK |
| 6 Av → 14 St: subway:L02N → subway:D19N | 120 | 106 | 129 | -14 | OK |
| Franklin Av-Medgar Evers College → Botanic Garden: subway:239N → subway:S04N | 110 | 150 | 177 | 40 | TOO OPTIMISTIC |
| Botanic Garden → Franklin Av-Medgar Evers College: subway:S04N → subway:239N | 110 | 150 | 177 | 40 | TOO OPTIMISTIC |
| 14 St-Union Sq → 14 St-Union Sq: subway:L03N → subway:R20N | 110 | 323 | 347 | 213 | TOO OPTIMISTIC |
| 14 St-Union Sq → 14 St-Union Sq: subway:R20N → subway:L03N | 110 | 325 | 347 | 215 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:127N → subway:R16N | 100 | 123 | 115 | 23 | TOO OPTIMISTIC |
| Times Sq-42 St → Times Sq-42 St: subway:R16N → subway:127N | 100 | 123 | 115 | 23 | TOO OPTIMISTIC |
| Park Place → World Trade Center: subway:228N → subway:E01N | 100 | 323 | 322 | 223 | TOO OPTIMISTIC |
| World Trade Center → Park Place: subway:E01N → subway:228N | 100 | 323 | 322 | 223 | TOO OPTIMISTIC |
| Borough Hall → Borough Hall: subway:232N → subway:423N | 100 | 135 | 170 | 35 | TOO OPTIMISTIC |
| Borough Hall → Borough Hall: subway:423N → subway:232N | 100 | 135 | 170 | 35 | TOO OPTIMISTIC |
| Canal St → Canal St: subway:639N → subway:M20N | 90 | 118 | 109 | 28 | TOO OPTIMISTIC |
| Canal St → Canal St: subway:M20N → subway:639N | 90 | 118 | 109 | 28 | TOO OPTIMISTIC |
| 14 St → 8 Av: subway:A31N → subway:L01N | 90 | 181 | 169 | 91 | TOO OPTIMISTIC |
| 8 Av → 14 St: subway:L01N → subway:A31N | 90 | 181 | 169 | 91 | TOO OPTIMISTIC |
| Jay St-MetroTech → Jay St-MetroTech: subway:A41N → subway:R29N | 90 | 117 | 126 | 27 | TOO OPTIMISTIC |
| Jay St-MetroTech → Jay St-MetroTech: subway:R29N → subway:A41N | 90 | 116 | 125 | 26 | TOO OPTIMISTIC |
| Myrtle-Wyckoff Avs → Myrtle-Wyckoff Avs: subway:L17N → subway:M08N | 90 | 95 | 96 | 5 | OK |
| Myrtle-Wyckoff Avs → Myrtle-Wyckoff Avs: subway:M08N → subway:L17N | 90 | 95 | 96 | 5 | OK |
| Grand Central → Grand Central: subway:631N → subway:723N | 80 | 73 | 78 | -7 | OK |
| Grand Central → Grand Central: subway:723N → subway:631N | 80 | 73 | 78 | -7 | OK |
| Atlantic Terminal / Barclays Center → Atlantic Terminal / Barclays Center: subway:235N → subway:D24N | 70 | 61 | 57 | -9 | OK |
| Atlantic Terminal / Barclays Center → Atlantic Terminal / Barclays Center: subway:D24N → subway:235N | 70 | 61 | 57 | -9 | OK |
| 59 St → Lexington Av/59 St: subway:629N → subway:R11N | 70 | 107 | 90 | 37 | TOO OPTIMISTIC |
| Lexington Av/59 St → 59 St: subway:R11N → subway:629N | 70 | 107 | 90 | 37 | TOO OPTIMISTIC |
| 14 St-Union Sq → 14 St-Union Sq: subway:635N → subway:L03N | 70 | 114 | 97 | 44 | TOO OPTIMISTIC |
| 14 St-Union Sq → 14 St-Union Sq: subway:L03N → subway:635N | 70 | 114 | 97 | 44 | TOO OPTIMISTIC |
| Brooklyn Bridge-City Hall → Chambers St: subway:640N → subway:M21N | 70 | 132 | 132 | 62 | TOO OPTIMISTIC |
| Chambers St → Brooklyn Bridge-City Hall: subway:M21N → subway:640N | 70 | 131 | 131 | 61 | TOO OPTIMISTIC |
| Delancey St-Essex St → Delancey St-Essex St: subway:F15N → subway:M18N | 70 | — | — | — | UNAVAILABLE: No OSM walking path |
| Delancey St-Essex St → Delancey St-Essex St: subway:M18N → subway:F15N | 70 | — | — | — | UNAVAILABLE: No OSM walking path |
| 168 St-Washington Hts → 168 St: subway:112N → subway:A09N | 60 | 124 | 107 | 64 | TOO OPTIMISTIC |
| 168 St → 168 St-Washington Hts: subway:A09N → subway:112N | 60 | 124 | 107 | 64 | TOO OPTIMISTIC |
| 59 St-Columbus Circle → 59 St-Columbus Circle: subway:125N → subway:A24N | 60 | — | — | — | UNAVAILABLE: No OSM walking path |
| 59 St-Columbus Circle → 59 St-Columbus Circle: subway:A24N → subway:125N | 60 | — | — | — | UNAVAILABLE: No OSM walking path |
| Times Sq-42 St → Times Sq-42 St: subway:127N → subway:725N | 60 | 66 | 34 | 6 | OK |
| Times Sq-42 St → Times Sq-42 St: subway:725N → subway:127N | 60 | 66 | 34 | 6 | OK |
| 149 St-Hostos → 149 St-Hostos: subway:222N → subway:415N | 60 | 91 | 68 | 31 | TOO OPTIMISTIC |
| 149 St-Hostos → 149 St-Hostos: subway:415N → subway:222N | 60 | 91 | 68 | 31 | TOO OPTIMISTIC |
| 161 St-Yankee Stadium → 161 St-Yankee Stadium: subway:414N → subway:D11N | 60 | 34 | 21 | -26 | MUCH SHORTER (interiors?) |
| 161 St-Yankee Stadium → 161 St-Yankee Stadium: subway:D11N → subway:414N | 60 | 34 | 21 | -26 | MUCH SHORTER (interiors?) |
| Canal St → Canal St: subway:639N → subway:Q01N | 60 | 86 | 62 | 26 | TOO OPTIMISTIC |
| Canal St → Canal St: subway:Q01N → subway:639N | 60 | 86 | 62 | 26 | TOO OPTIMISTIC |
| 74 St-Broadway → Jackson Hts-Roosevelt Av: subway:710N → subway:G14N | 60 | 42 | 28 | -18 | MUCH SHORTER (interiors?) |
| Jackson Hts-Roosevelt Av → 74 St-Broadway: subway:G14N → subway:710N | 60 | 42 | 28 | -18 | MUCH SHORTER (interiors?) |
| Fulton St → Fulton St: subway:A38N → subway:M22N | 60 | 54 | 27 | -6 | OK |
| Fulton St → Fulton St: subway:M22N → subway:A38N | 60 | 54 | 27 | -6 | OK |
| 34 St–Herald Sq → 34 St–Herald Sq: subway:D17N → subway:R17N | 60 | 35 | 22 | -25 | MUCH SHORTER (interiors?) |
| 34 St–Herald Sq → 34 St–Herald Sq: subway:R17N → subway:D17N | 60 | 35 | 22 | -25 | MUCH SHORTER (interiors?) |
| Canal St → Canal St: subway:M20N → subway:Q01N | 60 | 96 | 74 | 36 | TOO OPTIMISTIC |
| Canal St → Canal St: subway:Q01N → subway:M20N | 60 | 96 | 74 | 36 | TOO OPTIMISTIC |
