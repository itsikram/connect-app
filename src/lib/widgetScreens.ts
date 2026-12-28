import { isTileLeftOut } from '../config/playLeftOut';
import type { AssistantOpen } from './assistantWidget';
import { navigate } from './navigationService';

// Where the buttons of the Notes, Health, Ludo and Music widgets lead
// (assistantWidget.ts reads and checks them). All of it is in the Menu stack.

export type WidgetScreen = { screen: string; params?: object };

// "health/<what>": the page, and its Menu tile when the Google Play version
// leaves that page out (src/config/playLeftOut.ts).
const HEALTH = new Map<string, { screen: string; tile?: string }>([
  ['plan', { screen: 'FitnessOnboarding' }],
  ['heart', { screen: 'HeartRate', tile: 'heart-rate' }],
  ['pressure', { screen: 'BloodPressure', tile: 'blood-pressure' }],
  ['weight', { screen: 'FitnessWeight' }],
]);

export function widgetScreenFor(open: AssistantOpen): WidgetScreen {
  switch (open.kind) {
    case 'notes':
      return { screen: 'Notes' };
    case 'note':
      return { screen: 'Notes', params: open.a === 'new' ? { create: true } : { noteId: open.a } };
    case 'health': {
      const page = open.a ? HEALTH.get(open.a) : undefined;
      // A page this version does not have: the health page itself.
      if (!page || (page.tile && isTileLeftOut(page.tile))) return { screen: 'FitnessDashboard' };
      return { screen: page.screen };
    }
    case 'ludo': {
      if (!open.a) return { screen: 'LudoGame', params: { gameId: null } };
      // The seat of an invitation that was accepted in the widget.
      const seat = open.b && /^[0-3]$/.test(open.b) ? Number(open.b) : null;
      return {
        screen: 'LudoGame',
        params:
          seat === null ? { gameId: open.a } : { gameId: open.a, acceptInvite: { slotIndex: seat } },
      };
    }
    case 'music':
      return { screen: 'MediaPlayer' };
  }
}

/** Opens the screen a widget button names. Never the assistant. */
export function openWidgetScreen(open: AssistantOpen): void {
  const { screen, params } = widgetScreenFor(open);
  navigate('Menu', { screen, initial: false, params });
}
