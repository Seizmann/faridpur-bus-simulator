import routeJson from "./route.json";

export interface RouteStop {
  order: number;
  nameBn: string;
  nameEn: string;
  lat: number;
  lon: number;
}

export interface RouteLeg {
  from: number;
  to: number;
  distanceKm: number;
  roads: string[];
}

/** [lat, lon] pairs along the real road, simplified to >25 m spacing. */
export type LatLon = readonly [number, number];

export const route = routeJson as unknown as {
  nameBn: string;
  nameEn: string;
  totalDistanceKm: number;
  attribution: string;
  stops: RouteStop[];
  legs: RouteLeg[];
  geometry: LatLon[];
};

export const stops = route.stops;
export const legs = route.legs;
export const totalDistanceKm = route.totalDistanceKm;
export const osmAttribution = route.attribution;

/** Index of the trip start (নতুন বাস স্ট্যান্ড) and end (আলিপুর) in `stops`. */
export const startStopIndex = 1;
export const endStopIndex = stops.length - 1;
