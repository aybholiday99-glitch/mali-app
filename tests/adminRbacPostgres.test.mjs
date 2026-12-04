import assert from 'node:assert/strict';
import { test } from 'node:test';
import { disposableDatabase, asUser } from './database.test.mjs';

const userAdmin = '11111111-1111-4111-8111-111111111111';
const userCustomer = '22222222-2222-4222-8222-222222222222';

test('PostgreSQL 17.11 Central Admin RBAC & Maintenance Enforcement', async (t) => {
  const db = await disposableDatabase();

  try {
    // Setup: Grant admin role to userAdmin in public.mali_admin_roles
    await db.query(`
      INSERT INTO public.mali_admin_roles (user_id, role)
      VALUES ('${userAdmin}', 'owner')
    `);

    await t.test('1. mali_is_admin correctly distinguishes MFA-verified admin from customer and aal1 admin', async () => {
      // userAdmin without MFA aal2 MUST return false
      await asUser(db, userAdmin, async () => {
        const res = await db.query('SELECT public.mali_is_admin() AS is_admin');
        assert.equal(res.rows[0].is_admin, false);
      }, true, 'aal1');

      // userAdmin with MFA aal2 MUST return true
      await asUser(db, userAdmin, async () => {
        const res = await db.query('SELECT public.mali_is_admin() AS is_admin');
        assert.equal(res.rows[0].is_admin, true);
      }, true, 'aal2');

      // userCustomer even at aal2 MUST return false
      await asUser(db, userCustomer, async () => {
        const res = await db.query('SELECT public.mali_is_admin() AS is_admin');
        assert.equal(res.rows[0].is_admin, false);
      }, true, 'aal2');
    });

    await t.test('2. mali_check_admin_role RPC enforces aal2 and reports MFA status', async () => {
      await asUser(db, userAdmin, async () => {
        const res = await db.query('SELECT public.mali_check_admin_role() AS status');
        assert.equal(res.rows[0].status.is_admin, false);
        assert.equal(res.rows[0].status.has_admin_role, true);
        assert.equal(res.rows[0].status.mfa_verified, false);
        assert.equal(res.rows[0].status.aal, 'aal1');
        assert.equal(res.rows[0].status.role, null);
      }, true, 'aal1');

      await asUser(db, userAdmin, async () => {
        const res = await db.query('SELECT public.mali_check_admin_role() AS status');
        assert.equal(res.rows[0].status.is_admin, true);
        assert.equal(res.rows[0].status.mfa_verified, true);
        assert.equal(res.rows[0].status.aal, 'aal2');
        assert.equal(res.rows[0].status.role, 'owner');
      }, true, 'aal2');

      await asUser(db, userCustomer, async () => {
        const res = await db.query('SELECT public.mali_check_admin_role() AS status');
        assert.equal(res.rows[0].status.is_admin, false);
        assert.equal(res.rows[0].status.has_admin_role, false);
        assert.equal(res.rows[0].status.role, null);
      }, true, 'aal2');
    });

    await t.test('3. mali_system_settings is publicly readable but not writable by regular customers', async () => {
      // Customer can read maintenance mode
      await asUser(db, userCustomer, async () => {
        const res = await db.query("SELECT * FROM public.mali_system_settings WHERE key = 'maintenance_mode'");
        assert.equal(res.rows.length, 1);
        assert.equal(res.rows[0].value.active, false);
      }, true);

      // Customer cannot directly update or insert into mali_system_settings
      await asUser(db, userCustomer, async () => {
        await assert.rejects(
          db.query("UPDATE public.mali_system_settings SET value = '{\"active\":true}' WHERE key = 'maintenance_mode'"),
          /42501|permission denied|violates row-level security/i
        );
      }, true);
    });

    await t.test('4. Admin toggle maintenance mode updates settings and records immutable audit log', async () => {
      // Customer trying to toggle maintenance mode via RPC is rejected
      await asUser(db, userCustomer, async () => {
        await assert.rejects(
          db.query("SELECT public.mali_admin_toggle_maintenance(true, 'تخريب غير مصرح')"),
          /غير مصرح لك بتغيير وضع الصيانة/
        );
      }, true);

      // Admin at aal1 trying to toggle maintenance mode via RPC must be rejected
      await asUser(db, userAdmin, async () => {
        await assert.rejects(
          db.query("SELECT public.mali_admin_toggle_maintenance(true, 'محاولة بدون MFA')"),
          /غير مصرح لك بتغيير وضع الصيانة/
        );
      }, true, 'aal1');

      // Admin at aal2 toggling maintenance mode succeeds
      await asUser(db, userAdmin, async () => {
        const res = await db.query("SELECT public.mali_admin_toggle_maintenance(true, 'ترقية قاعدة البيانات المركزية') AS result");
        assert.equal(res.rows[0].result.active, true);
        assert.equal(res.rows[0].result.reason, 'ترقية قاعدة البيانات المركزية');

        // Audit log must have recorded the event
        const auditRes = await db.query("SELECT * FROM public.mali_admin_audit_log WHERE action = 'maintenance_toggle'");
        assert.ok(auditRes.rows.length >= 1);
        assert.equal(auditRes.rows[0].actor_id, userAdmin);
        assert.equal(auditRes.rows[0].details.current.active, true);
      }, true, 'aal2');

      // Customer reads updated maintenance mode
      await asUser(db, userCustomer, async () => {
        const res = await db.query("SELECT * FROM public.mali_system_settings WHERE key = 'maintenance_mode'");
        assert.equal(res.rows[0].value.active, true);
        assert.equal(res.rows[0].value.reason, 'ترقية قاعدة البيانات المركزية');
      }, true);

      // Admin turns off maintenance mode
      await asUser(db, userAdmin, async () => {
        const res = await db.query("SELECT public.mali_admin_toggle_maintenance(false, NULL) AS result");
        assert.equal(res.rows[0].result.active, false);
      }, true, 'aal2');
    });

    await t.test('5. Database trigger blocks financial snapshot writes when maintenance mode is active', async () => {
      // Turn maintenance mode ON
      await asUser(db, userAdmin, async () => {
        await db.query("SELECT public.mali_admin_toggle_maintenance(true, 'صيانة نشطة')");
      }, true, 'aal2');

      // Customer attempt to write snapshot must be strictly blocked by trigger with code 55000
      await asUser(db, userCustomer, async () => {
        await assert.rejects(
          db.query(`
            INSERT INTO public.mali_vault_snapshots (workspace_key, user_id, payload, updated_at)
            VALUES ('mali-test-vault', '${userCustomer}', '{}'::jsonb, clock_timestamp())
          `),
          /نظام مالي في وضع الصيانة المركزية حالياً/
        );
      }, true);

      // Turn maintenance mode OFF
      await asUser(db, userAdmin, async () => {
        await db.query("SELECT public.mali_admin_toggle_maintenance(false, NULL)");
      }, true, 'aal2');

      // Customer attempt to write snapshot now succeeds
      await asUser(db, userCustomer, async () => {
        await db.query(`
          INSERT INTO public.mali_vault_snapshots (workspace_key, user_id, payload, updated_at)
          VALUES ('mali-test-vault', '${userCustomer}', '{}'::jsonb, clock_timestamp())
        `);
        const verify = await db.query(`SELECT * FROM public.mali_vault_snapshots WHERE user_id = '${userCustomer}'`);
        assert.equal(verify.rows.length, 1);
      }, true);
    });

    await t.test('6. Admin RPCs enforce aal2, paginate users, audit directory reads, and reject customers', async () => {
      // Admin at aal1 rejected across metrics, users, and security events
      await asUser(db, userAdmin, async () => {
        await assert.rejects(db.query('SELECT public.mali_admin_get_system_metrics()'), /42501|غير مصرح/);
      }, true, 'aal1');
      await asUser(db, userAdmin, async () => {
        await assert.rejects(db.query('SELECT public.mali_admin_get_users()'), /42501|غير مصرح/);
      }, true, 'aal1');
      await asUser(db, userAdmin, async () => {
        await assert.rejects(db.query('SELECT public.mali_admin_get_security_events()'), /42501|غير مصرح/);
      }, true, 'aal1');

      // Metrics: Customer rejected
      await asUser(db, userCustomer, async () => {
        await assert.rejects(
          db.query('SELECT public.mali_admin_get_system_metrics()'),
          /غير مصرح لك بالوصول إلى لوحة الإدارة/
        );
      }, true, 'aal2');

      // Metrics: Admin (aal2) succeeds with real counts
      await asUser(db, userAdmin, async () => {
        const res = await db.query('SELECT public.mali_admin_get_system_metrics() AS metrics');
        assert.ok(res.rows[0].metrics);
        assert.ok(Number(res.rows[0].metrics.registeredUsersCount) >= 2);
        assert.ok(Number(res.rows[0].metrics.activeVaultsCount) >= 1);
        assert.equal(res.rows[0].metrics.systemHealth, 'healthy');
      }, true, 'aal2');

      // Users: Customer rejected
      await asUser(db, userCustomer, async () => {
        await assert.rejects(
          db.query('SELECT public.mali_admin_get_users()'),
          /غير مصرح لك بالوصول إلى قائمة مستخدمي النظام/
        );
      }, true, 'aal2');

      // Users: Admin (aal2) succeeds, paginates, and logs read event
      await asUser(db, userAdmin, async () => {
        const res = await db.query('SELECT public.mali_admin_get_users() AS users');
        assert.ok(Array.isArray(res.rows[0].users));
        assert.ok(res.rows[0].users.length >= 2);

        const pageRes = await db.query('SELECT public.mali_admin_get_users(1, 0) AS users');
        assert.equal(pageRes.rows[0].users.length, 1);

        const readAudit = await db.query("SELECT * FROM public.mali_admin_audit_log WHERE action = 'users_directory_read'");
        assert.ok(readAudit.rows.length >= 2);
      }, true, 'aal2');

      // Security Events: Customer rejected
      await asUser(db, userCustomer, async () => {
        await assert.rejects(
          db.query('SELECT public.mali_admin_get_security_events()'),
          /غير مصرح لك بالوصول إلى سجل أحداث الأمان/
        );
      }, true, 'aal2');

      // Security Events: Admin (aal2) succeeds and sees users_directory_read audit
      await asUser(db, userAdmin, async () => {
        const res = await db.query('SELECT public.mali_admin_get_security_events() AS events');
        assert.ok(Array.isArray(res.rows[0].events));
        assert.ok(res.rows[0].events.some((evt) => evt.eventType === 'users_directory_read'));
      }, true, 'aal2');
    });
  } finally {
    await db.close();
  }
});
