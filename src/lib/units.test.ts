import { describe, expect, it } from 'vitest';
import { convertUnit, formatValue, unitGroups } from './units';
describe('browser unit conversions', () => {
  it('converts length and round trips without prefix drift', () => {
    const feet = convertUnit(10, 'm', 'ft');
    expect(feet).toBeCloseTo(32.80839895, 7);
    expect(convertUnit(feet, 'ft', 'm')).toBeCloseTo(10, 10);
  });
  it('handles temperature offsets', () => {
    expect(convertUnit(0, 'tempC', 'tempF')).toBeCloseTo(32);
    expect(convertUnit(32, 'tempF', 'tempC')).toBeCloseTo(0);
    expect(convertUnit(-40, 'tempC', 'tempF')).toBeCloseTo(-40);
  });
  it('supports every quick converter unit', () => {
    for (const units of Object.values(unitGroups))
      for (const unit of units)
        expect(Number.isFinite(convertUnit(10, units[0], unit))).toBe(true);
  });
  it('rejects nonfinite inputs and incompatible units', () => {
    expect(() => convertUnit(NaN, 'm', 'ft')).toThrow();
    expect(() => convertUnit(Infinity, 'm', 'ft')).toThrow();
    expect(() => convertUnit(1, 'kg', 'm')).toThrow();
  });
  it('preserves small quantities when formatting', () => {
    expect(formatValue(1e-12)).toBe('1e-12');
    expect(formatValue(0)).toBe('0');
  });
});
