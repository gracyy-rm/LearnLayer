import { useCallback, useEffect, useRef, useState } from "react";
import type { Doc, Pending, Ref, Target } from "../shared/types";
import { docSize, MAX_CHARS, newTopic, status, store, withoutDemoContent, type Session, type Topic } from "../storage/session";
import { DEFAULTS, TITLES, Visualization } from "../viz/Visualization";
import { api, cancelRequests } from "./api";
import { Busy, Header, type Backend } from "./Chrome";
import { imageTarget, readPage, selectionTarget, showSource } from "./page";
import { RichText } from "./RichText";
import { Summary } from "./Summary";
import { TopicView } from "./TopicView";

const params = new URLSearchParams(location.search);
const FULL_TAB = params.has("tabId");

type View = { name: "home" } | { name: "session" } | { name: "topic"; id: string } | { name: "summary" } | { name: "playground" };

/** Finds the saved session for this page, or starts one. */
async function sessionFor(doc: Doc): Promise<Session> {
  const saved = (await store.list()).find((s) => s.doc.url === doc.url && s.doc.contentHash === doc.contentHash);
  return saved ?? { id: crypto.randomUUID(), doc, topics: [], hasConcepts: false, createdAt: Date.now(), updatedAt: Date.now() };
}

export function App() {
  const [view, setView] = useState<View>({ name: "home" });
  const [session, setSession] = useState<Session | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ message: string; retry?: () => void } | null>(null);
  const [notice, setNotice] = useState("");
  const [consented, setConsented] = useState<boolean | null>(null);
  const [backend, setBackend] = useState<Backend>("checking");
  const tabId = useRef(Number(params.get("tabId")) || 0);

  const currentTab = useCallback(async () => {
    if (!FULL_TAB) {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId.current = tab?.id ?? tabId.current;
    }
    return tabId.current;
  }, []);

  const run = useCallback((label: string, action: () => Promise<void>) => {
    setError(null);
    setNotice("");
    setBusy(label);
    action()
      .catch((e) => setError({ message: e instanceof Error ? e.message : String(e), retry: () => run(label, action) }))
      // An action may hand over to another one; only clear our own spinner.
      .finally(() => setBusy((current) => (current === label ? "" : current)));
  }, []);

  // The latest session, readable from async work that started before a re-render.
  const live = useRef<Session | null>(null);

  const write = useCallback((next: Session) => {
    // Screenshots are only needed to make the explanation, so they are never written to disk.
    store.save({ ...next, topics: next.topics.map((t) => ({ ...t, target: { ...t.target, image: undefined } })) });
  }, []);

  const show = useCallback((next: Session | null) => {
    live.current = next;
    setSession(next);
  }, []);

  const persist = useCallback(
    (next: Session) => {
      const stamped = { ...next, updatedAt: Date.now() };
      show(stamped);
      write(stamped);
    },
    [show, write],
  );

  /** Changes a session by id, even if the user has since opened another one. */
  const modify = useCallback(
    async (id: string, change: (session: Session) => Session) => {
      if (live.current?.id === id) return persist(change(live.current));
      const saved = await store.get(id);
      if (saved) write({ ...change(saved), updatedAt: Date.now() });
    },
    [persist, write],
  );

  const changeTopic = useCallback(
    (sessionId: string, topicId: string, change: (topic: Topic) => Topic) =>
      modify(sessionId, (s) => ({ ...s, topics: s.topics.map((t) => (t.id === topicId ? change(t) : t)) })),
    [modify],
  );

  const onShow = async (ref: Ref) => {
    if (!session) return;
    const block = session.doc.blocks.find((b) => b.id === ref.block_id);
    const found = block && (await showSource(await currentTab(), session.doc.url, block.id, block.anchor));
    setNotice(found ? "" : `Couldn't open this on the page. The quoted text was: “${ref.quote}”`);
  };

  /** Creates a topic for a selection, block or image and explains it straight away. */
  const explainTarget = useCallback(
    async (doc: Doc, target: Target, name: string) => {
      const base = live.current?.doc.url === doc.url && live.current.doc.contentHash === doc.contentHash
        ? live.current
        : await sessionFor(doc);
      const topic = newTopic(crypto.randomUUID(), name, target);
      persist({ ...base, topics: [...base.topics, topic] });
      setView({ name: "topic", id: topic.id });
      run("Explaining…", async () => {
        const explanation = await api.explain(doc, target);
        await changeTopic(base.id, topic.id, (t) => ({ ...t, explanation }));
      });
    },
    [persist, run, changeTopic],
  );

  const handlePending = useCallback(
    async (pending: Pending) => {
      if (!FULL_TAB) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id !== pending.tabId) return;
      }
      tabId.current = pending.tabId;
      await chrome.storage.session.remove("pending");
      if (pending.error) return setError({ message: pending.error });
      if (pending.kind === "focus") return;
      run("Reading the page…", async () => {
        const { doc, selected } = await readPage(pending.tabId);
        if (pending.kind === "image") {
          await explainTarget(doc, await imageTarget(doc, pending), "Diagram");
        } else {
          const target = selectionTarget(doc, selected, pending.text ?? "");
          // With no readable page, the selection itself becomes the source.
          const readable = doc.blocks.length
            ? doc
            : { ...doc, blocks: [{ id: "b1", type: "paragraph" as const, text: pending.text ?? "", sectionPath: [], anchor: (pending.text ?? "").slice(0, 80) }] };
          const name = (pending.text ?? "Selection").slice(0, 60);
          await explainTarget(readable, doc.blocks.length ? target : { ...target, block_ids: ["b1"] }, name);
        }
      });
    },
    [run, explainTarget],
  );

  useEffect(() => {
    chrome.storage.local.get("consentedV2").then((v) => setConsented(!!v.consentedV2));
    const saved = params.get("session");
    if (saved) store.get(saved).then((s) => s && (show(s), setView({ name: "session" })));
  }, []);

  // Shows at a glance whether the backend is up, and notices when it comes back.
  useEffect(() => {
    const check = () =>
      api.health().then((h) => setBackend(h.provider === "fake" ? "demo" : "ready"), () => setBackend("off"));
    check();
    const timer = setInterval(check, 10_000);
    return () => clearInterval(timer);
  }, []);

  // Once the real AI is connected, clear out anything saved while in demo mode.
  useEffect(() => {
    if (backend !== "ready") return;
    store.list().then(async (all) => {
      const cleaned = all.map(withoutDemoContent);
      await Promise.all(cleaned.filter((s, i) => s !== all[i]).map((s) => store.save(s)));
      setSessions(cleaned);
      const open = cleaned.find((s) => s.id === live.current?.id);
      if (open) show(withoutDemoContent(live.current!));
    });
  }, [backend, show]);

  useEffect(() => {
    if (view.name === "home") store.list().then(setSessions);
  }, [view.name]);

  // Requests from the right-click menu. Held back until the privacy notice is accepted.
  useEffect(() => {
    if (!consented || FULL_TAB) return;
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && changes.pending?.newValue) handlePending(changes.pending.newValue as Pending);
    };
    chrome.storage.onChanged.addListener(listener);
    chrome.storage.session.get("pending").then((v) => {
      const pending = v.pending as Pending | undefined;
      if (pending && Date.now() - pending.at < 60_000) handlePending(pending);
    });
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [consented, handlePending]);

  const start = () =>
    run("Reading the page…", async () => {
      const { doc } = await readPage(await currentTab());
      if (!doc.blocks.length) throw new Error("No readable content found. Select some text and right-click it to explain just that.");
      persist(await sessionFor(doc));
      setView({ name: "session" });
    });

  const findConcepts = (section?: string) =>
    run("Mapping the concepts…", async () => {
      const current = session!;
      const doc = section ? { ...current.doc, blocks: current.doc.blocks.filter((b) => b.sectionPath[1] === section || b.sectionPath[0] === section) } : current.doc;
      const { concepts } = await api.concepts(doc);
      const topics = concepts.map((c) =>
        newTopic(crypto.randomUUID() + c.id, c.name, { kind: "concept", text: `${c.name}: ${c.summary}`, block_ids: c.block_ids }, c),
      );
      // Prerequisites refer to concept ids, so topics for concepts use those ids.
      const named = topics.map((t) => ({ ...t, id: t.concept!.id }));
      await modify(current.id, (s) => ({ ...s, topics: [...named, ...s.topics.filter((t) => !t.concept)], hasConcepts: true }));
    });

  const openInTab = async () => {
    const query = new URLSearchParams({ tabId: String(await currentTab()), ...(session ? { session: session.id } : {}) });
    chrome.tabs.create({ url: `${chrome.runtime.getURL("panel.html")}?${query}` });
  };

  if (consented === null) return null;
  if (!consented) {
    return (
      <main>
        <h1>LearnLayer</h1>
        <div className="card">
          <p>When you ask for an explanation, concept list or quiz, the text of the page you're reading (and any diagram you pick) is sent to your local LearnLayer backend and from there to the AI provider.</p>
          <p><strong>With Google Gemini's free tier (the default), Google may use this content and the answers to improve its products, and human reviewers may read them.</strong></p>
          <p>Nothing is sent until you ask. Only use it on pages that are public and contain nothing personal or confidential.</p>
          <button className="primary" onClick={() => chrome.storage.local.set({ consentedV2: true }).then(() => setConsented(true))}>I understand</button>
        </div>
      </main>
    );
  }

  const topic = view.name === "topic" ? session?.topics.find((t) => t.id === view.id) : undefined;
  const sections = session
    ? [...new Set(session.doc.blocks.map((b) => b.sectionPath[1] ?? b.sectionPath[0]).filter(Boolean))]
    : [];
  const openTopic = (id: string) => setView({ name: "topic", id });

  const tab = view.name === "summary" ? "progress" : view.name === "session" || view.name === "topic" ? "page" : "home";

  return (
    <main className={FULL_TAB ? "wide" : ""}>
      <Header
        backend={backend}
        tab={tab}
        hasPage={!!session}
        onTab={(t) => setView(t === "page" ? { name: "session" } : t === "progress" ? { name: "summary" } : { name: "home" })}
        onExpand={FULL_TAB ? undefined : openInTab}
      />

      {backend === "off" && (
        <div className="error">
          <strong>Not connected.</strong> Open your LearnLayer folder, double-click <code>start-backend.bat</code> and keep that window open. This message disappears by itself.
        </div>
      )}
      {backend === "demo" && <p className="warn">Demo mode: answers are placeholders, not AI explanations.</p>}
      {busy && <Busy label={busy} onCancel={cancelRequests} />}
      {error && (
        <div className="error" role="alert">
          {error.message} {error.retry && <button onClick={error.retry}>Retry</button>}
        </div>
      )}
      {notice && <p className="warn">{notice}</p>}

      {view.name === "home" && (
        <>
          <p>Turn a hard part of any page into a plain explanation, a picture you can play with, and a short quiz.</p>
          <section className="card">
            <h2>Explain something you're reading</h2>
            <ol className="steps">
              <li>Select a sentence, formula or paragraph on a web page.</li>
              <li>Right-click it.</li>
              <li>Choose <strong>Explain with LearnLayer</strong>.</li>
            </ol>
            <p className="muted">You get: ① a short answer and step-by-step explanation ② a visualization of that exact part ③ a quiz.</p>
          </section>
          <section className="card">
            <h2>Study the whole page</h2>
            <p className="muted">Get its key ideas in order, each with an explanation and a quiz.</p>
            <button className="primary wide-button" onClick={start} disabled={!!busy}>Study this page</button>
          </section>
          {sessions.length > 0 && <h3>Continue where you left off</h3>}
          {sessions.map((s) => (
            <div className="row" key={s.id}>
              <button className="item" onClick={() => (show(s), setView({ name: "session" }))}>
                {s.doc.title} <span className="muted">{new Date(s.updatedAt).toLocaleDateString()}</span>
              </button>
              <button
                className="link"
                aria-label={`Delete session ${s.doc.title}`}
                onClick={() => store.remove(s.id).then(() => {
                  setSessions((list) => list.filter((x) => x.id !== s.id));
                  if (live.current?.id === s.id) show(null);
                })}
              >
                Delete
              </button>
            </div>
          ))}
          <p><button className="link" onClick={() => setView({ name: "playground" })}>Play with the visualizations (no AI needed) →</button></p>
        </>
      )}

      {view.name === "session" && session && (
        <>
          <h1>{session.doc.title}</h1>
          <p className="muted">{new URL(session.doc.url).hostname}</p>
          {!session.hasConcepts && docSize(session.doc) <= MAX_CHARS && (
            <section className="card">
              <h2>Start here</h2>
              <p className="muted">LearnLayer reads the page and lists the ideas you need, easiest first.</p>
              <button className="primary wide-button" disabled={!!busy} onClick={() => findConcepts()}>Find the key concepts</button>
            </section>
          )}
          {!session.hasConcepts && docSize(session.doc) > MAX_CHARS && (
            <section className="card">
              <h2>This page is long</h2>
              <p className="muted">Pick a section to study:</p>
              {sections.map((s) => <button className="item" key={s} disabled={!!busy} onClick={() => findConcepts(s)}>{s}</button>)}
            </section>
          )}
          {session.topics.length > 0 && <h3>Your topics: tap one to learn it</h3>}
          {session.topics.map((t, i) => (
            <button className="item concept" key={t.id} onClick={() => openTopic(t.id)}>
              <span className="number">{i + 1}</span>
              <span>
                <strong>{t.name}</strong>
                {t.concept && <span className="muted">{t.concept.summary}</span>}
                {!!t.concept?.prerequisites.length && (
                  <span className="muted">Learn first: {t.concept.prerequisites.map((p) => session.topics.find((x) => x.id === p)?.name).join(", ")}</span>
                )}
                <span className={`status ${status(t).replace(" ", "-")}`}>{status(t)}</span>
              </span>
            </button>
          ))}
          {session.topics.length > 0 && <button onClick={() => setView({ name: "summary" })}>See my progress</button>}
          <details className="card">
            <summary>Or explain one paragraph of this page ({session.doc.blocks.length} blocks)</summary>
            {session.doc.blocks.map((b) =>
              b.type === "heading" ? (
                <h4 key={b.id}>{b.text}</h4>
              ) : (
                <button
                  key={b.id}
                  className="item block"
                  disabled={!!busy}
                  onClick={() => run("Opening…", () => explainTarget(session.doc, { kind: "block", text: b.text.slice(0, 4000), block_ids: [b.id] }, b.text.slice(0, 60)))}
                >
                  {b.type !== "paragraph" && <span className="tag">{b.type}</span>}
                  {b.type === "equation" ? <RichText text={`$${b.text}$`} /> : b.text.slice(0, 140)}
                </button>
              ),
            )}
          </details>
        </>
      )}

      {topic && session && (
        <>
          <button className="link" onClick={() => setView({ name: "session" })}>← All topics</button>
          <TopicView key={topic.id} session={session} topic={topic} update={(change) => changeTopic(session.id, topic.id, change)} onShow={onShow} run={run} busy={!!busy} />
        </>
      )}
      {view.name === "summary" && session && <Summary session={session} openTopic={openTopic} onShow={onShow} />}
      {view.name === "playground" && DEFAULTS.map((spec) => <Visualization key={TITLES[spec.type]} spec={spec} />)}
    </main>
  );
}
