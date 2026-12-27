/**
 * The app has never been able to load this person's profile (first start
 * without internet): both games say so, and the page can be left again.
 */
import React from 'react';
import renderer, { act } from 'react-test-renderer';

require('./ludo/expoMocks');
const { ClientContext } = require('./ludo/clientContext');
const { phone, startServer } = require('./helpers/chessPhone');

const PORT = 5140 + Number(process.env.JEST_WORKER_ID || 0);
jest.setTimeout(60000);

test('chess', async () => {
  const server = startServer(PORT);
  await phone.open(PORT, { _id: '' });
  expect(phone.text()).toContain('Your profile hasn’t loaded yet');
  expect(phone.text()).not.toContain('Sign in');
  await phone.press('chess-back');
  expect(phone.routes.map((route: any) => route.name)).toEqual(['MenuHome']);
  await phone.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('Ludo', async () => {
  const LudoGameSVG = require('../src/screens/LudoGameSVG').default;
  const onExit = jest.fn();
  const client = { profile: {}, notify: () => {} };
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <ClientContext.Provider value={{ client, emit: () => {}, on: () => {}, off: () => {}, isConnected: false }}>
        <LudoGameSVG onExit={onExit} />
      </ClientContext.Provider>,
    );
  });
  const words = tree!.root.findAll((n) => (n.type as any) === 'Text').map((n) => n.children.join('')).join(' | ');
  expect(words).toContain('Your profile hasn’t loaded yet');
  act(() => tree.root.findAll((n) => n.props?.testID === 'ludo-header-back' && n.props.onPress)[0].props.onPress());
  expect(onExit).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});
