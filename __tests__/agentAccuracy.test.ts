/// <reference types="jest" />

import {
  AgentActionIntent,
  describeAgentActionsForPrompt,
  executeAgentActions,
  matchAgentTask,
  parseAgentIntent,
  resolveAgentPage,
} from '../src/services/agentActionCatalog';
import {
  findExactPerson,
  parseFastCommand,
} from '../src/services/agentFastCommand';
import {
  AgentPerson,
  AmbiguousPersonError,
  createPersonResolver,
  isSamePerson,
  matchSpokenChoice,
  toAgentPerson,
} from '../src/services/agentPeople';
import { describeAgentContext } from '../src/services/agentPromptContext';

const person = (id: string, fullName: string, extra = {}) =>
  toAgentPerson({ _id: id, fullName, ...extra });

const KNOWN: AgentPerson[] = [
  person('u1', 'Rahim Uddin', { username: 'rahim22' }),
  person('u2', 'Rahima Khatun', {
    relationshipTypes: ['Parent'],
    gender: 'female',
  }),
  person('u3', 'Karim Ahmed'),
  person('u4', 'Karim Hossain'),
  person('u5', 'Tanvir Hasan'),
];

const makeResolver = (
  search = jest.fn(
    async (_name: string): Promise<Array<Record<string, unknown>>> => [],
  ),
) => ({
  search,
  resolve: createPersonResolver({
    getKnown: () => KNOWN,
    search,
    getActiveUser: () => ({ id: 'u5', name: 'Tanvir Hasan' }),
    getSelf: () => ({ id: 'me', name: 'Test User' }),
  }),
});

const plan = (value: string) => {
  const parsed = parseAgentIntent(value);
  if (parsed.ok === false) throw new Error(parsed.error);
  return parsed.intent;
};

describe('reading the plan', () => {
  it('repairs small format mistakes', () => {
    expect(
      plan('{"type":"chat","message":"Hi","speak":null,"actions":null}').reply,
    ).toBe('Hi');
    expect(
      plan(
        '{"message":"Ok","actions":{"action":"call","parameters":"{\\"userName\\":\\"Rahim\\"}"}}',
      ).actions,
    ).toMatchObject([
      { action: 'START_AUDIO_CALL', parameters: { userName: 'Rahim' } },
    ]);
    expect(
      plan('{"action":"navigate_notes","message":"Opening."}').actions,
    ).toMatchObject([{ action: 'navigate_notes' }]);
  });

  it('never runs a plan that was cut off', () => {
    const cut = parseAgentIntent(
      '{"type":"action","message":"Telling Rahim.","actions":[{"action":"SEND_MESSAGE","parameters":{"userName":"Rahim","mess',
    );
    expect(cut.ok).toBe(false);
  });

  it('drops a duplicate action', () => {
    const call =
      '{"action":"START_AUDIO_CALL","parameters":{"userName":"Rahim"}}';
    expect(
      plan(`{"message":"Calling","actions":[${call},${call}]}`).actions,
    ).toHaveLength(1);
  });
});

describe('finding people', () => {
  it('uses an exact connect at once, without a server search', async () => {
    const { resolve, search } = makeResolver();
    await expect(resolve('rahim')).resolves.toMatchObject({
      id: 'u1',
      sure: true,
    });
    await expect(resolve('রহিম ভাই')).resolves.toMatchObject({
      id: 'u1',
      sure: true,
    });
    await expect(resolve('ammu')).resolves.toMatchObject({
      id: 'u2',
      sure: true,
    });
    await expect(resolve('ওকে')).resolves.toMatchObject({ id: 'u5' });
    expect(search).not.toHaveBeenCalled();
  });

  it('asks when several people share the name', async () => {
    const { resolve } = makeResolver();
    const error = (await resolve('Karim').catch(
      reason => reason,
    )) as AmbiguousPersonError;
    expect(error.profileChoices?.map(choice => choice.id)).toEqual([
      'u3',
      'u4',
    ]);
  });

  it('marks a name that only resembles someone as unsure', async () => {
    const { resolve } = makeResolver();
    await expect(resolve('Tanver')).resolves.toMatchObject({
      id: 'u5',
      sure: false,
    });
    await expect(resolve('Zubaida')).resolves.toBeNull();
  });

  it('looks beyond the connects when adding someone', async () => {
    const { resolve } = makeResolver(
      jest.fn(
        async (_name: string): Promise<Array<Record<string, unknown>>> => [
          { _id: 's1', fullName: 'Nadia Islam' },
        ],
      ),
    );
    await expect(
      resolve('Nadia', { includeStrangers: true }),
    ).resolves.toMatchObject({
      id: 's1',
      sure: true,
    });
  });

  it('spots an id that belongs to someone else', () => {
    expect(isSamePerson('u1', 'Rahim', KNOWN)).toBe(true);
    expect(isSamePerson('u2', 'mom', KNOWN)).toBe(true);
    expect(isSamePerson('u3', 'Rahim', KNOWN)).toBe(false);
    expect(isSamePerson('made-up', 'Rahim', KNOWN)).toBe(false);
  });

  it('understands the answer to "which person?"', () => {
    const choices = [
      { id: 'u3', name: 'Karim Ahmed' },
      { id: 'u4', name: 'Karim Hossain' },
    ];
    expect(matchSpokenChoice('the second one', choices)?.id).toBe('u4');
    expect(matchSpokenChoice('২', choices)?.id).toBe('u4');
    expect(matchSpokenChoice('Ahmed', choices)?.id).toBe('u3');
    expect(matchSpokenChoice('yes', choices)).toBeNull();
    expect(matchSpokenChoice('হ্যাঁ', choices.slice(0, 1))?.id).toBe('u3');
    // A new request, not an answer.
    expect(
      matchSpokenChoice('what was the last message that Rina sent me', choices),
    ).toBeNull();
  });
});

