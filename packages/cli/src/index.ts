export {
  createLocalBridgeServer,
  type LocalBridgeServerHandle,
  type LocalBridgeServerOptions,
} from './server';
export { runCli, type CliIo } from './cli';
export {
  CLI_VERSION,
  ackDraft,
  enqueueDraft,
  generatePairCode,
  generateSecureToken,
  getDraftQueuePath,
  getTokenFilePath,
  getVaultDirPath,
  getVaultScopePath,
  readBridgeAuth,
  readDraftQueue,
  readVaultScope,
  resolveDataDir,
  summarizeVault,
  timingSafeEqualString,
  writeBridgeAuth,
  writeJsonAtomicSecure,
  writeVaultScope,
  type BridgeAuthRecord,
  type VaultScopeSummary,
} from './storage';
