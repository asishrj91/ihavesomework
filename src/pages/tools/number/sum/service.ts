import Decimal from 'decimal.js';
const ExactDecimal = Decimal.clone({ precision: 100 });

export type NumberExtractionType = 'smart' | 'delimiter';

function getAllNumbers(text: string): string[] {
  const matches = text.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  return matches || [];
}
function getDelimitedNumbers(text: string, separator: string): string[] {
  const normalizedSeparator = separator.replace(/\\n/g, '\n').trim();
  const pattern = normalizedSeparator
    ? new RegExp(
        normalizedSeparator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*'
      )
    : /\s+/;

  return text
    .split(pattern)
    .map((part) => part.trim())
    .filter(
      (part) =>
        part !== '' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(part)
    );
}

export const compute = (
  input: string,
  extractionType: NumberExtractionType,
  printRunningSum: boolean,
  separator: string
): string => {
  const numbers =
    extractionType === 'smart'
      ? getAllNumbers(input)
      : getDelimitedNumbers(input, separator);

  if (printRunningSum) {
    let sum = new ExactDecimal(0);
    return (
      numbers.map((n) => (sum = sum.plus(n)).toString()).join('\n') +
      (numbers.length ? '\n' : '')
    );
  }

  return numbers
    .reduce((acc, n) => acc.plus(n), new ExactDecimal(0))
    .toString();
};
