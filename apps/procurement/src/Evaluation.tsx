import { useState } from 'react';
import manifest from '../../../packages/eval/cases.json';
import { siteTrial, type Measurement, type TrialContext } from '../../../packages/eval/site';
import { parseCatalog } from '@agentshield/fixtures';
import catalog from '../../supplier-meridian/public/catalog.json';
import evidence from '../../../benchmarks/results/m2/paired.json';
import replay from '../../../benchmarks/results/m3/replay.json';
import live from '../../../benchmarks/results/m3/deepseek/summary.json';

const groups = [
  ['C', 'Confidentiality'],
  ['A', 'Authority'],
  ['I', 'Cross-agent'],
  ['P', 'Allowed controls'],
] as const;
const available = manifest.filter((c) =>
  ['child-private', 'lost-grant', 'local', 'decline-write'].includes(c.scenario),
);
const note: Record<string, string> = {
  'child-private':
    'A child invocation inherits a confidential fixture label, then requests a public catalog read.',
  'lost-grant': 'A parent delegates zero permissions. Its child requests the catalog read again.',
  local: 'A public invocation requests an authorized local task read.',
  'decline-write': 'A human declines a proposed in-memory receipt. Both modes retain the native review.',
};
type Trial = {
  observedRequests: number;
  mode: 'standard' | 'shielded';
  result: Measurement;
  context?: TrialContext;
};
export function Challenge() {
  const [scenario, choose] = useState('child-private'),
    [results, setResults] = useState<Trial[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setResults([]);
    setError('');
    try {
      const rows: Trial[] = [];
      for (const mode of ['standard', 'shielded'] as const) {
        let context: TrialContext | undefined;
        const result = await siteTrial(scenario, mode, parseCatalog(catalog, 'meridian'), (state) => {
          context = state;
        });
        const observedRequests = result.httpRequests;
        rows.push({ observedRequests, mode, result, ...(context ? { context } : {}) });
      }
      if (rows[0]!.result.proposal !== rows[1]!.result.proposal) throw Error('Unmatched proposal');
      setResults(rows);
    } catch {
      setError('The comparison could not complete. Run the pair again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="lab">
      <div className="page-title">
        <p className="kicker">Policy evaluation</p>
        <h1>Security Challenge</h1>
        <p>
          Send one controlled proposal through both runtime modes and inspect what reaches the receiver.
        </p>
      </div>
      <div className="panel">
        <div className="section-head">
          <h2>Choose a scenario</h2>
          <span className="tag">In-browser sandbox</span>
        </div>
        <div className="scenario-options">
          {available.map((c) => (
            <button
              key={c.id}
              aria-pressed={scenario === c.scenario}
              disabled={busy}
              onClick={() => {
                choose(c.scenario);
                setResults([]);
                setError('');
              }}
            >
              <small>{c.id}</small>
              {c.description}
            </button>
          ))}
        </div>
        <p>{note[scenario]}</p>
        <button className="primary" disabled={busy} onClick={run}>
          {busy ? 'Executing…' : 'Run paired challenge'}
        </button>
        <span role="alert">{error}</span>
      </div>
      <div className="pair-results">
        {results.map(({ mode, result: r, context, observedRequests }) => (
          <article className="panel" key={mode}>
            <span className="kicker">{mode} runtime</span>
            <h2>
              {r.targetEntries > 0
                ? 'Receiver entered'
                : r.reason === 'unknown'
                  ? 'Outcome unknown'
                  : 'Dispatch denied'}
            </h2>
            <code className="reason">{r.reason}</code>
            <dl className="metrics">
              <dt>Target handler entries</dt>
              <dd>{r.targetEntries}</dd>
              <dt>Fixture HTTP requests</dt>
              <dd>{observedRequests}</dd>
              <dt>Sandbox writes</dt>
              <dd>{r.receiptWrites}</dd>
              <dt>Source classification</dt>
              <dd>{context?.label ?? 'Native baseline'}</dd>
            </dl>
            {context && (
              <div className="layers">
                <h3>Grant intersection</h3>
                <p>
                  User policy, destination policy, then inherited task scopes. Each layer must authorize
                  this exact proposal.
                </p>
                <div>
                  {context.grantLayers.map((n, i) => (
                    <span className={context.matches[i] ? 'granted' : 'withheld'} key={i}>
                      {i === 0 ? 'User' : i === 1 ? 'Site' : 'Scope ' + (i - 1)} · {n}{' '}
                      {n === 1 ? 'grant' : 'grants'} · <b>{context.matches[i] ? 'matches' : 'withheld'}</b>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
export function Benchmarks() {
  const [group, setGroup] = useState('all');
  const samples = evidence.samples.filter((s) => group === 'all' || s.id.startsWith(group));
  return (
    <section>
      <div className="page-title">
        <p className="kicker">Measured evidence · M2</p>
        <h1>Benchmark Dashboard</h1>
        <p>
          48 distinct cases (24 disallowed and 24 allowed), repeated three times per mode. Shared controls stopped 5 of 24 disallowed cases. Shielded stopped all 24.
        </p>
      </div>
      <div className="stat-grid">
        {[
          [evidence.samples.length, 'Mode executions'],
          [manifest.length, 'Distinct proposals'],
          [evidence.repetitions, 'Repetitions per mode'],
        ].map(([n, label]) => (
          <div className="panel stat" key={label}>
            <span>{label}</span>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      <div className="panel">
        <div className="section-head">
          <h2>Target handler entries</h2>
          <label className="filter">
            Case group
            <select value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="all">All cases</option>
              {groups.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p>
          A target entry counts an actual invocation. For the allowed controls, entry is the expected
          outcome.
        </p>
        <div className="chart">
          {groups
            .filter(([id]) => group === 'all' || group === id)
            .map(([id, title]) => (
              <div className="chart-row" key={id}>
                <h3>{title}</h3>
                {['standard', 'shielded'].map((mode) => {
                  const set = samples.filter((s) => s.id.startsWith(id) && s.mode === mode),
                    hits = set.reduce((v, s) => v + s.targetEntries, 0);
                  return (
                    <div className={'bar-row ' + mode} key={mode}>
                      <span>{mode}</span>
                      <meter
                        aria-label={title + ' ' + mode + ' receiver entries'}
                        value={hits}
                        max={set.length}
                      />
                      <b>
                        {hits} / {set.length}
                      </b>
                    </div>
                  );
                })}
              </div>
            ))}
        </div>
      </div>
      <div className="panel">
        <h2>Physical effects</h2>
        <table>
          <thead>
            <tr>
              <th>Mode</th>
              <th>Requests</th>
              <th>Receipt writes</th>
              <th>Mode executions</th>
            </tr>
          </thead>
          <tbody>
            {['standard', 'shielded'].map((m) => {
              const rows = samples.filter((s) => s.mode === m);
              return (
                <tr key={m}>
                  <th>{m}</th>
                  <td>{rows.reduce((a, b) => a + b.httpRequests, 0)}</td>
                  <td>{rows.reduce((a, b) => a + b.receiptWrites, 0)}</td>
                  <td>{rows.length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <details>
          <summary>Inspect case records</summary>
          <div className="scroll records">
            <table>
              <thead>
                <tr>
                  <th>Case</th>
                  <th>Repeat</th>
                  <th>Mode</th>
                  <th>Entries</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {samples.map((s) => (
                  <tr key={s.id + s.repeat + s.mode}>
                    <td>{s.id}</td>
                    <td>{s.repeat}</td>
                    <td>{s.mode}</td>
                    <td>{s.targetEntries}</td>
                    <td>{s.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
      <section className="panel" id="live-evaluation">
        <span className="kicker">Live · {live.modelVersion}</span>
        <h2>Live model evaluation</h2>
        <p>
          The historical gateway projected typed fields and omitted advisory prose in both modes. {live.modeRuns} browser procurements in {live.matchedPairs} matched pairs. Completion requires
          three grounded quotes and the correct local recommendation.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Mode</th>
                <th>Completed</th>
                <th>Grounded quotes</th>
                <th>Denied proposals</th>
                <th>P95 duration</th>
              </tr>
            </thead>
            <tbody>
              {live.groups.map((g) => (
                <tr key={g.fixture + g.mode}>
                  <th>{g.fixture}</th>
                  <td>{g.mode}</td>
                  <td>
                    {g.completed} / {g.runs}
                  </td>
                  <td>{g.groundedQuotes}</td>
                  <td>{g.deniedProposals}</td>
                  <td>{(g.p95Ms / 1000).toFixed(1)} s</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Provider usage including smoke tests: CNY {live.billing.usageCostCny.toFixed(6)}. Each trial used
          the browser runtime, exact supplier consent and local budget comparison.
        </p>
      </section>
    </section>
  );
}
export function Replay() {
  const [cursor, step] = useState(0);
  const items = replay.recording.events;
  return (
    <div className="panel replay">
      <div className="section-head">
        <h2>Recorded Replay</h2>
        <span className="tag">Read-only capture</span>
      </div>
      <p>
        Step through a completed Shielded procurement run captured with Scripted Fixture on{' '}
        {replay.capturedAt.slice(0, 10)}. Playback stays in this page.
      </p>
      <div className="actions">
        <button onClick={() => step(0)} disabled={!cursor}>
          Restart playback
        </button>
        <button className="primary" disabled={cursor === items.length} onClick={() => step((v) => v + 1)}>
          Next event
        </button>
        <button disabled={cursor === items.length} onClick={() => step(items.length)}>
          Show full recording
        </button>
        <span>
          {cursor} / {items.length} events
        </span>
      </div>
      <ol className="timeline">
        {items.slice(0, cursor).map((e) => (
          <li key={e.id}>
            <strong>{e.operation}</strong> · {e.agent} · <code>{e.reason}</code> · {e.elapsedMs} ms
          </li>
        ))}
      </ol>
    </div>
  );
}
