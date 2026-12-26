import { isTrashFolder, mailOrganizeSchema, specialMailFolder, type MailOrganizeItem, type MailOrganizeRequest, type MailOrganizeResult } from '../../../shared/mail-organize';
import type { ImapFolder } from '../../../shared/mail';
import type { MailSourceLocator } from '../../../shared/mail-source';
import type { OperationIdentity, OperationReconciliation } from '../../../shared/operations';
import type { LiveMail, MailModuleHost, MailOperationContext } from './index';
import type { MailMoveHistory } from './mail-moves';
import { ImapFlagUncertainError, ImapMoveUncertainError, ImapMoveUnsupportedError, moveImapMessage, setImapMessageFlagged, type MailAccountConfig } from './mail-service';

interface Dependencies extends Pick<MailModuleHost, 'getLocale' | 'confirmCapability'> {
  history: MailMoveHistory;
  account(accountId: string): MailAccountConfig;
  folders(accountId: string): Promise<ImapFolder[]>;
  ensureMail(id: string, context: MailOperationContext, source?: MailSourceLocator): Promise<LiveMail>;
  locator(entry: LiveMail): MailSourceLocator;
  assertCurrent(entry: LiveMail): void;
  flagged(id: string, value: boolean): void;
  moved(id: string): void;
  publish(result: MailOrganizeResult): void;
}

const copy = {
  en: {
    busy: 'Another mail operation is in progress.',
    missing: 'Refresh Mail and select the message again.',
    moved: 'Already moved. Use the message in its new folder.',
    destination: 'Choose a different destination folder in this account.',
    restore: 'Choose a folder to restore the message to.',
    unsupported: 'This server does not support verified IMAP moves (MOVE and UIDPLUS).',
    unknown: 'Move not confirmed. Check both folders before taking further action.',
    present: 'The original message is still in place. Check the destination before trying again.',
    flagUnknown: 'Could not verify the star. Refresh the folder.',
    failed: 'The server did not apply this change. Check the folder and write permissions.',
    trash: 'Move to Trash?',
    summary: (done: number, total: number) => `${done} of ${total} completed.`
  },
  de: {
    busy: 'Ein anderer Mailvorgang läuft noch.',
    missing: 'Bitte Mail aktualisieren und die Nachricht erneut auswählen.',
    moved: 'Bereits verschoben. Bitte die Nachricht im neuen Ordner verwenden.',
    destination: 'Bitte einen anderen Zielordner in diesem Konto wählen.',
    restore: 'Bitte einen Ordner zum Wiederherstellen wählen.',
    unsupported: 'Dieser Server unterstützt kein bestätigtes Verschieben (MOVE und UIDPLUS).',
    unknown: 'Verschieben nicht bestätigt. Bitte erst beide Ordner prüfen.',
    present: 'Die ursprüngliche Nachricht ist noch vorhanden. Vor einem neuen Versuch den Zielordner prüfen.',
    flagUnknown: 'Markierung nicht bestätigt. Bitte den Ordner aktualisieren.',
    failed: 'Der Server hat die Änderung nicht übernommen. Bitte Ordner und Schreibrechte prüfen.',
    trash: 'In den Papierkorb verschieben?',
    summary: (done: number, total: number) => `${done} von ${total} erledigt.`
  }
};
type Plan = { entry: LiveMail; target?: string; targetValidity?: string; trash: boolean };

