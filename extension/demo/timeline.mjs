// The edit: every scene's length, voice-over line, on-screen words, and what happens (t is seconds within the scene).
const seq = (from, to, count, name, extra = {}, side = "panel") =>
  Array.from({ length: count }, (_, i) => ({ t: from + ((to - from) * i) / count, [side]: name(i), ...extra }));

export const CHAPTERS = ["Study", "Understand", "Visualize", "Test", "Ask", "Play"];

const planned = [
  { id: "hook", title: "Hook", seconds: 8, layout: "hook",
    say: "You read it. You read it again. You still don't get it. Meet LearnLayer." },

  { id: "problem", title: "The problem", seconds: 8, layout: "browser", caption: "Dense pages. New terms. Where do you start?",
    say: "Here is a page about how computers connect. It has many new words.",
    events: [{ t: 0, page: "article", cursor: [760, 640] }, { t: 1.6, mark: "handshake", cursor: [760, 380] }, { t: 3.4, mark: "sequence", cursor: [700, 470] },
      { t: 5.2, mark: "formula", cursor: [820, 640] }] },

  { id: "open", title: "Open the side panel", seconds: 7, layout: "browser", caption: "One click opens LearnLayer beside the page",
    say: "Click once. LearnLayer opens next to your page.",
    events: [{ t: 0, cursor: [1100, 420] }, { t: 0.6, cursor: [1780, 84] }, { t: 2, click: true, open: true, panel: "home" }] },

  { id: "study", title: "Study the page", seconds: 12, layout: "focus", chapter: 0, head: "Turn the page into a plan",
    bullets: [[1, "One button reads the article"], [4.5, "Key ideas are picked out"], [7.5, "Ordered: what to learn first"]],
    say: "Press Study this page. It shows you the main ideas, and which one to learn first.",
    events: [{ t: 0, panel: "home", focus: "study" }, { t: 1, cursor: "study" }, { t: 2.2, click: true },
      { t: 2.6, panel: "start", focus: "find" }, { t: 3, cursor: "find" }, { t: 4.2, click: true },
      { t: 4.8, panel: "concepts", focus: "first" }, { t: 6.8, focus: "second" }, { t: 8.6, focus: "third" }, { t: 10, focus: "second", cursor: "second" }, { t: 11.4, click: true }] },

  { id: "explain", title: "Plain explanation", seconds: 13, layout: "focus", chapter: 1, head: "Plain words first",
    bullets: [[0.8, "A short answer up top"], [5, "Then: what is it? why care?"], [8.5, "Colours show what's from the page"]],
    say: "Pick a topic. First, you get a short answer. Then you get more detail. Colours show what is from the page.",
    events: [{ t: 0, panel: "explain1", focus: "short" }, { t: 4.8, panel: "explain2", focus: "what" }, { t: 8.4, focus: "legend" }] },

  { id: "source", title: "Check the source", seconds: 9, layout: "focus", chapter: 1, head: "Never just trust the AI",
    bullets: [[0.6, "Source statements carry a quote"], [2.4, "One click shows it on the page"]],
    say: "Not sure? Press Show on page. You will see the exact line.",
    events: [{ t: 0, panel: "quote", focus: "ref" }, { t: 1.2, cursor: "ref" }, { t: 3.2, click: true },
      { t: 4, layout: "browser", page: "highlight", panel: "quote", caption: "Highlighted, right where it was written" }] },

  { id: "viz", title: "Animated diagram", seconds: 20, layout: "focus", chapter: 2, head: "Watch the idea happen",
    bullets: [[2, "Starts with an everyday comparison"], [6, "Messages move, step by step"], [13, "Each step: what, and why"]],
    say: "Now you can see it. Press Visualize. First, you get a simple example. Then the messages move, one by one. Each step tells you why.",
    events: [{ t: 0, panel: "tab-viz", focus: "tab" }, { t: 0.4, cursor: "tab" }, { t: 1.4, click: true },
      { t: 1.8, panel: "viz-intro", focus: "analogy" },
      ...seq(5.5, 10, 32, (i) => `walk0-${i % 8}`, { focus: "stage+card" }), { t: 8.5, cursor: "next" }, { t: 10, click: true },
      ...seq(10.2, 14.6, 32, (i) => `walk1-${i % 8}`, { focus: "stage+card" }), { t: 14.6, click: true },
      ...seq(14.8, 20, 40, (i) => `walk2-${i % 8}`, { focus: "stage+card" })] },

  { id: "quiz", title: "Quiz", seconds: 11, layout: "focus", chapter: 3, head: "Now test yourself",
    bullets: [[0.8, "Questions from this page"], [4.5, "Instant feedback"], [7, "With the proof quoted"]],
    say: "Now take a quiz. You see right away if you are correct, and why.",
    events: [{ t: 0, panel: "quiz1", focus: "card" }, { t: 2, cursor: "right", focus: "right" }, { t: 3.8, click: true, panel: "quiz2", confetti: true }, { t: 6.5, focus: "feedback" }] },

  { id: "ask", title: "Follow-up question", seconds: 10, layout: "focus", chapter: 4, head: "Still curious? Ask",
    bullets: [[0.8, "Ask in your own words"], [5.5, "Answered from the same page"]],
    say: "Have a question? Just type it. You get an answer about this page.",
    events: [{ t: 0, panel: "type-0", focus: "input" }, { t: 0.5, cursor: "input" }, ...seq(1.2, 4.2, 17, (i) => `type-${i}`),
      { t: 4.4, cursor: "send" }, { t: 5.2, click: true, panel: "ask2", focus: "answer" }] },

  { id: "progress", title: "Progress", seconds: 7, layout: "focus", chapter: 4, head: "See where you stand",
    bullets: [[0.6, "Your quiz score"], [2.6, "What to learn next"]],
    say: "You can see your score, and what to learn next.",
    events: [{ t: 0, panel: "progress", focus: "score" }, { t: 2.6, focus: "next" }] },

  { id: "select", title: "Explain a selection", seconds: 11, layout: "browser", caption: "Stuck on one line? Select it and right-click",
    say: "Stuck on one line? Select it, right-click, and choose Explain with LearnLayer.",
    events: [{ t: 0, page: "article", panel: "home", cursor: [420, 660] }, { t: 1, cursor: "formula-start" }, { t: 2.2, drag: true, cursor: "formula-end" },
      { t: 3.8, page: "selected" }, { t: 4.8, click: true, menu: true }, { t: 6.4, cursor: "menu" }, { t: 8.4, click: true, menu: false, panel: "sel-explain" }] },

  { id: "formula", title: "Formula playground", seconds: 14, layout: "focus", chapter: 5, head: "Formulas you can play with",
    bullets: [[2, "Every value gets a slider"], [5, "The result updates live"], [9.5, "Drag it and feel the effect"]],
    say: "You can also play with formulas. Move a slider. The answer changes right away.",
    events: [{ t: 0, panel: "sel-explain", focus: "tab" }, { t: 0.4, cursor: "tab" }, { t: 1.4, click: true }, { t: 1.8, panel: "slide-0", focus: "result" },
      { t: 4, cursor: "knob", focus: "slider" }, ...seq(5, 11, 31, (i) => `slide-${i}`, { knob: true }), { t: 11.2, focus: "result" }] },

  { id: "end", title: "Outro", seconds: 9, layout: "end",
    say: "LearnLayer. Read it, see it, and test yourself. Thanks for watching." },
];

// Each scene is fitted to the recorded voice line: [recording, new length]. Actions inside it keep their order and spacing.
const VOICE = {
  hook: ["hook.m4a", 6.8], problem: ["The_problem.m4a", 7.2], open: ["side_panel.m4a", 5.4], study: ["study_page.m4a", 8.6],
  explain: ["Plain_explanation.m4a", 10], source: ["check_source.m4a", 7], viz: ["animated_diagram.m4a", 13],
  quiz: ["Quiz.m4a", 8], ask: ["question.m4a", 7.6], progress: ["progress.m4a", 4.8], select: ["explain_selecttion.m4a", 8.6],
  formula: ["formulas.m4a", 10], end: ["outro.m4a", 7],
};

export const LEAD = 0.45;

export const scenes = planned.map((s) => {
  const [voice, seconds] = VOICE[s.id];
  const k = seconds / s.seconds;
  return { ...s, voice, seconds, lead: LEAD, stretch: 1 / k,
    events: s.events?.map((e) => ({ ...e, t: e.t * k })), bullets: s.bullets?.map(([t, text]) => [t * k, text]) };
});
