/**
 * The weather widget (web/SPEC.md → v1 sources and widgets → Weather +
 * precipitation; ticket #20).
 *
 * It is a pure `(data, size, settings) → JSX` function of the stored weather
 * source: the location, an optional condition icon, current conditions and
 * today's high and low, plus an optional 24-hour precipitation chart drawn as
 * inline SVG (bars or a line). It never fetches and never reads the clock.
 *
 * The widget reports its own quantise regions so the chart can dither while
 * the words stay `threshold` (crisp text), as web/SPEC.md → Frame renderer
 * requires.
 */

import { isWeatherData, type WeatherData } from '../../sources/weather';
import type { QuantiseRegion } from '../quantise';
import type { Widget, WidgetBox, WidgetData, WidgetSize } from '../types';
import {
  readWeatherSettings,
  type PrecipitationStyle,
  type ResolvedWeatherSettings,
} from '../widget-settings';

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
/** The smallest chart worth drawing under the conditions words. */
const MIN_CHART_HEIGHT = 140;

interface WeatherPlan {
  readonly settings: ResolvedWeatherSettings;
  readonly showConditions: boolean;
  readonly showChart: boolean;
  readonly chartHeight: number;
}

/** Decides which sections fit in `size`, shared by rendering and quantising. */
function planWeather(
  size: WidgetSize,
  rawSettings: Readonly<Record<string, unknown>> | undefined,
): WeatherPlan {
  const settings = readWeatherSettings(rawSettings);
  const showConditions =
    settings.showLocation ||
    settings.showIcon ||
    settings.showCondition ||
    settings.showTemperature ||
    settings.showHighLow;
  const stackedChartHeight = size.height - CONDITIONS_HEIGHT;
  const showChart =
    settings.showPrecipitation &&
    (!showConditions || stackedChartHeight >= MIN_CHART_HEIGHT);
  return {
    settings,
    showConditions,
    showChart,
    chartHeight: showChart
      ? showConditions
        ? stackedChartHeight
        : size.height
      : 0,
  };
}

/**
 * The Weather widget's quantise regions: conditions crisp, chart dithered.
 * Mirrors {@link planWeather} so the pixel split always matches what is drawn.
 */
export function weatherQuantiseRegions(
  box: WidgetBox,
  settings: Readonly<Record<string, unknown>> | undefined,
): readonly QuantiseRegion[] {
  const plan = planWeather({ width: box.w, height: box.h }, settings);
  if (plan.showConditions && plan.showChart) {
    return [
      { ...box, h: CONDITIONS_HEIGHT, mode: 'threshold' },
      {
        x: box.x,
        y: box.y + CONDITIONS_HEIGHT,
        w: box.w,
        h: box.h - CONDITIONS_HEIGHT,
        mode: 'dither',
      },
    ];
  }
  return [{ ...box, mode: plan.showChart ? 'dither' : 'threshold' }];
}

/**
 * The configurable weather widget: any mix of location, icon, condition text,
 * current temperature, high/low and the 24-hour precipitation chart.
 */
export const weatherWidget: Widget = (data, size, settings) => {
  const weather = weatherFrom(data);
  if (weather === null) {
    return <Placeholder />;
  }
  const plan = planWeather(size, settings);
  const conditions = plan.showConditions ? (
    <Conditions
      weather={weather}
      settings={plan.settings}
      size={size}
    />
  ) : null;
  if (plan.showConditions && plan.showChart) {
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
          {conditions}
        </div>
        <div
          style={{
            display: 'flex',
            width: '100%',
            height: plan.chartHeight,
          }}
        >
          <Precipitation
            weather={weather}
            size={{ width: size.width, height: plan.chartHeight }}
            style={plan.settings.precipitationStyle}
          />
        </div>
      </div>
    );
  }
  if (plan.showChart) {
    return (
      <Precipitation
        weather={weather}
        size={size}
        style={plan.settings.precipitationStyle}
      />
    );
  }
  if (plan.showConditions) {
    return conditions;
  }
  return <div style={columnFrame} />;
};

