# Mali Pre-Publication Handoff & Owner Cutover Guide

**Branch:** `codex/mali-production-audit` (PR `#2`)
**Last Code & CI Verification Baseline:** `ca3edee` (plus subsequent edits in this release cycle, verified prior to remote cutover)
**Target Platform:** Android only (`LYD` / `USD`, Arabic RTL)
**Live Supabase Project:** `evcwoaerlykghgdevrhb` (**NOT MODIFIED / OWNER CUTOVER AUTHORIZATION NOT YET GRANTED**)

---

## 1. Security, Supply-Chain & CI Status

| Verification Gate | Status | Verified Details |
|---|---|---|
| `npm audit --audit-level=high` | **PASS (0 vulnerabilities)** | Upgraded dependency chain + `npm run verify:dependencies`; `GHSA-86w9-cpqp-85rv` (`node-forge`) blocker closed. |
| TypeScript (`tsc --noEmit`) & `ESLint` | **PASS (0 errors)** | Zero `eslint-disable-next-line react-hooks/exhaustive-deps` suppressions remaining in `src/`. |
| Local & CI Automated Tests (`npm test`) | **PASS** | Financial engine double-entry invariants, accounting-safe edits, PGlite SQL validation, 2-account RLS isolation, receipt security, accessibility (`>=48px` targets, modal `KeyboardAvoidingView`/`maxHeight: '90%'`), and TOTP 2FA flows. |
| Browser IndexedDB Scale (`test:browser`) | **PASS** | Verified headless Chromium persistence & chunked backend at `1k`, `10k`, and `50k` rows. |
| PostgreSQL 17 RLS + Dump/Restore CI | **PASS** | Verified atomic `mali_sync_vault` RPC, `mali_require_atomic_sync` triggers, admin RBAC, and backup/restore parity. |
| Semgrep & SonarCloud Quality Gate | **PASS** | `0 Bugs`, `0 Vulnerabilities`, `0 Security Hotspots`. |
| Android APK Build + KVM Emulator Smoke CI | **PASS** | Verified release-signed candidate APK on `ubuntu-24.04` hardware `/dev/kvm` AOSP API 30 emulator (`apksigner` verify + clean twice-launch, `0` ANRs). |

---

## 2. Implemented Product & Security Capabilities Ready for Release

- **Server-Authoritative Architecture & Cutover Lock:** Guarded by `EXPO_PUBLIC_MALI_CENTRAL_ONLY=true`; pre-cutover device vaults trigger explicit guided migration (`LegacyVaultMigrationModal`) rather than silent discard, and customer local file exports fail closed when `CENTRAL_SERVER_ONLY` is active.
- **Private Storage Receipts (`mali-receipts`):** Owner-scoped paths (`mali-receipt://<uuid>/...`), JPEG/PNG/WebP byte-header verification, max 4 attachments, and 300s short-lived signed URLs across Transactions, USD Deals (Buy & Sell), Debts, Debt Installments, and Financial Procedures.
- **Accounting-Safe Post-Creation Editing:**
  - `updateTransactionMutation` & UI modal (`ExpensesScreen`): atomic treasury deltas for standalone expenses/income and metadata-only edits on transfers/cheques; locked against corrupting Debt/Deal ledger rows.
  - `updateUsdDealMutation` & UI modal (`UsdDealsScreen`): editable deal metadata syncing `deal_buy` journal while keeping cost basis & sales immutable.
  - `updateDebtMutation` & UI modal (`ProceduresDebtsScreen`): enforces `totalAmount >= paidAmount`, overdraft checks, and atomic `initialTransactionId` + treasury balance synchronization.
  - `updateProcedureMutation` & UI modal (`ProceduresDebtsScreen`): validated against SQL `procedureType` enums and private receipts.
- **Self-Service TOTP 2FA (MFA):** Users can enroll, verify (`AAL1 -> AAL2`), and manage TOTP authenticators inside the Profile Modal (`MaliVaultShell`).

---

## 3. Production Cutover Prerequisites for `evcwoaerlykghgdevrhb` (NOT DEPLOYED YET)

> [!CAUTION]
> **Live Database Guardrail:** Live Supabase project `evcwoaerlykghgdevrhb` remains untouched until the Project Owner takes a verified backup and grants explicit authorization.

Before building and distributing a customer APK with `EXPO_PUBLIC_MALI_CENTRAL_ONLY=true`:

1. **Create & Verify a Production Backup:** Export a full PostgreSQL snapshot of `evcwoaerlykghgdevrhb` (schema + data + auth users) before applying any schema changes.
2. **Apply Pending Supabase Migrations Cleanly (after backup):** Run `supabase/migrations/20261012221600_atomic_vault_sync.sql` through `20261015000300_*.sql` against `evcwoaerlykghgdevrhb`, preserving all **21 existing legacy unowned rows** inside `public.mali_legacy_unowned_archive` (never delete or reassign without verified proof).
3. **Provision Owner Admin & OAuth Credentials:**
   - Insert the verified owner UUID into `public.mali_admin_roles` (`role = 'owner'`) and enroll TOTP 2FA (`AAL2`) on the owner account.
   - Configure production Google & Facebook OAuth Client IDs/Secrets and redirect URIs in Supabase Auth Dashboard (`mali://auth/callback` + production web origin).
4. **Two-Account Live Isolation Smoke Test:** Run the 2-account RLS & Storage boundary verification against a staging/non-production project first, then verify owner-only admin dashboard (`mali_admin_*`) and private `mali-receipts` bucket policies on `evcwoaerlykghgdevrhb`.
5. **Sign Release APK/AAB:** Build with production release keystore and `EXPO_PUBLIC_MALI_CENTRAL_ONLY=true` after verifying EAS/Gradle signing secrets are stored strictly in CI/build secrets (never committed).
