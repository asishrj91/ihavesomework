import Qty from 'js-quantities';
export const unitGroups = {
  Length: ['m', 'km', 'cm', 'mm', 'ft', 'in', 'mi'],
  Weight: ['kg', 'g', 'mg', 'lb', 'oz'],
  Temperature: ['tempC', 'tempF', 'tempK'],
  Area: ['m2', 'km2', 'ft2', 'acre'],
  Volume: ['l', 'ml', 'm3', 'gal'],
  Speed: ['km/h', 'm/s', 'mph']
} as const;
export const unitLabels: Record<string, string> = {
  m: 'Meters',
  km: 'Kilometers',
  cm: 'Centimeters',
  mm: 'Millimeters',
  ft: 'Feet',
  in: 'Inches',
  mi: 'Miles',
  kg: 'Kilograms',
  g: 'Grams',
  mg: 'Milligrams',
  lb: 'Pounds',
  oz: 'Ounces',
  tempC: 'Celsius',
  tempF: 'Fahrenheit',
  tempK: 'Kelvin',
  m2: 'Square meters',
  km2: 'Square kilometers',
  ft2: 'Square feet',
  acre: 'Acres',
  l: 'Liters',
  ml: 'Milliliters',
  m3: 'Cubic meters',
  gal: 'US gallons',
  'km/h': 'Kilometers/hour',
  'm/s': 'Meters/second',
  mph: 'Miles/hour'
};
export function convertUnit(value: number, from: string, to: string): number {
  if (!Number.isFinite(value)) throw new Error('Enter a valid number.');
  const result = Qty(value, from).to(to).scalar;
  if (!Number.isFinite(result))
    throw new Error('This value is outside the supported range.');
  return result;
}
export function formatValue(value: number): string {
  return Number.isFinite(value) ? Number(value.toPrecision(12)).toString() : '';
}
