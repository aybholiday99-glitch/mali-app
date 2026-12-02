import { INITIAL_MALI_STATE } from '../data/initialData';
import { emptyFinancialState } from './sessionScope';
import { getSharedSupabaseClient } from './authService';
import { syncEmergencyMaintenanceState } from './adminService';
import type { AuthUser, MaliState, SupabaseConfig } from '../types/mali';
import { validateAndSanitizeBackupPayload } from './financialEngine';
import { createSupabaseSyncService, type PullResult, type SyncClient, type SyncResult } from './supabaseSyncCore';

export type { PullResult, SyncResult } from './supabaseSyncCore';
export const SUPABASE_SQL_SCHEMA = `-- See supabase/schema.sql and ordered migrations.
-- Apply 20261012221600_atomic_vault_sync.sql before using this app version.
-- mali_sync_vault commits the snapshot and five financial tables atomically.
`;

const service = createSupabaseSyncService({
  getClient: (config) => getSharedSupabaseClient(config) as unknown as SyncClient,
  fallbackState: emptyFinancialState(INITIAL_MALI_STATE),
  validateBackup: validateAndSanitizeBackupPayload,
});

export const testSupabaseConnection = service.testSupabaseConnection;

export async function pushStateToSupabase(
  state: MaliState,
  overrideConfig?: SupabaseConfig,
  currentUser?: AuthUser | null,
  options?: { forceOverwrite?: boolean; signal?: AbortSignal }
): Promise<SyncResult> {
  const result = await service.pushStateToSupabase(state, overrideConfig, currentUser, options);
  void syncEmergencyMaintenanceState(overrideConfig || state.supabaseConfig).catch(() => {});
  return result;
}

export async function pullStateFromSupabase(
  config: SupabaseConfig,
  currentUser?: AuthUser | null,
  options?: { signal?: AbortSignal }
): Promise<PullResult> {
  const result = await service.pullStateFromSupabase(config, currentUser, options);
  void syncEmergencyMaintenanceState(config).catch(() => {});
  return result;
}
