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
  'Das Modul hat eine ungültige Antwort geliefert.': 'The module returned an invalid response.',
  'Das Modul hat einen ungültigen Hinweis geliefert.': 'The module returned an invalid notification.',
  'Das Modul hat keinen Ereignisempfänger registriert.': 'The module did not register its event handler.',
  'Das Modul hat nicht innerhalb von 10 Sekunden gestartet.': 'The module did not start within 10 seconds.',
  'Das Modul konnte nicht initialisiert werden.': 'The module could not be initialized.',
  'Das Modul konnte seinen Laufzeitvertrag nicht erfüllen.': 'The module failed to initialize its declared interface.',
  'Der Modulaufruf konnte nicht übertragen werden.': 'The call could not be sent to the module.',
  'Der Modulprozess ist fehlgeschlagen.': 'The module process failed.',
  'Der Modulprozess ist nicht mehr erreichbar.': 'The module process stopped responding.',
  'Der Modulprozess konnte nicht gestartet werden.': 'The module process could not be started.',
  'Der Modulprozess wurde unerwartet beendet.': 'The module process stopped unexpectedly.',
  'Die Modulfunktionen stimmen nicht mit dem Manifest überein.': 'The tools provided by the module do not match its manifest.',
  'Eine Modulfunktion hat die Frist von 60 Sekunden überschritten. Ihr Ergebnis ist unklar; es wird kein weiterer Versuch gestartet.': 'The tool timed out after 60 seconds. Its outcome is unknown. OVD will not retry it automatically.',
  'Ungültige Ereignisveröffentlichung.': 'The module published an invalid event.',
  'Das Modul wurde geändert. Bitte OVD neu starten und die neue Version freigeben.': 'The module has changed. Restart OVD and approve the new version.',
  'Der bisherige Modulprozess konnte nicht sicher beendet werden. Bitte OVD neu starten.': 'Could not confirm that the previous module process stopped. Restart OVD.',
  'Der Modulprozess ist nicht verfügbar.': 'The module process is unavailable.',
  'Die Modullaufzeit wurde beendet.': 'The module runtime has stopped.',
  'Dieses Prozessmodul ist nicht freigegeben.': 'The process module is not approved.',
  'Das Modul ist nicht gestartet oder seine Freigabe ist nicht mehr gültig.': 'The module is stopped or its approval has changed.',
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
