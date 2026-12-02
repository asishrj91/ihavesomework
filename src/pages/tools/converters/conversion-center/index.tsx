import { useEffect, useState } from 'react';
import { ToolComponentProps } from '@tools/defineTool';
import './style.css';

type Convert = {
  id: string;
  group: string;
  name: string;
  hint: string;
  run: (input: string, options: Options) => string;
};
type Options = { from: string; to: string; amount: string };
const convert: Convert[] = [];
const add = (
  group: string,
  id: string,
  name: string,
  hint: string,
  run: Convert['run']
) => convert.push({ group, id, name, hint, run });
const factors: Record<string, Record<string, number>> = {
  Length: {
    mm: 0.001,
    cm: 0.01,
    m: 1,
    km: 1000,
    in: 0.0254,
    ft: 0.3048,
    yd: 0.9144,
    mi: 1609.344
  },
  Weight: {
    mg: 0.000001,
    g: 0.001,
    kg: 1,
    t: 1000,
    oz: 0.0283495,
    lb: 0.453592
  },
  Area: {
    'cm²': 0.0001,
    'm²': 1,
    'km²': 1e6,
    'ft²': 0.092903,
    'sq ft': 0.092903,
    acre: 4046.856422,
    cent: 40.468564
  },
  Volume: { ml: 0.001, L: 1, 'm³': 1000, 'ft³': 28.3168, gal: 3.78541 },
  Speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, 'ft/s': 0.3048 },
  Pressure: { Pa: 1, kPa: 1000, bar: 100000, psi: 6894.757, atm: 101325 },
  Storage: {
    bit: 1,
    B: 8,
    KB: 8000,
    KiB: 8192,
    MB: 8e6,
    MiB: 8388608,
    GB: 8e9,
    GiB: 8589934592
  }
};
for (const [group, units] of Object.entries(factors))
  add(
    'Units',
    group.toLowerCase(),
    `${group} conversion`,
    `Convert ${group.toLowerCase()} measurements.`,
    (input, o) => {
      const n = Number(input),
        u = units as Record<string, number>;
      if (!Number.isFinite(n) || !u[o.from] || !u[o.to])
        throw Error('Enter a number and select valid units.');
      return String(Number(((n * u[o.from]) / u[o.to]).toPrecision(12)));
    }
  );
