import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FileDrop } from './file-drop.js';

describe('FileDrop', () => {
  it('opens as a big zone with its note while nothing is chosen', () => {
    render(
      <FileDrop
        size="zone"
        accept=".nhbk"
        hint="Drop a backup file here"
        note="It is kept there until you delete it."
        onFile={vi.fn()}
      />,
    );

    expect(screen.getByText('Drop a backup file here').className).toContain('text-title');
    expect(screen.getByText('It is kept there until you delete it.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeTruthy();
  });

  it('becomes the strip once a file is chosen', () => {
    render(
      <FileDrop
        size="zone"
        accept=".nhbk"
        hint="Drop a backup file here"
        chosen={{ name: 'mine.nhbk', detail: '1.2 GB' }}
        onFile={vi.fn()}
      />,
    );

    expect(screen.queryByText('Drop a backup file here')).toBeNull();
    expect(screen.getByText('mine.nhbk')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Another file' })).toBeTruthy();
  });

  it('hands over a dropped file', () => {
    const onFile = vi.fn();
    const file = new File(['NHBACKUP'], 'mine.nhbk');

    render(<FileDrop size="zone" accept=".nhbk" hint="Drop it" onFile={onFile} />);
    fireEvent.drop(screen.getByText('Drop it'), { dataTransfer: { files: [file] } });

    expect(onFile).toHaveBeenCalledWith(file);
  });
});
