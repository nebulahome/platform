/**
 * One conversation with the hub (a pairing flow, ROOT PLAN_INTEGRATIONS_V2.md §5.7): signing in to
 * an account, recognising a device at an address, pairing a bridge, checking a changed connection.
 *
 * The caller starts it with its own form's values; from then on the hub decides: a question
 * (`ask`), something to do elsewhere and wait for (`link`, asked about again on its own), the end
 * (`connected`), or why it stopped (`failed`). This hook holds where the flow stands and the
 * answers being typed; `PairingSteps` draws the question and the wait, and the caller draws its own
 * form and what `connected` and `failed` lead to.
 */
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import type {
  JsonObject,
  PairingAction,
  PairingResult,
  PairingStep,
  SetupGroup,
} from '@nebulahome/contracts';

import { toMessage } from '@/lib/error-message';
import { actOnPairing, answerPairing, cancelPairing, pollPairing } from '@/library/api';
import {
  errorsByField,
  initialDraft,
  serverIssuesOf,
  toValues,
  type DraftValue,
  type SetupDraft,
} from '@/library/setup-values';

/**
 * Where a flow stands. While the hub is being asked it stays where it was (`Pairing.isBusy`), so
 * what is on screen waits in its place instead of giving way to a wait and then to the next step.
 */
export type PairingStage =
  /** Nothing begun, or back at the caller's form: the caller draws it. */
  | { readonly kind: 'idle' }

  /** More fields, answered under the flow's id, and what may be done instead of answering. */
  | {
      readonly kind: 'ask';
      readonly flowId: string;
      readonly message: string;
      readonly group: SetupGroup;
      readonly actions: readonly PairingAction[];
    }

  /** Something to do elsewhere; the hub is asked again every `pollMs`. */
  | {
      readonly kind: 'link';
      readonly flowId: string;
      readonly message: string;
      readonly url: string | undefined;
      readonly code: string | undefined;
      readonly pollMs: number;
    }

  /** Done. */
  | { readonly kind: 'connected'; readonly result: PairingResult }

  /** Over, and why; `field` names the caller's field to correct. */
  | {
      readonly kind: 'failed';
      readonly message: string;
      readonly field: string | undefined;
      readonly canAddAnyway: boolean;
    };

/** What a flow's caller hears. */
export type PairingOptions = {
  /** Called once the flow is connected, with what it ended in. */
  readonly onConnected?: (result: PairingResult) => void;

  /** A step already under way, shown from the start: the hub asked something elsewhere. */
  readonly initialStep?: PairingStep;
};

/** A flow, and what drives it. */
export type Pairing = {
  /** Where it stands. */
  readonly stage: PairingStage;

  /** The answers typed to the current question. */
  readonly answers: SetupDraft;

  /**
   * What is wrong, by field key: of the question while one is asked, else of the caller's form
   * (the server's word on the values it was sent, or the field a failure blames).
   */
  readonly errors: Readonly<Record<string, string>>;

  /** What went wrong that no field is blamed for; null when nothing did. */
  readonly problem: string | null;

  /** Whether the hub is being asked. */
  readonly isBusy: boolean;

  /** The action it is being asked for, by id; null when it is asked anything else, or nothing. */
  readonly busyAction: string | null;

  /**
   * Starts the flow; a flow still open is forgotten first.
   *
   * @param request - Sends the caller's form and returns the hub's first step.
   */
  readonly begin: (request: () => Promise<PairingStep>) => void;

  /**
   * Changes one answer.
   *
   * @param key - The field.
   * @param value - What it now holds.
   */
  readonly changeAnswer: (key: string, value: DraftValue) => void;

  /** Sends the answers to the question, when nothing in them is wrong. */
  readonly answer: () => void;

  /**
   * Presses one of the question's actions instead of answering it.
   *
   * @param action - Its id.
   */
  readonly act: (action: string) => void;

  /**
   * Puts the caller's form back (after a failure, or to change what was typed), forgetting a flow
   * still open and whatever the hub is still to answer.
   */
  readonly reset: () => void;

  /**
   * Shows a step the caller got some other way: the first step of a flow it began itself.
   *
   * @param step - The step.
   */
  readonly follow: (step: PairingStep) => void;
};

