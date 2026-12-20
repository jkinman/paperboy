import { isWeatherData, type WeatherData, type WeatherHour } from '../../sources/weather';
import type { Widget, WidgetData, WidgetSize } from '../types';
import {
  readWeatherSettings,
  type PrecipitationStyle,
  type ResolvedWeatherSettings,
} from '../widget-settings';
import { DARK, DISPLAY, ellipsis, EmptyPanel, gutter, INK, LIGHT, Panel, SectionLabel } from './kit';

const BODY_PAD_Y = 10;
const WET = 60;

export function weatherFrom(data: WidgetData): WeatherData | null {
  const sources = data.sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const weather = (sources as Record<string, unknown>).weather;
  return isWeatherData(weather) ? weather : null;
}

export const weatherWidget: Widget = (data, size, rawSettings) => {
  const weather = weatherFrom(data);
  if (weather === null) {
    return <EmptyPanel label="Weather" message="No forecast yet" size={size} />;
  }
  const settings = readWeatherSettings(rawSettings);
  const hasConditions =
    settings.showIcon ||
    settings.showCondition ||
    settings.showTemperature ||
    settings.showHighLow;
  const innerWidth = size.width - gutter(size) * 2;
  const innerHeight = size.height - 30 - BODY_PAD_Y * 2;
  const short = size.height <= 160;
  const sideBySide = hasConditions && settings.showPrecipitation && short && size.width >= 600;
  const showChart = settings.showPrecipitation && (!hasConditions || !short || sideBySide);
  const conditionsHeight = !hasConditions
    ? 0
    : sideBySide || !showChart
      ? innerHeight
      : size.width <= 200
        ? 116
        : size.height >= 480
          ? 132
          : 104;
  const conditionsWidth = sideBySide ? Math.round(innerWidth * 0.46) : innerWidth;
  const chartWidth = sideBySide ? innerWidth - conditionsWidth - 20 : innerWidth;
  const chartHeight = sideBySide ? innerHeight : innerHeight - conditionsHeight - (hasConditions ? 10 : 0);

  return (
    <Panel
      label="Weather"
      meta={settings.showLocation ? weather.location : null}
      size={size}
      padding={`${BODY_PAD_Y}px ${gutter(size)}px`}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: sideBySide ? 'row' : 'column',
          gap: sideBySide ? 20 : 10,
          flexGrow: 1,
        }}
      >
        {hasConditions ? (
          <Conditions
            weather={weather}
            settings={settings}
            width={conditionsWidth}
            height={conditionsHeight}
            size={size}
          />
        ) : null}
        {showChart ? (
          <RainChart
            hours={weather.hours}
            width={chartWidth}
            height={chartHeight}
            style={settings.precipitationStyle}
          />
        ) : null}
      </div>
    </Panel>
  );
};

function Conditions({
  weather,
  settings,
  width,
  height,
  size,
}: {
  weather: WeatherData;
  settings: ResolvedWeatherSettings;
  width: number;
  height: number;
  size: WidgetSize;
}) {
  const narrow = width < 300;
  const temperatureSize = Math.min(narrow ? 60 : 104, Math.round(height * (narrow ? 0.5 : 0.86)));
  const iconSize = Math.round(temperatureSize * (narrow ? 0.7 : 0.78));
  const temperature = settings.showTemperature ? (
    <span
      style={{
        fontFamily: DISPLAY,
        fontWeight: 900,
        fontSize: temperatureSize,
        lineHeight: 1,
        letterSpacing: -temperatureSize * 0.04,
      }}
    >
      {Math.round(weather.current.temperature)}°
    </span>
  ) : null;
  const icon = settings.showIcon ? <WeatherIcon code={weather.current.code} size={iconSize} /> : null;
  const highLow = settings.showHighLow ? (
    <span style={{ fontSize: narrow ? 16 : 20, fontWeight: 800, whiteSpace: 'nowrap' }}>
      ↑{Math.round(weather.today.high)}°  ↓{Math.round(weather.today.low)}°
    </span>
  ) : null;
  const condition = settings.showCondition ? (
    <span
      style={{
        ...ellipsis,
        fontSize: narrow ? 15 : size.height >= 480 ? 22 : 19,
        fontWeight: 600,
        maxWidth: narrow ? width : Math.round(width * 0.45),
      }}
    >
      {weather.current.condition}
    </span>
  ) : null;

  if (narrow) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', width, height, flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {icon}
          {temperature}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 4 }}>
          {condition}
          {highLow}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', width, height, flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {icon}
        {temperature}
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: 2,
          marginLeft: 'auto',
        }}
      >
        {condition}
        {highLow}
      </div>
    </div>
  );
}

