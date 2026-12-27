/* eslint-env jest */
// Test-only: the phone of chessPhone.js with the real carrom screen, and what a
// finger does on a carrom board.
const { phone, act, startServer, connect } = require('./chessPhone');
const { Animated } = require('react-native');

phone.game = 'carrom';

/** What React Native hands to a PanResponder for one finger. */
const touch = (from, now, at) => ({
  nativeEvent: { locationX: now.x, locationY: now.y, pageX: now.x, pageY: now.y, touches: [{}], timestamp: at },
  touchHistory: {
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: at,
    touchBank: [
      {
        touchActive: true,
        startPageX: from.x,
        startPageY: from.y,
        startTimeStamp: 1,
        currentPageX: now.x,
        currentPageY: now.y,
        currentTimeStamp: at,
        previousPageX: now.lastX,
        previousPageY: now.lastY,
        previousTimeStamp: at - 16,
      },
    ],
  },
});

/** A finger on the view `id`. `steps` are places it goes to, from its start at `from`. */
const finger = (id, from) => {
  const handlers = () => phone.all((props, n) => typeof n.type === 'string' && props.testID === id)[0].props;
  let last = { ...from, lastX: from.x, lastY: from.y };
  let at = 1000;
  const send = (name, now = last) =>
    act(async () => {
      at += 16;
      last = { x: now.x, y: now.y, lastX: last.x, lastY: last.y };
      handlers()[name]?.(touch(from, last, at));
    });
  return {
    wants: () => Boolean(handlers().pointerEvents !== 'none' && handlers().onStartShouldSetResponder(touch(from, last, at))),
    keeps: () => handlers().onResponderTerminationRequest(touch(from, last, at)) === false,
    down: () => send('onResponderGrant'),
    to: (x, y) => send('onResponderMove', { x, y }),
    up: () => send('onResponderRelease'),
  };
};

Object.assign(phone, {
  finger,
  state: (gameId) => phone.mock.socket.states[gameId],
  myTurn: () => phone.until(() => phone.all((props) => props.testID === 'carrom-touch' && props.pointerEvents === 'auto')[0], 'my turn', 20000),
  /** A pull of (dx, dy) points from the middle of the board, held for a while, and the shot. */
  async pull(dx, dy, hold = 0) {
    await phone.myTurn();
    const hand = finger('carrom-touch', { x: 300, y: 300 });
    if (!hand.wants()) throw new Error('The board does not take the finger');
    await hand.down();
    await hand.to(300 + dx / 2, 300 + dy / 2);
    await hand.to(300 + dx, 300 + dy);
    if (hold) await act(() => new Promise((done) => setTimeout(done, hold)));
    await hand.up();
  },
  /** Width of the board without its frame. */
  boardWidth: () => {
    const size = Object.assign({}, ...[phone.get('carrom-board').props.style].flat()).width;
    return (size * 1000) / 1124;
  },
  /** What places a body on the screen, across and down. */
  movesOf: (testID) => {
    const style = Object.assign({}, ...phone.all((props) => props.testID === testID)[0].props.style.flat());
    return style.transform.map((one) => Object.values(one)[0]);
  },
  /** Where a piece lies on the screen, from the board's top left; no numbers while it moves. */
  placeOf: (id) => phone.movesOf(`carrom-piece-${id}`).map((value) => (value instanceof Animated.Value ? value.__getValue() : value)),
});

module.exports = { phone, act, startServer, connect };
