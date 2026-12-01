import type { UiLocale } from './locale';

// Registry details may include vendor or OS errors. Keep unknown messages verbatim.
const englishReasons: Record<string, string> = {
  'Das Modul ist deaktiviert.': 'The module is disabled.',
  'Dieses Modul wurde erkannt. Seine Ausführung benötigt eine ausdrückliche Freigabe.': 'Approve this module to run it.',
  'Die Ausführung benötigt eine ausdrückliche Freigabe.': 'Approve this module to run it.',
  'Für dieses Modul ist kein passender vertrauenswürdiger Hostadapter verfügbar.': 'No trusted host adapter is available for this module.',
  'Mindestens eine deklarierte Modulfunktion ist in dieser OVD-Version nicht angebunden.': 'This version of OVD does not provide all the tools declared by the module.',
  'Diese Modul-API-Version wird von OVD nicht unterstützt.': 'OVD does not support this module API version.',
  'Das Modulverzeichnis konnte nicht gelesen werden.': 'Could not read the module directory.',
  'module.json enthält ungültiges JSON.': 'module.json contains invalid JSON.',
  'Das Modulmanifest entspricht nicht dem OVD-Modulvertrag.': 'The manifest does not match the OVD module contract.',
  'Das Modul konnte nicht geladen werden.': 'Could not load the module.',
  'Nur HTML-Moduleinträge unterstützen den Schließschutz.': 'Only HTML module entries support the close lifecycle.',
  'hostApi benötigt eine positive ganzzahlige Untergrenze min und optional eine Obergrenze max ab min.': 'hostApi requires a positive integer min and an optional integer max greater than or equal to min.'
};

export function moduleStatusReason(reason: string, locale: UiLocale): string {
  if (locale !== 'en') return reason;
  if (Object.hasOwn(englishReasons, reason)) return englishReasons[reason];
  const requirement = /^Das Modul benötigt Host-API (\d+)( oder neuer|–\d+)?\. OVD bietet Host-API (\d+)\.$/.exec(reason);
  if (!requirement) return reason;
  const [, min, upper, current] = requirement;
  const range = min + (upper === ' oder neuer' ? ' or later' : upper ?? '');
  return `This module requires host API ${range}. OVD provides host API ${current}.`;
}
