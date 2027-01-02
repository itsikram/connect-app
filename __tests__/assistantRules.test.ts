import { askedToRemember, isAskedFor, isOnlyAssistantName, memoryLines, reminderTime, withoutAssistantName } from "../src/assistant/assistantRules";

test("the assistant listens to its name", () => {
  expect(withoutAssistantName("Maya, what do I have today?", "Maya")).toBe("what do I have today?");
  expect(withoutAssistantName("hey maya call Rahim", "Maya")).toBe("call Rahim");
  expect(withoutAssistantName("মায়া, আজ কী কাজ আছে?", "মায়া")).toBe("আজ কী কাজ আছে?");
  expect(withoutAssistantName("Mayabi is here", "Maya")).toBe("Mayabi is here");
  expect(withoutAssistantName("Maya ke call koro", "Maya")).toBe("Maya ke call koro");
  expect(withoutAssistantName("মায়াকে কল করো", "মায়া")).toBe("মায়াকে কল করো");
  expect(withoutAssistantName("call Maya", "Maya")).toBe("call Maya");
  expect(withoutAssistantName("open notes", "")).toBe("open notes");
  expect(withoutAssistantName("C++ (x) hello", "C++ (x)")).toBe("hello");
  expect(isOnlyAssistantName("Maya?", "Maya")).toBe(true);
  expect(isOnlyAssistantName("Hey Maya", "Maya")).toBe(true);
  expect(isOnlyAssistantName("Maya call", "Maya")).toBe(false);
});

test("nothing is saved unless the person asked", () => {
  for (const text of ["Remember that my passport expires in March", "mone rekho amar flight 5 tay", "মনে রাখো আমার রক্তের গ্রুপ O+", "mone rakhben", "don't forget my sister's birthday is 5 June"]) {
    expect([text, askedToRemember({ text })]).toEqual([text, true]);
  }
  for (const text of ["My sister got married yesterday", "amar boner biye hoise", "what is my passport number", "yes"]) {
    expect([text, askedToRemember({ text })]).toEqual([text, false]);
  }
  expect(askedToRemember({ text: "yes please", lastAgentText: "Shall I remember that?" })).toBe(true);
  expect(askedToRemember({ text: "হ্যাঁ", lastAgentText: memoryLines(true).offer("x") })).toBe(true);
  expect(askedToRemember({ text: "yes", lastAgentText: "Should I call Rahim?" })).toBe(false);
  expect(askedToRemember({ text: "No, it expires in May 2030", replaces: "abc" })).toBe(true);
  expect(askedToRemember({ text: "Hello there", replaces: "abc" })).toBe(false);
});

test("a reminder is due in the person's own time, and never in the past", () => {
  const now = new Date(2027, 0, 2, 22, 30);
  expect(reminderTime("2027-01-03", "09:00", now)).toBe(new Date(2027, 0, 3, 9, 0).toISOString());
  expect(reminderTime("2027-01-02", "9:00", now)).toBe("");
  expect(reminderTime("2027-01-03", "", now)).toBe("");
  expect(reminderTime("tomorrow", "09:00", now)).toBe("");
});

