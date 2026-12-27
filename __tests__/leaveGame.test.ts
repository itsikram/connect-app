/** The way out of a game always ends on the Menu page, with the real router. */
import { CommonActions, StackActions, StackRouter } from '@react-navigation/native';
import { leaveGame } from '../src/lib/leaveGame';

const routeNames = ['MenuHome', 'LudoGame', 'ChessGame', 'CarromGame'];
const router = StackRouter({});
const options = { routeNames, routeParamList: {}, routeGetIdList: {} };

const leftFrom = (names: string[]) => {
  let state: any = router.getRehydratedState({ routes: names.map((name) => ({ name })) } as any, options);
  const act = (action: any) => {
    state = router.getStateForAction(state, action, options) || state;
  };
  leaveGame({
    getState: () => state,
    popToTop: () => act(StackActions.popToTop()),
    reset: (next: any) => act(CommonActions.reset(next)),
  });
  return state.routes.map((route: any) => route.name);
};

test('opened from the Menu page', () => {
  expect(leftFrom(['MenuHome', 'CarromGame'])).toEqual(['MenuHome']);
  expect(leftFrom(['MenuHome', 'ChessGame', 'ChessGame'])).toEqual(['MenuHome']);
});

test('opened from the bell or the assistant, with no Menu page behind it', () => {
  expect(leftFrom(['CarromGame'])).toEqual(['MenuHome']);
  expect(leftFrom(['LudoGame', 'LudoGame'])).toEqual(['MenuHome']);
  expect(leftFrom(['ChessGame', 'CarromGame'])).toEqual(['MenuHome']);
});
