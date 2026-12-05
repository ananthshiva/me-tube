import * as Sentry from '@sentry/react-native';
import { scrubBreadcrumb, scrubEvent, setKnownSecrets } from './scrub';

// Public DSN for the Sentry project, inlined at build time. Unset means crash reporting is off.
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;

export const crashReportingEnabled = !!DSN && !__DEV__;

export function initCrashReporting() {
  if (!crashReportingEnabled) return;
  Sentry.init({
    dsn: DSN,
    environment: process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT || 'production',
    // No IP address, device name or other user identifiers.
    sendDefaultPii: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    // Crashes and errors only, no performance tracing or session replay.
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
  });
}

/** Tell the scrubber the user's saved keys so they are removed even if their format is unfamiliar. */
export function updateSecretsForScrubbing(values: Array<string | undefined | null>) {
  setKnownSecrets(values);
}

/** Wraps the root component with Sentry's error boundary when reporting is on. */
export function withCrashReporting<P extends Record<string, unknown>>(Root: React.ComponentType<P>): React.ComponentType<P> {
  return crashReportingEnabled ? Sentry.wrap(Root) : Root;
}

/** Sends an error the app caught itself (e.g. in the error boundary). Does nothing when reporting is off. */
export function reportError(error: unknown) {
  if (crashReportingEnabled) Sentry.captureException(error);
}
