/**
 * Reading a scene to apply it: its settings and its members, by id or by key.
 *
 * Read each time a scene is applied rather than held: a scene is applied a few times a day, and
 * reading it fresh means an edit in the interface is what the next apply does, with nothing to
 * keep in step.
 */
import { eq } from 'drizzle-orm';

import { sceneMembersSchema, type OnFailure, type SceneMember } from '@nebulahome/contracts';
import { schema, type Database } from '@nebulahome/db';

/** A scene, ready to apply. */
export type SceneRecord = {
  readonly id: string;
  readonly key: string;
  readonly onFailure: OnFailure;
  readonly members: readonly SceneMember[];
};

/** Which scene: by its row id, as the API asks, or by its key, as an automation names it. */
export type SceneRef = { readonly id: string } | { readonly key: string };

/**
 * Reads one scene.
 *
 * @param db - The database.
 * @param ref - Which scene.
 * @returns The scene, or undefined when there is none.
 */
export async function loadScene(db: Database, ref: SceneRef): Promise<SceneRecord | undefined> {
  const { id, key, onFailure, members } = schema.registry.scenes;
  const [scene] = await db
    .select({ id, key, onFailure, members })
    .from(schema.registry.scenes)
    .where('id' in ref ? eq(id, ref.id) : eq(key, ref.key))
    .limit(1);

  return scene === undefined
    ? undefined
    : { ...scene, members: sceneMembersSchema.parse(scene.members) };
}
