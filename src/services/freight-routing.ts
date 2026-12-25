import { HttpError } from '../middleware/error.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
const USER_AGENT = 'PouApp/1.0 (com.pouapp.app)';

export type FreightPoint = {
  latitude: number;
  longitude: number;
};

export type FreightPlace = {
  label: string;
  query: string;
};

export type FreightStep = {
  street: string;
  maneuver: string;
  distanceMeters: number;
  location: FreightPoint;
};

export type FreightRouteResult = {
  query: string;
  destinationLabel: string;
  headerStreet: string;
  origin: FreightPoint;
  destination: FreightPoint;
  points: FreightPoint[];
  distanceMeters: number;
  durationSeconds: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  steps: FreightStep[];
};

type GeocodedPlace = {
  label: string;
  point: FreightPoint;
};

export function freightSearchQuery(raw: string): string {
  const query = raw.trim();
  const lower = query.toLowerCase();
  if (lower === 'ceasa') return 'Ceasa Curitiba, PR';
  if (lower === 'casa') {
    return FREIGHT_HOME_ADDRESS;
  }
  if (isJoaoCandidoDestination(lower)) {
    return 'Rua João Cândido de Oliveira, 10, Apiaí, SP';
  }
  if (lower === '970 rua josé' || lower === '970 rua jose') {
    return 'Rua José, 970, Apiaí, SP';
  }
  const hasCity =
    lower.includes('apia') ||
    lower.includes('curitiba') ||
    lower.includes('paraná') ||
    lower.includes('parana') ||
    query.includes(',');
  if (!hasCity) return `${query}, Apiaí, SP`;
  return query;
}

export function freightGeocodeCandidates(query: string): string[] {
  const normalized = freightSearchQuery(query);
  const lower = query.trim().toLowerCase();
  if (lower === 'casa') {
    return [
      FREIGHT_HOME_ADDRESS,
      'Rua Ernesto dos Santos Lisboa, 45, Alto da Tenda, Apiaí, SP',
      'Rua Ernesto dos Santos Lisboa, Apiaí, SP',
    ];
  }
  if (isJoaoCandidoDestination(lower)) {
    return [
      'Rua João Cândido de Oliveira, 10, Apiaí, SP',
      'Rua João Cândido de Oliveira, Apiaí, SP',
    ];
  }
  if (lower === 'ceasa') {
    return [
      'Ceasa Curitiba, PR',
      'CEASA, Curitiba, PR',
      'Centrais de Abastecimento, Curitiba',
    ];
  }
  return [normalized];
}

export function freightSavedPlaceLabel(query: string): string | null {
  const lower = query.trim().toLowerCase();
  if (lower === 'casa') return 'Casa';
  if (lower === 'ceasa') return 'Ceasa';
  if (isJoaoCandidoDestination(lower)) {
    return 'Rua João Cândido de Oliveira, 10';
  }
  return null;
}

function isJoaoCandidoDestination(lower: string): boolean {
  return (
    lower.includes('joão cândido') ||
    lower.includes('joao candido') ||
    lower.includes('joão candido') ||
    lower.includes('joao cândido')
  );
}

const FREIGHT_HOME_ADDRESS =
  'Rua Ernesto dos Santos Lisboa, 45, Alto da Tenda, Apiaí, SP, 18321-188';
const FREIGHT_HOME_POINT = { latitude: -24.5145844, longitude: -48.8545245 };

export function isFreightHomeAddress(query: string): boolean {
  const lower = query.trim().toLowerCase();
  if (lower === 'casa') return true;
  const compact = lower.replace(/[^a-z0-9]/g, '');
  if (compact.includes('18321188')) return true;
  return lower.includes('ernesto') && lower.includes('lisboa');
}

export function freightLocalStreetName(
  name: string,
  point: FreightPoint,
): string {
  const lower = name.trim().toLowerCase();
  if (!lower.includes('manoel pacheco')) return name;
  const onHomeStreet =
    point.latitude <= -24.5122 &&
    point.latitude >= -24.5152 &&
    point.longitude <= -48.8515 &&
    point.longitude >= -48.8548;
  return onHomeStreet ? 'Rua Ernesto dos Santos Lisboa' : name;
}

