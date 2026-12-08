import { getSetting } from '../db/database.js';

export interface WeatherHourlySlot {
  time: string;
  temp: number;
  precipProb: number;
  icon: string;
  description: string;
}

export interface WeatherDay {
  date: string;
  high: number;
  low: number;
  feelsHigh?: number;
  feelsLow?: number;
  precipProb?: number;
  windMax?: number;
  uvMax?: number;
  sunrise?: string;
  sunset?: string;
  weatherCode: number;
  icon: string;
  description: string;
  hourly?: WeatherHourlySlot[];
}

export interface WeatherData {
  city: string;
  lat: number;
  lon: number;
  temperature: number;
  feelsLike: number;
  humidity?: number;
  windSpeed?: number;
  windDirection?: number;
  precipitation?: number;
  cloudCover?: number;
  weatherCode: number;
  description: string;
  icon: string;
  high: number;
  low: number;
  units: 'fahrenheit' | 'celsius';
  daily: WeatherDay[];
  updatedAt: string;
}

let cachedWeather: { key: string; data: WeatherData; expiresAt: number } | null = null;

function mapWmoCode(code: number): { description: string; icon: string } {
  if (code === 0) return { description: 'Clear Sky', icon: '☀️' };
  if (code === 1) return { description: 'Mainly Clear', icon: '🌤️' };
  if (code === 2) return { description: 'Partly Cloudy', icon: '⛅' };
  if (code === 3) return { description: 'Overcast', icon: '☁️' };
  if (code === 45 || code === 48) return { description: 'Foggy', icon: '🌫️' };
  if (code >= 51 && code <= 57) return { description: 'Drizzle', icon: '🌦️' };
  if (code >= 61 && code <= 67) return { description: 'Rain', icon: '🌧️' };
  if (code >= 71 && code <= 77) return { description: 'Snow', icon: '❄️' };
  if (code >= 80 && code <= 82) return { description: 'Rain Showers', icon: '🌦️' };
  if (code >= 85 && code <= 86) return { description: 'Snow Showers', icon: '🌨️' };
  if (code >= 95) return { description: 'Thunderstorm', icon: '⛈️' };
  return { description: 'Fair', icon: '🌤️' };
}

