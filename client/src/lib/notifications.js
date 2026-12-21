let serviceWorkerRegistrationPromise;

const NOTIFICATION_TITLE = 'UQZERA';
const PRIVATE_NOTIFICATION_BODY = 'New encrypted message received';

// List-Unsubscribe header helper: returns the RFC 8058 header value for any
// outbound email. No email routes exist yet in this client, so this is a
// utility — wire it into the email transport when that layer is built.
export function listUnsubscribeHeader(method = 'POST', email = 'unsubscribe@UQZERA') {
  return `<${method}:${email}>`;
}

function getWebPushKey() {
  return process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY;
}

function decodeBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]*={0,2}$/.test(value)) {
    throw new Error('Invalid base64url input.');
  }
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const raw = window.atob(base64);
    return Uint8Array.from(raw, (character) => character.charCodeAt(0));
  } catch {
    throw new Error('Invalid base64url input.');
  }
}

async function getServiceWorkerRegistration() {
  if (!('serviceWorker' in navigator)) {
    return null;
  }

  if (!serviceWorkerRegistrationPromise) {
    serviceWorkerRegistrationPromise = navigator.serviceWorker
      .register('/sw.js')
      .catch((error) => {
        serviceWorkerRegistrationPromise = null;
        throw error;
      });
  }

  return serviceWorkerRegistrationPromise;
}

export async function registerNotificationToken({ platform, token }) {
  const endpoint = process.env.NEXT_PUBLIC_NOTIFICATION_REGISTRATION_URL;
  if (!endpoint) {
    return { registered: false, reason: 'missing-registration-endpoint' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ platform, token }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(
        `Notification token registration failed with HTTP ${response.status}.`
      );
    }

    return { registered: true };
  } catch (error) {
    throw new Error(
      `Notification token registration failed: ${error.message}`
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

async function requestWebNotificationPermission() {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return { status: 'unsupported', platform: 'web' };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return { status: 'denied', platform: 'web' };
  }

  const registration = await getServiceWorkerRegistration();
  if (!registration || !('PushManager' in window)) {
    return { status: 'unsupported', platform: 'web' };
  }

  const vapidPublicKey = getWebPushKey();
  if (!vapidPublicKey) {
    return {
      status: 'granted',
      platform: 'web',
      registration: { registered: false, reason: 'missing-vapid-key' },
    };
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeBase64Url(vapidPublicKey),
    });
  }

  const token = subscription.toJSON();
  const tokenRegistration = await registerNotificationToken({
    platform: 'web',
    token,
  });
  return {
    status: 'granted',
    platform: 'web',
    token,
    registration: tokenRegistration,
  };
}

export async function requestNotificationPermission() {
  try {
    return await requestWebNotificationPermission();
  } catch (error) {
    return {
      status: 'error',
      platform: 'web',
      error,
    };
  }
}

function isAppInBackground() {
  return document.visibilityState !== 'visible';
}

export async function triggerIncomingMessageNotification({
  sender,
  body,
  roomId,
  includeContent = false,
} = {}) {
  if (typeof window === 'undefined' || !isAppInBackground()) {
    return { status: 'not-backgrounded' };
  }

  const notificationBody =
    includeContent && typeof body === 'string' && body.trim()
      ? body.trim()
      : PRIVATE_NOTIFICATION_BODY;
  const extra = { roomId, sender };

  if (
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return { status: 'denied', platform: 'web' };
  }

  const registration = await getServiceWorkerRegistration();
  if (!registration) {
    return { status: 'unsupported', platform: 'web' };
  }
  await registration.showNotification(NOTIFICATION_TITLE, {
    body: notificationBody,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: extra,
  });
  return { status: 'shown', platform: 'web' };
}
