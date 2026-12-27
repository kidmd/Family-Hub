import React from 'react';
import { X } from 'lucide-react';
import { WeatherData } from '../types';

interface Props {
  weather: WeatherData;
  fallbackLat: number;
  fallbackLon: number;
  onClose: () => void;
}

function compassDirection(deg?: number): string {
  if (deg === undefined || Number.isNaN(deg)) return '';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(((deg % 360) / 45)) % 8];
}

export const CurrentWeatherModal: React.FC<Props> = ({ weather, fallbackLat, fallbackLon, onClose }) => {
  const lat = weather.lat ?? fallbackLat;
  const lon = weather.lon ?? fallbackLon;
  const isCelsius = weather.units === 'celsius';
  const unitChar = isCelsius ? 'C' : 'F';
  const windUnit = isCelsius ? 'km/h' : 'mph';
  const precipUnit = isCelsius ? 'mm' : 'in';
  const today = weather.daily[0];
  const windDir = compassDirection(weather.windDirection);

  const radarUrl =
    `https://embed.windy.com/embed.html?type=map&location=coordinates` +
    `&metricRain=${isCelsius ? 'mm' : 'in'}&metricTemp=${encodeURIComponent(`°${unitChar}`)}` +
    `&metricWind=${encodeURIComponent(windUnit)}&zoom=7&overlay=radar&product=radar&level=surface` +
    `&lat=${lat}&lon=${lon}`;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal stack" style={{ maxWidth: 640, width: '94vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', textTransform: 'uppercase' }}>
              {weather.city}
            </div>
            <h3 style={{ margin: '2px 0 0', fontFamily: 'var(--font-display)', fontSize: 24 }}>
              Current Weather & Radar
            </h3>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close weather modal">
            <X size={16} />
          </button>
        </div>

        {/* Current Conditions Hero */}
        <div
          className="row"
          style={{
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderRadius: 16,
            background: 'var(--surface-alt)',
            border: '1.5px solid var(--border)',
          }}
        >
          <div className="row" style={{ gap: 14 }}>
            <span style={{ fontSize: 46 }}>{weather.icon}</span>
            <div>
              <div style={{ fontSize: 20, fontWeight: 700 }}>{weather.description}</div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                Feels like {weather.feelsLike}°{unitChar}
                {weather.updatedAt && (
                  <> · Updated {new Date(weather.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</>
                )}
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: 34, fontWeight: 700 }}>
              {weather.temperature}°{unitChar}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 700 }}>
              High {weather.high}° · Low {weather.low}°
            </div>
          </div>
        </div>

        {/* Extra Current Metrics */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: 10 }}>
          <div className="card" style={{ padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              💨 Wind
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {weather.windSpeed !== undefined ? `${weather.windSpeed} ${windUnit}` : '—'}
              {windDir ? ` ${windDir}` : ''}
            </div>
          </div>

          <div className="card" style={{ padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              💧 Humidity
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {weather.humidity !== undefined ? `${weather.humidity}%` : '—'}
            </div>
          </div>

          <div className="card" style={{ padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              🌧️ Precipitation
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {weather.precipitation !== undefined
                ? `${weather.precipitation} ${precipUnit}`
                : today?.precipProb !== undefined
                  ? `${today.precipProb}%`
                  : '—'}
            </div>
          </div>

          <div className="card" style={{ padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
              ☁️ Cloud Cover
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>
              {weather.cloudCover !== undefined ? `${weather.cloudCover}%` : '—'}
            </div>
          </div>
        </div>

        {/* Live Radar */}
        <div className="stack" style={{ gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
            📡 Live Weather Radar
          </div>
          <div
            style={{
              width: '100%',
              height: 300,
              borderRadius: 14,
              overflow: 'hidden',
              border: '1.5px solid var(--border)',
              background: 'var(--bg)',
            }}
          >
            <iframe
              title="Live Weather Radar"
              src={radarUrl}
              sandbox="allow-scripts allow-same-origin"
              allow="fullscreen 'none'"
              style={{ width: '100%', height: '100%', border: 'none' }}
              loading="lazy"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