/**
 * The flow a stage still holds open on the hub, if it holds one.
 *
 * @param stage - Where the flow stands.
 * @returns Its id, or null when nothing is open.
 */
const openFlowOf = (stage: PairingStage): string | null =>
  stage.kind === 'ask' || stage.kind === 'link' ? stage.flowId : null;

/**
 * Where a step leaves the flow.
 *
 * @param step - The hub's answer.
 * @returns The stage it shows.
 */
const stageOf = (step: PairingStep): PairingStage => {
  switch (step.kind) {
    case 'connected':
      return { kind: 'connected', result: step.result };
    case 'ask':
      return {
        kind: 'ask',
        flowId: step.flowId,
        message: step.message,
        group: { constants: {}, fields: [...step.fields] },
        actions: step.actions ?? [],
      };
    case 'link':
      return {
        kind: 'link',
        flowId: step.flowId,
        message: step.message,
        url: step.url,
        code: step.code,
        pollMs: step.pollMs,
      };
    case 'failed':
      return {
        kind: 'failed',
        message: step.message,
        field: step.field,
        canAddAnyway: step.canAddAnyway,
      };
  }
};

/**
 * The answers a stage starts with: the defaults of what it asks.
 *
 * @param stage - The stage.
 * @returns The answers.
 */
const answersOf = (stage: PairingStage): SetupDraft =>
  stage.kind === 'ask' ? initialDraft(stage.group) : {};

/** One request to the hub. */
type Sending = {
  /** Sends it. */
  readonly request: () => Promise<PairingStep>;

  /** Which run of the flow it is of: an answer to a run given up is not followed. */
  readonly run: number;

  /** The action it presses, when it is one. */
  readonly action?: string;
};

/**
 * Holds one pairing flow. The flow is cancelled on the hub when the component unmounts midway, so
 * the hub forgets what it holds (a password among it).
 *
 * @param options - See {@link PairingOptions}.
 * @returns The flow; see {@link Pairing}.
 */
