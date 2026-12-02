// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ResumeBuilder from './index';
import { DRAFT_KEY, exampleResume } from './model';

afterEach(() => {
  cleanup();
  localStorage.clear();
});
const open = () =>
  render(
    <MemoryRouter>
      <ResumeBuilder />
    </MemoryRouter>
  );

it('saves, duplicates, renames and compares versions without replacing the current draft', async () => {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(exampleResume()));
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Saved versions' }));
  fireEvent.change(screen.getByLabelText('New version name'), {
    target: { value: 'Design role' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save current version' }));
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
  fireEvent.change(screen.getByLabelText('Rename Design role copy'), {
    target: { value: 'Another role' }
  });
  fireEvent.click(screen.getAllByRole('button', { name: 'Compare' })[0]);
  expect(screen.getByText('Design role → current draft')).toBeInTheDocument();
  const versions = JSON.parse(localStorage.getItem(DRAFT_KEY + '.versions')!);
  expect(versions.map((v: { name: string }) => v.name)).toEqual([
    'Design role',
    'Another role'
  ]);
});

it('updates the preview and restores the saved draft on remount', async () => {
  const view = open();
  fireEvent.change(screen.getByLabelText('Full name'), {
    target: { value: 'Taylor Example' }
  });
  expect(
    screen.getByRole('heading', { name: 'Taylor Example' })
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!).contact.name).toBe(
      'Taylor Example'
    )
  );
  view.unmount();
  open();
  expect(screen.getByLabelText('Full name')).toHaveValue('Taylor Example');
  expect(screen.queryByText('Ad space')).not.toBeInTheDocument();
});

it('does not overwrite a damaged draft until the user edits', () => {
  localStorage.setItem(DRAFT_KEY, 'broken backup');
  open();
  expect(screen.getByRole('status')).toHaveTextContent('Could not restore');
  expect(localStorage.getItem(DRAFT_KEY)).toBe('broken backup');
});

it('clears storage after explicit deletion without saving a blank draft again', async () => {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(exampleResume()));
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Delete my draft' }));
  expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  await waitFor(() => expect(localStorage.getItem(DRAFT_KEY)).toBeNull());
  expect(screen.getByLabelText('Full name')).toHaveValue('');
});
