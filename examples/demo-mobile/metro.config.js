const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const path = require('node:path');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const workspaceRoot = path.resolve(__dirname,'../..');
const config = {watchFolders:[workspaceRoot],resolver:{blockList:/[\\/]\.verification[\\/]/,nodeModulesPaths:[path.join(workspaceRoot,'node_modules')],extraNodeModules:{react:path.join(workspaceRoot,'node_modules/react'),'react-native':path.join(workspaceRoot,'node_modules/react-native')}}};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
