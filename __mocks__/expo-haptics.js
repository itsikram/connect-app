/* eslint-env jest */
// The phone's vibrator, for every test that draws something which uses it.
module.exports = { selectionAsync: jest.fn(async () => undefined) };
