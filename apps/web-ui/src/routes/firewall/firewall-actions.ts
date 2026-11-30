/**
 * What the firewall's buttons do (HANDOFF_FIREWALL.md §10.6): Unblock and Block for good at once, each with a
 * toast that undoes it; Allow this address; Stop trusting; a block made from the Block dialog, with Undo and
 * Open the rule. Every action reads the firewall's answers again.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { FirewallRule } from '@nebulahome/contracts';
import { toast } from '@nebulahome/ui';

import {
  FIREWALL_QUERY_KEYS,
  createFirewallRule,
  deleteFirewallRule,
  extendFirewallRule,
  makeFirewallRulePermanent,
  restoreFirewallRule,
  setFirewallTrusted,
  unblockFirewallAddress,
  updateFirewallRule,
  type RuleDraft,
} from '@/firewall/api';
import { toMessage } from '@/lib/error-message';

/**
 * What a rule names, as its row and its toasts say it.
 *
 * @param rule - The rule.
 * @returns Its address or range, its network's name, or `AS<number>`.
 */
export function ruleTargetText(rule: Pick<FirewallRule, 'target' | 'asn' | 'org'>): string {
  return rule.target ?? rule.org ?? `AS${String(rule.asn)}`;
}

/** The firewall's actions. */
export type FirewallActions = {
  readonly block: (draft: RuleDraft) => Promise<FirewallRule | null>;
  readonly unblock: (address: string) => void;
  readonly blockForGood: (ruleId: string, target: string, until: Date | null) => void;
  readonly allow: (address: string) => void;
  readonly stopTrusting: (kind: 'session' | 'token', id: string, name: string) => void;
  readonly deleteRule: (rule: FirewallRule) => void;
  readonly extendRule: (rule: FirewallRule) => void;
  readonly openRule: (ruleId: string) => void;
};

/**
 * The firewall's actions, for a page or a dialog.
 *
 * @returns The actions.
 */
