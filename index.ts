import { registerRootComponent } from 'expo';

import App from './src/App';
import { initCrashReporting, withCrashReporting } from './src/telemetry';

// Start crash reporting before anything else so startup errors are caught. Does nothing without a DSN.
initCrashReporting();

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(withCrashReporting(App));
