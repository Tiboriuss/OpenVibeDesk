import { z } from 'zod';
import type { UiLocale } from './locale';
import type { Settings } from './model';
import type { ModuleAttention } from './module-attention';
import type { ModuleSummary } from './modules';
import type { NavigationEntry } from './navigation';

type BarEntry = Pick<NavigationEntry, 'id' | 'moduleId'>;
export type BarMenuSelection = Pick<NavigationEntry, 'id' | 'title' | 'view'> & { noticeIds: string[] };

export function barEntryNotices(entry: BarEntry, orderedEntries: readonly BarEntry[], notices: readonly ModuleAttention[]): ModuleAttention[] {
  const primary = orderedEntries.find(item => item.moduleId === entry.moduleId);
  return primary?.id === entry.id ? notices.filter(notice => notice.moduleId === entry.moduleId) : [];
}

export function matchesBarMenuSelection(entry: Pick<NavigationEntry, 'id' | 'title' | 'view'>, selection: BarMenuSelection): boolean {
  return entry.id === selection.id && entry.view === selection.view && entry.title === selection.title;
}

export const barNoticeText = {
  de: {
    notices: (count: number) => `${count.toLocaleString('de')} ${count === 1 ? 'Hinweis' : 'Hinweise'}`,
    moreModules: (count: number) => `${count.toLocaleString('de')} ${count === 1 ? 'weiteres Modul' : 'weitere Module'}`
  },
  en: {
    notices: (count: number) => `${count.toLocaleString('en')} ${count === 1 ? 'notice' : 'notices'}`,
    moreModules: (count: number) => `${count.toLocaleString('en')} more ${count === 1 ? 'module' : 'modules'}`
  }
};

export function noticesWithoutBarEntry(notices: readonly ModuleAttention[], entries: readonly { moduleId: string }[]): ModuleAttention[] {
  const represented = new Set(entries.map(entry => entry.moduleId));
  return notices.filter(notice => !represented.has(notice.moduleId));
}

export function barNoticeSummary(notices: readonly ModuleAttention[], modules: readonly ModuleSummary[], locale: UiLocale): string {
  if (!notices.length) return '';
  const sources = new Set(notices.map(notice => notice.moduleId));
  const names = modules.filter(module => sources.has(module.id)).slice(0, 3).map(module => module.title);
  const remaining = sources.size - names.length;
  const copy = barNoticeText[locale];
  if (names.length && remaining > 0) names.push(copy.moreModules(remaining));
  const count = copy.notices(notices.length);
  return names.length ? `${count} (${new Intl.ListFormat(locale).format(names)})` : count;
}

export interface BarSettings {
  barOrientation: 'vertical' | 'horizontal';
  barSize: number;
  barOpacity: number;
  barPosition: 'free' | 'left' | 'right' | 'top' | 'bottom';
  barAutoHide: boolean;
}

export const defaultBarSettings: BarSettings = {
  barOrientation: 'vertical', barSize: 40, barOpacity: 96, barPosition: 'left', barAutoHide: false,
};

export const barSettingsPatchSchema = z.object({
  barOrientation: z.enum(['vertical', 'horizontal']).optional().describe('Ausrichtung der OVD-Bar: vertikal oder horizontal.'),
  barSize: z.number().int().min(32).max(56).optional().describe('Größe der OVD-Bar: 32–56, Standard 40. Symbole und Bedienflächen skalieren gemeinsam.'),
  barOpacity: z.number().int().min(70).max(100).optional().describe('Deckkraft des OVD-Bar-Hintergrunds in Prozent (70–100). Symbole bleiben deckend.'),
  barPosition: z.enum(['free', 'left', 'right', 'top', 'bottom']).optional().describe('OVD-Bar am Bildschirmrand oder frei platzieren. free behält die zuletzt verschobene Position.'),
  barAutoHide: z.boolean().optional().describe('OVD-Bar bei Nichtbenutzung zu einem erreichbaren Griff einklappen. Maus oder Tastaturfokus blendet sie wieder ein.'),
}).strict();

/** Normalize each field independently so one invalid preference cannot reset the rest. */
export function resolveBarSettings(settings?: Partial<Settings> | Record<string, unknown>): BarSettings {
  const result = { ...defaultBarSettings };
  for (const key of Object.keys(defaultBarSettings) as (keyof BarSettings)[]) {
    const parsed = barSettingsPatchSchema.shape[key].safeParse(settings?.[key]);
    if (parsed.success && parsed.data !== undefined) Object.assign(result, { [key]: parsed.data });
  }
  return result;
}
