import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useState } from 'react';
import NumericInputWithUnit from './NumericInputWithUnit';
function Harness() {
  const [value, setValue] = useState({ value: 1000, unit: 'm' });
  return (
    <>
      <NumericInputWithUnit
        value={value}
        defaultPrefix="k"
        onOwnChange={setValue}
      />
      <output data-testid="canonical">{value.value}</output>
    </>
  );
}
describe('unit input', () => {
  it('applies the prefix once and preserves it on further edits', async () => {
    render(<Harness />);
    const input = screen.getByLabelText('Value');
    await waitFor(() => expect(input).toHaveValue('1'));
    fireEvent.change(input, { target: { value: '2' } });
    expect(screen.getByTestId('canonical')).toHaveTextContent('2000');
    expect(input).toHaveValue('2');
    fireEvent.change(input, { target: { value: '2.5' } });
    expect(screen.getByTestId('canonical')).toHaveTextContent('2500');
    expect(input).toHaveValue('2.5');
  });
});
