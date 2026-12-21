import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { WizardSteps } from './wizard-steps.js';

describe('WizardSteps', () => {
  it('marks the step that failed, in words too', () => {
    render(
      <WizardSteps
        steps={['File', 'Upload', 'Ready']}
        current={1}
        failedIndex={1}
        layout="stacked"
      />,
    );

    const failed = screen.getByText('Upload');

    expect(failed.className).toContain('text-danger');
    expect(failed.textContent).toBe('Upload, failed');
    expect(screen.getByText('File').textContent).toBe('File, done');
  });

  it('draws no failure without one', () => {
    render(<WizardSteps steps={['File', 'Upload']} current={1} />);

    expect(document.querySelector('.text-danger')).toBeNull();
  });
});