export function useFirewallActions(): FirewallActions {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  /**
   * Reads the firewall's answers again.
   *
   * @returns Once asked.
   */
  const refresh = async (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: FIREWALL_QUERY_KEYS.all });

  /**
   * Runs an action; a failure becomes a toast.
   *
   * @param failed - The toast's title on a failure.
   * @param work - The action.
   * @returns What it answered, or null on a failure.
   */
  const run = async <T>(failed: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      const answer = await work();
      await refresh();
      return answer;
    } catch (error) {
      toast.error({ title: failed, message: toMessage(error) });
      return null;
    }
  };

  /**
   * Opens a rule in Settings › Network › Firewall.
   *
   * @param ruleId - The rule.
   */
  const openRule = (ruleId: string): void => {
    void navigate(`/settings/network/firewall?rule=${encodeURIComponent(ruleId)}`);
  };

  /**
   * Puts back rules just deleted.
   *
   * @param rules - The rules as they were.
   */
  const restore = (rules: readonly FirewallRule[]): void => {
    void run(t('firewall.toast.undoFailed', 'Could not undo it'), async () =>
      Promise.all(rules.map(async (rule) => restoreFirewallRule(rule))),
    );
  };

  return {
    openRule,

    /**
     * Makes a rule, with a toast that undoes it.
     *
     * @param draft - The rule.
     * @returns The rule made, or null.
     */
    block: async (draft) => {
      const rule = await run(t('firewall.toast.blockFailed', 'Could not block it'), async () =>
        createFirewallRule(draft),
      );
      if (rule !== null) {
        toast.success({
          title:
            draft.kind === 'allow'
              ? t('firewall.toast.allowed', '{{target}} is always let in', {
                  target: ruleTargetText(rule),
                })
              : t('firewall.toast.blocked', '{{target}} is blocked', {
                  target: ruleTargetText(rule),
                }),
          action: {
            label: t('firewall.toast.undo', 'Undo'),
            /**
             * Does what the button says.
             */
            onSelect: () => {
              void run(t('firewall.toast.undoFailed', 'Could not undo it'), async () =>
                deleteFirewallRule(rule.id),
              );
            },
          },
          secondaryAction: {
            label: t('firewall.toast.openRule', 'Open the rule'),
            /**
             * Does what the button says.
             */
            onSelect: () => {
              openRule(rule.id);
            },
          },
        });
      }
      return rule;
    },

    /**
     * Unblocks an address, with a toast that undoes it.
     *
     * @param address - The address.
     */
    unblock: (address) => {
      void (async (): Promise<void> => {
        const gone = await run(
          t('firewall.toast.unblockFailed', 'Could not unblock it'),
          async () => unblockFirewallAddress(address),
        );
        if (gone === null) return;
        toast.success({
          title: t('firewall.toast.unblocked', '{{target}} is unblocked', { target: address }),
          action: {
            label: t('firewall.toast.undo', 'Undo'),
            /**
             * Does what the button says.
             */
            onSelect: () => {
              restore(gone);
            },
          },
        });
      })();
    },

    /**
     * Makes a block permanent, with a toast that undoes it.
     *
     * @param ruleId - The rule.
     * @param target - What it names.
     * @param until - Its end now, for the Undo.
     */
    blockForGood: (ruleId, target, until) => {
      void (async (): Promise<void> => {
        const rule = await run(t('firewall.toast.blockFailed', 'Could not block it'), async () =>
          makeFirewallRulePermanent(ruleId),
        );
        if (rule === null) return;
        toast.success({
          title: t('firewall.toast.forGood', '{{target}} is blocked for good', { target }),
          action: {
            label: t('firewall.toast.undo', 'Undo'),
            /**
             * Does what the button says.
             */
            onSelect: () => {
              void run(t('firewall.toast.undoFailed', 'Could not undo it'), async () =>
                updateFirewallRule(ruleId, { until }),
              );
            },
          },
        });
      })();
    },

    /**
     * Always lets an address in, with a toast that undoes it.
     *
     * @param address - The address.
     */
    allow: (address) => {
      void (async (): Promise<void> => {
        const rule = await run(t('firewall.toast.allowFailed', 'Could not allow it'), async () =>
          createFirewallRule({
            kind: 'allow',
            target: address,
            scope: 'nebula',
            duration: 'always',
            note: '',
          }),
        );
        if (rule === null) return;
        toast.success({
          title: t('firewall.toast.allowed', '{{target}} is always let in', { target: address }),
          action: {
            label: t('firewall.toast.undo', 'Undo'),
            /**
             * Does what the button says.
             */
            onSelect: () => {
              void run(t('firewall.toast.undoFailed', 'Could not undo it'), async () =>
                deleteFirewallRule(rule.id),
              );
            },
          },
        });
      })();
    },

    /**
     * Stops trusting a session or a token, with a toast that undoes it.
     *
     * @param kind - A session or a token.
     * @param id - Its id.
     * @param name - Its name.
     */
    stopTrusting: (kind, id, name) => {
      void (async (): Promise<void> => {
        const done = await run(t('firewall.toast.trustFailed', 'Could not change it'), async () =>
          setFirewallTrusted(kind, id, false),
        );
        if (done === null) return;
        toast.success({
          title: t('firewall.toast.untrusted', '{{name}} is no longer trusted', { name }),
          action: {
            label: t('firewall.toast.undo', 'Undo'),
            /**
             * Does what the button says.
             */
            onSelect: () => {
              void run(t('firewall.toast.undoFailed', 'Could not undo it'), async () =>
                setFirewallTrusted(kind, id, true),
              );
            },
          },
        });
      })();
    },

    /**
     * Deletes a rule, with a toast that undoes it.
     *
     * @param rule - The rule.
     */
    deleteRule: (rule) => {
      void (async (): Promise<void> => {
        const gone = await run(
          t('firewall.toast.deleteFailed', 'Could not delete the rule'),
          async () => deleteFirewallRule(rule.id),
        );
        if (gone === null) return;
        toast.success({
          title: t('firewall.toast.deleted', 'The rule for {{target}} is deleted', {
            target: ruleTargetText(rule),
          }),
          action: {
            label: t('firewall.toast.undo', 'Undo'),
            /**
             * Does what the button says.
             */
            onSelect: () => {
              restore([gone]);
            },
          },
        });
      })();
    },

    /**
     * Adds a day to a rule.
     *
     * @param rule - The rule.
     */
    extendRule: (rule) => {
      void run(t('firewall.toast.extendFailed', 'Could not change the rule'), async () =>
        extendFirewallRule(rule.id),
      );
    },
  };
}