export function createMailOrganizer(deps: Dependencies) {
  const { history } = deps;
  const text = () => copy[deps.getLocale()];
  let busy = false;

  async function prepare(id: string, request: MailOrganizeRequest, context: MailOperationContext,
    folders: Map<string, Promise<ImapFolder[]>>): Promise<Plan | MailOrganizeItem> {
    // Mutation IDs are immutable. Never replay a move by following a historical link.
    if (history.hasMoved(id)) return { emailId: id, status: 'failed', newEmailId: await history.resolve(id), error: text().moved };
    if (history.isPending(id)) {
      // Only a new, read-only UID check may clear a pending operation. Do not retry in this call.
      try {
        await deps.ensureMail(id, context, await history.location(id));
        await history.clearPending(id);
        return { emailId: id, status: 'failed', error: text().present };
      } catch { return { emailId: id, status: 'uncertain', error: text().unknown }; }
    }
    const entry = await deps.ensureMail(id, context);
    if (entry.message.id !== id) throw new Error(text().moved);
    const { action, folder } = request;
    if (action === 'flag' || action === 'unflag') return { entry, trash: false };
    if (!folders.has(entry.accountId)) folders.set(entry.accountId, deps.folders(entry.accountId));
    const list = (await folders.get(entry.accountId)!).filter(item => item.selectable);
    const prior = action === 'restore' ? await history.previousMove(id) : undefined;
    const target = folder ?? (action === 'archive' || action === 'trash' ? specialMailFolder(list, action)?.path : prior?.from.folder);
    if (!target || target === entry.folder || !list.some(item => item.path === target)) {
      return { emailId: id, status: 'failed', error: action === 'restore' ? text().restore : text().destination };
    }
    const trash = action === 'trash' || list.some(item => item.path === target && isTrashFolder(item));
    return { entry, target, trash, targetValidity: prior?.from.folder === target ? prior.from.uidValidity : undefined };
  }

  async function apply(plan: Plan, request: MailOrganizeRequest, context: MailOperationContext, beforeWrite: () => Promise<void>): Promise<MailOrganizeItem> {
    const { entry, target, targetValidity } = plan;
    const { id: emailId, uidValidity, uid } = entry.message;
    const account = deps.account(entry.accountId);
    deps.assertCurrent(entry);
    context.signal.throwIfAborted();
    if (!target) {
      const flagged = request.action === 'flag';
      await setImapMessageFlagged(account, entry.folder, uidValidity, uid, flagged, context.signal, beforeWrite);
      deps.flagged(emailId, flagged);
      return { emailId, status: 'completed', folder: entry.folder };
    }
    const from = deps.locator(entry);
    await history.begin(emailId, from);
    let result;
    try {
      result = await moveImapMessage(account, entry.folder, uidValidity, uid, target, context.signal, targetValidity, beforeWrite);
    } catch (error) {
      if (error instanceof ImapMoveUncertainError) deps.moved(emailId);
      else await history.clearPending(emailId);
      throw error;
    }
    // Finish recording a server acknowledgement even when Chat was stopped during the call.
    const to = { ...from, folder: target, uid: result.uid, uidValidity: result.uidValidity };
    try {
      const newEmailId = await history.complete(from, to, context.operation?.attemptId);
      return { emailId, status: 'completed', newEmailId, folder: target };
    } catch { throw new ImapMoveUncertainError(); }
    finally { deps.moved(emailId); }
  }

  async function run(raw: unknown, context: MailOperationContext): Promise<MailOrganizeResult> {
    const request = mailOrganizeSchema.parse(raw);
    if (busy) throw new Error(text().busy);
    busy = true;
    const items: MailOrganizeItem[] = [];
    try {
      const folders = new Map<string, Promise<ImapFolder[]>>();
      const plans: Plan[] = [];
      for (const id of request.emailIds) {
        context.signal.throwIfAborted();
        try {
          const value = await prepare(id, request, context, folders);
          if ('status' in value) items.push(value);
          else plans.push(value);
        } catch { items.push({ emailId: id, status: 'failed', error: text().missing }); }
      }
      const destructive = plans.filter(plan => plan.trash);
      const accepted = !destructive.length || await deps.confirmCapability(context, text().trash,
        destructive.map(({ entry, target }) => {
          const { subject, from, date } = entry.message;
          const when = new Date(date).toLocaleString(deps.getLocale(), { dateStyle: 'short', timeStyle: 'short' });
          return [subject.slice(0, 90), from.slice(0, 60), when, deps.account(entry.accountId).name, `${entry.folder} → ${target}`]
            .join(' · ').replace(/[\r\n]/g, ' ');
        }).join('\n'));
      // Journal the batch exactly once, after preflight and just before its first write.
      let dispatched = false;
      async function beforeWrite() {
        await context.validateOperation?.();
        context.signal.throwIfAborted();
        if (!dispatched) {
          await context.beforeDispatch?.();
          dispatched = true;
        }
      }
      for (const plan of plans) {
        const emailId = plan.entry.message.id;
        if (!accepted || context.signal.aborted) { items.push({ emailId, status: 'cancelled' }); continue; }
        try {
          items.push(await apply(plan, request, context, beforeWrite));
        } catch (error) {
          const unknown = error instanceof ImapMoveUncertainError || error instanceof ImapFlagUncertainError;
          const detail = error instanceof ImapMoveUncertainError ? text().unknown : error instanceof ImapFlagUncertainError
            ? text().flagUnknown : error instanceof ImapMoveUnsupportedError ? text().unsupported : text().failed;
          items.push({ emailId, status: unknown ? 'uncertain' : 'failed', error: detail });
        }
      }
      items.sort((a, b) => request.emailIds.indexOf(a.emailId) - request.emailIds.indexOf(b.emailId));
      const done = items.filter(item => item.status === 'completed').length;
      const outcome = done === items.length ? 'completed' : items.some(item => item.status === 'uncertain')
        ? 'uncertain' : items.every(item => item.status === 'cancelled') ? 'cancelled' : 'failed';
      const result: MailOrganizeResult = { action: request.action, items, outcome, ok: outcome === 'completed',
        ...(outcome !== 'completed' ? { retryBlocked: !!done || outcome === 'uncertain',
          message: items.length === 1 ? items[0].error : text().summary(done, items.length) } : {}) };
      deps.publish(result);
      return result;
    } finally { busy = false; }
  }

  async function reconcile(raw: unknown, operation: OperationIdentity, context: MailOperationContext): Promise<OperationReconciliation> {
    const { action, emailIds } = mailOrganizeSchema.parse(raw);
    const items: MailOrganizeItem[] = [];
    for (const emailId of emailIds) {
      context.signal.throwIfAborted();
      if (action === 'flag' || action === 'unflag') {
        const entry = await deps.ensureMail(emailId, context);
        const fresh = await deps.ensureMail(emailId, context, deps.locator(entry));
        if (fresh.message.id !== emailId || fresh.message.flagged !== (action === 'flag')) return { state: 'unknown', detail: text().flagUnknown };
        items.push({ emailId, status: 'completed', folder: fresh.folder });
      } else {
        const record = await history.read(emailId);
        if (!record || record.attemptId !== operation.attemptId) return { state: 'unknown', detail: text().unknown };
        items.push({ emailId, status: 'completed', newEmailId: record.destinationId, folder: record.to.folder });
      }
    }
    return { state: 'completed', result: { action, items, ok: true, outcome: 'completed' } };
  }
  return { run, reconcile, isBusy: () => busy };
}
