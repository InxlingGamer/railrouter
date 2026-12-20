import { describe, expect, it } from "vitest";
import type { TransitLeg } from "@railrouter/core";
import { alertsForLeg, parseAlerts } from "./alerts.ts";
import type { FeedMessage } from "./model.ts";

// Synthetic alerts shaped like MTA/NJT GTFS-RT (see test/fixtures README: synthetic).
const T0 = Date.UTC(2026, 9, 12, 12) / 1000;
const msg = (alerts: { id: string; header: string; ie: Record<string, unknown>[]; start?: number; end?: number }[]): FeedMessage => ({
  header: { gtfsRealtimeVersion: "2.0" },
  entity: alerts.map((a) => ({
    id: a.id,
    alert: {
      activePeriod: a.start || a.end ? [{ ...(a.start ? { start: a.start } : {}), ...(a.end ? { end: a.end } : {}) }] : [],
      informedEntity: a.ie,
      headerText: { translation: [{ text: a.header, language: "en" }, { text: `<p>${a.header}</p>`, language: "en-html" }] },
    },
  })) as FeedMessage["entity"],
});
const ev = (stopId: string, sec: number) => ({ stopId, stopName: stopId, stopSequence: 1, time: { scheduledMs: (T0 + sec) * 1000, source: "scheduled" as const } });
const leg = (over: Partial<TransitLeg> = {}): TransitLeg => ({
  kind: "transit", agency: "subway", mode: "subway", routeId: "subway:Q", routeName: "Q", routeColor: "FCCC0A", tripId: "subway:t1", serviceDate: "20261012",
  headsign: "Coney Island", trainNumber: "", directionId: 1, board: ev("subway:R16S", 0), alight: ev("subway:D40S", 1800), intermediate: [ev("subway:D43S", 900)], ...over,
});

describe("service alerts (synthetic)", () => {
  const alerts = parseAlerts(
    msg([
      { id: "q-stops", header: "No [Q] between Prospect Park and Coney Island", ie: [{ routeId: "Q", stopId: "D43" }] },
      { id: "q-route", header: "[Q] delays", ie: [{ routeId: "Q" }] },
      { id: "q-north", header: "Northbound [Q] skips 7 Av", ie: [{ routeId: "Q", stopId: "D43", directionId: 0 }] },
      { id: "n-route", header: "[N] delays", ie: [{ routeId: "N" }] },
      { id: "later", header: "Weekend work", ie: [{ routeId: "Q" }], start: T0 + 7200 },
      { id: "agency", header: "Subway-wide notice", ie: [{ agencyId: "MTASBWY" }] },
    ]),
    "subway",
  );

  it("keeps the plain English text and namespaces ids", () => {
    expect(alerts[0]).toMatchObject({ id: "subway:q-stops", header: "No [Q] between Prospect Park and Coney Island", entities: [{ routeId: "subway:Q", stopId: "subway:D43" }] });
  });

  it("matches by route, stop on the ride (parent station), direction and active time", () => {
    expect(alertsForLeg(leg(), alerts).map((a) => a.id)).toEqual(["subway:q-stops", "subway:q-route", "subway:agency"]);
  });

  it("ignores stops the ride does not touch", () => {
    const short = leg({ intermediate: [], alight: ev("subway:R30S", 600) });
    expect(alertsForLeg(short, alerts).map((a) => a.id)).not.toContain("subway:q-stops");
  });
});

describe("NJT route-wide notices (synthetic)", () => {
  const notice = "Rail service is operating on a modified weekday schedule today. Service on two lines is being diverted to " +
    "another terminal. Tickets and passes are being cross honored by other operators. One line is operating on a regular weekday schedule.";
  const njt = parseAlerts(
    msg([
      { id: "cancel", header: "NJCL train #3260, the 4:23 PM departure from Long Branch, is cancelled. Please take train #3270, the 5:22 PM departure.", ie: [{ routeId: "10" }] },
      { id: "late", header: "update: NJCL train #03228 is up to 15 minutes late.", ie: [{ routeId: "10" }] },
      { id: "line", header: "NJCL: Potential delays due to track work", ie: [{ routeId: "10" }] },
      { id: "dup-stop", header: `${notice} Customers should visit NJTRANSIT website for additional information.`, ie: [{ stopId: "138" }] },
      { id: "dup-route", header: `${notice} For more information:`, ie: [{ routeId: "10" }] },
    ]),
    "njt-rail",
  );
  const ride = (trainNumber: string): TransitLeg => {
    const { directionId: _, ...rest } = leg({ agency: "njt-rail", mode: "rail", routeId: "njt-rail:10", routeName: "NJCL", tripId: "njt-rail:1", trainNumber,
      board: ev("njt-rail:138", 0), alight: ev("njt-rail:105", 5400), intermediate: [] });
    return rest;
  };

  it("shows a notice naming train numbers only on those trains", () => {
    expect(alertsForLeg(ride("3228"), njt).map((a) => a.id)).toEqual(["njt-rail:late", "njt-rail:line", "njt-rail:dup-stop"]);
    expect(alertsForLeg(ride("3270"), njt).map((a) => a.id)).toContain("njt-rail:cancel");
  });

  it("keeps every notice when the ride has no train number", () => {
    expect(alertsForLeg(ride(""), njt).map((a) => a.id)).toEqual(["njt-rail:cancel", "njt-rail:late", "njt-rail:line", "njt-rail:dup-stop"]);
  });

  describe("C28 review cases", () => {
    const more = parseAlerts(
      msg([
        { id: "pair", header: "NJCL train #3260 and #3228 are cancelled due to equipment availability.", ie: [{ routeId: "10" }] },
        { id: "plural", header: "NJCL trains #3271, #3273 or #3275 may be crowded.", ie: [{ routeId: "10" }] },
        { id: "suspended", header: "NJCL service is suspended between Long Branch and Bay Head. Use train #3270 for alternate service.", ie: [{ routeId: "10" }] },
        { id: "own-trip", header: "NJCL train #9999 is delayed.", ie: [{ routeId: "10", trip: { tripId: "1" } }] },
        { id: "work-a", header: `${notice} Track work: Bay Head station is closed on Saturday.`, ie: [{ routeId: "10" }] },
        { id: "work-b", header: `${notice} Track work: Spring Lake station is closed on Sunday.`, ie: [{ routeId: "10" }] },
      ]),
      "njt-rail",
    );
    const ids = (trainNumber: string) => alertsForLeg(ride(trainNumber), more).map((a) => a.id);
    it("reads train lists, singular and plural", () => {
      expect(ids("3228")).toContain("njt-rail:pair");
      expect(ids("3273")).toContain("njt-rail:plural");
      expect(ids("3277")).not.toContain("njt-rail:plural");
    });
    it("keeps a line-wide notice that only mentions an alternative train", () => {
      expect(ids("3228")).toContain("njt-rail:suspended");
    });
    it("keeps a notice whose informed entity selects this ride's trip", () => {
      expect(ids("3228")).toContain("njt-rail:own-trip");
    });
    it("keeps two notices that differ beyond a long shared introduction", () => {
      expect(ids("3228")).toEqual(expect.arrayContaining(["njt-rail:work-a", "njt-rail:work-b"]));
    });
  });

  it("shows a repeated notice once, keeping the most complete copy", () => {
    const shown = alertsForLeg(ride("3228"), njt).filter((a) => a.header.startsWith(notice));
    expect(shown.map((a) => a.id)).toEqual(["njt-rail:dup-stop"]);
  });
});
