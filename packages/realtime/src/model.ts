export interface NyctTripDescriptor { trainId?: string; isAssigned?: boolean; direction?: number }
export interface NyctStopTimeUpdate { scheduledTrack?: string; actualTrack?: string }
export interface RailroadStopTimeUpdate { track?: string; trainStatus?: string }
export interface TripDescriptor { tripId?: string; startTime?: string; startDate?: string; scheduleRelationship?: number; routeId?: string; directionId?: number; nyct?: NyctTripDescriptor }
export interface StopTimeEvent { delay?: number; time?: number; uncertainty?: number }
export interface StopTimeUpdate { stopSequence?: number; arrival?: StopTimeEvent; departure?: StopTimeEvent; stopId?: string; scheduleRelationship?: number; nyct?: NyctStopTimeUpdate; railroad?: RailroadStopTimeUpdate }
export interface VehicleDescriptor { id?: string; label?: string; licensePlate?: string }
export interface TripUpdate { trip: TripDescriptor; stopTimeUpdate: StopTimeUpdate[]; vehicle?: VehicleDescriptor; timestamp?: number; delay?: number }
export interface Position { latitude: number; longitude: number; bearing?: number; odometer?: number; speed?: number }
export interface VehiclePosition { trip?: TripDescriptor; position?: Position; currentStopSequence?: number; currentStatus?: number; timestamp?: number; congestionLevel?: number; stopId?: string; vehicle?: VehicleDescriptor; occupancyStatus?: number; occupancyPercentage?: number }
export interface TimeRange { start?: number; end?: number }
export interface EntitySelector { agencyId?: string; routeId?: string; routeType?: number; trip?: TripDescriptor; stopId?: string; directionId?: number }
export interface Translation { text: string; language?: string }
export interface TranslatedString { translation: Translation[] }
export interface Alert { activePeriod: TimeRange[]; informedEntity: EntitySelector[]; cause?: number; effect?: number; url?: TranslatedString; headerText?: TranslatedString; descriptionText?: TranslatedString; severityLevel?: number }
export interface FeedEntity { id: string; isDeleted?: boolean; tripUpdate?: TripUpdate; vehicle?: VehiclePosition; alert?: Alert }
export interface FeedMessage { header: { gtfsRealtimeVersion: string; incrementality?: number; timestamp?: number }; entity: FeedEntity[] }
export interface RealtimeTripUpdate {
  feed: "lirr" | "subway" | "path" | "njt-rail" | "njt-hblr"; tripId: string; serviceDate: string;
  status: "scheduled" | "canceled" | "added";
  stops: { stopId: string; stopSequence?: number; arrivalMs?: number; departureMs?: number; skipped: boolean; track?: string }[];
  observedAtMs: number; trainNumber?: string;
}
export interface MatchResult { matched: RealtimeTripUpdate[]; unmatched: { reason: string; entityId: string }[]; ambiguous: { entityId: string; candidates: string[] }[] }