add(
  'Units',
  'temperature',
  'Temperature',
  'Convert Celsius, Fahrenheit, and Kelvin.',
  (input, o) => {
    const n = Number(input);
    if (!Number.isFinite(n)) throw Error('Enter a valid temperature.');
    const c =
      o.from === '°F' ? ((n - 32) * 5) / 9 : o.from === 'K' ? n - 273.15 : n;
    const v = o.to === '°F' ? (c * 9) / 5 + 32 : o.to === 'K' ? c + 273.15 : c;
    return `${Number(v.toPrecision(10))} ${o.to}`;
  }
);
add(
  'Color',
  'hex-rgb',
  'HEX and RGB',
  'Convert a hex color to RGB or RGB to hex. Enter #RRGGBB or r,g,b.',
  (input) => {
    let r: number, g: number, b: number;
    if (input.startsWith('#')) {
      const h = input.slice(1);
      if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(h))
        throw Error('Use #RGB or #RRGGBB.');
      const n =
        h.length === 3
          ? h
              .split('')
              .map((x) => x + x)
              .join('')
          : h;
      r = parseInt(n.slice(0, 2), 16);
      g = parseInt(n.slice(2, 4), 16);
      b = parseInt(n.slice(4, 6), 16);
      return `RGB(${r}, ${g}, ${b})`;
    }
    [r, g, b] = input.split(/[ ,]+/).map(Number);
    if ([r, g, b].some((x) => !Number.isInteger(x) || x < 0 || x > 255))
      throw Error('Enter three integer channels from 0 to 255.');
    return (
      '#' +
      [r, g, b]
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    );
  }
);
add(
  'Color',
  'hsl-rgb',
  'HSL and RGB',
  'Enter HSL as hue, saturation %, lightness %; converts to RGB.',
  (input) => {
    const [h, s, l] = input.split(/[ ,]+/).map(Number);
    if (
      [h, s, l].some((x) => !Number.isFinite(x)) ||
      s < 0 ||
      s > 100 ||
      l < 0 ||
      l > 100
    )
      throw Error('Enter hue, saturation (0–100), and lightness (0–100).');
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100),
      k = (n: number) => (n + h / 30) % 12,
      f = (n: number) =>
        l / 100 - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return `RGB(${[f(0), f(8), f(4)]
      .map((x) => Math.round(x * 255))
      .join(', ')})`;
  }
);
add(
  'Color',
  'cmyk-rgb',
  'CMYK to RGB',
  'Enter cyan, magenta, yellow, black as percentages.',
  (input) => {
    const [c, m, y, k] = input.split(/[ ,]+/).map(Number);
    if ([c, m, y, k].some((x) => !Number.isFinite(x) || x < 0 || x > 100))
      throw Error('Enter four percentages from 0 to 100.');
    return `RGB(${Math.round(
      255 * (1 - c / 100) * (1 - k / 100)
    )}, ${Math.round(255 * (1 - m / 100) * (1 - k / 100))}, ${Math.round(
      255 * (1 - y / 100) * (1 - k / 100)
    )})`;
  }
);
add(
  'Developer',
  'base64',
  'Text and Base64',
  'Encode or decode UTF-8 text with Base64.',
  (input, o) =>
    o.to === 'Decode'
      ? decodeURIComponent(
          Array.from(
            atob(input),
            (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')
          ).join('')
        )
      : btoa(
          Array.from(new TextEncoder().encode(input), (b) =>
            String.fromCharCode(b)
          ).join('')
        )
);
add(
  'Developer',
  'url',
  'URL encoding',
  'Encode or decode URL component text.',
  (input, o) =>
    o.to === 'Decode' ? decodeURIComponent(input) : encodeURIComponent(input)
);
add(
  'Developer',
  'binary-hex',
  'Binary and hexadecimal',
  'Convert a non-negative integer between binary and hex.',
  (input, o) => {
    const n = BigInt(input.trim());
    return o.to === 'Hex' ? n.toString(16).toUpperCase() : n.toString(2);
  }
);
add(
  'Developer',
  'storage',
  'Storage units',
  'Convert byte counts between decimal and binary units.',
  (input, o) => {
    const unit: Record<string, number> = {
      B: 1,
      KB: 1e3,
      MB: 1e6,
      GB: 1e9,
      TB: 1e12,
      KiB: 1024,
      MiB: 1048576,
      GiB: 1073741824,
      TiB: 1099511627776
    };
    const n = Number(input);
    if (!Number.isFinite(n)) throw Error('Enter a valid size.');
    return `${Number(((n * unit[o.from]) / unit[o.to]).toPrecision(12))} ${
      o.to
    }`;
  }
);
add(
  'Developer',
  'timestamp',
  'Unix timestamp and date',
  'Enter a Unix timestamp in seconds or a date string.',
  (input, o) => {
    if (o.to === 'Date') {
      const n = Number(input);
      const d = new Date(Math.abs(n) < 1e12 ? n * 1000 : n);
      if (Number.isNaN(d.getTime()))
        throw Error('Enter a valid Unix timestamp.');
      return d.toISOString();
    }
    const d = new Date(input);
    if (Number.isNaN(d.getTime()))
      throw Error('Enter a date such as 2026-11-03T12:00:00Z.');
    return String(Math.floor(d.getTime() / 1000));
  }
);
add(
  'Developer',
  'html-markdown',
  'HTML and Markdown',
  'Basic local conversion of headings, paragraphs, links, lists, and emphasis.',
  (input, o) =>
    o.to === 'Markdown'
      ? input
          .replace(
            /<h([1-6])[^>]*>(.*?)<\/h\1>/gis,
            (_, n, t) => `${'#'.repeat(Number(n))} ${t}\n\n`
          )
          .replace(
            /<a[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gis,
            '[$2]($1)'
          )
          .replace(/<(strong|b)[^>]*>(.*?)<\/\1>/gis, '**$2**')
          .replace(/<(em|i)[^>]*>(.*?)<\/\1>/gis, '*$2*')
          .replace(/<li[^>]*>(.*?)<\/li>/gis, '- $1\n')
          .replace(/<\/?(?:p|ul|ol|div)[^>]*>/gi, '\n\n')
          .replace(/<[^>]+>/g, '')
          .trim()
      : input
          .split(/\n\s*\n/)
          .map(
            (p) =>
              `<p>${p
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
                .replace(/\*(.*?)\*/g, '<em>$1</em>')}</p>`
          )
          .join('\n')
);
add(
  'Developer',
  'json-typescript',
  'JSON to TypeScript interface',
  'Paste a JSON object; generates a TypeScript interface.',
  (input) => {
    const obj = JSON.parse(input);
    if (!obj || Array.isArray(obj) || typeof obj !== 'object')
      throw Error('Paste a JSON object.');
    const type = (v: unknown): string =>
      v === null
        ? 'null'
        : Array.isArray(v)
          ? `${v.length ? type(v[0]) : 'unknown'}[]`
          : typeof v === 'object'
            ? 'object'
            : typeof v;
    return `interface Root {\n${Object.entries(obj)
      .map(
        ([k, v]) =>
          `  ${/^[$A-Z_a-z][$\w]*$/.test(k) ? k : JSON.stringify(k)}: ${type(
            v
          )};`
      )
      .join('\n')}\n}`;
  }
);
add(
  'Coordinates',
  'dms',
  'Latitude/longitude and DMS',
  'Enter decimal degrees as latitude, longitude.',
  (input) =>
    input
      .split(/[ ,]+/)
      .map(Number)
      .map((v, i) => {
        if (!Number.isFinite(v) || Math.abs(v) > (i ? 180 : 90))
          throw Error('Enter valid latitude and longitude.');
        const d = Math.floor(Math.abs(v)),
          m = Math.floor((Math.abs(v) - d) * 60),
          s = ((Math.abs(v) - d) * 60 - m) * 60,
          dir = i ? (v < 0 ? 'W' : 'E') : v < 0 ? 'S' : 'N';
        return `${d}° ${m}′ ${s.toFixed(2)}″ ${dir}`;
      })
      .join(', ')
);
add(
  'Coordinates',
  'dms-decimal',
  'DMS to latitude/longitude',
  'Enter DMS values as degrees, minutes, seconds and hemisphere for each coordinate.',
  (input) =>
    input
      .split(';')
      .map((part) => {
        const m = part
          .trim()
          .match(
            /(-?\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)?\D+(\d+(?:\.\d+)?)?\D*([NSEW])?/i
          );
        if (!m) throw Error('Use values such as 37 46 30 N; 122 25 10 W.');
        let n =
          Math.abs(Number(m[1])) +
          Number(m[2] || 0) / 60 +
          Number(m[3] || 0) / 3600;
        if (m[4] && /[SW]/i.test(m[4])) n = -n;
        return n.toFixed(6);
      })
      .join(', ')
);
add(
  'Text',
  'case',
  'Text case conversion',
  'Convert text to upper, lower, title, or sentence case.',
  (input, o) =>
    o.to === 'Uppercase'
      ? input.toUpperCase()
      : o.to === 'Lowercase'
        ? input.toLowerCase()
        : o.to === 'Title case'
          ? input.toLowerCase().replace(/\b\p{L}/gu, (x) => x.toUpperCase())
          : input
              .toLowerCase()
              .replace(/(^\s*\p{L}|[.!?]\s+\p{L})/gu, (x) => x.toUpperCase())
);
add(
  'Text',
  'unicode',
  'Unicode code points',
  'Inspect Unicode code points or build text from U+ values.',
  (input, o) =>
    o.to === 'Code points'
      ? Array.from(input)
          .map(
            (c) =>
              `${c} U+${c
                .codePointAt(0)!
                .toString(16)
                .toUpperCase()
                .padStart(4, '0')}`
          )
          .join('\n')
      : input
          .trim()
          .split(/[ ,]+/)
          .map((x) =>
            String.fromCodePoint(parseInt(x.replace(/^U\+/i, ''), 16))
          )
          .join('')
);

add(
  'Currency',
  'currency',
  'Live currency rates',
  'Uses the latest published daily reference rate.',
  (input) => input
);
add(
  'Time',
  'timezone',
  'Time zone conversion',
  'Convert an ISO timestamp with an explicit offset to a selected time zone.',
  (input, options) => {
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(input.trim()))
      throw Error(
        'Enter an ISO date and time with an offset, such as 2026-11-04T09:00:00+05:30.'
      );
    const instant = new Date(input);
    if (Number.isNaN(instant.getTime()))
      throw Error('Enter a valid ISO date and time.');
    try {
      return `${new Intl.DateTimeFormat('en-GB', {
        timeZone: options.to,
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'long'
      }).format(instant)}\n${instant.toISOString()}`;
    } catch {
      throw Error('Choose a time zone supported by this browser.');
    }
  }
);

function coordinateConversion(input: string, direction: string): string {
  const values = input
    .trim()
    .split(/[\s,;]+/)
    .map(Number);
  const a = 6378137,
    e = 0.00669438,
    k0 = 0.9996;
  if (direction.startsWith('Lat, Lon')) {
    const [lat, lon] = values;
    if (
      values.length !== 2 ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -80 ||
      lat > 84 ||
      Math.abs(lon) > 180
    )
      throw Error('Enter WGS84 latitude, longitude; UTM covers 80°S to 84°N.');
    const zone = Math.min(60, Math.floor((lon + 180) / 6) + 1),
      phi = (lat * Math.PI) / 180,
      lambda = (lon * Math.PI) / 180,
      lambda0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;
    const ep = e / (1 - e),
      n = a / Math.sqrt(1 - e * Math.sin(phi) ** 2),
      t = Math.tan(phi) ** 2,
      c = ep * Math.cos(phi) ** 2,
      A = Math.cos(phi) * (lambda - lambda0);
    const m =
      a *
      ((1 - e / 4 - (3 * e ** 2) / 64 - (5 * e ** 3) / 256) * phi -
        ((3 * e) / 8 + (3 * e ** 2) / 32 + (45 * e ** 3) / 1024) *
          Math.sin(2 * phi) +
        ((15 * e ** 2) / 256 + (45 * e ** 3) / 1024) * Math.sin(4 * phi) -
        ((35 * e ** 3) / 3072) * Math.sin(6 * phi));
    const east =
      k0 *
        n *
        (A +
          ((1 - t + c) * A ** 3) / 6 +
          ((5 - 18 * t + t ** 2 + 72 * c - 58 * ep) * A ** 5) / 120) +
      500000;
    let north =
      k0 *
      (m +
        n *
          Math.tan(phi) *
          (A ** 2 / 2 +
            ((5 - t + 9 * c + 4 * c ** 2) * A ** 4) / 24 +
            ((61 - 58 * t + t ** 2 + 600 * c - 330 * ep) * A ** 6) / 720));
    if (lat < 0) north += 10000000;
    return `Zone ${zone} · Easting ${east.toFixed(
      2
    )} m · Northing ${north.toFixed(2)} m · ${lat < 0 ? 'South' : 'North'}`;
  }
  const [zone, east, north] = values;
  if (
    values.length !== 3 ||
    !Number.isInteger(zone) ||
    zone < 1 ||
    zone > 60 ||
    !Number.isFinite(east) ||
    east < 100000 ||
    east > 900000 ||
    !Number.isFinite(north) ||
    north < 0 ||
    north > 10000000
  )
    throw Error('Enter UTM zone, easting, and northing as three numbers.');
  const ep = e / (1 - e),
    x = east - 500000,
    y = direction.includes('South') ? north - 10000000 : north,
    m = y / k0,
    mu = m / (a * (1 - e / 4 - (3 * e ** 2) / 64 - (5 * e ** 3) / 256)),
    e1 = (1 - Math.sqrt(1 - e)) / (1 + Math.sqrt(1 - e));
  const phi =
      mu +
      ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
      ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
      ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
      ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu),
    c = ep * Math.cos(phi) ** 2,
    t = Math.tan(phi) ** 2,
    n = a / Math.sqrt(1 - e * Math.sin(phi) ** 2),
    r = (a * (1 - e)) / (1 - e * Math.sin(phi) ** 2) ** 1.5,
    d = x / (n * k0);
  const lat =
      phi -
      ((n * Math.tan(phi)) / r) *
        (d ** 2 / 2 -
          ((5 + 3 * t + 10 * c - 4 * c ** 2 - 9 * ep) * d ** 4) / 24 +
          ((61 + 90 * t + 298 * c + 45 * t ** 2 - 252 * ep - 3 * c ** 2) *
            d ** 6) /
            720),
    lon =
      (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180 +
      (d -
        ((1 + 2 * t + c) * d ** 3) / 6 +
        ((5 - 2 * c + 28 * t - 3 * c ** 2 + 8 * ep + 24 * t ** 2) * d ** 5) /
          120) /
        Math.cos(phi);
  return `${((lat * 180) / Math.PI).toFixed(7)}, ${(
    (lon * 180) /
    Math.PI
  ).toFixed(7)} (WGS84)`;
}
add(
  'Coordinates',
  'utm',
  'Latitude/longitude and UTM',
  'Convert WGS84 decimal degrees and UTM coordinates.',
  (input, options) => coordinateConversion(input, options.from)
);
const groups = [...new Set(convert.map((x) => x.group))];
const optionsById: Record<string, string[]> = {
  temperature: ['°C', '°F', 'K'],
  base64: ['Encode', 'Decode'],
  url: ['Encode', 'Decode'],
  timestamp: ['Date', 'Unix seconds'],
  'html-markdown': ['Markdown', 'HTML'],
  case: ['Uppercase', 'Lowercase', 'Title case', 'Sentence case'],
  unicode: ['Code points', 'Text'],
  dms: ['DMS'],
  'dms-decimal': ['Decimal degrees'],
  timezone: [
    'Asia/Kolkata',
    'UTC',
    'America/New_York',
    'Europe/London',
    'Asia/Tokyo',
    'Australia/Sydney'
  ],
  utm: ['Lat, Lon → UTM', 'UTM → Lat, Lon (North)', 'UTM → Lat, Lon (South)']
};
const unitsById: Record<string, string[]> = {
  ...Object.fromEntries(
    Object.entries(factors).map(([key, val]) => [
      key.toLowerCase(),
      Object.keys(val)
    ])
  ),
  storage: ['B', 'KB', 'MB', 'GB', 'TB', 'KiB', 'MiB', 'GiB', 'TiB'],
  'binary-hex': ['Binary', 'Hex']
};

export default function ConversionCenter({ title }: ToolComponentProps) {
  const [group, setGroup] = useState(groups[0]);
  const available = convert.filter((x) => x.group === group);
  const [id, setId] = useState(available[0].id);
  const item = available.find((x) => x.id === id) ?? available[0];
  const [input, setInput] = useState('');
  const [from, setFrom] = useState(unitsById[item.id]?.[0] ?? '');
  const [to, setTo] = useState(
    unitsById[item.id]?.[1] ?? optionsById[item.id]?.[0] ?? ''
  );
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState('');
  const [currency, setCurrency] = useState({
    amount: '1',
    from: 'INR',
    to: 'USD'
  });
  useEffect(() => {
    const u = unitsById[item.id] ?? [];
    setFrom(u[0] ?? '');
    setTo(u[1] ?? optionsById[item.id]?.[0] ?? '');
    setInput('');
    setOutput('');
    setError('');
  }, [id, group]);
  const currencies = ['INR', 'USD', 'EUR', 'GBP'];
  const run = async () => {
    setError('');
    setBusy(true);
    try {
      if (group === 'Currency') {
        const { amount, from, to } = currency;
        const response = await fetch(
          `https://api.frankfurter.dev/v2/rate/${from}/${to}`
        );
        if (!response.ok)
          throw Error('Exchange-rate service is unavailable. Try again later.');
        const data = await response.json();
        setOutput(
          `${(Number(amount) * data.rate).toLocaleString(undefined, {
            maximumFractionDigits: 4
          })} ${to} (1 ${from} = ${data.rate} ${to}; rate date ${data.date})`
        );
        setDate(data.date);
      } else setOutput(item.run(input, { from, to, amount: '' }));
    } catch (e) {
      setOutput('');
      setError(
        e instanceof Error ? e.message : 'Could not convert this input.'
      );
    } finally {
      setBusy(false);
    }
  };
  const selectable = unitsById[item.id] ?? optionsById[item.id] ?? [];
  return (
    <div className="convert-center">
      <header>
        <span>CONVERSION TECHNIQUES & TOOLS</span>
        <h2>{title}</h2>
        <p>
          Convert common units, colors, coordinates, timestamps, and text in
          your browser.
        </p>
      </header>
      <nav aria-label="Conversion categories">
        {groups.map((x) => (
          <button
            key={x}
            className={group === x ? 'active' : ''}
            onClick={() => {
              setGroup(x);
              setId(convert.find((y) => y.group === x)!.id);
            }}
          >
            {x}
          </button>
        ))}
        <button
          className={group === 'Currency' ? 'active' : ''}
          onClick={() => setGroup('Currency')}
        >
          Currency
        </button>
      </nav>
      {group === 'Currency' ? (
        <section className="convert-card">
          <h3>Live currency conversion</h3>
          <p>
            Daily reference rates from central-bank sources. Requires internet
            access.
          </p>
          <label>
            Amount
            <input
              value={currency.amount}
              onChange={(e) =>
                setCurrency({ ...currency, amount: e.target.value })
              }
            />
          </label>
          <label>
            From
            <select
              value={currency.from}
              onChange={(e) =>
                setCurrency({ ...currency, from: e.target.value })
              }
            >
              {currencies.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            To
            <select
              value={currency.to}
              onChange={(e) => setCurrency({ ...currency, to: e.target.value })}
            >
              {currencies.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <button className="convert-run" disabled={busy} onClick={run}>
            {busy ? 'Fetching rate…' : 'Convert'}
          </button>
        </section>
      ) : (
        <>
          <label className="convert-picker">
            Choose a conversion
            <select
              value={item.id}
              onChange={(e) => {
                setId(e.target.value);
              }}
            >
              {available.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <section className="convert-card">
            <h3>{item.name}</h3>
            <p>{item.hint}</p>
            <label>
              Input
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                rows={5}
                placeholder="Enter a value to convert"
              />
            </label>
            {selectable.length > 0 && (
              <div className="convert-selectors">
                <label>
                  {item.id === 'temperature' ||
                  item.id === 'timestamp' ||
                  item.id === 'html-markdown' ||
                  item.id === 'case' ||
                  item.id === 'unicode'
                    ? 'Action'
                    : 'From'}
                  <select
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  >
                    {selectable.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {item.id === 'temperature' ||
                  item.id === 'timestamp' ||
                  item.id === 'html-markdown' ||
                  item.id === 'case' ||
                  item.id === 'unicode'
                    ? 'Format'
                    : 'To'}
                  <select value={to} onChange={(e) => setTo(e.target.value)}>
                    {selectable.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <button
              className="convert-run"
              disabled={busy || !input.trim()}
              onClick={run}
            >
              Convert
            </button>
          </section>
        </>
      )}
      {error && (
        <p role="alert" className="convert-error">
          {error}
        </p>
      )}
      {output && (
        <section className="convert-output">
          <label>
            Result
            <textarea readOnly rows={5} value={output} />
          </label>
          <button onClick={() => navigator.clipboard?.writeText(output)}>
            Copy result
          </button>
          {date && (
            <small>
              Rates dated {date} · Source:{' '}
              <a
                href="https://frankfurter.dev/"
                target="_blank"
                rel="noreferrer"
              >
                Frankfurter API
              </a>
            </small>
          )}
        </section>
      )}
    </div>
  );
}
