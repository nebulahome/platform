/**
 * The scene editor lab (`pnpm preview:scene`, development only): the whole editor on a sample
 * house (`testing/scene-samples.ts`), as the application frames it, with a rail's room at the
 * left. Reads and saves are answered in the page, and so are Try and Apply, a moment later:
 * every entity answers but the one that cannot be reached and those named in the address.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';

import {
  sceneCreateSchema,
  sceneTryRequestSchema,
  sceneUpdateSchema,
  type SceneRun,
  type SceneView,
} from '@nebulahome/contracts';
import { Toaster } from '@nebulahome/ui';

import { useSession } from '@/auth/session-store';
import { applyLanguage } from '@/i18n/language';
import { SceneEditorPage } from '@/routes/library/scene-editor/scene-editor-page';
import { ScenesPage } from '@/routes/library/scenes-page';
import {
  aScene,
  GUESTS,
  MOVIE_NIGHT,
  outcomeOf,
  runsOf,
  SCENE_AREAS,
  SCENE_DEVICES,
  SCENE_ENTITIES,
  SCENE_TAGS,
  seedSceneHouse,
} from '@/testing/scene-samples';

import './styles/globals.css';

const QUERY = new URLSearchParams(globalThis.location.search);

/** The entities that do not answer. */
const SILENT = new Set(QUERY.getAll('silent'));

/** How long the house takes to answer. */
const ANSWER_MS = 1200;

/** Every light and cover on its own, and the other things. */
const MANY = aScene(
  'd3',
  'Good night',
  SCENE_ENTITIES.filter((entity) => ['light', 'switch'].includes(entity.domain)).map((entity) => [
    { kind: 'entity', entityId: entity.entityId },
    ['on_off', { command: entity.entityId.startsWith('light.bedside') ? 'turn_on' : 'turn_off' }],
  ]),
  { icon: 'moon' },
);

/** The scenes as they now stand, and the times each was applied. */
const scenes = new Map<string, SceneView>(
  [MOVIE_NIGHT, GUESTS, MANY].map((scene) => [scene.id, scene]),
);
const runs = new Map<string, SceneRun[]>([[MOVIE_NIGHT.id, runsOf(MOVIE_NIGHT, Date.now())]]);

/**
 * An area's key.
 *
 * @param areaId - Its id, if any.
 * @returns The key; null for none.
 */
const keyOf = (areaId: string | null | undefined): string | null =>
  SCENE_AREAS.find((area) => area.id === areaId)?.key ?? null;

/**
 * Waits as the house would.
 *
 * @returns Once it has answered.
 */
async function answered(): Promise<void> {
  await new Promise((resolve) => {
    globalThis.setTimeout(resolve, ANSWER_MS);
  });
}

/**
 * Answers a call about the scenes or the house.
 *
 * @param method - The method.
 * @param path - The path below `/api/v1`, without its query.
 * @param body - What was sent.
 * @returns The body, or undefined for a call the lab does not answer.
 */
async function answer(method: string, path: string, body: unknown): Promise<unknown> {
  const [, id = '', part] = /^\/scenes(?:\/([^/]+))?(?:\/([^/]+))?$/u.exec(path) ?? [];
  const scene = scenes.get(id);

  switch (path) {
    case '/areas': {
      return { items: SCENE_AREAS };
    }
    case '/devices': {
      return { items: SCENE_DEVICES };
    }
    case '/entities': {
      return { items: SCENE_ENTITIES };
    }
    case '/tags': {
      return { items: SCENE_TAGS };
    }
    case '/automations': {
      return { items: [] };
    }
    case '/scenes/try': {
      const { members, only } = sceneTryRequestSchema.parse(body);

      await answered();

      return outcomeOf(members, only, SILENT);
    }
    case '/scenes': {
      if (method === 'GET') {
        return { items: [...scenes.values()] };
      }

      const { areaId, ...created } = sceneCreateSchema.parse(body);
      const made: SceneView = {
        ...created,
        id: globalThis.crypto.randomUUID(),
        icon: created.icon ?? null,
        areaKey: keyOf(areaId),
        missing: { entities: [], areas: [], tags: [] },
        counts: [],
        lastRun: null,
      };

      scenes.set(made.id, made);

      return made;
    }
    default: {
      break;
    }
  }

  if (scene === undefined) {
    return undefined;
  }

  if (part === 'runs') {
    return { items: runs.get(id) ?? [] };
  }

  if (part === 'users') {
    return { automations: ['TV turns on after sunset'], aliases: [] };
  }

  if (part === 'apply') {
    await answered();

    const run: SceneRun = {
      id: globalThis.crypto.randomUUID(),
      sceneId: id,
      time: new Date(),
      startedBy: { kind: 'manual' },
      startedByName: 'Anna',
      ...outcomeOf(scene.members, undefined, SILENT, scene.onFailure),
    };

    runs.set(id, [run, ...(runs.get(id) ?? [])]);
    scenes.set(id, { ...scene, lastRun: { id: run.id, time: run.time, result: run.result } });

    return run;
  }

  if (method === 'PATCH') {
    const { areaId, ...changed } = sceneUpdateSchema.parse(body);
    const next = {
      ...scene,
      ...changed,
      ...(areaId === undefined ? {} : { areaKey: keyOf(areaId) }),
    };

    // The change is parsed: a field left out is absent, never undefined.
    scenes.set(id, next as SceneView);
  } else if (method === 'DELETE') {
    scenes.delete(id);

    return scene;
  }

  return scenes.get(id);
}

/** The fetch the page started with. */
const networkFetch = globalThis.fetch.bind(globalThis);

/**
 * Answers what the lab can, and lets the rest out.
 *
 * @param input - What is fetched.
 * @param init - How.
 * @returns The answer.
 */
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const path = new URL(url, globalThis.location.href).pathname.replace(/^\/api\/v1/u, '');
  const body: unknown =
    typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
  const answeredWith = await answer(init?.method ?? 'GET', path, body);

  return answeredWith === undefined ? networkFetch(input, init) : Response.json(answeredWith);
};

useSession.setState({
  /**
   * Whether the person holds a permission.
   *
   * @returns True: the lab shows everything.
   */
  can: () => true,
});

const cache = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});

seedSceneHouse(cache, [...scenes.values()]);

const NAMES: Readonly<Record<string, SceneView>> = {
  movie_night: MOVIE_NIGHT,
  guests: GUESTS,
  many: MANY,
};
const opened = QUERY.get('scene') ?? 'movie_night';
const root = document.querySelector('#root');

document.documentElement.dataset['theme'] = QUERY.get('theme') === 'light' ? 'light' : 'dark';

if (root !== null) {
  await applyLanguage(QUERY.get('lang') === 'it' ? 'it' : 'en');
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={cache}>
        <MemoryRouter
          initialEntries={[
            `/scenes/${opened === 'new' ? 'new' : (NAMES[opened] ?? MOVIE_NIGHT).id}`,
          ]}
        >
          <div className="relative flex h-screen overflow-hidden bg-canvas text-foreground [--rail-inset:80px]">
            <div
              aria-hidden="true"
              className="absolute inset-y-4 left-4 z-10 w-16 rounded-panel border border-border bg-surface"
            />
            <main className="relative ml-20 flex min-w-0 grow flex-col">
              <Routes>
                <Route path="/scenes" element={<ScenesPage />} />
                <Route path="/scenes/new" element={<SceneEditorPage />} />
                <Route path="/scenes/:sceneId" element={<SceneEditorPage />} />
              </Routes>
            </main>
          </div>
        </MemoryRouter>
        <Toaster />
      </QueryClientProvider>
    </StrictMode>,
  );
}
