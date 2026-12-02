import { useState } from 'react';
import SwapVert from '@mui/icons-material/SwapVert';
import ArrowOutward from '@mui/icons-material/ArrowOutward';
import { IconButton } from '@mui/material';
import { Link } from 'react-router-dom';
import { convertUnit, formatValue, unitGroups, unitLabels } from '../lib/units';
export default function QuickConverter() {
  const [group, setGroup] = useState<keyof typeof unitGroups>('Length');
  const [from, setFrom] = useState('m');
  const [to, setTo] = useState('ft');
  const [input, setInput] = useState('10');
  let result = '';
  let error = '';
  try {
    if (input.trim())
      result = formatValue(convertUnit(Number(input), from, to));
  } catch {
    error = 'Check the value and units, then try again.';
  }
  return (
    <section className="quick-converter" aria-label="Quick unit converter">
      <div className="quick-top">
        <span className="eyebrow">A LITTLE HEAD START</span>
        <span className="live-dot">Live</span>
      </div>
      <div className="quick-title">
        <h2>Quick conversion</h2>
        <select
          aria-label="Conversion category"
          value={group}
          onChange={(e) => {
            const next = e.target.value as keyof typeof unitGroups;
            setGroup(next);
            setFrom(unitGroups[next][0]);
            setTo(unitGroups[next][1]);
          }}
        >
          {Object.keys(unitGroups).map((key) => (
            <option key={key}>{key}</option>
          ))}
        </select>
      </div>
      <label className="field-label" htmlFor="quick-value">
        From
      </label>
      <div className="conversion-field">
        <input
          id="quick-value"
          inputMode="decimal"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-invalid={!!error}
        />
        <select
          aria-label="From unit"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        >
          {unitGroups[group].map((unit) => (
            <option key={unit} value={unit}>
              {unitLabels[unit]}
            </option>
          ))}
        </select>
      </div>
      <div className="swap-row">
        <span />
        <IconButton
          size="small"
          aria-label="Swap units"
          onClick={() => {
            setFrom(to);
            setTo(from);
            if (result) setInput(result);
          }}
        >
          <SwapVert fontSize="small" />
        </IconButton>
        <span />
      </div>
      <label className="field-label" htmlFor="quick-result">
        To
      </label>
      <div className="conversion-field result">
        <output id="quick-result" aria-live="polite">
          {result || '—'}
        </output>
        <select
          aria-label="To unit"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        >
          {unitGroups[group].map((unit) => (
            <option key={unit} value={unit}>
              {unitLabels[unit]}
            </option>
          ))}
        </select>
      </div>
      <div className="quick-bottom">
        {error ? (
          <span role="alert">{error}</span>
        ) : (
          <span>Less figuring out. More getting done.</span>
        )}
        <Link to="/categories/converters" aria-label="Explore converters">
          <ArrowOutward fontSize="small" />
        </Link>
      </div>
    </section>
  );
}
