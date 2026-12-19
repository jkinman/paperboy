/**
 * The weather widget (web/SPEC.md → v1 sources and widgets → Weather +
 * precipitation; ticket #20).
 *
 * It is a pure `(data, size) → JSX` function of the stored weather source: the
 * location, the current conditions and today's high and low, plus a 24-hour
 * precipitation chart drawn as inline SVG with one chance bar per hour. It
 * never fetches and never reads the clock.
 *
 * The chart is its own widget so the layout can mark it `dither` (a chart)
 * while the words stay `threshold` (crisp text), as web/SPEC.md → Frame
 * renderer requires.
 */

import { isWeatherData, type WeatherData } from '../../sources/weather';
import type { Widget, WidgetData, WidgetSize } from '../types';

/** Reads the stored weather source out of the frame's widget data, or null. */
export function weatherFrom(data: WidgetData): WeatherData | null {
  const sources = data.sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const weather = (sources as Record<string, unknown>).weather;
  return isWeatherData(weather) ? weather : null;
}

/** How much of a full weather panel the conditions words take. */
const CONDITIONS_HEIGHT = 170;

/**
 * The words: where, now, today. Kept `threshold` for crisp text.
 *
 * This is the top half of the weather layout; the Weather widget below composes
 * it with the precipitation chart, while the fixed weather layout renders the
 * two halves as separate instances so the chart region can be dithered.
 */
export const weatherConditionsWidget: Widget = (data) => {
  const weather = weatherFrom(data);
  if (weather === null) {
    return <Placeholder />;
  }
  return <Conditions weather={weather} />;
};

/**
 * The whole weather panel: current conditions above the 24-hour precipitation
 * chart, so adding Weather to a layout shows the complete forecast. A box too
 * short for the chart falls back to the conditions words alone.
 */
export const weatherWidget: Widget = (data, size) => {
  const weather = weatherFrom(data);
  if (weather === null) {
    return <Placeholder />;
  }
  const chartHeight = size.height - CONDITIONS_HEIGHT;
  if (chartHeight < 140) {
    return <Conditions weather={weather} />;
  }
  return (
    <div style={columnFrame}>
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: CONDITIONS_HEIGHT,
          flexShrink: 0,
        }}
      >
        <Conditions weather={weather} />
      </div>
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: chartHeight,
        }}
      >
        <Precipitation
          weather={weather}
          size={{ width: size.width, height: chartHeight }}
        />
      </div>
    </div>
  );
};

function Conditions({ weather }: { weather: WeatherData }) {
  const unit = weather.units.temperature;
  return (
    <div style={conditions}>
      <div style={spreadBaseline}>
        <div style={{ fontSize: 32, fontWeight: 600 }}>{weather.location}</div>
        <div style={{ fontSize: 26 }}>{weather.current.condition}</div>
      </div>
      <div style={{ ...spreadEnd, flexGrow: 1 }}>
        <div style={{ fontSize: 92, fontWeight: 600, lineHeight: 1 }}>
          {Math.round(weather.current.temperature)}
          {unit}
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-end',
            gap: 6,
            paddingBottom: 6,
          }}
        >
          <div style={{ fontSize: 27 }}>H {Math.round(weather.today.high)}{unit}</div>
          <div style={{ fontSize: 27 }}>L {Math.round(weather.today.low)}{unit}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * The 24-hour precipitation chart: one grey bar per hour for the chance of
 * rain, scaled 0–100%. Kept `dither`.
 */
export const weatherPrecipitationWidget: Widget = (data, size) => {
  const weather = weatherFrom(data);
  if (weather === null) {
    return <Placeholder />;
  }
  return <Precipitation weather={weather} size={size} />;
};

/** Vertical padding of the chart widget; the chart height is measured against it. */
const CHART_PAD_Y = 16;
const CHART_PAD_X = 28;
const TITLE_HEIGHT = 34;
const LABEL_HEIGHT = 44;

function Precipitation({ weather, size }: { weather: WeatherData; size: WidgetSize }) {
  const hours = weather.hours;
  const contentWidth = size.width - CHART_PAD_X * 2;
  const chartHeight = Math.max(
    40,
    size.height - CHART_PAD_Y * 2 - TITLE_HEIGHT - LABEL_HEIGHT,
  );
  const columnWidth = contentWidth / Math.max(1, hours.length);
  const chanceBar = Math.min(18, columnWidth * 0.56);
  const dry = hours.every((hour) => hour.probability === 0);

  return (
    <div style={chartFrame}>
      <div style={{ ...spreadBaseline, height: TITLE_HEIGHT }}>
        <div style={{ fontSize: 26, fontWeight: 600 }}>
          Precipitation · next 24 hours
        </div>
        <div style={{ fontSize: 19, color: '#3a3a3a' }}>
          chance of precipitation (%)
        </div>
      </div>
      <div style={{ position: 'relative', display: 'flex' }}>
        <svg
          width={contentWidth}
          height={chartHeight}
          viewBox={`0 0 ${contentWidth} ${chartHeight}`}
          xmlns="http://www.w3.org/2000/svg"
        >
          {hours.map((hour, index) => {
            const center = index * columnWidth + columnWidth / 2;
            const chanceHeight = (hour.probability / 100) * chartHeight;
            return (
              <rect
                key={hour.time}
                x={center - chanceBar / 2}
                y={chartHeight - chanceHeight}
                width={chanceBar}
                height={chanceHeight}
                fill="#b4b4b4"
              />
            );
          })}
          <line
            x1={0}
            y1={chartHeight - 0.5}
            x2={contentWidth}
            y2={chartHeight - 0.5}
            stroke="#000000"
            strokeWidth={1}
          />
        </svg>
        {dry ? (
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: contentWidth,
              height: chartHeight,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ fontSize: 30, fontWeight: 600 }}>No rain expected</div>
          </div>
        ) : null}
      </div>
      <div style={{ display: 'flex', height: LABEL_HEIGHT }}>
        {hours.map((hour) => (
          <div
            key={hour.time}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              width: columnWidth,
            }}
          >
            <div style={{ fontSize: 16 }}>{hourLabel(hour.time)}</div>
            <div style={{ fontSize: 12, color: '#333333' }}>
              {hour.probability > 0 ? `${Math.round(hour.probability)}%` : ''}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** `2026-12-18T22:00` → `22`, the hour of the day. */
function hourLabel(time: string): string {
  return time.slice(11, 13);
}

function Placeholder() {
  return (
    <div style={{ ...columnFrame, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
      <div style={{ fontSize: 40, fontWeight: 600 }}>weather</div>
      <div style={{ fontSize: 24, color: '#3a3a3a' }}>no forecast yet</div>
    </div>
  );
}

const columnFrame = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  boxSizing: 'border-box',
  color: '#000000',
} as const;

/** The conditions words: padded so its rows fit the 800x170 box exactly. */
const conditions = {
  ...columnFrame,
  padding: '18px 30px',
} as const;

/** The chart: its own padding, matched by {@link CHART_PAD_Y}. */
const chartFrame = {
  ...columnFrame,
  padding: `${CHART_PAD_Y}px ${CHART_PAD_X}px`,
} as const;

const spreadBaseline = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'baseline',
} as const;

const spreadEnd = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'flex-end',
} as const;