function RainChart({
  hours: allHours,
  width,
  height,
  style,
}: {
  hours: readonly WeatherHour[];
  width: number;
  height: number;
  style: PrecipitationStyle;
}) {
  const hours = width <= 400 ? allHours.slice(0, 12) : allHours;
  const peak = hours.reduce<WeatherHour | null>(
    (best, hour) => (best === null || hour.probability > best.probability ? hour : best),
    null,
  );
  const dry = peak === null || peak.probability === 0;
  const labelHeight = 16;
  const titleHeight = 18;
  const plotHeight = Math.max(16, height - labelHeight - titleHeight - 4);
  const column = width / Math.max(1, hours.length);
  const perLabel = [1, 2, 3, 4, 6].find((step) => step * column >= 56) ?? 6;
  const y = (probability: number) => plotHeight - (probability / 100) * (plotHeight - 2);
  const points = hours.map((hour, index) => ({
    x: index * column + column / 2,
    y: y(hour.probability),
  }));
  const curve = smoothCurve(points, 0, plotHeight);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width, height, flexShrink: 0 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          height: titleHeight,
        }}
      >
        <SectionLabel>Chance of rain</SectionLabel>
        {dry || width < 300 ? null : (
          <span style={{ fontSize: 12, fontWeight: 600, color: DARK }}>
            peak {peak!.probability}% at {hourOf(peak!.time)}:00
          </span>
        )}
      </div>
      {dry ? (
        <div
          style={{
            display: 'flex',
            flexGrow: 1,
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: width <= 200 ? 15 : 20,
            fontWeight: 800,
            borderBottom: `2px solid ${INK}`,
          }}
        >
          No rain expected
        </div>
      ) : (
        <svg
          width={width}
          height={plotHeight + 4}
          viewBox={`0 0 ${width} ${plotHeight + 4}`}
          xmlns="http://www.w3.org/2000/svg"
          style={{ marginTop: 4 }}
        >
          <line
            x1={0}
            y1={y(50)}
            x2={width}
            y2={y(50)}
            stroke={LIGHT}
            strokeWidth={1}
            strokeDasharray="3 5"
          />
          {style === 'bars'
            ? hours.map((hour, index) => {
                const top = y(hour.probability);
                const gap = column >= 12 ? 3 : 1;
                return (
                  <rect
                    key={hour.time}
                    x={index * column + gap / 2}
                    y={top}
                    width={Math.max(1, column - gap)}
                    height={Math.max(0, plotHeight - top)}
                    fill={hour.probability >= WET ? INK : LIGHT}
                  />
                );
              })
            : null}
          {style === 'curve' && points.length > 0 ? (
            <path
              d={`M${points[0]!.x},${plotHeight} L${points[0]!.x},${points[0]!.y}${curve} L${points[points.length - 1]!.x},${plotHeight} Z`}
              fill={LIGHT}
              stroke="none"
            />
          ) : null}
          {style !== 'bars' && points.length > 0 ? (
            <path
              d={`M${points[0]!.x},${points[0]!.y}${style === 'curve' ? curve : points.slice(1).map((p) => ` L${p.x},${p.y}`).join('')}`}
              fill="none"
              stroke={INK}
              strokeWidth={3}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
          <line x1={0} y1={plotHeight + 1} x2={width} y2={plotHeight + 1} stroke={INK} strokeWidth={2} />
        </svg>
      )}
      <div style={{ display: 'flex', position: 'relative', width, height: labelHeight }}>
        {hours.map((hour, index) =>
          index % perLabel === 0 ? (
            <span
              key={hour.time}
              style={{
                display: 'flex',
                position: 'absolute',
                top: 2,
                left: Math.min(width - 16, Math.max(0, index * column + column / 2 - 8)),
                fontSize: 12,
                fontWeight: 600,
                color: index === 0 ? INK : DARK,
              }}
            >
              {hourOf(hour.time)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function hourOf(time: string): string {
  return time.slice(11, 13);
}

interface Point {
  readonly x: number;
  readonly y: number;
}

function smoothCurve(points: readonly Point[], top: number, bottom: number): string {
  const clampY = (value: number) => Math.min(bottom, Math.max(top, value));
  let d = '';
  for (let i = 0; i < points.length - 1; i += 1) {
    const before = points[Math.max(0, i - 1)]!;
    const from = points[i]!;
    const to = points[i + 1]!;
    const after = points[Math.min(points.length - 1, i + 2)]!;
    const c1x = from.x + (to.x - before.x) / 6;
    const c1y = clampY(from.y + (to.y - before.y) / 6);
    const c2x = to.x - (after.x - from.x) / 6;
    const c2y = clampY(to.y - (after.y - from.y) / 6);
    d += ` C${c1x},${c1y} ${c2x},${c2y} ${to.x},${to.y}`;
  }
  return d;
}

type IconKind = 'sun' | 'partly' | 'cloud' | 'fog' | 'rain' | 'snow' | 'storm';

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
          <line x1={18} y1={66} x2={62} y2={66} stroke={INK} strokeWidth={3} />
          <line x1={24} y1={73} x2={56} y2={73} stroke={INK} strokeWidth={3} />
        </>
      ) : kind === 'rain' ? (
        <>
          <Cloud />
          <line x1={28} y1={63} x2={24} y2={73} stroke={INK} strokeWidth={3} />
          <line x1={42} y1={63} x2={38} y2={73} stroke={INK} strokeWidth={3} />
          <line x1={56} y1={63} x2={52} y2={73} stroke={INK} strokeWidth={3} />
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
            fill={INK}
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
        fill={LIGHT}
        stroke={INK}
        strokeWidth={3}
      />
      {rays.map(([dx, dy]) => (
        <line
          key={`${dx}-${dy}`}
          x1={cx + dx * (r + 4)}
          y1={cy + dy * (r + 4)}
          x2={cx + dx * (r + 11)}
          y2={cy + dy * (r + 11)}
          stroke={INK}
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
      fill={LIGHT}
      stroke={INK}
      strokeWidth={3}
      strokeLinejoin="round"
    />
  );
}

function SnowMark({ x, y }: { x: number; y: number }) {
  return (
    <>
      <line x1={x - 4} y1={y - 4} x2={x + 4} y2={y + 4} stroke={INK} strokeWidth={2} />
      <line x1={x - 4} y1={y + 4} x2={x + 4} y2={y - 4} stroke={INK} strokeWidth={2} />
      <line x1={x} y1={y - 5} x2={x} y2={y + 5} stroke={INK} strokeWidth={2} />
    </>
  );
}

