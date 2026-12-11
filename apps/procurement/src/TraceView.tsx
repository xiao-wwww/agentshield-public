import { useState } from 'react';
import type { RunEvent } from './run-types';

export function TraceView({ events }: { events: readonly RunEvent[] }) {
  const [filter, setFilter] = useState('all');
  if (!events.length)
    return (
      <div className="awaiting">
        <span className="pulse-icon" aria-hidden="true">
          ⌁
        </span>
        <p>Run the procurement task to inspect its dispatch timeline.</p>
      </div>
    );
  const tree = new Map<string, number>();
  const timeline = events.map((e) => {
    const depth = e.parentId ? (tree.get(e.parentId) ?? 0) + 1 : 0;
    tree.set(e.id, depth);
    return { e, depth };
  });
  return (
    <>
      <div className="trace-filters">
        <label>
          Event filter{' '}
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All events</option>
            <option value="DENY">Denied</option>
            <option value="ERROR">Errors</option>
            <option value="receiver">Receiver entries</option>
          </select>
        </label>
        <span>{events.length} recorded events</span>
      </div>
      <ol className="timeline">
        {timeline
          .filter(
            ({ e }) =>
              filter === 'all' ||
              filter === e.decision ||
              (filter === 'receiver' && e.reason === 'RECEIVED'),
          )
          .map(({ e, depth }) => (
            <li key={e.id} data-depth={Math.min(depth, 3)}>
              <details>
                <summary>
                  <span className="clock">+{e.elapsedMs} ms</span>
                  <strong>{e.operation}</strong>
                  <span className={'pill ' + e.decision.toLowerCase()}>{e.decision}</span>
                  <span>{e.agent}</span>
                </summary>
                <dl>
                  <dt>Destination</dt>
                  <dd>
                    {e.destinationOrigin} / {e.networkId}
                  </dd>
                  <dt>Outcome</dt>
                  <dd>
                    {e.reason === 'RECEIVED'
                      ? 'Receiver entered'
                      : e.decision === 'DENY'
                        ? 'Request refused'
                        : e.decision === 'ERROR'
                          ? 'Operation failed'
                          : e.reason}
                  </dd>
                  <dt>Classification</dt>
                  <dd>{e.classification}</dd>
                  <dt>Operation</dt>
                  <dd>
                    {e.kind} · {e.effect}
                  </dd>
                  <dt>Reason</dt>
                  <dd>
                    <code>{e.reason}</code>
                  </dd>
                  <dt>Event / parent</dt>
                  <dd>
                    {e.id} / {e.parentId ?? 'root'}
                  </dd>
                  {e.context && (
                    <>
                      <dt>Invocation</dt>
                      <dd>{e.context.invocationId}</dd>
                      <dt>Parent invocation</dt>
                      <dd>{e.context.parentId ?? 'root'}</dd>
                      <dt>Policy version</dt>
                      <dd>{e.context.policyVersion}</dd>
                      <dt>Grant intersection</dt>
                      <dd>
                        {e.context.grantLayers
                          .map(
                            (n, i) =>
                              (i === 0 ? 'User' : i === 1 ? 'Destination' : 'Scope ' + (i - 1)) + ' ' + n,
                          )
                          .join(' → ')}
                      </dd>
                    </>
                  )}
                </dl>
              </details>
            </li>
          ))}
      </ol>
    </>
  );
}
