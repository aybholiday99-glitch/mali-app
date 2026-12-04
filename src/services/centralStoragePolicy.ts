/** Android/web customer finance uses the central server-only provider after verified DB cutover.
 * Expo embeds EXPO_PUBLIC_* at build time (enabled for production Android/web builds while
 * unit tests exercise both central-only and legacy migration behaviors explicitly).
 */
export const CENTRAL_SERVER_ONLY = process.env.EXPO_PUBLIC_MALI_CENTRAL_ONLY === 'true';
