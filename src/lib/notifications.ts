export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

const NOTIF_PREF_KEY = 'samay_browser_notifications_enabled_v1';

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermissionState {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return window.Notification.permission;
}

export function getNotificationsPreference(): boolean {
  try {
    return window.localStorage.getItem(NOTIF_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setNotificationsPreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(NOTIF_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    const result = await window.Notification.requestPermission();
    setNotificationsPreference(result === 'granted');
    return result;
  } catch {
    return window.Notification.permission;
  }
}

export function sendBrowserNotification(
  title: string,
  options?: { body?: string; tag?: string; silent?: boolean }
): boolean {
  if (!isBrowserNotificationSupported()) return false;
  if (window.Notification.permission !== 'granted') return false;
  try {
    new window.Notification(title, {
      body: options?.body,
      tag: options?.tag,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      silent: options?.silent ?? false,
    });
    return true;
  } catch {
    return false;
  }
}

export const LIVE_SCHEDULER_STORAGE_KEY = 'samay_live_scheduler_v1';

export function getLiveSchedulerEnabled(): boolean {
  try {
    return window.localStorage.getItem(LIVE_SCHEDULER_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setLiveSchedulerEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(LIVE_SCHEDULER_STORAGE_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('samay:scheduler-toggle', { detail: { enabled } }));
  } catch {
    // ignore storage errors
  }
}