export async function geocodeCity(query: string) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Geocoding lookup failed');
  const json = (await res.json()) as {
    results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[];
  };
  return (json.results || []).map((r) => ({
    label: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

export async function getWeather(force = false): Promise<WeatherData> {
  const city = getSetting('weather_city', 'Orlando, FL');
  const lat = getSetting('weather_lat', '28.5383');
  const lon = getSetting('weather_lon', '-81.3792');
  const units = (getSetting('weather_units', 'fahrenheit') === 'celsius' ? 'celsius' : 'fahrenheit') as
    | 'fahrenheit'
    | 'celsius';

  const cacheKey = `v2:${lat}:${lon}:${units}`;
  if (!force && cachedWeather && cachedWeather.key === cacheKey && Date.now() < cachedWeather.expiresAt) {
    return cachedWeather.data;
  }

  const windUnit = units === 'celsius' ? 'kmh' : 'mph';
  const precipUnit = units === 'celsius' ? 'mm' : 'inch';
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}` +
    `&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation,cloud_cover,weather_code` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,wind_speed_10m_max,uv_index_max,sunrise,sunset` +
    `&hourly=temperature_2m,precipitation_probability,weather_code` +
    `&temperature_unit=${units}&wind_speed_unit=${windUnit}&precipitation_unit=${precipUnit}&timezone=auto&forecast_days=5`;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Weather API error (${res.status})`);
  const json = (await res.json()) as {
    current: {
      temperature_2m: number;
      apparent_temperature: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
      wind_direction_10m?: number;
      precipitation?: number;
      cloud_cover?: number;
      weather_code: number;
    };
    daily: {
      time: string[];
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      apparent_temperature_max?: number[];
      apparent_temperature_min?: number[];
      precipitation_probability_max?: number[];
      wind_speed_10m_max?: number[];
      uv_index_max?: number[];
      sunrise?: string[];
      sunset?: string[];
    };
    hourly?: {
      time: string[];
      temperature_2m: number[];
      precipitation_probability: number[];
      weather_code: number[];
    };
  };

  const currentInfo = mapWmoCode(json.current.weather_code);
  const hourlyByDate = new Map<string, WeatherHourlySlot[]>();
  if (json.hourly?.time) {
    for (let i = 0; i < json.hourly.time.length; i++) {
      const iso = json.hourly.time[i];
      const hour = Number(iso.slice(11, 13));
      // Pick 3-hour milestones (6am, 9am, 12pm, 3pm, 6pm, 9pm)
      if (![6, 9, 12, 15, 18, 21].includes(hour)) continue;
      const dKey = iso.slice(0, 10);
      const info = mapWmoCode(json.hourly.weather_code[i]);
      if (!hourlyByDate.has(dKey)) hourlyByDate.set(dKey, []);
      const ampm = hour >= 12 ? 'PM' : 'AM';
      const h12 = hour % 12 || 12;
      hourlyByDate.get(dKey)!.push({
        time: `${h12} ${ampm}`,
        temp: Math.round(json.hourly.temperature_2m[i]),
        precipProb: Math.round(json.hourly.precipitation_probability[i] ?? 0),
        icon: info.icon,
        description: info.description,
      });
    }
  }

  const daily: WeatherDay[] = json.daily.time.map((date, idx) => {
    const info = mapWmoCode(json.daily.weather_code[idx]);
    return {
      date,
      high: Math.round(json.daily.temperature_2m_max[idx]),
      low: Math.round(json.daily.temperature_2m_min[idx]),
      feelsHigh:
        json.daily.apparent_temperature_max?.[idx] !== undefined
          ? Math.round(json.daily.apparent_temperature_max[idx])
          : undefined,
      feelsLow:
        json.daily.apparent_temperature_min?.[idx] !== undefined
          ? Math.round(json.daily.apparent_temperature_min[idx])
          : undefined,
      precipProb:
        json.daily.precipitation_probability_max?.[idx] !== undefined
          ? Math.round(json.daily.precipitation_probability_max[idx])
          : undefined,
      windMax:
        json.daily.wind_speed_10m_max?.[idx] !== undefined
          ? Math.round(json.daily.wind_speed_10m_max[idx])
          : undefined,
      uvMax:
        json.daily.uv_index_max?.[idx] !== undefined
          ? Math.round(json.daily.uv_index_max[idx] * 10) / 10
          : undefined,
      sunrise: json.daily.sunrise?.[idx],
      sunset: json.daily.sunset?.[idx],
      weatherCode: json.daily.weather_code[idx],
      icon: info.icon,
      description: info.description,
      hourly: hourlyByDate.get(date) || [],
    };
  });

  const data: WeatherData = {
    city,
    lat: Number(lat),
    lon: Number(lon),
    temperature: Math.round(json.current.temperature_2m),
    feelsLike: Math.round(json.current.apparent_temperature),
    humidity:
      json.current.relative_humidity_2m !== undefined ? Math.round(json.current.relative_humidity_2m) : undefined,
    windSpeed: json.current.wind_speed_10m !== undefined ? Math.round(json.current.wind_speed_10m) : undefined,
    windDirection:
      json.current.wind_direction_10m !== undefined ? Math.round(json.current.wind_direction_10m) : undefined,
    precipitation: json.current.precipitation,
    cloudCover: json.current.cloud_cover !== undefined ? Math.round(json.current.cloud_cover) : undefined,
    weatherCode: json.current.weather_code,
    description: currentInfo.description,
    icon: currentInfo.icon,
    high: daily[0]?.high ?? Math.round(json.current.temperature_2m),
    low: daily[0]?.low ?? Math.round(json.current.temperature_2m),
    units,
    daily,
    updatedAt: new Date().toISOString(),
  };

  cachedWeather = { key: cacheKey, data, expiresAt: Date.now() + 15 * 60 * 1000 };
  return data;
}
