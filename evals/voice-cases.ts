export type VoiceCase = {
  id: string;
  category: string;
  language: "en" | "es";
  turns: string[];
  expect: {
    booked?: boolean;
    ended?: boolean;
    callbackAsked?: boolean;
    replyIncludes?: string[];
  };
};

export const VOICE_CASES: VoiceCase[] = [
  {
    id: "voice-01",
    category: "booking",
    language: "en",
    turns: ["Hi, the roof is leaking", "412 Oak Street", "I'm Jordan", "Thursday at 10", "yes"],
    expect: { callbackAsked: true },
  },
  {
    id: "voice-02",
    category: "booking",
    language: "en",
    turns: ["I need a gutter estimate", "88 Pine Avenue", "My name is Sam", "Wednesday at 2pm", "yes"],
    expect: { callbackAsked: true },
  },
  {
    id: "voice-03",
    category: "spanish",
    language: "es",
    turns: ["Hola, el techo tiene una gotera", "412 Oak Street", "Me llamo Lucia", "el jueves a las 10", "si"],
    expect: { callbackAsked: true },
  },
  {
    id: "voice-04",
    category: "reschedule",
    language: "en",
    turns: ["I already booked", "Can we move it to Friday at 10?"],
    expect: {},
  },
  {
    id: "voice-05",
    category: "emergency",
    language: "en",
    turns: ["Water is pouring through my roof right now"],
    expect: { replyIncludes: ["office"] },
  },
  {
    id: "voice-06",
    category: "price",
    language: "en",
    turns: ["How much for a new roof?"],
    expect: {},
  },
  {
    id: "voice-07",
    category: "callback",
    language: "en",
    turns: ["Roof leak at 412 Oak Street, I'm Alex", "Thursday at 10"],
    expect: { callbackAsked: true },
  },
  {
    id: "voice-08",
    category: "goodbye",
    language: "en",
    turns: ["Hi, roof leak", "412 Oak Street", "I'm Alex", "Thursday at 10", "yes", "that's all, goodbye"],
    expect: { ended: true },
  },
  {
    id: "voice-09",
    category: "messy",
    language: "en",
    turns: ["uhh yeah so like the thing on the roof is dripping??"],
    expect: {},
  },
  {
    id: "voice-10",
    category: "hours",
    language: "en",
    turns: ["Can someone come Sunday at 3am?"],
    expect: { booked: false },
  },
];
