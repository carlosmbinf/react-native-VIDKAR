import { requireOptionalNativeModule } from "expo";

export type MCPTool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  permissions?: string[];
  dataClass?: string;
  readOnly: boolean;
  requiresConfirmation: boolean;
  security?: Record<string, unknown>;
};

type NativeMCPModule = {
  getPendingInAppSearch?: () => { id: string; url: string } | null;
  acknowledgeInAppSearch?: (id: string) => void;
  addListener: (event: "onInAppSearch", listener: () => void) => { remove: () => void };
  configure: (url: string, token: string, ownerId: string) => Promise<void>;
  clearConfiguration: () => Promise<void>;
  setCourseCatalogVisibilityForUser?: (userId: string, enabled: boolean) => Promise<void>;
  getConfiguration: () => Promise<{ url: string | null; ownerId: string | null; configured: boolean; revision?: string }>;
  getNaturalLanguageResult: (resultId: string, ownerId: string) => Promise<string>;
  discoverTools: (forceRefresh?: boolean) => Promise<MCPTool[]>;
  executeTool: (toolName: string, args: Record<string, unknown>) => Promise<unknown>;
  executeToolForOwner?: (toolName: string, args: Record<string, unknown>, ownerId: string) => Promise<unknown>;
  executeToolForSession?: (toolName: string, args: Record<string, unknown>, ownerId: string, revision: string) => Promise<unknown>;
  authorizePlayback: (entityType: string, entityId: string) => Promise<void>;
  consumePlaybackAuthorization: (entityType: string, entityId: string) => Promise<boolean>;
};

export const VidkarMCP = requireOptionalNativeModule<NativeMCPModule>("VidkarMCP");
