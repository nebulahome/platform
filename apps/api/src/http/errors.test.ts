/**
 * Turning failures into the one error body.
 *
 * The case worth guarding hardest is the last one: an unexpected error must not put its message
 * in the response. Those messages are written for developers and routinely name a table, a
 * column or a path, none of which an unauthenticated caller should learn from a 500.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  AdapterError,
  ConflictError,
  DeviceUnavailableError,
  ERROR_CODES,
  NotFoundError,
  PermissionError,
  UpstreamError,
  ValidationError,
} from '@nebulahome/contracts';
import type { PlatformLogger } from '@nebulahome/logging';

import {
  createErrorHandler,
  handleNotFound,
  loggedPath,
  toErrorBody,
  toErrorShape,
  toValidationIssues,
} from './errors.js';

describe('loggedPath', () => {
  it('leaves out the query, and hides the id that is a webhook’s credential', () => {
    expect(loggedPath('/api/v1/entities?cursor=abc&token=x')).toBe('/api/v1/entities');
    expect(loggedPath('/api/hooks/0123456789abcdef0123456789abcdef?key=1')).toBe('/api/hooks/***');
    expect(loggedPath('/api/calendar/9f8e7d6c5b4a39281706f5e4d3c2b1a0.ics')).toBe(
      '/api/calendar/***.ics',
    );
    expect(loggedPath('/api/calendar/9f8e7d6c5b4a')).toBe('/api/calendar/***');
    expect(loggedPath(`/api/v1/backup/downloads/${'Ab_-'.repeat(10)}xyz`)).toBe(
      '/api/v1/backup/downloads/***',
    );
    expect(loggedPath(`/api/v1/${'a'.repeat(400)}`)).toHaveLength(300);
  });
});

describe('createErrorHandler', () => {
  it.each([
    [new Error('relation does not exist'), 'error'],
    [new DeviceUnavailableError('Nobody is listening'), 'warn'],
    [new AdapterError('The printer refused'), 'warn'],
    [new NotFoundError('No such device'), 'debug'],
  ])('logs %s as what it is', (error, level) => {
    const logged: string[] = [];
    const logger = Object.fromEntries(
      ['error', 'warn', 'debug'].map((each) => [each, (): number => logged.push(each)]),
    );
    const request: Partial<FastifyRequest> = { url: '/api/v1/devices', traceId: 'trace' };
    const reply = { status: () => reply, send: () => reply };

    createErrorHandler(logger as unknown as PlatformLogger)(
      error,
      request as FastifyRequest,
      reply as unknown as FastifyReply,
    );

    expect(logged).toEqual([level]);
  });
});

describe('handleNotFound', () => {
  it('scrubs query strings and credential segments from 404 messages', () => {
    let sentStatus: number | undefined;
    let sentBody: unknown;
    const reply = {
      status(code: number) {
        sentStatus = code;

        return reply;
      },
      send(body: unknown) {
        sentBody = body;

        return reply;
      },
    };
    const request = {
      method: 'GET',
      url: '/api/v1/missing?code=secret-code&state=secret-state',
      traceId: 'trace-404',
    };

    handleNotFound(
      request as Parameters<typeof handleNotFound>[0],
      reply as Parameters<typeof handleNotFound>[1],
    );

    expect(sentStatus).toBe(404);
    expect(sentBody).toMatchObject({
      error: {
        code: ERROR_CODES.NOT_FOUND,
        message: 'No route for GET /api/v1/missing',
        traceId: 'trace-404',
      },
    });
    expect(JSON.stringify(sentBody)).not.toContain('secret-code');
    expect(JSON.stringify(sentBody)).not.toContain('secret-state');
  });
});

describe('toErrorShape', () => {
  it('keeps a platform error whole', () => {
    const shape = toErrorShape(
      new NotFoundError('No entity light.spare', { details: { entityId: 'light.spare' } }),
    );

    expect(shape).toEqual({
      status: 404,
      code: ERROR_CODES.NOT_FOUND,
      message: 'No entity light.spare',
      details: { entityId: 'light.spare' },
    });
  });

  it.each([
    [new ValidationError('bad'), 400, ERROR_CODES.VALIDATION],
    [new ConflictError('taken'), 409, ERROR_CODES.CONFLICT],
    [new PermissionError('nope'), 403, ERROR_CODES.PERMISSION],
    [new DeviceUnavailableError('silent'), 503, ERROR_CODES.DEVICE_UNAVAILABLE],
    [new UpstreamError('no map server'), 503, ERROR_CODES.UPSTREAM],
  ])('maps %s to its own status', (error, status, code) => {
    const shape = toErrorShape(error);

    expect(shape.status).toBe(status);
    expect(shape.code).toBe(code);
  });

  it('turns a schema failure into a 400 that names the fields', () => {
    const parsed = z.object({ level: z.number().min(0) }).safeParse({ level: -1 });
    const shape = toErrorShape(parsed.success ? new Error('unreachable') : parsed.error);

    expect(shape.status).toBe(400);
    expect(shape.code).toBe(ERROR_CODES.VALIDATION);
    expect(shape.details['issues']).toEqual([
      expect.objectContaining({ path: 'level' }) as unknown,
    ]);
  });

  it('keeps the status a framework failure already carries', () => {
    const shape = toErrorShape({ statusCode: 429, message: 'Rate limit exceeded' });

    expect(shape.status).toBe(429);
    expect(shape.message).toBe('Rate limit exceeded');
  });

  it('reads a framework 404 as a not-found', () => {
    expect(toErrorShape({ statusCode: 404, message: 'Not Found' }).code).toBe(
      ERROR_CODES.NOT_FOUND,
    );
  });

  it('never repeats the message of an error it did not expect', () => {
    const shape = toErrorShape(
      new Error('relation "auth.users" does not exist at /srv/app/dist/db.js:41'),
    );

    expect(shape.status).toBe(500);
    expect(shape.code).toBe(ERROR_CODES.INTERNAL);
    expect(shape.message).toBe('The request could not be completed');
    expect(shape.details).toEqual({});
  });

  it('survives something that is not an error at all', () => {
    expect(toErrorShape('a string').status).toBe(500);
    expect(toErrorShape(null).code).toBe(ERROR_CODES.INTERNAL);
  });
});

describe('toErrorBody', () => {
  it('produces exactly the envelope RULES.md 8.3 fixes', () => {
    const body = toErrorBody(
      toErrorShape(new ValidationError('bad')),
      '01JD8Z4K2P9QF3M7X1V6R8T2NB',
    );

    expect(Object.keys(body)).toEqual(['error']);
    expect(Object.keys(body.error).sort()).toEqual(['code', 'details', 'message', 'traceId']);
    expect(body.error.traceId).toBe('01JD8Z4K2P9QF3M7X1V6R8T2NB');
  });
});

describe('toValidationIssues', () => {
  it('names a nested field by its path', () => {
    const parsed = z
      .object({ command: z.object({ level: z.number() }) })
      .safeParse({ command: { level: 'bright' } });

    expect(parsed.success).toBe(false);

    if (!parsed.success) {
      expect(toValidationIssues(parsed.error)[0]?.path).toBe('command.level');
    }
  });
});