describe('running actions', () => {
  const run = (
    actions: AgentActionIntent[],
    extra: Record<string, unknown> = {},
    options: Record<string, unknown> = {},
  ) => {
    const { resolve } = makeResolver();
    const adapter = {
      resolveUser: resolve,
      isSameUser: (id: string, name: string) => isSamePerson(id, name, KNOWN),
      navigate: jest.fn(),
      sendMessage: jest.fn(),
      startAudioCall: jest.fn(),
      ...extra,
    };
    return {
      adapter,
      results: executeAgentActions(actions, adapter, {
        skipConfirmation: true,
        ...options,
      }),
    };
  };

  it('calls the named person when the model gave someone else’s id', async () => {
    const { adapter, results } = run([
      {
        action: 'START_AUDIO_CALL',
        parameters: { userName: 'Rahim', userId: 'u3' },
      },
    ]);
    expect((await results)[0].ok).toBe(true);
    expect(adapter.startAudioCall).toHaveBeenCalledWith(
      'u1',
      'u1',
      'Rahim Uddin',
      undefined,
    );
  });

  it('asks before contacting a similar name and keeps the rest of the plan', async () => {
    const onAmbiguousUser = jest.fn();
    const { adapter, results } = run(
      [
        {
          action: 'SEND_MESSAGE',
          parameters: { userName: 'Tanver', message: 'Hi' },
        },
        { action: 'navigate_notes' },
      ],
      {},
      { onAmbiguousUser },
    );
    expect(await results).toEqual([]);
    expect(adapter.sendMessage).not.toHaveBeenCalled();
    expect(adapter.navigate).not.toHaveBeenCalled();
    const [action, choices, rest] = onAmbiguousUser.mock.calls[0];
    expect(action.action).toBe('SEND_MESSAGE');
    expect(choices).toMatchObject([{ id: 'u5', name: 'Tanvir Hasan' }]);
    expect(rest).toEqual([{ action: 'navigate_notes' }]);
  });

  it('confirms a block with the real name', async () => {
    const blockUser = jest.fn();
    const confirm = jest.fn(async (_definition, action) => {
      expect(action.parameters.userName).toBe('Rahim Uddin');
      return true;
    });
    const { results } = run(
      [{ action: 'BLOCK_USER', parameters: { userName: 'rahim' } }],
      { blockUser },
      { confirm },
    );
    expect((await results)[0].ok).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(blockUser).toHaveBeenCalledWith('u1');
  });

  it('opens a chat with the person the screen needs', async () => {
    const { adapter, results } = run([
      { action: 'OPEN_CHAT', parameters: { userName: 'Rahim' } },
    ]);
    await results;
    expect(adapter.navigate).toHaveBeenCalledWith('Message', {
      screen: 'SingleMessage',
      params: {
        connect: expect.objectContaining({
          _id: 'u1',
          fullName: 'Rahim Uddin',
        }),
      },
    });
  });

  it('opens real pages only', async () => {
    expect(resolveAgentPage('/notes')).toBe('navigate_notes');
    expect(resolveAgentPage('FitnessMeal')).toBe('navigate_fitness_meal');
    expect(resolveAgentPage('blood pressure')).toBe('navigate_blood_pressure');
    expect(resolveAgentPage('moon base')).toBeNull();
    const { adapter, results } = run([
      { action: 'NAVIGATE', parameters: { route: 'calendar' } },
      { action: 'NAVIGATE', parameters: { route: 'moon base' } },
    ]);
    const [opened, missing] = await results;
    expect(opened.ok).toBe(true);
    expect(missing).toMatchObject({ ok: false });
    expect(adapter.navigate).toHaveBeenCalledTimes(1);
    expect(adapter.navigate).toHaveBeenCalledWith('Menu', {
      screen: 'GoogleCalendar',
    });
  });

  it('never clears a relationship by accident', async () => {
    const setRelationship = jest.fn(async () => []);
    const { results } = run(
      [{ action: 'SET_RELATIONSHIP', parameters: { userName: 'Rahim' } }],
      { setRelationship },
    );
    expect((await results)[0].ok).toBe(false);
    expect(setRelationship).not.toHaveBeenCalled();
  });

  it('finds the task by its text and reads "false" as false', async () => {
    const updateTask = jest.fn();
    const resolveTask = jest.fn(async (_query: string) => ({ id: 't1' }));
    const { results } = run(
      [
        {
          action: 'UPDATE_TASK',
          id: 'a1',
          parameters: { taskQuery: 'milk', completed: 'false' },
        },
      ],
      { updateTask, resolveTask },
    );
    expect((await results)[0].ok).toBe(true);
    expect(resolveTask).toHaveBeenCalledWith('milk');
    expect(updateTask).toHaveBeenCalledWith('t1', {
      text: undefined,
      completed: false,
    });
  });

  it('matches one task, preferring exact wording and open tasks', () => {
    const tasks = [
      { id: 1, text: 'Buy milk' },
      { id: 2, text: 'Buy milk powder' },
      { id: 3, text: 'Call the bank', completed: true },
      { id: 4, text: 'Call the bank' },
    ];
    expect(matchAgentTask(tasks, 'buy milk')).toMatchObject({ id: 1 });
    expect(matchAgentTask(tasks, 'bank')).toMatchObject({ id: 4 });
    expect(matchAgentTask(tasks, 'buy')).toBeNull();
    expect(matchAgentTask(tasks, '')).toBeNull();
  });
});