export function decodePolyline(
  encoded: string,
  precision = 6,
): FreightPoint[] {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const factor = 10 ** precision;
  const points: FreightPoint[] = [];

  while (index < encoded.length) {
    const latitude = readPolylineValue(encoded, index);
    index = latitude.nextIndex;
    lat += latitude.delta;
    const longitude = readPolylineValue(encoded, index);
    index = longitude.nextIndex;
    lng += longitude.delta;
    points.push({
      latitude: lat / factor,
      longitude: lng / factor,
    });
  }

  return points;
}

export function elevationStats(
  elevations: number[],
  intervalMeters: number,
): {
  gainMeters: number;
  lossMeters: number;
  extraSeconds: number;
} {
  let gainMeters = 0;
  let lossMeters = 0;
  let extraSeconds = 0;
  const step = intervalMeters > 0 ? intervalMeters : 30;

  for (let i = 1; i < elevations.length; i += 1) {
    const previous = elevations[i - 1];
    const current = elevations[i];
    if (!Number.isFinite(previous) || !Number.isFinite(current)) continue;
    const delta = current - previous;
    const grade = delta / step;
    if (delta > 0) gainMeters += delta;
    if (delta < 0) lossMeters += -delta;
    if (grade > 0.02) {
      extraSeconds += (step / 12) * grade * 6;
    } else if (grade < -0.04) {
      extraSeconds += (step / 16) * Math.abs(grade) * 3;
    }
  }

  return {
    gainMeters: Math.round(gainMeters),
    lossMeters: Math.round(lossMeters),
    extraSeconds,
  };
}

export function maneuverFromValhalla(type: number): string {
  if ([3, 14, 15, 16, 19, 21, 24].includes(type)) return 'left';
  if ([2, 9, 10, 11, 18, 20, 23].includes(type)) return 'right';
  return 'straight';
}

export async function searchFreightPlaces(query: string): Promise<FreightPlace[]> {
  const text = query.trim();
  if (text.length < 3) return [];
  if (isFreightHomeAddress(text)) {
    return [{ label: FREIGHT_HOME_ADDRESS, query: 'Casa' }];
  }
  const rows = await nominatim(freightSearchQuery(text), 5);
  return rows.map((row) => ({
    label: row.label,
    query: row.label,
  }));
}

export async function buildFreightRoute(input: {
  query: string;
  origin: FreightPoint;
  destination?: FreightPoint;
  destinationLabel?: string;
}): Promise<FreightRouteResult> {
  const query = input.query.trim();
  if (!query) {
    throw new HttpError(400, 'Informe o destino.');
  }
  assertPoint(input.origin, 'Localização atual inválida.');

  const place = input.destination
    ? {
        label: input.destinationLabel?.trim() || query,
        point: input.destination,
      }
    : await geocodeDestination(query);
  assertPoint(place.point, 'Endereço não encontrado.');

  const routed = await routeWithElevation(input.origin, place.point);
  const savedLabel = freightSavedPlaceLabel(query);
  const destinationLabel = savedLabel ?? place.label;
  const header = freightLocalStreetName(
    routed.steps
      .map((step) => step.street.trim())
      .find((street) => street.length > 0) ?? shortStreet(destinationLabel),
    input.origin,
  );

  return {
    query,
    destinationLabel,
    headerStreet: header,
    origin: input.origin,
    destination: place.point,
    points: routed.points,
    distanceMeters: routed.distanceMeters,
    durationSeconds: routed.durationSeconds,
    elevationGainMeters: routed.elevationGainMeters,
    elevationLossMeters: routed.elevationLossMeters,
    steps: routed.steps,
  };
}

async function geocodeDestination(query: string): Promise<GeocodedPlace> {
  if (isFreightHomeAddress(query)) {
    return {
      label: FREIGHT_HOME_ADDRESS,
      point: FREIGHT_HOME_POINT,
    };
  }
  for (const candidate of freightGeocodeCandidates(query)) {
    const rows = await nominatim(candidate, 1);
    if (rows[0]) return rows[0];
  }
  const lower = query.trim().toLowerCase();
  if (lower === 'casa') {
    return {
      label: 'Casa',
      point: FREIGHT_HOME_POINT,
    };
  }
  if (lower === 'ceasa') {
    return {
      label: 'Ceasa Curitiba',
      point: { latitude: -25.5529, longitude: -49.3015 },
    };
  }
  if (isJoaoCandidoDestination(lower)) {
    return {
      label: 'Rua João Cândido de Oliveira, 10, Apiaí, SP',
      point: { latitude: -24.49181, longitude: -48.8410208 },
    };
  }
  throw new HttpError(404, 'Endereço não encontrado.');
}

