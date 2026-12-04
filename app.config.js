// Extends app.json with the Sentry config plugin. Nothing secret lives here:
// SENTRY_ORG, SENTRY_PROJECT and SENTRY_AUTH_TOKEN come from the environment (EAS environment variables).
module.exports = ({ config }) => ({
  ...config,
  plugins: [
    ...(config.plugins ?? []),
    [
      '@sentry/react-native/expo',
      {
        url: 'https://sentry.io/',
        ...(process.env.SENTRY_ORG ? { organization: process.env.SENTRY_ORG } : {}),
        ...(process.env.SENTRY_PROJECT ? { project: process.env.SENTRY_PROJECT } : {}),
        // Without a token, skip source map upload so builds still succeed.
        disableAutoUpload: !process.env.SENTRY_AUTH_TOKEN,
      },
    ],
  ],
});
