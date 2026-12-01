import { describe, expect, it } from 'vitest';
import { defaultSettings, normalizeSettings, settingsPatchSchema } from './settings';

describe('settings', () => {
  it('migrates existing workspaces with no settings', () => {
    expect(normalizeSettings(undefined)).toEqual(defaultSettings);
    expect(normalizeSettings({ dockAlwaysOnTop: false })).toEqual({ ...defaultSettings, dockAlwaysOnTop: false });
    expect(normalizeSettings({ navigationOrder: ['files', 'settings', 'assistant', 'ovd-files:files', 'sample-notes:notes'] }).navigationOrder).toEqual(['ovd-files:files', 'assistant', 'sample-notes:notes']);
    expect(normalizeSettings({ textSize: 'large', dockAlwaysOnTop: false, navigationOrder: ['assistant', 'assistant'] })).toEqual({ ...defaultSettings, textSize: 'large', dockAlwaysOnTop: false });
  });
  it('accepts supported changes and rejects invalid or unknown settings', () => {
    expect(settingsPatchSchema.parse({ textSize: 'large', dockAlwaysOnTop: false })).toEqual({ textSize: 'large', dockAlwaysOnTop: false });
    expect(settingsPatchSchema.safeParse({ textSize: 'huge' }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ arbitrary: true }).success).toBe(false);
    expect(settingsPatchSchema.parse({ navigationOrder: ['ovd-mail:mail', 'assistant'] }).navigationOrder).toEqual(['ovd-mail:mail', 'assistant']);
    expect(settingsPatchSchema.safeParse({ navigationOrder: ['assistant', 'assistant'] }).success).toBe(false);
  });
});
