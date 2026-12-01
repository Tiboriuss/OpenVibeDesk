// Bundle these data files locally so rendering never needs network access or a broader window CSP.
const assets = import.meta.glob<string>('/node_modules/pdfjs-dist/{cmaps/*.bcmap,standard_fonts/*.{pfb,ttf}}', {
  eager: true, import: 'default', query: '?url&inline'
});
export function binaryAsset(kind: string, filename: string): Uint8Array {
  const folder = kind === 'cMapUrl' ? 'cmaps' : kind === 'standardFontDataUrl' ? 'standard_fonts' : '';
  const asset = folder && assets['/node_modules/pdfjs-dist/' + folder + '/' + filename];
  if (!asset || !asset.startsWith('data:')) throw new Error('Unavailable PDF rendering resource.');
  const binary = atob(asset.slice(asset.indexOf(',') + 1));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