export function usePairing(options: PairingOptions = {}): Pairing {
  const [stage, setStage] = useState<PairingStage>(() =>
    options.initialStep === undefined ? { kind: 'idle' } : stageOf(options.initialStep),
  );
  const [answers, setAnswers] = useState<SetupDraft>(() => answersOf(stage));
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  // Read by the unmount clean-up, which sees only its first render's values otherwise.
  const openFlow = useRef<string | null>(null);
  // Counts up each time the flow is given up, so an answer that arrives after is told apart.
  const run = useRef(0);
  const onConnected = useRef(options.onConnected);

  useEffect(() => {
    onConnected.current = options.onConnected;
    openFlow.current = openFlowOf(stage);
  });

  /**
   * Moves on to what the hub answered.
   *
   * @param step - Its answer.
   */
  const follow = (step: PairingStep): void => {
    const next = stageOf(step);

    setProblem(null);
    setStage(next);
    setAnswers(answersOf(next));
    setErrors(
      next.kind === 'failed' && next.field !== undefined ? { [next.field]: next.message } : {},
    );

    if (next.kind === 'connected') {
      onConnected.current?.(next.result);
    }
  };

  const send = useMutation({
    /**
     * Asks the hub.
     *
     * @param sending - The request to send.
     * @returns Its answer.
     */
    mutationFn: async (sending: Sending): Promise<PairingStep> => sending.request(),

    /**
     * Moves on, unless the flow was given up meanwhile: then the hub is told to forget it.
     *
     * @param step - The hub's answer.
     * @param sending - What it answers.
     */
    onSuccess: (step: PairingStep, sending: Sending): void => {
      if (sending.run === run.current) {
        follow(step);
      } else if ('flowId' in step) {
        cancelPairing(step.flowId).catch(() => undefined);
      }
    },

    /**
     * Puts the server's word under the fields it names: the question's while one is asked, else
     * the caller's form's. A flow the server no longer knows ends back at the caller's form.
     *
     * @param error - What the request threw.
     * @param sending - The request.
     */
    onError: (error: unknown, sending: Sending): void => {
      if (sending.run !== run.current) {
        return;
      }

      const isAnswering = stage.kind === 'ask';
      const byField = errorsByField(serverIssuesOf(error), isAnswering ? 'answers' : 'values');
      const isAboutFields = Object.keys(byField).length > 0;

      setErrors(byField);
      setProblem(isAboutFields ? null : toMessage(error));

      if (!isAnswering || !isAboutFields) {
        setStage({ kind: 'idle' });
      }
    },
  });

  // While the owner does what a `link` step asks, the hub is asked again on its own. A timer is
  // something outside React to synchronise with (RULES.md 15.2).
  const linkFlow = stage.kind === 'link' ? stage.flowId : null;
  const linkEvery = stage.kind === 'link' ? stage.pollMs : 0;

  useEffect(() => {
    if (linkFlow === null) {
      return undefined;
    }

    let isCurrent = true;
    const timer = setTimeout(() => {
      pollPairing(linkFlow)
        .then((step) => {
          if (isCurrent) {
            follow(step);
          }
        })
        .catch((error: unknown) => {
          if (isCurrent) {
            setStage({ kind: 'idle' });
            setProblem(toMessage(error));
          }
        });
    }, linkEvery);

    return (): void => {
      isCurrent = false;
      clearTimeout(timer);
    };
    // `follow` reads only state setters and a ref.
  }, [linkFlow, linkEvery]);

  useEffect(
    () => (): void => {
      run.current += 1;

      if (openFlow.current !== null) {
        // Best effort: a flow the hub already forgot needs no cancelling.
        cancelPairing(openFlow.current).catch(() => undefined);
      }
    },
    [],
  );

  /** Forgets the flow on the hub, if one is open. */
  const forget = (): void => {
    const flowId = openFlowOf(stage);

    if (flowId !== null) {
      cancelPairing(flowId).catch(() => undefined);
    }
  };

  return {
    stage,
    answers,
    errors,
    problem,
    isBusy: send.isPending,
    busyAction: send.isPending ? (send.variables.action ?? null) : null,
    /**
     * Starts the flow.
     *
     * @param request - Sends the form and returns the first step.
     */
    begin: (request) => {
      forget();
      setErrors({});
      setProblem(null);
      send.mutate({ request, run: run.current });
    },
    /**
     * Changes one answer.
     *
     * @param key - The field.
     * @param value - What it holds.
     */
    changeAnswer: (key, value) => {
      setAnswers((current) => ({ ...current, [key]: value }));
    },
    /** Sends the answers. */
    answer: () => {
      if (stage.kind !== 'ask') {
        return;
      }

      const reading = toValues(stage.group, answers, 'complete');

      setErrors(reading.errors);
      setProblem(null);

      if (Object.keys(reading.errors).length === 0) {
        const { flowId } = stage;
        const values: JsonObject = reading.values;

        send.mutate({
          /**
           * Sends the answers.
           *
           * @returns The next step.
           */
          request: async () => answerPairing(flowId, values),
          run: run.current,
        });
      }
    },
    /**
     * Presses an action.
     *
     * @param action - Its id.
     */
    act: (action) => {
      if (stage.kind !== 'ask') {
        return;
      }

      const { flowId } = stage;

      setErrors({});
      setProblem(null);
      send.mutate({
        /**
         * Presses the action.
         *
         * @returns The next step.
         */
        request: async () => actOnPairing(flowId, action),
        run: run.current,
        action,
      });
    },
    /** Back to the caller's form. */
    reset: () => {
      forget();
      run.current += 1;
      send.reset();
      setStage({ kind: 'idle' });
      setProblem(null);
    },
    follow,
  };
}
