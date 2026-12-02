import { useMemo, useState } from 'react';
import { ToolComponentProps } from '@tools/defineTool';
import './style.css';

type Group =
  | 'Finance'
  | 'Mathematics'
  | 'Date & time'
  | 'Construction'
  | 'Health & fitness'
  | 'Developer & technology';
type Field = {
  key: string;
  label: string;
  initial?: number | string;
  unit?: string;
  kind?: 'text';
};
type Calc = {
  id: string;
  group: Group;
  name: string;
  fields: Field[];
  result: (v: Record<string, any>) => {
    value: number | string;
    unit?: string;
    note?: string;
  };
};
const f = (
  key: string,
  label: string,
  initial: number | string = 0,
  unit = ''
): Field => ({ key, label, initial, unit });
const text = (key: string, label: string, initial = '12, 18, 24'): Field => ({
  key,
  label,
  initial,
  kind: 'text'
});
const round = (n: number, digits = 2) =>
  Number.isFinite(n) ? Number(n.toFixed(digits)) : NaN;
const loan = (p: number, rate: number, years: number, payments = 12) => {
  const r = rate / 100 / payments,
    n = years * payments;
  return r ? (p * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : p / n;
};
const day = (d: string) => new Date(d + 'T00:00:00');
const daysBetween = (a: string, b: string) =>
  Math.round((day(b).getTime() - day(a).getTime()) / 86400000);
const calculators: Calc[] = [
  {
    id: 'emi',
    group: 'Finance',
    name: 'Loan EMI',
    fields: [
      f('principal', 'Loan amount', 2500000),
      f('rate', 'Annual interest rate (%)', 8.5),
      f('years', 'Loan term (years)', 20)
    ],
    result: (v) => ({
      value: round(loan(v.principal, v.rate, v.years)),
      note: `Monthly payment · total interest ${round(
        loan(v.principal, v.rate, v.years) * v.years * 12 - v.principal
      ).toLocaleString()}`
    })
  },
  {
    id: 'home-loan',
    group: 'Finance',
    name: 'Home loan estimate',
    fields: [
      f('price', 'Property price', 5000000),
      f('down', 'Down payment', 1000000),
      f('rate', 'Annual interest rate (%)', 8),
      f('years', 'Loan term (years)', 20)
    ],
    result: (v) => ({
      value: round(loan(Math.max(0, v.price - v.down), v.rate, v.years)),
      note: 'Estimated monthly principal and interest; excludes fees and taxes.'
    })
  },
  {
    id: 'personal-loan',
    group: 'Finance',
    name: 'Personal loan EMI',
    fields: [
      f('principal', 'Loan amount', 300000),
      f('rate', 'Annual interest rate (%)', 12),
      f('years', 'Loan term (years)', 3)
    ],
    result: (v) => ({
      value: round(loan(v.principal, v.rate, v.years)),
      note: 'Estimated monthly payment.'
    })
  },
  {
    id: 'sip',
    group: 'Finance',
    name: 'SIP growth estimate',
    fields: [
      f('monthly', 'Monthly investment', 10000),
      f('rate', 'Expected annual return (%)', 12),
      f('years', 'Years', 15)
    ],
    result: (v) => {
      const n = v.years * 12,
        r = v.rate / 1200;
      const total = v.monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
      return {
        value: round(total),
        note: `Invested ${round(
          v.monthly * n
        ).toLocaleString()} · illustrative return, not guaranteed.`
      };
    }
  },
  {
    id: 'compound',
    group: 'Finance',
    name: 'Compound interest',
    fields: [
      f('principal', 'Starting amount', 10000),
      f('rate', 'Annual rate (%)', 5),
      f('years', 'Years', 10),
      f('times', 'Compounds per year', 12)
    ],
    result: (v) => ({
      value: round(
        v.principal *
          Math.pow(1 + v.rate / 100 / Math.max(1, v.times), v.times * v.years)
      ),
      note: `Interest earned ${round(
        v.principal *
          Math.pow(1 + v.rate / 100 / Math.max(1, v.times), v.times * v.years) -
          v.principal
      ).toLocaleString()}`
    })
  },
  {
    id: 'fd',
    group: 'Finance',
    name: 'Fixed deposit (FD) estimate',
    fields: [
      f('principal', 'Deposit amount', 100000),
      f('rate', 'Annual interest (%)', 7),
      f('years', 'Term (years)', 3),
      f('times', 'Compounds per year', 4)
    ],
    result: (v) => ({
      value: round(
        v.principal *
          Math.pow(1 + v.rate / 100 / Math.max(1, v.times), v.times * v.years)
      ),
      note: 'Before applicable tax or early withdrawal penalties.'
    })
  },
  {
    id: 'rd',
    group: 'Finance',
    name: 'Recurring deposit (RD) estimate',
    fields: [
      f('monthly', 'Monthly deposit', 5000),
      f('rate', 'Annual interest (%)', 6.5),
      f('years', 'Term (years)', 5)
    ],
    result: (v) => {
      const n = v.years * 12,
        r = v.rate / 1200;
      return {
        value: round(v.monthly * ((Math.pow(1 + r, n) - 1) / r)),
        note: `Deposits ${round(
          v.monthly * n
        ).toLocaleString()} · simplified monthly compounding estimate.`
      };
    }
  },
  {
    id: 'income-tax',
    group: 'Finance',
    name: 'Income tax estimate',
    fields: [
      f('income', 'Annual taxable income', 1000000),
      f('rate', 'Your effective tax rate (%)', 10)
    ],
    result: (v) => ({
      value: round((v.income * v.rate) / 100),
      note: 'Uses your entered effective rate; tax laws, deductions, and jurisdiction change the result.'
    })
  },
  {
    id: 'gst',
    group: 'Finance',
    name: 'GST calculator',
    fields: [
      f('amount', 'Amount before GST', 1000),
      f('rate', 'GST rate (%)', 18)
    ],
    result: (v) => ({
      value: round((v.amount * v.rate) / 100),
      note: `Total including GST: ${round(
        v.amount * (1 + v.rate / 100)
      ).toLocaleString()}`
    })
  },
  {
    id: 'salary',
    group: 'Finance',
    name: 'CTC to take-home estimate',
    fields: [
      f('ctc', 'Annual CTC', 1200000),
      f('deductions', 'Estimated deductions (%)', 20)
    ],
    result: (v) => ({
      value: round((v.ctc * (1 - v.deductions / 100)) / 12),
      note: 'Estimated monthly take-home after your chosen deduction rate; excludes employer-specific components.'
    })
  },
  {
    id: 'inflation',
    group: 'Finance',
    name: 'Inflation calculator',
    fields: [
      f('amount', 'Amount today', 100000),
      f('rate', 'Annual inflation (%)', 5),
      f('years', 'Years', 10)
    ],
    result: (v) => ({
      value: round(v.amount * Math.pow(1 + v.rate / 100, v.years)),
      note: 'Equivalent future cost at the assumed constant inflation rate.'
    })
  },
  {
    id: 'retirement',
    group: 'Finance',
    name: 'Retirement savings projection',
    fields: [
      f('savings', 'Current savings', 500000),
      f('monthly', 'Monthly contribution', 10000),
      f('rate', 'Expected annual return (%)', 7),
      f('years', 'Years to retirement', 25)
    ],
    result: (v) => {
      const n = v.years * 12,
        r = v.rate / 1200;
      return {
        value: round(
          v.savings * Math.pow(1 + r, n) +
            (v.monthly * (Math.pow(1 + r, n) - 1)) / r
        ),
        note: 'Illustrative projection; returns are not guaranteed and inflation is not deducted.'
      };
    }
  },
  {
    id: 'percentage',
    group: 'Mathematics',
    name: 'Percentage of a number',
    fields: [f('value', 'Number', 250), f('percent', 'Percentage (%)', 15)],
    result: (v) => ({ value: round((v.value * v.percent) / 100) })
  },
  {
    id: 'percent-change',
    group: 'Mathematics',
    name: 'Percentage change',
    fields: [f('start', 'Starting value', 80), f('end', 'New value', 100)],
    result: (v) => ({
      value:
        v.start === 0
          ? 'Undefined'
          : round(((v.end - v.start) / Math.abs(v.start)) * 100),
      note: 'Percent change relative to the absolute starting value.'
    })
  },
  {
    id: 'average',
    group: 'Mathematics',
    name: 'Average and median',
    fields: [text('values', 'Numbers (comma or space separated)')],
    result: (v) => {
      const a = String(v.values)
        .split(/[\s,;]+/)
        .map(Number)
        .filter(Number.isFinite)
        .sort((x, y) => x - y);
      return {
        value: a.length
          ? round(a.reduce((s, x) => s + x, 0) / a.length)
          : 'Enter a list of numbers',
        note: a.length
          ? `Median ${round(
              a.length % 2
                ? a[(a.length - 1) / 2]
                : (a[a.length / 2 - 1] + a[a.length / 2]) / 2
            )} · ${a.length} values`
          : ''
      };
    }
  },
  {
    id: 'ratio',
    group: 'Mathematics',
    name: 'Ratio simplifier',
    fields: [f('a', 'First number', 24), f('b', 'Second number', 36)],
    result: (v) => {
      const gcd = (x: number, y: number): number =>
        y ? gcd(y, x % y) : Math.abs(x);
      const d = gcd(v.a, v.b);
      return {
        value: d
          ? `${v.a / d} : ${v.b / d}`
          : 'Enter at least one non-zero number'
      };
    }
  },
  {
    id: 'fractions',
    group: 'Mathematics',
    name: 'Fraction calculator',
    fields: [
      f('a', 'First numerator', 1),
      f('b', 'First denominator', 2),
      f('c', 'Second numerator', 1),
      f('d', 'Second denominator', 3)
    ],
    result: (v) => {
      const den = v.b * v.d;
      if (!v.b || !v.d) return { value: 'Denominators must not be zero' };
      const n = v.a * v.d + v.c * v.b;
      return { value: `${n}/${den} = ${round(n / den, 6)}` };
    }
  },
  {
    id: 'stddev',
    group: 'Mathematics',
    name: 'Standard deviation',
    fields: [f('values', 'Numbers (comma or space separated)', 0)],
    result: (v) => {
      const a = String(v.values)
        .split(/[\s,;]+/)
        .map(Number)
        .filter(Number.isFinite);
      if (a.length < 2) return { value: 'Enter at least two numbers' };
      const mean = a.reduce((s, x) => s + x, 0) / a.length;
      return {
        value: round(
          Math.sqrt(
            a.reduce((s, x) => s + (x - mean) ** 2, 0) / (a.length - 1)
          ),
          4
        ),
        note: 'Sample standard deviation.'
      };
    }
  },
  {
    id: 'probability',
    group: 'Mathematics',
    name: 'Probability',
    fields: [
      f('favorable', 'Favorable outcomes', 1),
      f('total', 'Total possible outcomes', 6)
    ],
    result: (v) => ({
      value:
        v.total > 0 && v.favorable >= 0 && v.favorable <= v.total
          ? `${round((v.favorable / v.total) * 100)}%`
          : 'Check the outcome counts'
    })
  },
  {
    id: 'quadratic',
    group: 'Mathematics',
    name: 'Quadratic equation solver',
    fields: [
      f('a', 'Coefficient a', 1),
      f('b', 'Coefficient b', -3),
      f('c', 'Coefficient c', 2)
    ],
    result: (v) => {
      const d = v.b * v.b - 4 * v.a * v.c;
      if (!v.a) return { value: 'Coefficient a cannot be zero' };
      return {
        value:
          d < 0
            ? 'No real roots'
            : d === 0
              ? String(round(-v.b / (2 * v.a)))
              : `${round((-v.b + Math.sqrt(d)) / (2 * v.a))} and ${round(
                  (-v.b - Math.sqrt(d)) / (2 * v.a)
                )}`
      };
    }
  },
  {
    id: 'matrix',
    group: 'Mathematics',
    name: '2×2 matrix determinant',
    fields: [
      f('a', 'a₁₁', 1),
      f('b', 'a₁₂', 2),
      f('c', 'a₂₁', 3),
      f('d', 'a₂₂', 4)
    ],
    result: (v) => ({
      value: round(v.a * v.d - v.b * v.c),
      note: 'Determinant of [[a₁₁,a₁₂],[a₂₁,a₂₂]].'
    })
  },
  {
    id: 'age',
    group: 'Date & time',
    name: 'Age calculator',
    fields: [
      f('birth', 'Birth date (YYYYMMDD)', 20000101),
      f(
        'today',
        'As-of date (YYYYMMDD)',
        Number(new Date().toISOString().slice(0, 10).replaceAll('-', ''))
      )
    ],
    result: (v) => {
      const parse = (x: number) => String(Math.floor(x)).padStart(8, '0');
      const a = parse(v.birth),
        b = parse(v.today);
      let y = Number(b.slice(0, 4)) - Number(a.slice(0, 4)),
        m = Number(b.slice(4, 6)) - Number(a.slice(4, 6)),
        d = Number(b.slice(6)) - Number(a.slice(6));
      if (d < 0) {
        m--;
        d += new Date(
          Number(b.slice(0, 4)),
          Number(b.slice(4, 6)) - 1,
          0
        ).getDate();
      }
      if (m < 0) y--, (m += 12);
      return {
        value: y < 0 ? 'Check the dates' : `${y} years, ${m} months, ${d} days`,
        note: 'Enter dates as YYYYMMDD.'
      };
    }
  },
  {
    id: 'date-diff',
    group: 'Date & time',
    name: 'Date difference',
    fields: [
      f('from', 'Start date (YYYYMMDD)', 20260101),
      f('to', 'End date (YYYYMMDD)', 20261231)
    ],
    result: (v) => {
      const iso = (x: number) => {
        const s = String(Math.floor(x)).padStart(8, '0');
        return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
      };
      return {
        value: daysBetween(iso(v.from), iso(v.to)),
        note: 'Calendar days between dates; negative if end comes first.'
      };
    }
  },
  {
    id: 'workdays',
    group: 'Date & time',
    name: 'Working days',
    fields: [
      f('from', 'Start date (YYYYMMDD)', 20260101),
      f('to', 'End date (YYYYMMDD)', 20260131)
    ],
    result: (v) => {
      let a = String(Math.min(v.from, v.to)),
        b = String(Math.max(v.from, v.to));
      a = a.padStart(8, '0');
      b = b.padStart(8, '0');
      let d = new Date(
          `${a.slice(0, 4)}-${a.slice(4, 6)}-${a.slice(6)}T12:00:00`
        ),
        end = new Date(
          `${b.slice(0, 4)}-${b.slice(4, 6)}-${b.slice(6)}T12:00:00`
        ),
        n = 0;
      while (d <= end) {
        if (d.getDay() > 0 && d.getDay() < 6) n++;
        d.setDate(d.getDate() + 1);
      }
      return {
        value: n,
        note: 'Weekdays only; public holidays are not excluded.'
      };
    }
  },
  {
    id: 'countdown',
    group: 'Date & time',
    name: 'Countdown in days',
    fields: [
      f(
        'date',
        'Target date (YYYYMMDD)',
        Number(new Date().toISOString().slice(0, 10).replaceAll('-', ''))
      )
    ],
    result: (v) => ({
      value: daysBetween(
        new Date().toISOString().slice(0, 10),
        (() => {
          const s = String(Math.floor(v.date)).padStart(8, '0');
          return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
        })()
      )
    })
  },
  {
    id: 'duration',
    group: 'Date & time',
    name: 'Time duration',
    fields: [
      f('start', 'Start time (HHMM)', 900),
      f('end', 'End time (HHMM)', 1730)
    ],
    result: (v) => {
      let h1 = Math.floor(v.start / 100),
        m1 = v.start % 100,
        h2 = Math.floor(v.end / 100),
        m2 = v.end % 100;
      let n = h2 * 60 + m2 - (h1 * 60 + m1);
      if (n < 0) n += 1440;
      return {
        value: `${Math.floor(n / 60)} h ${n % 60} min`,
        note: 'For times crossing midnight, enter the end time as earlier than the start.'
      };
    }
  },
  {
    id: 'pregnancy',
    group: 'Date & time',
    name: 'Pregnancy due date estimate',
    fields: [
      f('lmp', 'Last menstrual period (YYYYMMDD)', 20260101),
      f('cycle', 'Cycle length (days)', 28)
    ],
    result: (v) => {
      const s = String(Math.floor(v.lmp)).padStart(8, '0'),
        d = new Date(
          `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}T12:00:00`
        );
      d.setDate(d.getDate() + 280 + (v.cycle - 28));
      return {
        value: d.toLocaleDateString(),
        note: 'Estimate only; confirm pregnancy dating with a qualified clinician.'
      };
    }
  },
  {
    id: 'anniversary',
    group: 'Date & time',
    name: 'Anniversary countdown',
    fields: [f('date', 'Anniversary (YYYYMMDD)', 20260615)],
    result: (v) => {
      const s = String(Math.floor(v.date)).padStart(8, '0'),
        now = new Date(),
        d = new Date(
          now.getFullYear(),
          Number(s.slice(4, 6)) - 1,
          Number(s.slice(6))
        );
      if (d < new Date(now.getFullYear(), now.getMonth(), now.getDate()))
        d.setFullYear(now.getFullYear() + 1);
      return {
        value: `${Math.ceil(
          (d.getTime() -
            new Date(
              now.getFullYear(),
              now.getMonth(),
              now.getDate()
            ).getTime()) /
            86400000
        )} days`,
        note: 'Days until the next occurrence.'
      };
    }
  },
  {
    id: 'area',
    group: 'Construction',
    name: 'Land area conversion',
    fields: [f('sqft', 'Area in square feet', 1000)],
    result: (v) => ({
      value: `${round(v.sqft / 43560)} acres · ${round(
        v.sqft / 435.6
      )} cents · ${round(v.sqft / 10.7639)} m²`
    })
  },
  {
    id: 'concrete',
    group: 'Construction',
    name: 'Concrete volume',
    fields: [
      f('length', 'Length (m)', 5),
      f('width', 'Width (m)', 3),
      f('depth', 'Depth (cm)', 10)
    ],
    result: (v) => ({
      value: round((v.length * v.width * v.depth) / 100),
      unit: 'm³',
      note: 'Add a suitable allowance for site waste.'
    })
  },
  {
    id: 'tiles',
    group: 'Construction',
    name: 'Tile quantity',
    fields: [
      f('area', 'Floor area (m²)', 20),
      f('tile', 'Tile area (m²)', 0.36),
      f('waste', 'Waste allowance (%)', 10)
    ],
    result: (v) => ({
      value:
        v.tile > 0
          ? Math.ceil((v.area * (1 + v.waste / 100)) / v.tile)
          : 'Tile area must be greater than zero',
      note: 'Round up to whole tiles; check package coverage.'
    })
  },
  {
    id: 'paint',
    group: 'Construction',
    name: 'Paint quantity',
    fields: [
      f('area', 'Paintable area (m²)', 50),
      f('coverage', 'Coverage per litre (m²)', 10),
      f('coats', 'Number of coats', 2)
    ],
    result: (v) => ({
      value:
        v.coverage > 0
          ? round((v.area * v.coats) / v.coverage, 1)
          : 'Coverage must be greater than zero',
      unit: 'litres'
    })
  },
  {
    id: 'bricks',
    group: 'Construction',
    name: 'Brick count estimate',
    fields: [
      f('area', 'Wall area (m²)', 10),
      f('per', 'Bricks per m²', 60),
      f('waste', 'Waste allowance (%)', 5)
    ],
    result: (v) => ({
      value: Math.ceil(v.area * v.per * (1 + v.waste / 100)),
      note: 'Actual count depends on brick size, joints, openings, and bond.'
    })
  },
  {
    id: 'cement',
    group: 'Construction',
    name: 'Cement bag estimate',
    fields: [
      f('volume', 'Concrete volume (m³)', 1),
      f('bags', 'Cement bags per m³', 7)
    ],
    result: (v) => ({
      value: Math.ceil(v.volume * v.bags),
      unit: 'bags',
      note: 'Use your engineer’s mix design for ordering.'
    })
  },
  {
    id: 'roofing',
    group: 'Construction',
    name: 'Roofing area',
    fields: [
      f('length', 'Roof length (m)', 10),
      f('slope', 'Slope length (m)', 6),
      f('waste', 'Waste allowance (%)', 10)
    ],
    result: (v) => ({
      value: round(v.length * v.slope * (1 + v.waste / 100)),
      unit: 'm²'
    })
  },
  {
    id: 'construction-cost',
    group: 'Construction',
    name: 'Construction cost estimate',
    fields: [
      f('area', 'Built-up area (m²)', 100),
      f('rate', 'Cost per m²', 1500),
      f('extra', 'Contingency (%)', 10)
    ],
    result: (v) => ({
      value: round(v.area * v.rate * (1 + v.extra / 100)),
      note: 'Planning estimate only; local labor, material, permits, and site conditions vary.'
    })
  },
  {
    id: 'bmi',
    group: 'Health & fitness',
    name: 'BMI calculator',
    fields: [f('weight', 'Weight (kg)', 70), f('height', 'Height (cm)', 170)],
    result: (v) => ({
      value:
        v.height > 0
          ? round(v.weight / (v.height / 100) ** 2)
          : 'Height must be greater than zero',
      note: 'Screening measure only; not a diagnosis.'
    })
  },
  {
    id: 'bmr',
    group: 'Health & fitness',
    name: 'BMR estimate',
    fields: [
      f('weight', 'Weight (kg)', 70),
      f('height', 'Height (cm)', 170),
      f('age', 'Age (years)', 30),
      f('sex', 'Mifflin–St Jeor constant: 5 male, −161 female', 5)
    ],
    result: (v) => ({
      value: round(10 * v.weight + 6.25 * v.height - 5 * v.age + v.sex),
      unit: 'kcal/day',
      note: 'Estimate only; individual needs vary.'
    })
  },
  {
    id: 'calories',
    group: 'Health & fitness',
    name: 'Daily calorie estimate',
    fields: [
      f('bmr', 'Estimated BMR (kcal/day)', 1500),
      f('activity', 'Activity multiplier (1.2–2.0)', 1.4)
    ],
    result: (v) => ({
      value: round(v.bmr * v.activity),
      unit: 'kcal/day',
      note: 'General estimate, not individualized medical or nutrition advice.'
    })
  },
  {
    id: 'water',
    group: 'Health & fitness',
    name: 'Daily water estimate',
    fields: [
      f('weight', 'Weight (kg)', 70),
      f('ml', 'Starting estimate (ml/kg)', 35)
    ],
    result: (v) => ({
      value: round((v.weight * v.ml) / 1000, 1),
      unit: 'litres/day',
      note: 'Needs vary with activity, climate, health, and diet.'
    })
  },
  {
    id: 'body-fat',
    group: 'Health & fitness',
    name: 'Body fat estimate (BMI method)',
    fields: [
      f('bmi', 'BMI', 24),
      f('age', 'Age (years)', 30),
      f('sex', 'BMI formula constant: 1 male, 0 female', 1)
    ],
    result: (v) => ({
      value: round(1.2 * v.bmi + 0.23 * v.age - 10.8 * v.sex - 5.4),
      unit: '%',
      note: 'Rough population estimate only; it can differ substantially from measured body composition.'
    })
  },
  {
    id: 'ideal-weight',
    group: 'Health & fitness',
    name: 'Healthy weight range estimate',
    fields: [f('height', 'Height (cm)', 170)],
    result: (v) => {
      const m = v.height / 100;
      return {
        value: `${round(18.5 * m * m)}–${round(24.9 * m * m)} kg`,
        note: 'Uses a general adult BMI range; it is not a personal health target.'
      };
    }
  },
  {
    id: 'macros',
    group: 'Health & fitness',
    name: 'Macronutrient planner',
    fields: [
      f('calories', 'Daily calorie target', 2000),
      f('protein', 'Protein share (%)', 25),
      f('carbs', 'Carbohydrate share (%)', 50),
      f('fat', 'Fat share (%)', 25)
    ],
    result: (v) => ({
      value: `Protein ${round(
        (v.calories * v.protein) / 100 / 4
      )} g · Carbs ${round((v.calories * v.carbs) / 100 / 4)} g · Fat ${round(
        (v.calories * v.fat) / 100 / 9
      )} g`,
      note: `Shares total ${round(v.protein + v.carbs + v.fat)}% of calories.`
    })
  },
  {
    id: 'subnet',
    group: 'Developer & technology',
    name: 'IPv4 subnet calculator',
    fields: [
      text('ip', 'IPv4 address', '192.168.1.10'),
      f('cidr', 'CIDR prefix (0–32)', 24)
    ],
    result: (v) => {
      const oct = String(v.ip).split('.').map(Number);
      if (oct.some((x) => x > 255) || v.cidr < 0 || v.cidr > 32)
        return { value: 'Enter a valid IPv4 address and prefix from 0 to 32' };
      const ip = oct.reduce((a, x) => (a * 256 + x) >>> 0, 0),
        mask = v.cidr === 0 ? 0 : (0xffffffff << (32 - v.cidr)) >>> 0,
        network = (ip & mask) >>> 0,
        format = (x: number) =>
          [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255].join('.');
      return {
        value: `Network ${format(network)} · Broadcast ${format(
          (network | (~mask >>> 0)) >>> 0
        )}`,
        note: `Subnet mask ${format(mask)} · ${
          v.cidr <= 30
            ? Math.max(0, 2 ** (32 - v.cidr) - 2)
            : 2 ** (32 - v.cidr)
        } addresses`
      };
    }
  },
  {
    id: 'latency',
    group: 'Developer & technology',
    name: 'API latency summary',
    fields: [
      text(
        'values',
        'Response times in ms (comma or space separated)',
        '125, 180, 210, 145'
      )
    ],
    result: (v) => {
      const a = String(v.values)
        .split(/[\s,;]+/)
        .map(Number)
        .filter(Number.isFinite)
        .sort((x, y) => x - y);
      return a.length
        ? {
            value: `Mean ${round(
              a.reduce((s, x) => s + x, 0) / a.length
            )} ms · P95 ${round(
              a[Math.min(a.length - 1, Math.ceil(a.length * 0.95) - 1)]
            )} ms · ${a.length} requests`
          }
        : { value: 'Enter response-time values in milliseconds' };
    }
  },
  {
    id: 'bandwidth',
    group: 'Developer & technology',
    name: 'Data transfer time',
    fields: [
      f('size', 'File size (MB)', 100),
      f('speed', 'Connection speed (Mbps)', 50)
    ],
    result: (v) => ({
      value:
        v.speed > 0
          ? round((v.size * 8) / v.speed, 1)
          : 'Speed must be greater than zero',
      unit: 'seconds',
      note: 'Theoretical estimate; real transfers have protocol and network overhead.'
    })
  }
];

export default function CalculationCenter({ title }: ToolComponentProps) {
  const groups = [...new Set(calculators.map((x) => x.group))];
  const [group, setGroup] = useState<Group>(groups[0]);
  const available = useMemo(
    () => calculators.filter((x) => x.group === group),
    [group]
  );
  const [id, setId] = useState(available[0].id);
  const calc = available.find((x) => x.id === id) ?? available[0];
  const [values, setValues] = useState<Record<string, string>>({});
  const setGroupSafe = (next: Group) => {
    setGroup(next);
    setId(calculators.find((x) => x.group === next)!.id);
    setValues({});
  };
  const parsed = Object.fromEntries(
    calc.fields.map((x) => [
      x.key,
      x.kind === 'text'
        ? String(values[x.key] ?? x.initial ?? '')
        : Number(values[x.key] ?? x.initial ?? 0)
    ])
  );
  const result = calc.result(parsed);
  return (
    <div className="calc-center">
      <header>
        <span>CALCULATION TECHNIQUES & TOOLS</span>
        <h2>{title}</h2>
        <p>Useful estimates, calculated privately in your browser.</p>
      </header>
      <nav aria-label="Calculation categories">
        {groups.map((x) => (
          <button
            key={x}
            className={x === group ? 'active' : ''}
            onClick={() => setGroupSafe(x)}
          >
            {x}
          </button>
        ))}
      </nav>
      <label className="calc-picker">
        Choose a calculator
        <select
          value={calc.id}
          onChange={(e) => {
            setId(e.target.value);
            setValues({});
          }}
        >
          {available.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <div className="calc-card">
        <h3>{calc.name}</h3>
        <div className="calc-fields">
          {calc.fields.map((field) => (
            <label key={field.key}>
              <span>{field.label}</span>
              <input
                inputMode={field.kind === 'text' ? 'text' : 'decimal'}
                type="text"
                value={values[field.key] ?? field.initial ?? ''}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [field.key]: e.target.value }))
                }
              />
            </label>
          ))}
        </div>
        <div className="calc-result">
          <span>
            RESULT
            {typeof result.value === 'number' && calc.fields[0].unit
              ? ' · ' + calc.fields[0].unit
              : ''}
          </span>
          <strong>
            {typeof result.value === 'number' && !Number.isFinite(result.value)
              ? 'Check the values'
              : String(result.value)}
            {result.unit ? ' ' + result.unit : ''}
          </strong>
          {result.note && <p>{result.note}</p>}
        </div>
        {['Finance', 'Health & fitness', 'Construction'].includes(group) && (
          <p className="calc-disclaimer">
            Estimates for planning and education. Confirm financial, health, and
            construction decisions with a qualified professional.
          </p>
        )}
      </div>
    </div>
  );
}
