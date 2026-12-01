/** Public module contracts contain metadata, never backend code, tool schemas or secrets. */
export type { OperationBinding, OperationIdentity, OperationReconciliation } from './operations';
export interface ModuleSummary { id: string; title: string; description: string; }
export interface ModuleQuery { query?: string; offset?: number; limit?: number; }
export interface ModuleListing { modules: ModuleSummary[]; hasMore: boolean; nextOffset?: number; }
export interface ModuleToolDescriptor { name: string; description: string; parameters: Record<string, unknown>; capability?: string; label?: string; }
export interface ModuleToolQuery { moduleId: string; query?: string; offset?: number; limit?: number; }
export interface ModuleToolListing { moduleId: string; tools: ModuleToolDescriptor[]; hasMore: boolean; nextOffset?: number; }
export type ModuleIcon = 'mail' | 'file' | 'folder' | 'chat' | 'settings' | 'calendar' | 'grid';
export interface ModuleViewContribution { id: string; title: string; renderer?: string; entry?: string; lifecycle?: true; icon?: ModuleIcon; order?: number; }
export interface ModuleNavigationContribution { id: string; title: string; view: string; icon?: ModuleIcon; order?: number; }
export interface ModuleSettingsContribution { id: string; title: string; description?: string; keywords?: string[]; renderer?: string; entry?: string; lifecycle?: true; icon?: ModuleIcon; order?: number; }
export interface ModuleReferenceContribution { id: string; title: string; snapshotTool?: string; openView?: string; usage?: 'context' | 'instructions'; }
/** The declared function retrieves context only; it must never learn or mutate data. */
export interface ModuleMemoryContribution { retrieveTool: string; }
export interface ModuleEventContribution { subscriptions: string[]; publications: string[]; }
export interface ModuleEventStatus { moduleId: string; title: string; availableTopics: string[]; enabledTopics: string[]; pending: number; failed: number; lastError?: string; }
export interface ModuleLocaleCatalog {
  title?: string;
  description?: string;
  keywords?: string[];
  views?: Record<string, { title?: string }>;
  navigation?: Record<string, { title?: string }>;
  settings?: Record<string, { title?: string; description?: string; keywords?: string[] }>;
  referenceTypes?: Record<string, { title?: string }>;
  tools?: Record<string, { label?: string; description?: string; keywords?: string[] }>;
}
/** Additive host contract revision, independent of the manifest format and app release. */
export const MODULE_HOST_API_VERSION = 5;
export type ModuleViewCloseAction = 'inspect' | 'save';
export type ModuleViewCloseStatus = 'clean' | 'dirty' | 'failed' | 'unmounted';
export interface ModuleHostApiRange { min: number; max?: number; }
export interface ModuleManifest {
  apiVersion: 1;
  hostApi?: ModuleHostApiRange;
  id: string;
  title: string;
  version: string;
  description: string;
  keywords?: string[];
  locales?: Record<string, ModuleLocaleCatalog>;
  required?: boolean;
  capabilities: string[];
  permissions: string[];
  runtime: { type: 'host-adapter'; adapter: string } | { type: 'process'; entry: string };
  tools?: ModuleCommandDefinition[];
  contributions: {
    views: ModuleViewContribution[];
    navigation: ModuleNavigationContribution[];
    settings: ModuleSettingsContribution[];
    referenceTypes?: ModuleReferenceContribution[];
    documentSources?: { referenceType: string; resolveTool?: string }[];
    documentHandlers?: { mediaTypes: string[]; referenceType: string; acceptTool?: string }[];
    memory?: ModuleMemoryContribution;
    events?: ModuleEventContribution;
  };
}
export type ModuleStatus = 'ready' | 'runtime_failed' | 'disabled' | 'incompatible' | 'invalid' | 'approval_required' | 'unsupported';
export interface ModuleInfo extends ModuleSummary {
  version: string;
  apiVersion: number;
  status: ModuleStatus;
  source: 'builtin' | 'user';
  required: boolean;
  reason?: string;
  manifest?: ModuleManifest;
}

export interface ModuleCommandDefinition { name: string; description: string; label?: string; parameters: Record<string, unknown>; confirmation?: { title?: string; message: string }; }
