import { describe, expect, it } from 'vitest';
import { calculate, numericSolveEquationFor } from './service';
import ohmsLaw from './data/ohmsLaw';
import sphere from './data/sphereArea';
describe('calculator engine', () => {
  it('calculates Ohms law without mutating input values', () => {
    const values = {
      outputVariable: 'R',
      presets: {},
      vars: {
        V: { value: 5, unit: 'volt' },
        I: { value: 1000, unit: 'mA' },
        R: { value: NaN, unit: 'ohm' }
      }
    };
    expect(calculate(ohmsLaw, values).result).toBeCloseTo(5);
    expect(values.vars.I.value).toBe(1000);
    expect(values.vars.R.value).toBeNaN();
  });
  it('uses the explicit positive radius formula', () => {
    expect(
      calculate(sphere, {
        outputVariable: 'r',
        presets: {},
        vars: {
          A: { value: 4 * Math.PI, unit: 'mm2' },
          r: { value: NaN, unit: 'mm' }
        }
      }).result
    ).toBeCloseTo(1);
  });
  it('rejects ambiguous roots instead of silently picking one', () => {
    expect(() => numericSolveEquationFor('x^2 = a', 'x', { a: 4 })).toThrow(
      'Multiple solutions'
    );
  });
  it('rejects missing inputs', () => {
    expect(() =>
      numericSolveEquationFor('V = I * R', 'V', { I: NaN, R: 1 })
    ).toThrow();
  });
  it('preserves zero results', () => {
    expect(numericSolveEquationFor('V = I * R', 'V', { I: 0, R: 5 })).toBe(0);
  });
});
