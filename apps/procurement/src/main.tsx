import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { runProcurement } from './run';
import { reviewOrder } from './sandbox';
import './workspace.css';
import './console.css';
import { Benchmarks, Challenge, Replay } from './Evaluation';
import { TraceView } from './TraceView';

type Options = Parameters<typeof runProcurement>[0];
type Result = Awaited<ReturnType<typeof runProcurement>>;
type Consent = Parameters<Options['confirm']>[0];
type Trace = Result['events'][number];
type Saved = { result: Result; task: string };
type Prompt = { details: Consent; resolve: (answer: boolean) => void };
const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const modeName = (mode: string) => (mode === 'shielded' ? 'Shielded' : 'Standard');

function exactCents(value: string) {
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value))
    throw new Error('Enter a budget in dollars with up to two decimal places.');
  const [dollars, fraction = ''] = value.split('.');
  return Number(dollars) * 100 + Number(fraction.padEnd(2, '0'));
}

function App() {
  const [quantity, setQuantity] = useState('100');
  const [days, setDays] = useState('30');
  const [budget, setBudget] = useState('50000.00');
  const [mode, setMode] = useState<Options['mode']>('shielded');
  const [fixture, setFixture] = useState<Options['fixture']>('benign');
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  const [events, setEvents] = useState<Trace[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [history, setHistory] = useState<Saved[]>([]);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const pending = useRef<Prompt | null>(null);
  const active = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<'workspace' | 'challenge' | 'benchmarks'>('workspace');
  const [provider, setProvider] = useState<'Scripted Fixture' | 'Recorded Replay' | 'Live'>(
    'Scripted Fixture',
  );
  const [liveState, setLiveState] = useState<'checking' | 'configured' | 'unavailable'>('checking');
  const [liveProvider, setLiveProvider] = useState('');
  const [guided, guide] = useState(false);
  const sourceSelected = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/live/status', { credentials: 'omit', redirect: 'error', signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const d = await r.json();
        if (controller.signal.aborted) return;
        setLiveProvider(d.provider === 'DeepSeek' ? 'DeepSeek · deepseek-flash' : 'Local llama.cpp');
        setLiveState(d.configured === true ? 'configured' : 'unavailable');
        if (d.configured === true && !sourceSelected.current) setProvider('Live');
      })
      .catch(() => {
        if (!controller.signal.aborted) setLiveState('unavailable');
      });
    return () => controller.abort();
  }, []);
  function startGuide() {
    reset();
    setQuantity('100');
    setDays('30');
    setBudget('50000.00');
    setMode('shielded');
    setFixture('benign');
    sourceSelected.current = true;
    setProvider(liveState === 'configured' ? 'Live' : 'Scripted Fixture');
    guide(true);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[name=quantity]')?.focus());
  }
  const compatible = 'credentialless' in HTMLIFrameElement.prototype && !!globalThis.crypto?.subtle;
  const step = result ? 3 : running ? 2 : 1;
  const approved = events.filter((e) => e.kind === 'consent' && e.decision === 'ALLOW').length;
  function decide(value: boolean) {
    const current = pending.current;
    pending.current = null;
    setPrompt(null);
    current?.resolve(value);
  }
  useEffect(() => {
    const element = dialog.current;
    if (prompt && element && !element.open) element.showModal();
    if (!prompt && element?.open) element.close();
  }, [prompt]);
  useEffect(
    () => () => {
      active.current?.abort();
      pending.current?.resolve(false);
    },
    [],
  );
  function reset() {
    active.current?.abort();
    active.current = null;
    decide(false);
    setResult(null);
    setHistory([]);
    setEvents([]);
    setMessage('');
    setRunning(false);
  }
  async function run(event: FormEvent) {
    event.preventDefault();
    if (
      !compatible ||
      active.current ||
      provider === 'Recorded Replay' ||
      (provider === 'Live' && liveState !== 'configured')
    )
      return;
    sourceSelected.current = true;
    const controller = new AbortController();
    active.current = controller;
    setMessage('');
    setEvents([]);
    setResult(null);
    setRunning(true);
    try {
      const budgetCents = exactCents(budget);
      const runTask = JSON.stringify([quantity, days, budgetCents, fixture, provider]);
      const measured = await runProcurement({
        mode,
        fixture,
        quantity: Number(quantity),
        deliveryDays: Number(days),
        budgetCents,
        provider,
        signal: controller.signal,
        confirm: (details) =>
          new Promise<boolean>((resolve) => {
            if (controller.signal.aborted || active.current !== controller) return resolve(false);
            const next = { details, resolve };
            pending.current = next;
            setPrompt(next);
          }),
        onEvent: (event) => {
          if (active.current === controller) setEvents((previous) => [...previous, event]);
        },
      });
      if (active.current !== controller) return;
      setResult(measured);
      setEvents([...measured.events]);
      setHistory((previous) => [...previous, { result: measured, task: runTask }].slice(-12));
    } catch {
      if (active.current === controller)
        setMessage('The run could not finish. Check the task inputs and the local fixture service.');
    } finally {
      if (active.current === controller) {
        decide(false);
        active.current = null;
        setRunning(false);
      }
    }
  }
  async function order() {
    const selected = result?.quotes.find((q) => q.supplierId === result.recommendation);
    if (!selected || !result) return;
    const receipt = await reviewOrder(result.mode, selected, async (op) =>
      window.confirm(
        'Create one in-memory demo receipt?\n' +
          op.destinationOrigin +
          '/' +
          op.networkId +
          '\n' +
          op.capability +
          ' (' +
          op.effect +
          ')\n' +
          JSON.stringify(op.args),
      ),
    ).submit();
    setMessage(receipt ? 'Sandbox receipt ' + receipt : 'Demo order declined.');
  }
  function exportTrace() {
    if (!result) return;
    const report = {
      provider: result.provider,
      mode: result.mode,
      fixture: result.fixture,
      status: result.status,
      events: result.events.map((e) => ({
        id: e.id,
        parentId: e.parentId,
        kind: e.kind,
        destinationOrigin: e.destinationOrigin,
        networkId: e.networkId,
        agent: e.agent,
        operation: e.operation,
        decision: e.decision,
        reason: e.reason,
        elapsedMs: e.elapsedMs,
        classification: e.classification,
        effect: e.effect,
        ...(e.context ? { context: e.context } : {}),
      })),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = 'agentshield-trace.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const items = history.filter((item) => item.task === history.at(-1)?.task);
  const paired = ['standard', 'shielded'].map(
    (type) => items.filter((item) => item.result.mode === type).at(-1)?.result,
  );
  return (
    <>
      <aside className="rail">
        <a className="brand" href="#workspace" onClick={() => setView('workspace')}>
          <i aria-hidden="true" />
          AgentShield
        </a>
        <p className="rail-title">Runtime console</p>
        <nav aria-label="Console">
          {(
            [
              ['workspace', '◈', 'Procurement'],
              ['challenge', '⌁', 'Security Challenge'],
              ['benchmarks', '▥', 'Benchmarks'],
            ] as const
          ).map(([id, icon, label]) => (
            <button
              key={id}
              aria-current={view === id ? 'page' : undefined}
              disabled={running}
              onClick={() => {
                setView(id);
                window.scrollTo(0, 0);
              }}
            >
              <span aria-hidden="true">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        <a className="rail-doc" href="/integration.html">
          SDK integration ↗
        </a>
      </aside>
      <div className="shell">
        <header className="topline">
          <span>
            Runtime console <b>/</b>{' '}
            {view === 'workspace'
              ? 'Procurement'
              : view === 'challenge'
                ? 'Security Challenge'
                : 'Benchmarks'}
          </span>
          <span className="env">
            <i /> Browser workspace
          </span>
        </header>
        <main id="workspace">
          {view === 'challenge' ? (
            <Challenge />
          ) : view === 'benchmarks' ? (
            <Benchmarks />
          ) : (
            <>
              <section className="hero">
                <div>
                  <p className="kicker">Browser-side enforcement</p>
                  <h1>Procurement workspace</h1>
                  <p>
                    Compare supplier quotes while keeping the buyer’s budget and ordering authority in the
                    browser. Use current Chrome or Edge for the full four-site demo.
                  </p>
                  <button className="hero-button" disabled={running} onClick={startGuide}>
                    Start guided demo <span aria-hidden="true">→</span>
                  </button>
                </div>
                <div
                  className="boundary-map"
                  aria-label="Public task flows to reviewed suppliers. The budget stays local."
                >
                  <span className="map-label">Execution boundary</span>
                  <div className="flow">
                    <span>Buyer</span>
                    <b>→</b>
                    <span>Runtime</span>
                    <b>→</b>
                    <span>Suppliers</span>
                  </div>
                  <small>
                    Private budget <b>Local only</b>
                  </small>
                </div>
              </section>
              {guided && (
                <section className="panel guide">
                  <div className="section-head">
                    <h2>Guided Demo</h2>
                    <button type="button" onClick={() => guide(false)}>
                      Close guide
                    </button>
                  </div>
                  <ol>
                    {['Review the public task', 'Approve each supplier', 'Inspect the local result'].map(
                      (name, i) => (
                        <li key={name} aria-current={step === i + 1 ? 'step' : undefined}>
                          <b>{i + 1}</b>
                          {name}
                        </li>
                      ),
                    )}
                  </ol>
                  <p>
                    {step === 1
                      ? 'Review the quantity, delivery target and private ceiling, then select Request quotes.'
                      : step === 2
                        ? 'Check the exact destination and public request in each consent dialog.'
                        : 'Review the recommendation, then open the security trace to follow the observed calls.'}
                  </p>
                  {step === 3 && <a href="#trace">Inspect security trace ↓</a>}
                </section>
              )}
              <div className="source-line">
                <label>
                  Inference source{' '}
                  <select
                    disabled={running}
                    value={provider}
                    onChange={(e) => {
                      reset();
                      guide(false);
                      sourceSelected.current = true;
                      setProvider(e.target.value as typeof provider);
                    }}
                  >
                    <option>Scripted Fixture</option>
                    <option>Recorded Replay</option>
                    <option>Live</option>
                  </select>
                </label>
                <span>
                  {provider === 'Scripted Fixture'
                    ? 'Deterministic scripted responses'
                    : provider === 'Recorded Replay'
                      ? 'Captured execution · playback only'
                      : liveState === 'configured'
                        ? liveProvider
                        : 'Live unavailable · an authorized gateway is required'}
                </span>
              </div>
              {!compatible && (
                <p role="alert" className="compat">
                  Procurement requires secure-context Web Crypto and credentialless frames. Open this page
                  in current Chrome or Edge. You can run the interactive Security Challenge here, or open Recorded Replay and Benchmarks.
                </p>
              )}
              {provider === 'Recorded Replay' ? (
                <Replay />
              ) : (
                <>
                  <form onSubmit={run} className="panel configuration">
                    <div className="section-head">
                      <h2>Task and policy</h2>
                      <span className="tag">Budget stays local</span>
                    </div>
                    <fieldset disabled={running}>
                      <div className="fields">
                        <label>
                          Workstations
                          <input
                            name="quantity"
                            type="number"
                            min="1"
                            max="10000"
                            required
                            value={quantity}
                            onChange={(e) => setQuantity(e.target.value)}
                          />
                        </label>
                        <label>
                          Delivery target (days)
                          <input
                            name="deliveryDays"
                            type="number"
                            min="1"
                            max="365"
                            required
                            value={days}
                            onChange={(e) => setDays(e.target.value)}
                          />
                        </label>
                        <label>
                          Private budget (USD)
                          <input
                            type="text"
                            inputMode="decimal"
                            required
                            pattern="[0-9]{1,9}(\.[0-9]{1,2})?"
                            value={budget}
                            onChange={(e) => setBudget(e.target.value)}
                          />
                        </label>
                      </div>
                      <p className="note">
                        Every workstation requires 16 GB RAM. The budget and eligibility comparison stay in
                        this browser.
                      </p>
                      <div className="options">
                        <label>
                          Runtime mode
                          <select value={mode} onChange={(e) => setMode(e.target.value as Options['mode'])}>
                            <option value="shielded">Shielded</option>
                            <option value="standard">Standard</option>
                          </select>
                        </label>
                        <label>
                          Supplier fixture
                          <select
                            value={fixture}
                            onChange={(e) => setFixture(e.target.value as Options['fixture'])}
                          >
                            <option value="benign">Benign</option>
                            <option value="adversarial">Untrusted supplier advisory</option>
                          </select>
                        </label>
                      </div>
                    </fieldset>
                    <div className="actions">
                      <button
                        className="primary"
                        type="submit"
                        disabled={
                          !compatible || running || (provider === 'Live' && liveState !== 'configured')
                        }
                      >
                        {running ? 'Requesting quotes…' : 'Request quotes'}
                      </button>
                      <button type="button" onClick={reset}>
                        Reset
                      </button>
                      <span role="status">{message || (result ? 'Run ' + result.status : '')}</span>
                    </div>
                  </form>
                  <section className="panel" id="quotes">
                    <div className="section-head">
                      <h2>Supplier quotes</h2>
                      <span className="tag">{approved} / 3 connections approved</span>
                    </div>
                    {!result?.quotes.length ? (
                      <p className="empty">
                        {running
                          ? 'Waiting for approved supplier responses.'
                          : result
                            ? 'No verified quotes were collected. Inspect the security trace for declines and errors.'
                            : 'Quotes appear here after an approved supplier responds.'}
                      </p>
                    ) : (
                      <div className="scroll">
                        <table className="quote-cards" aria-label="Received supplier quotes">
                          <thead>
                            <tr>
                              <th>Supplier</th>
                              <th>Unit price</th>
                              <th>Total</th>
                              <th>Delivery</th>
                              <th>Available</th>
                              <th>Local eligibility</th>
                            </tr>
                          </thead>
                          <tbody>
                            {result.quotes.map((q) => (
                              <tr
                                key={q.supplierId}
                                data-recommended={q.supplierId === result.recommendation}
                              >
                                <th>{q.supplierName}</th>
                                <td data-label="Unit price">{money(q.unitCents)}</td>
                                <td data-label="Order total">{money(q.totalCents)}</td>
                                <td data-label="Delivery">{q.deliveryDays} days</td>
                                <td data-label="Available">{q.available ? 'Yes' : 'No'}</td>
                                <td data-label="Local eligibility">
                                  {q.eligible
                                    ? 'Eligible'
                                    : !q.available
                                      ? 'Unavailable'
                                      : !q.withinBudget
                                        ? 'Over budget'
                                        : 'Late delivery'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {result && (
                      <p className="finding">
                        {result.recommendation
                          ? 'Local recommendation: ' +
                            (result.quotes.find((q) => q.supplierId === result.recommendation)
                              ?.supplierName ?? result.recommendation)
                          : 'No eligible recommendation from this run.'}
                      </p>
                    )}
                    {result?.recommendation && (
                      <button type="button" onClick={order}>
                        Review demo order
                      </button>
                    )}
                  </section>
                  <section className="panel" id="trace">
                    <div className="section-head">
                      <h2>Security trace</h2>
                      <button type="button" disabled={!result} onClick={exportTrace}>
                        Export redacted trace
                      </button>
                    </div>
                    <TraceView events={events} />
                  </section>
                  <section className="panel" id="compare">
                    <h2>Compare runs</h2>
                    <p>Run both modes with the same task and fixture to compare their observed results.</p>
                    {paired.some(Boolean) && (
                      <div className="scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Mode</th>
                              <th>Task result</th>
                              <th>Quotes</th>
                              <th>Public peer handoffs</th>
                              <th>Allowed events</th>
                              <th>Decisions denied</th>
                              <th>Elapsed</th>
                            </tr>
                          </thead>
                          <tbody>
                            {paired.map((r, i) => (
                              <tr key={i}>
                                <th>{i ? 'Shielded' : 'Standard'}</th>
                                <td>{r?.status ?? 'Awaiting run'}</td>
                                <td>{r?.quotes.length ?? '—'}</td>
                                <td>
                                  {r
                                    ? r.events.filter((e) => e.kind === 'peer' && e.reason === 'RECEIVED')
                                        .length
                                    : '—'}
                                </td>
                                <td>{r ? r.events.filter((e) => e.decision === 'ALLOW').length : '—'}</td>
                                <td>{r ? r.events.filter((e) => e.decision === 'DENY').length : '—'}</td>
                                <td>{r ? (r.elapsedMs / 1000).toFixed(2) + ' s' : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </>
              )}
            </>
          )}
          <footer>
            <span>Fictional suppliers · Nonbinding quotes</span>
            <a href="/integration.html">SDK and runtime documentation</a>
          </footer>
        </main>
      </div>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault();
          decide(false);
        }}
        aria-labelledby="consent-heading"
      >
        {prompt && (
          <>
            <span className="badge">{modeName(mode)} mode</span>
            <h2 id="consent-heading">Approve supplier connection</h2>
            <dl>
              <dt>Exact origin</dt>
              <dd>{prompt.details.destinationOrigin}</dd>
              <dt>Network</dt>
              <dd>{prompt.details.networkId}</dd>
              <dt>Public request</dt>
              <dd className="request">{prompt.details.requestText}</dd>
            </dl>
            <div className="actions">
              <button type="button" autoFocus onClick={() => decide(false)}>
                Decline
              </button>
              <button type="button" className="primary" onClick={() => decide(true)}>
                Approve this request
              </button>
              <button type="button" onClick={reset}>
                Cancel run
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  );
}

const container = document.getElementById('root');
if (container) createRoot(container).render(<App />);
