/**
 * @format
 */

import 'react-native-get-random-values';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

import { registerBackgroundPush } from './src/services/push';
import { actions } from './src/world/store';

registerBackgroundPush(actions.alerts);
AppRegistry.registerComponent(appName, () => App);
