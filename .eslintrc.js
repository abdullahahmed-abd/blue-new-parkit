module.exports = {
  root: true,
  extends: '@react-native',
  rules: {
    'react-native/no-inline-styles': 'off',
  },
  overrides: [
    // the simulation (converted from the web build) is kept as it is
    { files: ['src/world/*.js', 'src/lib/clock.js', 'src/flow.js', 'src/ui/cars.js', 'src/assets/*.js'], rules: { 'no-void': 'off', 'no-unused-vars': 'off', 'react-hooks/exhaustive-deps': 'off' } },
  ],
};
