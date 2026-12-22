import { describe, expect, it } from 'vitest';

import { typedImageOf } from './typed-image';

describe('typedImageOf', () => {
  it('looks words up on Docker Hub', () => {
    expect(typedImageOf(' jellyfin ')).toEqual({ query: 'jellyfin', exact: null, isPinned: false });
    expect(typedImageOf('linuxserver/sonarr')).toMatchObject({
      query: 'linuxserver/sonarr',
      exact: null,
    });
    expect(typedImageOf('')).toEqual({ query: '', exact: null, isPinned: false });
  });

  it('takes an image of another registry as it is, and asks Docker Hub nothing', () => {
    expect(typedImageOf('ghcr.io/owner/app')).toEqual({
      query: '',
      exact: { registry: 'ghcr.io', image: 'ghcr.io/owner/app', tag: 'latest' },
      isPinned: false,
    });
    expect(typedImageOf('registry.lan:5000/app').exact).toMatchObject({
      registry: 'registry.lan:5000',
      image: 'registry.lan:5000/app',
    });
  });

  it('reads the tag apart, whose capitals count, unlike the name’s', () => {
    expect(typedImageOf('ghcr.io/Owner/App:v1.2-RC').exact).toEqual({
      registry: 'ghcr.io',
      image: 'ghcr.io/owner/app',
      tag: 'v1.2-RC',
    });
    expect(typedImageOf('nginx:1.27')).toMatchObject({
      query: 'nginx',
      exact: { registry: 'docker.io', image: 'nginx', tag: '1.27' },
    });
  });

  it('takes nothing half written, nor pinned to a digest', () => {
    expect(typedImageOf('ghcr.io/').exact).toBeNull();
    expect(typedImageOf('nginx:').exact).toBeNull();
    expect(typedImageOf('nginx@sha256:abc')).toEqual({ query: '', exact: null, isPinned: true });
  });
});
