import { z } from 'zod';
import type { CapabilityDefinition } from '../../../electron/workspace-capabilities';

export const documentIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const pageNumberSchema = z.number().int().min(1).max(10_000_000);
const pageRequest = z.object({ documentId: documentIdSchema, page: pageNumberSchema }).strict();

export const pdfCapabilitySchemas = {
  'pdf.read_page': pageRequest.extend({ offset: z.number().int().min(0).optional() }),
  'pdf.search': z.object({ documentId: documentIdSchema, query: z.string().trim().min(1).max(160), startPage: pageNumberSchema.optional() }).strict(),
  'pdf.open_page': pageRequest
};
export type PdfCapabilitySchemas = typeof pdfCapabilitySchemas;
export const pdfCapabilityDefinitions = {
  'pdf.read_page': { name: 'pdf.read_page', category: 'pdf', label: 'PDF-Seite lesen', description: 'Lies den eingebetteten Text einer physischen PDF-Seite (ab 1) anhand der documentId aus der PDF-Referenz. Löse eine Quellreferenz zuerst mit documents.resolve in ovd-assistant auf. Folge nextOffset für den Rest dieser Seite. Zitiere die vom Host gelieferten resultLinks für die tatsächlich verwendeten Seiten. Seiten ohne Text benötigen OCR.', needsUserInteraction: false, schema: pdfCapabilitySchemas['pdf.read_page'] },
  'pdf.search': { name: 'pdf.search', category: 'pdf', label: 'PDF durchsuchen', description: 'Suche eine Zeichenfolge in den eingebetteten Seitentexten eines PDFs. Folge nextPage als startPage für weitere Seiten. Jeder Treffer liefert eine physische Seitennummer und einen Quellenlink. Nutze pdf.read_page für den Zusammenhang.', needsUserInteraction: false, schema: pdfCapabilitySchemas['pdf.search'] },
  'pdf.open_page': { name: 'pdf.open_page', category: 'pdf', label: 'PDF-Seite öffnen', description: 'Öffne die genaue PDF-Version an der gewünschten physischen Seite im Lesefenster. Nutze pdf.read_page, um ihren Inhalt zu lesen.', needsUserInteraction: false, schema: pdfCapabilitySchemas['pdf.open_page'] }
} satisfies Record<keyof PdfCapabilitySchemas, CapabilityDefinition>;
