import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import SubtitleConverter from './index';
import { tools, getToolCategories } from '../../../../tools';

afterEach(cleanup);

it('is discoverable in both Converters and Video tools', () => {
  const tool = tools.find(item => item.path === 'converters/subtitle-converter');
  expect(tool).toBeDefined();
  expect(getToolCategories(tool!)).toEqual(['converters', 'video']);
});

it('converts captions and clears stale results when input or format changes', () => {
  render(<SubtitleConverter />);
  fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
  fireEvent.click(screen.getByRole('button', { name: 'Convert to VTT' }));
  expect(
    (screen.getByLabelText('Converted subtitle text') as HTMLTextAreaElement)
      .value
  ).toContain('WEBVTT');
  expect(
    screen.getByRole('button', { name: 'Download .vtt' })
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Subtitle source text'), {
    target: { value: 'bad' }
  });
  expect(
    screen.queryByRole('button', { name: 'Download .vtt' })
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Convert to VTT' }));
  expect(screen.getByRole('alert')).toHaveTextContent('expected');
  fireEvent.click(screen.getByRole('button', { name: /ASS → SRT/ }));
  expect(screen.getByLabelText('Subtitle source text')).toHaveValue('');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Load example' }));
  fireEvent.click(screen.getByRole('button', { name: 'Convert to SRT' }));
  expect(
    (screen.getByLabelText('Converted subtitle text') as HTMLTextAreaElement)
      .value
  ).toContain('00:00:01,250');
  expect(
    screen.getByRole('button', { name: 'Download .srt' })
  ).toBeInTheDocument();
});
