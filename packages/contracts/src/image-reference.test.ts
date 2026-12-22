import { describe, expect, it } from 'vitest';

import { imageName, parseImageReference, registryPageOf } from './image-reference.js';
import { imageRepositorySchema } from './supervisor.js';

describe('parseImageReference', () => {
  it('puts a name with no registry on Docker Hub, an official one under library/', () => {
    expect(parseImageReference('nginx')).toEqual({
      registry: 'docker.io',
      repository: 'library/nginx',
      tag: 'latest',
      isTagged: false,
      digest: null,
    });
    expect(parseImageReference('koenkk/zigbee2mqtt:2.14.1')).toEqual({
      registry: 'docker.io',
      repository: 'koenkk/zigbee2mqtt',
      tag: '2.14.1',
      isTagged: true,
      digest: null,
    });
  });

  it("reads a registry's host, its port, and a digest", () => {
    expect(parseImageReference('ghcr.io/koenkk/zigbee2mqtt:latest')).toMatchObject({
      registry: 'ghcr.io',
      repository: 'koenkk/zigbee2mqtt',
      tag: 'latest',
    });
    expect(parseImageReference('registry.lan:5000/tools/app@sha256:abc')).toEqual({
      registry: 'registry.lan:5000',
      repository: 'tools/app',
      tag: 'latest',
      isTagged: false,
      digest: 'sha256:abc',
    });
  });
});

describe('imageName', () => {
  it('names the image as a pull does', () => {
    expect(imageName(parseImageReference('nginx:1.27'))).toBe('nginx');
    expect(imageName(parseImageReference('ghcr.io/owner/app:1'))).toBe('ghcr.io/owner/app');
  });
});

describe('registryPageOf', () => {
  it("links an image to its page on Docker Hub, GitHub's registry or Quay", () => {
    expect(registryPageOf(parseImageReference('eclipse-mosquitto:2'))).toBe(
      'https://hub.docker.com/_/eclipse-mosquitto',
    );
    expect(registryPageOf(parseImageReference('koenkk/zigbee2mqtt'))).toBe(
      'https://hub.docker.com/r/koenkk/zigbee2mqtt',
    );
    expect(registryPageOf(parseImageReference('ghcr.io/owner/app'))).toBe(
      'https://ghcr.io/owner/app',
    );
    expect(registryPageOf(parseImageReference('registry.lan:5000/app'))).toBe(null);
  });
});

describe('imageRepositorySchema', () => {
  it('takes an image with or without its registry, and the registry’s port', () => {
    for (const image of [
      'nginx',
      'koenkk/zigbee2mqtt',
      'ghcr.io/owner/group/app_one',
      'registry.lan:5000/tools/app',
    ]) {
      expect(imageRepositorySchema.safeParse(image).success, image).toBe(true);
    }
  });

  it('refuses a tag, which has a field of its own, and what is no image’s name', () => {
    for (const image of ['nginx:1.27', 'ghcr.io/owner/app:1.2', 'ghcr.io/', 'Owner/App', 'a@b']) {
      expect(imageRepositorySchema.safeParse(image).success, image).toBe(false);
    }
  });
});