describe('instant commands', () => {
  it.each([
    ['open settings', 'navigate_settings'],
    ['ডার্ক মোড চালু করো', 'CHANGE_SETTING'],
    ['Rahim ke call dao', 'START_AUDIO_CALL'],
    ['রহিমকে ভিডিও কল দাও', 'START_VIDEO_CALL'],
    ['search youtube for lofi music', 'SEARCH_YOUTUBE'],
    ['play ludo', 'start_ludo'],
    ['লুডু খেলবো', 'start_ludo'],
    ["let's play a game of chess", 'start_chess'],
    ['daba khelbo', 'start_chess'],
    ['দাবা খেলি', 'start_chess'],
    ['চেস খেলব', 'start_chess'],
    ['play carrom', 'start_carrom'],
    ['open the carrom board game', 'start_carrom'],
    ['karom khelbo', 'start_carrom'],
    ['ক্যারম খেলবো', 'start_carrom'],
    ['ক্যারাম বোর্ড খেলতে চাই', 'start_carrom'],
  ])('%s', (text, action) => {
    expect(parseFastCommand(text)?.action).toBe(action);
  });

  it.each([
    'call Rahim and tell him I am late',
    'how do I open settings?',
    'translate good morning to Bangla',
  ])('leaves %j to the AI', text => {
    const command = parseFastCommand(text);
    expect(
      command?.person ? findExactPerson(command.person, KNOWN) : command,
    ).toBeNull();
  });
});

describe('what is sent to the AI', () => {
  it('holds the facts it needs and no secrets', () => {
    const context = describeAgentContext({
      preferredLanguage: 'bn',
      profile: {
        fullName: 'Test User',
        bio: 'Teacher',
        deviceTokens: ['secret-token'],
        user: { email: 'someone@example.test', password: 'hash' },
      },
      memory: { activeUser: { id: 'u5', name: 'Tanvir Hasan' } },
      connects: KNOWN,
    });
    expect(context).toContain('u1 | Rahim Uddin | @rahim22');
    expect(context).toContain('last person: Tanvir Hasan (id u5)');
    expect(context).toContain('name: Test User');
    expect(context).toContain('Preferred response language: Bangla.');
    expect(context).not.toMatch(/secret-token|example\.test|hash/);
  });

  it('lists every page once', () => {
    const actions = describeAgentActionsForPrompt();
    expect(actions).toContain('navigate_<page>');
    expect(actions).toContain('blood_pressure');
    expect(actions).not.toMatch(/^NAVIGATE\(/m);
  });
});