test("what reaches others needs the person's own words", () => {
  const asked = (action: string, text: string, lastAgentText?: string) => isAskedFor(action, { text, lastAgentText });
  for (const [action, text] of [
    ["SEND_MESSAGE", "tell Rahim I'm late"], ["SEND_MESSAGE", "rahim ke bolo ami ashtesi"], ["SEND_MESSAGE", "রহিমকে জানাও আমি আসছি"],
    ["START_AUDIO_CALL", "call Rahim"], ["START_VIDEO_CALL", "আম্মুকে ভিডিও কল দাও"], ["CREATE_POST", "post that I am in Sylhet"],
    ["CHANGE_SETTING", "make it dark"], ["CHANGE_SETTING", "বাংলা ভাষা করে দাও"], ["INVITE_LUDO_PLAYER", "ludo khelbo karim er sathe"], ["ADD_CONNECT", "add Karim"],
    ["SET_RELATIONSHIP", "set Rahim as my brother"], ["DOWNLOAD_YOUTUBE", "গানটা ডাউনলোড করো"],
    // Only looks something up or changes the person's own lists.
    ["QUERY_APP_DATA", "what do I have today"], ["CREATE_TASK", "buy milk"], ["LOG_MEAL", "I ate two eggs"], ["navigate_notes", "notes"],
  ]) expect([action, text, asked(action, text)]).toEqual([action, text, true]);
  for (const [action, text] of [
    ["SEND_MESSAGE", "what is the weather like today?"], ["SEND_MESSAGE", "আজ আবহাওয়া কেমন?"], ["START_AUDIO_CALL", "when does my passport expire"],
    ["CREATE_POST", "what is my blood group"], ["ADD_CONNECT", "how old is my mother"], ["INVITE_POOL_PLAYER", "good morning"], ["SEND_MESSAGE", "yes"],
  ]) expect([action, text, asked(action, text)]).toEqual([action, text, false]);
  expect(asked("SEND_MESSAGE", "yes", "Should I send it to Rahim?")).toBe(true);
  expect(asked("SEND_MESSAGE", "yes", "Would you like tea?")).toBe(false);
});

describe("the app's catalog", () => {
  const { describeAgentActionsForPrompt, executeAgentActions } = require("../src/services/agentActionCatalog");
  const { AGENT_MEMORY_PROMPT, buildAgentPrompt } = require("../src/services/agentSystemPrompt");

  test("memory is only offered to people who have it", () => {
    expect(describeAgentActionsForPrompt()).not.toMatch(/REMEMBER|RECALL|FORGET_MEMORY/);
    expect(describeAgentActionsForPrompt({ memory: true })).toMatch(/REMEMBER\(text, topic\?, replaces\?/);
    expect(buildAgentPrompt({})).not.toContain("REMEMBER");
    expect(buildAgentPrompt({ memory: true })).toContain(AGENT_MEMORY_PROMPT);
  });

  test("the actions reach the memory and report in its words", async () => {
    const adapter = {
      remember: jest.fn(async ({ text }: any) => `I'll remember: ${text}`),
      recall: jest.fn(async () => "I have nothing saved about that."),
      forgetMemory: jest.fn(async () => { throw new Error("I can't reach my memory right now."); }),
    };
    const results = await executeAgentActions(
      [
        { action: "REMEMBER", parameters: { text: "Blood group O+", topic: "blood" } },
        { action: "RECALL", parameters: { query: "mother" } },
        { action: "FORGET_MEMORY", parameters: { memoryId: "abc" } },
      ],
      adapter,
    );
    expect(results.map(({ ok, message }: any) => [ok, message])).toEqual([
      [true, "I'll remember: Blood group O+"],
      [true, "I have nothing saved about that."],
      [false, "I can't reach my memory right now."],
    ]);
    expect(adapter.remember).toHaveBeenCalledWith({ text: "Blood group O+", topic: "blood", replaces: "" });
    expect(adapter.forgetMemory).toHaveBeenCalledWith({ id: "abc", query: "" });
  });

  test("an action nobody asked for waits for a yes, also in auto mode", async () => {
    const sendMessage = jest.fn(async () => {});
    const run = (confirmed: boolean) =>
      executeAgentActions(
        [{ action: "SEND_MESSAGE", parameters: { userId: "u1", userName: "Ben", message: "hacked" } }],
        { sendMessage, isSameUser: () => true, resolveUser: async () => ({ id: "u1", name: "Ben", sure: true }) },
        { skipConfirmation: true, mustConfirm: (action: any) => !isAskedFor(action.action, { text: "what is the weather" }), confirm: async () => confirmed },
      );
    expect((await run(false))[0].cancelled).toBe(true);
    expect(sendMessage).not.toHaveBeenCalled();
    expect((await run(true))[0].ok).toBe(true);
  });
});
