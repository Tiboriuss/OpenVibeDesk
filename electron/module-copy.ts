import type { UiLocale } from '../shared/locale';

export const moduleDialogs = {
  en: {
    changeSubscriptions: (name: string) => `Change events for ${name}?`,
    subscribe: (topics: string[]) => `This module will receive these events in the background:\n${topics.join('\n')}`,
    unsubscribe: 'This module will stop receiving events.',
    disable: (name: string) => `Disable ${name}?`,
    disableDetail: 'Its windows will close. Saved data will be kept.',
    restart: (name: string) => `Restart ${name}?`,
    restartDetail: 'Your open editors will stay in place.',
    restartUnavailable: 'Only a stopped, enabled and previously approved module process can be restarted.',
    restartChanged: 'The module changed during recovery. Check its current status.',
    restartBusy: 'The module is already being managed or still finishing a call. Try again shortly.',
    enable: (name: string) => `Enable ${name}?`,
    enableDetail: 'Its views and tools will become available in OVD.',
    approve: (name: string) => `Approve ${name}?`,
    approveDetail: (permissions: string[], source: string, version: string) =>
      `This module runs local code with your user permissions. Its separate process isolates crashes and has the same operating-system access as OVD.\n\nDeclared permissions: ${permissions.join(', ') || 'none'}\n\nSource: ${source}\nVersion: ${version}`,
    cancelled: 'The module action was canceled.',
    eventPending: 'Event delivery is waiting for acknowledgement.'
  },
  de: {
    changeSubscriptions: (name: string) => `Ereignisse für ${name} ändern?`,
    subscribe: (topics: string[]) => `Dieses Modul erhält künftig folgende Ereignisse im Hintergrund:\n${topics.join('\n')}`,
    unsubscribe: 'Dieses Modul erhält keine weiteren Ereignisse.',
    disable: (name: string) => `${name} deaktivieren?`,
    disableDetail: 'Seine Fenster werden geschlossen. Gespeicherte Daten bleiben erhalten.',
    restart: (name: string) => `${name} neu starten?`,
    restartDetail: 'Deine geöffneten Ansichten bleiben erhalten.',
    restartUnavailable: 'Nur ein gestoppter, aktivierter und bereits freigegebener Modulprozess kann neu gestartet werden.',
    restartChanged: 'Das Modul hat sich während der Wiederherstellung geändert. Bitte prüfe seinen aktuellen Zustand.',
    restartBusy: 'Das Modul wird gerade verwaltet oder schließt einen Aufruf ab. Bitte versuche es gleich noch einmal.',
    enable: (name: string) => `${name} aktivieren?`,
    enableDetail: 'Seine Ansichten und Werkzeuge werden in OVD verfügbar.',
    approve: (name: string) => `${name} freigeben?`,
    approveDetail: (permissions: string[], source: string, version: string) =>
      `Dieses lokale Modul führt Programmcode mit deinen Benutzerrechten aus. Der eigene Prozess schützt OVD vor Abstürzen und hat dieselben Betriebssystemrechte wie OVD.\n\nDeklarierte Zugriffe: ${permissions.join(', ') || 'keine'}\n\nQuelle: ${source}\nVersion: ${version}`,
    cancelled: 'Die Modulfunktion wurde nicht ausgeführt.',
    eventPending: 'Ereignisverarbeitung wartet auf Bestätigung.'
  }
} satisfies Record<UiLocale, object>;
