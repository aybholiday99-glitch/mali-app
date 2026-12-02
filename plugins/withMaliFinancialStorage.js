const { withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

// A ceiling, not preallocated disk. Chunked current/previous vaults and retained
// conflicts can exceed AsyncStorage's default 6MiB. Storage exhaustion still fails closed.
module.exports = (config) => {
  config = withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter(
      (row) => row.type !== 'property' || row.key !== 'AsyncStorage_db_size_in_MB'
    );
    mod.modResults.push({
      type: 'property',
      key: 'AsyncStorage_db_size_in_MB',
      value: '256',
    });
    return mod;
  });

  // Harden Android manifest defaults: disable cloud/ADB app-data backup, forbid
  // cleartext HTTP traffic, enable native RTL layout support, and resize on keyboard.
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const app = manifest.application?.[0];
    if (app) {
      app.$ = app.$ || {};
      app.$['android:allowBackup'] = 'false';
      app.$['android:usesCleartextTraffic'] = 'false';
      app.$['android:supportsRtl'] = 'true';
      const mainActivity = app.activity?.find((act) =>
        act?.$?.['android:name']?.endsWith('.MainActivity') || act?.$?.['android:name'] === '.MainActivity'
      );
      if (mainActivity) {
        mainActivity.$ = mainActivity.$ || {};
        mainActivity.$['android:windowSoftInputMode'] = 'adjustResize';
      }
    }
    return mod;
  });

  return config;
};
