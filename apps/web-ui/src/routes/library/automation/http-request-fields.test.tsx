import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import type { AutomationAction } from '@nebulahome/contracts';

import { freeName, HttpRequestFields } from '@/routes/library/automation/http-request-fields';

/** A request. */
type HttpAction = Extract<AutomationAction, { type: 'http_request' }>;

describe('freeName', () => {
  it('gives the first p-number not taken', () => {
    expect(freeName([])).toBe('p1');
    expect(freeName(['p1', 'p2'])).toBe('p3');
    expect(freeName(['p2', 'door'])).toBe('p1');
  });
});

describe('the fields of a request', () => {
  it('renames a parameter where it is used, and keeps Authorization secret', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const seen: { action?: HttpAction } = {};

    /**
     * The fields, holding the request as a panel does.
     *
     * @returns The fields.
     */
    function Harness() {
      const [action, setAction] = useState<HttpAction>({
        type: 'http_request',
        method: 'POST',
        url: '',
        variables: { door: 'binary_sensor.front_door' },
        headers: [{ name: 'Authorization', value: { $sealed: true, ref: 'a1b2c3d4e5f60718' } }],
        body: { kind: 'json', text: '{ "door": {{ door }} }' },
        timeoutMs: 10_000,
      });

      return (
        <HttpRequestFields
          layout="panel"
          action={action}
          onChange={(next) => {
            if (next.type === 'http_request') {
              seen.action = next;
              setAction(next);
            }
          }}
        />
      );
    }

    client.setQueryData(['library', 'entities'], []);
    render(
      <QueryClientProvider client={client}>
        <Harness />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'front' } });

    expect(seen.action).toMatchObject({
      variables: { front: 'binary_sensor.front_door' },
      body: { kind: 'json', text: '{ "door": {{ front }} }' },
    });
    expect(screen.getByLabelText('Value of Authorization')).toHaveProperty('type', 'password');
    expect(screen.getByText('Secret')).toBeTruthy();
    expect(screen.getByText('Valid JSON')).toBeTruthy();
  });
});
