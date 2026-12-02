import nerdamer from 'nerdamer-prime';
import 'nerdamer-prime/Algebra';
import 'nerdamer-prime/Solve';
import 'nerdamer-prime/Calculus';
import { GenericCalcType } from './data/types';
import { InitialValuesType } from './types';
import { convertUnit } from '../../../../lib/units';
function substitute(formula: string, variables: Record<string, number>) {
  let expression = nerdamer(formula);
  for (const [key, value] of Object.entries(variables)) {
    if (!Number.isFinite(value))
      throw new Error('Enter a valid number for every input.');
    expression = expression.sub(key, value.toString());
  }
  return expression;
}
function realNumber(expression: nerdamer.NerdamerExpression): number {
  const value = Number(expression.evaluate().toDecimal());
  if (!Number.isFinite(value))
    throw new Error('No finite real solution for these inputs.');
  return value;
}
export function numericSolveEquationFor(
  equation: string,
  variable: string,
  values: Record<string, number>
): number {
  const solved = substitute(equation, values).solveFor!(variable);
  const solutions = Array.isArray(solved) ? solved : [solved];
  const real = solutions.flatMap((solution) => {
    try {
      return [realNumber(solution)];
    } catch {
      return [];
    }
  });
  const unique = [...new Set(real)];
  if (!unique.length)
    throw new Error('No finite real solution for these inputs.');
  if (unique.length > 1)
    throw new Error(
      'Multiple solutions exist. Choose a different variable to solve for.'
    );
  return unique[0];
}
export function calculate(data: GenericCalcType, values: InitialValuesType) {
  const target = data.variables.find(
    (variable) => variable.name === values.outputVariable
  );
  if (!target || target.solvable === false)
    throw new Error('Select a variable to solve for.');
  const inputs: Record<string, number> = {};
  for (const variable of data.variables) {
    if (variable.name !== target.name) {
      const input = values.vars[variable.name];
      inputs[variable.name] = convertUnit(
        input.value,
        input.unit,
        variable.unit
      );
    }
  }
  const result = numericSolveEquationFor(
    target.formula || data.formula,
    target.name,
    inputs
  );
  const all = { ...inputs, [target.name]: result };
  const extra = Object.fromEntries(
    (data.extraOutputs || []).map((output) => [
      output.title,
      realNumber(substitute(output.formula, all))
    ])
  );
  return { result, extra };
}
