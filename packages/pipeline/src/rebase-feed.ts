import type { FeedData, FeedRoute } from "./load-feed.ts";

/**
 * Re-express a feed in another feed's stop and route ids, so two sources for the same namespace
 * (HBLR from the developer API and from the public rail_data.zip) compile to the same network.
 * The developer API's HBLR stop_id equals the public file's stop_code, so stops are matched by
 * `base.stop_code === stop_id`. Stop rows (names, coordinates) come from the base feed.
 * Throws if any stop or route used by a trip has no counterpart — never guess an identity.
 */
export function rebaseFeed(feed: FeedData, base: FeedData, routeMap: Record<string, string>): FeedData {
  const byCode = new Map<string, string>();
  for (const [id, row] of base.stops) if (row.stop_code) byCode.set(row.stop_code, id);
  const unknown = feed.stopIds.filter((id) => !byCode.has(id));
  if (unknown.length) throw new Error(`${feed.feedId}: stops without a counterpart in ${base.feedId}: ${unknown.join(", ")}`);

  const routes = new Map<string, FeedRoute>();
  for (const id of feed.routes.keys()) {
    const target = routeMap[id];
    const route = target !== undefined ? base.routes.get(target) : undefined;
    if (!route) throw new Error(`${feed.feedId}: route ${id} has no counterpart in ${base.feedId}`);
    routes.set(target!, route);
  }

  return {
    ...feed,
    routes,
    stopIds: feed.stopIds.map((id) => byCode.get(id)!),
    stops: base.stops,
    trips: feed.trips.map((t) => ({ ...t, routeId: routeMap[t.routeId]!, shapeId: undefined, shapeDistances: undefined })),
  };
}
