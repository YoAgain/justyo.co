// Who owns Yo and who operates it: the one place for these facts (privacy policy, imprint).

export const owner = {
  name: 'Or Arbel',
  company: 'Life Before Us, LLC',
  since: 2014,
  domain: 'justyo.co',
};

export const operator = {
  name: 'Christopher Eller',
  project: 'YoAgain',
  address: ['c/o Online-Impressum 12856', 'Europaring 90', '53757 Sankt Augustin'],
  country: 'Germany',
  email: 'privacy@justyo.app',
};

export const services = [
  { name: 'Hetzner', url: 'https://www.hetzner.com/legal/privacy-policy', role: 'Server (Germany)', what: 'Hosts the server in Germany.' },
  { name: 'Vultr', url: 'https://www.vultr.com/legal/privacy/', role: 'Servers', what: 'Hosts Yo Hub servers.' },
  { name: 'Cloudflare', url: 'https://www.cloudflare.com/privacypolicy/', role: 'Connection; Yos pass through it encrypted', what: 'Carries the connection to the server and protects it against attacks. It sees IP addresses and request times; older app versions also send it the app version. Yos, photos and videos are end-to-end encrypted and never readable to it; most requests from the app are also sealed with Oblivious HTTP, so it cannot tell what they are. It keeps logs for up to about 30 days.' },
  { name: 'Apple', url: 'https://www.apple.com/legal/privacy/', role: 'Push, TestFlight, App Store', what: "Delivers push notifications, TestFlight builds and the App Store, under Apple's own privacy policy." },
  { name: 'Google', url: 'https://policies.google.com/privacy', role: 'Android only: push, Google Play, Android backup', what: "Only for the Android app from Google Play: delivers push notifications (Firebase Cloud Messaging), Google Play, and Android's backup of your account (Block Store), under Google's own privacy policy." },
  { name: 'GitHub', url: 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement', role: 'Hosts this site', what: "GitHub, Inc. hosts this website on GitHub Pages; it processes visitors' IP addresses in its server logs." },
  { name: 'YouTube', url: 'https://policies.google.com/privacy', role: 'Story videos, after a click', what: 'Google plays the videos on the Story page. A video loads from YouTube (youtube-nocookie.com) only after you click it; until then the page sends nothing to YouTube or Google.' },
];

export const lastUpdated = {
  privacy: 'December 8, 2026',
  imprint: 'November 16, 2026',
  terms: 'November 24, 2026',
};
