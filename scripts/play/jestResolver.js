// Makes the tests in __tests__/play/ see the files the Play version has.
const preset = require('@react-native/jest-preset');
const { playFile } = require('./storeBuild');

const resolve = require(preset.resolver);

module.exports = (request, options) => playFile(resolve(request, options));