async function nominatim(
  query: string,
  limit: number,
): Promise<GeocodedPlace[]> {
  const url = new URL(NOMINATIM);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('countrycodes', 'br');

  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
  });
  if (!response.ok) {
    throw new HttpError(502, 'Não foi possível localizar o endereço.');
  }
  const rows = (await response.json()) as Array<Record<string, unknown>>;
  return rows.flatMap((row) => {
    const latitude = Number(row.lat);
    const longitude = Number(row.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    return [
      {
        label: String(row.display_name ?? query),
        point: { latitude, longitude },
      },
    ];
  });
}

async function routeWithElevation(
  origin: FreightPoint,
  destination: FreightPoint,
): Promise<{
  points: FreightPoint[];
  distanceMeters: number;
  durationSeconds: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  steps: FreightStep[];
}> {
  const response = await fetch(VALHALLA, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify({
      locations: [
        { lat: origin.latitude, lon: origin.longitude },
        { lat: destination.latitude, lon: destination.longitude },
      ],
      costing: 'auto',
      costing_options: {
        auto: {
          use_hills: 0.5,
        },
      },
      elevation_interval: 30,
      directions_options: {
        units: 'kilometers',
        language: 'pt-BR',
      },
    }),
  });

  if (!response.ok) {
    throw new HttpError(502, 'Não foi possível traçar a rota.');
  }

  const data = (await response.json()) as {
    trip?: {
      status?: number;
      summary?: { length?: number; time?: number };
      legs?: Array<{
        shape?: string;
        elevation?: number[];
        elevation_interval?: number;
        maneuvers?: Array<{
          type?: number;
          street_names?: string[];
          length?: number;
          time?: number;
          begin_shape_index?: number;
        }>;
      }>;
    };
  };

  const trip = data.trip;
  const leg = trip?.legs?.[0];
  if (!trip || trip.status !== 0 || !leg?.shape) {
    throw new HttpError(502, 'Não foi possível traçar a rota.');
  }

  const points = decodePolyline(leg.shape, 6);
  if (points.length < 2) {
    throw new HttpError(502, 'Não foi possível traçar a rota.');
  }

  const elevations = Array.isArray(leg.elevation) ? leg.elevation : [];
  const interval = Number(leg.elevation_interval ?? 30);
  const stats = elevationStats(elevations, interval);
  const distanceMeters = Math.round((trip.summary?.length ?? 0) * 1000);
  const durationSeconds = Math.round((trip.summary?.time ?? 0) + stats.extraSeconds);

  const steps: FreightStep[] = [];
  for (const maneuver of leg.maneuvers ?? []) {
    const index = Math.max(
      0,
      Math.min(points.length - 1, Number(maneuver.begin_shape_index ?? 0)),
    );
    steps.push({
      street: freightLocalStreetName(
        maneuver.street_names?.[0] ?? '',
        points[index] ?? destination,
      ),
      maneuver: maneuverFromValhalla(Number(maneuver.type ?? 0)),
      distanceMeters: Math.round((maneuver.length ?? 0) * 1000),
      location: points[index] ?? destination,
    });
  }

  return {
    points,
    distanceMeters,
    durationSeconds,
    elevationGainMeters: stats.gainMeters,
    elevationLossMeters: stats.lossMeters,
    steps,
  };
}

function readPolylineValue(
  encoded: string,
  startIndex: number,
): { delta: number; nextIndex: number } {
  let index = startIndex;
  let result = 0;
  let shift = 0;
  let byte = 0;
  do {
    byte = encoded.charCodeAt(index) - 63;
    index += 1;
    result |= (byte & 0x1f) << shift;
    shift += 5;
  } while (byte >= 0x20);
  const delta = result & 1 ? ~(result >> 1) : result >> 1;
  return { delta, nextIndex: index };
}

function assertPoint(point: FreightPoint, message: string) {
  if (
    !Number.isFinite(point.latitude) ||
    !Number.isFinite(point.longitude) ||
    Math.abs(point.latitude) > 90 ||
    Math.abs(point.longitude) > 180
  ) {
    throw new HttpError(400, message);
  }
}

function shortStreet(label: string): string {
  const first = label.split(',')[0]?.trim();
  return first || label;
}
