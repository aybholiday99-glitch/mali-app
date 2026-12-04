const {
  withAndroidManifest,
  withAppBuildGradle,
  withGradleProperties,
} = require('expo/config-plugins');

// A ceiling, not preallocated disk. Chunked current/previous vaults and retained
// conflicts can exceed AsyncStorage's default 6MiB. Storage exhaustion still fails closed.
module.exports = (config) => {
  config = withGradleProperties(config, (mod) => {
    const overrides = new Map([
      ['AsyncStorage_db_size_in_MB', '256'],
      ['EX_DEV_CLIENT_NETWORK_INSPECTOR', 'false'],
      ['android.enableMinifyInReleaseBuilds', 'true'],
      ['android.enableShrinkResourcesInReleaseBuilds', 'true'],
    ]);
    mod.modResults = mod.modResults.filter(
      (row) => row.type !== 'property' || !overrides.has(row.key)
    );
    for (const [key, value] of overrides) {
      mod.modResults.push({ type: 'property', key, value });
    }
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('Expected Groovy app/build.gradle for Mali release signing configuration.');
    }

    let contents = mod.modResults.contents;
    if (!contents.includes('MALI_RELEASE_SIGNING_CONFIGURED')) {
      const signingConfigsPattern =
        /(\n([ \t]*)signingConfigs\s*\{[\s\S]*?\n\2\s+debug\s*\{[\s\S]*?\n\2\s+\})(\n\2\})/;
      if (!signingConfigsPattern.test(contents)) {
        throw new Error('Could not locate signingConfigs.debug block in android/app/build.gradle.');
      }

      contents = contents.replace(signingConfigsPattern, (_match, debugSection, indent, closing) => {
        const inner = `${indent}    `;
        const body = `${inner}    `;
        return `${debugSection}
${inner}// MALI_RELEASE_SIGNING_CONFIGURED
${inner}release {
${body}def keystorePropsFile = rootProject.file('../release-signing/keystore.properties')
${body}if (keystorePropsFile.exists()) {
${body}    def props = new Properties()
${body}    keystorePropsFile.withInputStream { stream -> props.load(stream) }
${body}    def resolvedStoreFile = props['storeFile']
${body}        ? keystorePropsFile.parentFile.toPath().resolve(props['storeFile']).toFile()
${body}        : null
${body}    if (resolvedStoreFile?.exists() && props['storePassword'] && props['keyAlias'] && props['keyPassword']) {
${body}        storeFile resolvedStoreFile
${body}        storePassword props['storePassword']
${body}        keyAlias props['keyAlias']
${body}        keyPassword props['keyPassword']
${body}    }
${body}} else if (
${body}    System.getenv('MALI_RELEASE_STORE_FILE') &&
${body}    System.getenv('MALI_RELEASE_STORE_PASSWORD') &&
${body}    System.getenv('MALI_RELEASE_KEY_ALIAS') &&
${body}    System.getenv('MALI_RELEASE_KEY_PASSWORD')
${body}) {
${body}    storeFile file(System.getenv('MALI_RELEASE_STORE_FILE'))
${body}    storePassword System.getenv('MALI_RELEASE_STORE_PASSWORD')
${body}    keyAlias System.getenv('MALI_RELEASE_KEY_ALIAS')
${body}    keyPassword System.getenv('MALI_RELEASE_KEY_PASSWORD')
${body}}
${inner}}${closing}`;
      });

      const releaseBuildTypePattern =
        /(\n([ \t]*)buildTypes\s*\{[\s\S]*?\n\2([ \t]+)release\s*\{[\s\S]*?\n([ \t]*))signingConfig\s+signingConfigs\.debug/;
      if (!releaseBuildTypePattern.test(contents)) {
        throw new Error('Could not locate release signingConfig in android/app/build.gradle.');
      }

      contents = contents.replace(
        releaseBuildTypePattern,
        (_match, prefix, _btIndent, _relIndent, lineIndent) => {
          return `${prefix}def hasReleaseSigning = signingConfigs.release.storeFile != null && signingConfigs.release.storeFile.exists()
${lineIndent}def allowDebugFallback = (System.getenv('CI') ?: 'false').toBoolean() || (findProperty('mali.allowDebugReleaseSigning') ?: 'false').toBoolean()
${lineIndent}def requestedReleaseTask = gradle.startParameter.taskNames.any {
${lineIndent}    def lower = it.toLowerCase()
${lineIndent}    lower.contains('release') || lower.contains('bundle') || lower == 'build' || lower.endsWith(':build')
${lineIndent}}
${lineIndent}if (requestedReleaseTask && !hasReleaseSigning && !allowDebugFallback) {
${lineIndent}    throw new GradleException('Missing release signing config: provide release-signing/keystore.properties or MALI_RELEASE_* env vars.')
${lineIndent}}
${lineIndent}signingConfig hasReleaseSigning ? signingConfigs.release : signingConfigs.debug`;
        }
      );

      mod.modResults.contents = contents;
    }

    return mod;
  });

  // Harden Android manifest defaults: disable cloud/ADB app-data backup, forbid
  // cleartext HTTP traffic, remove dev-only overlay permission, enable native RTL layout support.
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';

    const existingPermissions = Array.isArray(manifest['uses-permission'])
      ? manifest['uses-permission']
      : [];
    const filteredPermissions = existingPermissions.filter(
      (entry) => entry?.$?.['android:name'] !== 'android.permission.SYSTEM_ALERT_WINDOW'
    );
    filteredPermissions.push({
      $: {
        'android:name': 'android.permission.SYSTEM_ALERT_WINDOW',
        'tools:node': 'remove',
      },
    });
    manifest['uses-permission'] = filteredPermissions;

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