function Conditions({
  weather,
  settings,
  size,
}: {
  weather: WeatherData;
  settings: ResolvedWeatherSettings;
  size: WidgetSize;
}) {
  const unit = weather.units.temperature;
  const showTop = settings.showLocation || settings.showCondition;
  const iconSize = size.width >= 700 ? 84 : 60;
  return (
    <div style={conditions}>
      {showTop ? (
        <div style={spreadBaseline}>
          <div style={{ fontSize: 32, fontWeight: 600 }}>
            {settings.showLocation ? weather.location : ''}
          </div>
          <div style={{ fontSize: 26 }}>
            {settings.showCondition ? weather.current.condition : ''}
          </div>
        </div>
      ) : null}
      <div style={{ ...spreadEnd, flexGrow: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {settings.showIcon ? (
            <WeatherIcon code={weather.current.code} size={iconSize} />
          ) : null}
          {settings.showTemperature ? (
            <div style={{ fontSize: 92, fontWeight: 600, lineHeight: 1 }}>
              {Math.round(weather.current.temperature)}
              {unit}
            </div>
          ) : null}
        </div>
        {settings.showHighLow ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: 6,
              paddingBottom: 6,
            }}
          >
            <div style={{ fontSize: 27 }}>
              H {Math.round(weather.today.high)}
              {unit}
            </div>
            <div style={{ fontSize: 27 }}>
              L {Math.round(weather.today.low)}
              {unit}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

type IconKind = 'sun' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';

/** WMO weather code → which simple line icon to draw. */
function iconKind(code: number): IconKind {
  if (code === 0 || code === 1) {
    return 'sun';
  }
  if (code === 2) {
    return 'partly';
  }
  if (code === 3) {
    return 'cloud';
  }
  if (code === 45 || code === 48) {
    return 'fog';
  }
  if (
    (code >= 51 && code <= 57) ||
    (code >= 61 && code <= 67) ||
    (code >= 80 && code <= 82)
  ) {
    return 'rain';
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return 'snow';
  }
  if (code >= 95) {
    return 'storm';
  }
  return 'cloud';
}

/** A simple monochrome weather icon for the current condition code. */
function WeatherIcon({ code, size }: { code: number; size: number }) {
  const kind = iconKind(code);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      xmlns="http://www.w3.org/2000/svg"
    >
      {kind === 'sun' ? (
        <Sun cx={40} cy={40} r={16} />
      ) : kind === 'partly' ? (
        <>
          <Sun cx={52} cy={24} r={10} />
          <Cloud />
        </>
      ) : kind === 'cloud' ? (
        <Cloud />
      ) : kind === 'fog' ? (
        <>
          <Cloud />
          <line x1={18} y1={66} x2={62} y2={66} stroke="#000000" strokeWidth={3} />
          <line x1={24} y1={73} x2={56} y2={73} stroke="#000000" strokeWidth={3} />
        </>
      ) : kind === 'rain' ? (
        <>
          <Cloud />
          <line x1={28} y1={63} x2={24} y2={73} stroke="#000000" strokeWidth={3} />
          <line x1={42} y1={63} x2={38} y2={73} stroke="#000000" strokeWidth={3} />
          <line x1={56} y1={63} x2={52} y2={73} stroke="#000000" strokeWidth={3} />
        </>
      ) : kind === 'snow' ? (
        <>
          <Cloud />
          <SnowMark x={28} y={68} />
          <SnowMark x={44} y={68} />
          <SnowMark x={58} y={68} />
        </>
      ) : (
        <>
          <Cloud />
          <polygon
            points="44,56 30,71 39,71 35,80 52,64 42,64 47,56"
            fill="#000000"
          />
        </>
      )}
    </svg>
  );
}

function Sun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const rays: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.7, 0.7],
    [-0.7, 0.7],
    [0.7, -0.7],
    [-0.7, -0.7],
  ];
  return (
    <>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="#b4b4b4"
        stroke="#000000"
        strokeWidth={3}
      />
      {rays.map(([dx, dy]) => (
        <line
          key={`${dx}-${dy}`}
          x1={cx + dx * (r + 4)}
          y1={cy + dy * (r + 4)}
          x2={cx + dx * (r + 11)}
          y2={cy + dy * (r + 11)}
          stroke="#000000"
          strokeWidth={3}
          strokeLinecap="round"
        />
      ))}
    </>
  );
}

function Cloud() {
  return (
    <path
      d="M24 58 H58 C66 58 70 52 70 45 C70 37 63 32 56 33 C53 22 41 17 31 21 C22 25 18 34 20 42 C13 43 10 49 12 54 C14 58 19 58 24 58 Z"
      fill="#b4b4b4"
      stroke="#000000"
      strokeWidth={3}
      strokeLinejoin="round"
    />
  );
}

function SnowMark({ x, y }: { x: number; y: number }) {
  return (
    <>
      <line x1={x - 4} y1={y - 4} x2={x + 4} y2={y + 4} stroke="#000000" strokeWidth={2} />
      <line x1={x - 4} y1={y + 4} x2={x + 4} y2={y - 4} stroke="#000000" strokeWidth={2} />
      <line x1={x} y1={y - 5} x2={x} y2={y + 5} stroke="#000000" strokeWidth={2} />
    </>
  );
}

const CHART_PAD_Y = 16;
const CHART_PAD_X = 28;

