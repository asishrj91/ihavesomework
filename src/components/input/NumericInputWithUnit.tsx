import { useEffect, useMemo, useRef, useState } from 'react';
import { Grid, MenuItem, Select, TextField } from '@mui/material';
import Qty from 'js-quantities';
import { convertUnit, formatValue } from '../../lib/units';
const prefixes: Record<string, number> = {
  '': 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  m: 1e-3,
  u: 1e-6,
  n: 1e-9,
  p: 1e-12
};
export default function NumericInputWithUnit({
  value,
  disabled,
  disableChangingUnit,
  onOwnChange,
  defaultPrefix = '',
  label
}: {
  label?: string;
  value: { value: number; unit: string };
  disabled?: boolean;
  disableChangingUnit?: boolean;
  onOwnChange?: (value: { value: number; unit: string }) => void;
  defaultPrefix?: string;
}) {
  const [unit, setUnit] = useState(value.unit);
  const [prefix, setPrefix] = useState(
    defaultPrefix in prefixes ? defaultPrefix : ''
  );
  const [draft, setDraft] = useState('');
  const lastEmitted = useRef<number>(NaN);
  const lastDisplay = useRef('');
  const lastBaseUnit = useRef(value.unit);
  const kind = Qty(value.unit || '').kind();
  const absoluteTemperature = kind === 'temperature';
  const factor = absoluteTemperature ? 1 : prefixes[prefix];
  const options = useMemo(
    () =>
      Array.from(
        new Set([
          value.unit,
          ...(kind ? Qty.getUnits(kind) : []),
          ...(kind === 'area'
            ? ['km^2', 'mile^2', 'inch^2', 'm^2', 'cm^2']
            : [])
        ])
      ),
    [value.unit, kind]
  );
  useEffect(() => {
    if (lastBaseUnit.current !== value.unit) {
      lastBaseUnit.current = value.unit;
      setUnit(value.unit);
      setPrefix(defaultPrefix in prefixes ? defaultPrefix : '');
    }
  }, [value.unit, defaultPrefix]);
  useEffect(() => {
    const displayKey = unit + ':' + factor;
    if (
      !Object.is(lastEmitted.current, value.value) ||
      lastDisplay.current !== displayKey ||
      disabled
    ) {
      try {
        setDraft(
          Number.isFinite(value.value)
            ? formatValue(convertUnit(value.value, value.unit, unit) / factor)
            : ''
        );
      } catch {
        setDraft('');
      }
      lastDisplay.current = displayKey;
      lastEmitted.current = value.value;
    }
  }, [value.value, value.unit, unit, factor, disabled]);
  const invalid = draft.trim() !== '' && !Number.isFinite(Number(draft));
  return (
    <Grid container spacing={1.5} alignItems="flex-start">
      <Grid item xs={12} sm={5}>
        <TextField
          fullWidth
          size="small"
          label={label || (disabled ? 'Result' : 'Value')}
          value={draft}
          disabled={disabled}
          inputProps={{ inputMode: 'decimal' }}
          error={invalid}
          helperText={invalid ? 'Enter a valid number' : undefined}
          onChange={(e) => {
            const next = e.target.value;
            setDraft(next);
            let canonical = NaN;
            if (next.trim() && Number.isFinite(Number(next))) {
              try {
                canonical = convertUnit(
                  Number(next) * factor,
                  unit,
                  value.unit
                );
              } catch {
                /* Invalid inputs clear the result. */
              }
            }
            lastEmitted.current = canonical;
            onOwnChange?.({ value: canonical, unit: value.unit });
          }}
        />
      </Grid>
      <Grid item xs={5} sm={3}>
        <Select
          fullWidth
          size="small"
          value={absoluteTemperature ? '' : prefix}
          disabled={disableChangingUnit || absoluteTemperature}
          inputProps={{ 'aria-label': 'SI prefix' }}
          displayEmpty
          onChange={(e) => setPrefix(e.target.value)}
        >
          {Object.keys(prefixes).map((key) => (
            <MenuItem key={key} value={key}>
              {key || 'No prefix'}
            </MenuItem>
          ))}
        </Select>
      </Grid>
      <Grid item xs={7} sm={4}>
        <Select
          fullWidth
          size="small"
          value={unit}
          disabled={disableChangingUnit}
          inputProps={{ 'aria-label': 'Unit' }}
          displayEmpty
          onChange={(e) => {
            setUnit(e.target.value);
            setPrefix('');
          }}
        >
          {options.map((option) => (
            <MenuItem key={option} value={option}>
              {option || 'Unitless'}
            </MenuItem>
          ))}
        </Select>
      </Grid>
    </Grid>
  );
}
