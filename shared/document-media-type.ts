const typesByExtension: Readonly<Record<string, string>> = {
  pdf: 'application/pdf', txt: 'text/plain', text: 'text/plain', md: 'text/markdown', markdown: 'text/markdown',
  csv: 'text/csv', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg'
};

/** A routing hint. A reader still validates the actual bytes of its format. */
export function documentMediaType(name: string, declaredType?: string): string {
  const type = declaredType?.split(';', 1)[0].trim().toLowerCase();
  if (type && type !== 'application/octet-stream' && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(type)) return type;
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  return extension && Object.hasOwn(typesByExtension, extension) ? typesByExtension[extension] : 'application/octet-stream';
}