function Precipitation({
  weather,
  size,
  style,
}: {
  weather: WeatherData;
  size: WidgetSize;
  style: PrecipitationStyle;
}) {
  const hours = weather.hours;
  const contentWidth = size.width - CHART_PAD_X * 2;
  const chartHeight = Math.max(40, size.height - CHART_PAD_Y * 2);
  const columnWidth = contentWidth / Math.max(1, hours.length);
  const chanceBar = Math.min(18, columnWidth * 0.56);
  const dry = hours.every((hour) => hour.probability === 0);
  const linePoints = hours
    .map((hour, index) => {
      const center = index * columnWidth + columnWidth / 2;
      const chanceHeight = (hour.probability / 100) * chartHeight;
      return `${center},${chartHeight - chanceHeight}`;
    })
    .join(' ');
  const curveTop = 2;
  const curveSpan = chartHeight - curveTop;
  const smoothed = smoothChances(hours.map((hour) => hour.probability));
  const curvePoints = smoothed.map((chance, index): Point => ({
    x: smoothed.length > 1 ? (index / (smoothed.length - 1)) * contentWidth : contentWidth / 2,
    y: curveTop + curveSpan - (chance / 100) * curveSpan,
  }));

  return (
    <div style={chartFrame}>
      <div style={{ position: 'relative', display: 'flex' }}>
        <svg
          width={contentWidth}
          height={chartHeight}
          viewBox={`0 0 ${contentWidth} ${chartHeight}`}
          xmlns="http://www.w3.org/2000/svg"
        >
          {style === 'curve' ? (
            <path
              d={curveArea(curvePoints, chartHeight)}
              fill="#b4b4b4"
              stroke="none"
            />
          ) : null}
          {style === 'curve' ? (
            <path
              d={curveStroke(curvePoints)}
              fill="none"
              stroke="#000000"
              strokeWidth={3}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : style === 'line' ? (
            <polyline
              points={linePoints}
              fill="none"
              stroke="#000000"
              strokeWidth={3}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : (
            hours.map((hour, index) => {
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
            })
          )}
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
    </div>
  );
}

interface Point {
  readonly x: number;
  readonly y: number;
}

const SMOOTHING_SIGMA = 1.4;

function smoothChances(chances: readonly number[]): number[] {
  const reach = Math.ceil(SMOOTHING_SIGMA * 3);
  return chances.map((_, index) => {
    let total = 0;
    let weights = 0;
    for (let offset = -reach; offset <= reach; offset += 1) {
      const neighbour = chances[index + offset];
      if (neighbour === undefined) {
        continue;
      }
      const weight = Math.exp(-(offset * offset) / (2 * SMOOTHING_SIGMA * SMOOTHING_SIGMA));
      total += neighbour * weight;
      weights += weight;
    }
    return total / weights;
  });
}

function monotoneSlopes(points: readonly Point[]): number[] {
  const n = points.length;
  const secants: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    secants.push(
      (points[i + 1].y - points[i].y) / (points[i + 1].x - points[i].x),
    );
  }
  const slopes: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (i === 0) {
      slopes.push(secants[0] ?? 0);
    } else if (i === n - 1) {
      slopes.push(secants[n - 2]);
    } else if (secants[i - 1] * secants[i] <= 0) {
      slopes.push(0);
    } else {
      slopes.push((secants[i - 1] + secants[i]) / 2);
    }
  }
  for (let i = 0; i < n - 1; i += 1) {
    if (secants[i] === 0) {
      slopes[i] = 0;
      slopes[i + 1] = 0;
      continue;
    }
    const a = slopes[i] / secants[i];
    const b = slopes[i + 1] / secants[i];
    const length = a * a + b * b;
    if (length > 9) {
      const scale = 3 / Math.sqrt(length);
      slopes[i] = scale * a * secants[i];
      slopes[i + 1] = scale * b * secants[i];
    }
  }
  return slopes;
}

function curveSegments(points: readonly Point[]): string {
  const slopes = monotoneSlopes(points);
  let d = '';
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const third = (p1.x - p0.x) / 3;
    d += ` C${p0.x + third},${p0.y + slopes[i] * third} ${p1.x - third},${p1.y - slopes[i + 1] * third} ${p1.x},${p1.y}`;
  }
  return d;
}

function curveStroke(points: readonly Point[]): string {
  if (points.length === 0) {
    return '';
  }
  return `M${points[0].x},${points[0].y}${curveSegments(points)}`;
}

function curveArea(points: readonly Point[], baseline: number): string {
  if (points.length === 0) {
    return '';
  }
  const first = points[0];
  const last = points[points.length - 1];
  return `M${first.x},${baseline} L${first.x},${first.y}${curveSegments(points)} L${last.x},${baseline} Z`;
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
