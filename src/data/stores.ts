// Where to get Yo, in one place: the header, the footer, the home page's buttons and the invite page all link here.
// The iPhone app is on the App Store (since 3 Dec 2026); Android is still a beta on Google Play, a closed test:
// one joins its Google group first, whose page and welcome mail lead on to the Play test link. When the Play listing
// opens, change it here.
export const stores = {
  iphone: 'https://apps.apple.com/app/id6834493649',
  android: 'https://groups.google.com/g/yo-android-testers',
  // F-Droid's main repository builds and signs the Google-free Android app itself, and follows each tagged release.
  fdroid: 'https://f-droid.org/packages/app.justyo.android.floss/',
};

/** The Android link of an invite to NAME. On the Play listing it carries the name for the app, which reads it once on
 *  its first start (Play Install Referrer): `referrer=yo_invite%3DNAME`, so the referrer is `yo_invite=NAME`. Any
 *  other link (the testers' group, until the listing opens) as it is: switching `stores.android` turns this on. */
export function androidInvite(name: string): string {
  if (!stores.android.startsWith('https://play.google.com/')) return stores.android;
  const separator = stores.android.includes('?') ? '&' : '?';
  return `${stores.android}${separator}referrer=${encodeURIComponent(`yo_invite=${name}`)}`;
}
