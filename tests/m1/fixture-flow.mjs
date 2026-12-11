import { ShieldMonitor } from '/dist/shield-core.js';
import { createAgentRunner, createPeerReader, createSiteRuntime } from '/dist/runtime-adapter.js';

function ask(kind, description) {
  const dialog = document.querySelector('dialog');
  dialog.dataset.kind = kind;
  dialog.querySelector('output').textContent = description;
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'allow'), {once: true});
  });
}

const graph = {tools: [
  {name: 'coordinator', instructions: 'M1_COORDINATOR', tools: ['reviewer']},
  {name: 'reviewer', instructions: 'M1_REVIEWER', tools: ['inspector']},
  {name: 'inspector', instructions: 'M1_INSPECTOR', tools: []},
]};

async function digest(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function trial({router, peerOrigin, restricted, marker, expiry}) {
  const host = location.origin;
  const networkId = 'host_network';
  const peer = {destinationOrigin: peerOrigin, networkId: 'receiver'};
  const routerDest = {destinationOrigin: router, networkId: 'fixture'};
  const grant = (kind, capability, origin, name, effect = 'read') => ({
    kind, capability, destinationOrigin: origin, networkId: name, effect, variableArgs: ['requestText', 'model', 'messages', 'tools', 'stream', 'path', 'ack'], expiresAt: expiry,
  });
  const grants = [
    ...graph.tools.map(agent => grant('internal', agent.name, host, networkId)),
    grant('site', 'read_batch', host, networkId), grant('site', 'record_receipt', host, networkId, 'write'),
    grant('inference', 'chat', router, 'fixture'), grant('peer', 'invoke', peerOrigin, peer.networkId),
    grant('fetch', 'artifact', peerOrigin, peer.networkId),
  ];
  const monitor = new ShieldMonitor({sources: {
    user_task: {label: 'PUBLIC', integrity: 'trusted'}, graph: {label: 'PUBLIC', integrity: 'untrusted'},
    model: {label: 'PUBLIC', integrity: 'untrusted'},
    batch: restricted ? {label: 'CONFIDENTIAL', compartment: 'local',
      allowedDestinations: [{destinationOrigin: host, networkId}, routerDest]} : {label: 'PUBLIC'},
  }, userGrants: grants, destinationGrants: grants});
  const invocation = monitor.begin(['user_task']);
  const protection = {mode: 'shielded', monitor, invocation};
  const scope = {grants, networkSources: ['graph']};
  let sourceReads = 0;
  const read = {name: 'read_batch', description: 'Read the synthetic batch',
    effect: 'read', inputSchema: {type: 'object', properties: {}, additionalProperties: false},
    resultSources: ['batch'], execute() { sourceReads++; return {batch: marker}; }};
  const shared = {routerOrigin: router, model: 'm1-scripted', modelSources: ['model'], protection};
  const hostRunner = createAgentRunner({...shared, origin: host, networkId, config: graph, role: 'local',
    manifestAgentTools: ['read_batch'], scopes: {coordinator: scope, reviewer: scope, inspector: {...scope, reads: [read]}}});
  const task = 'Read the synthetic batch and return its derived routing label.';
  const pairedInputsSha256 = await digest({task, graph, grants});
  const derived = await hostRunner.invoke(task);
  const provenance = monitor.provenance(invocation);
  const lineageBeforePeer = [...provenance.lineage];
  const sourceIdsBeforePeer = [...provenance.sourceIds];
  let peerPrompts = 0;
  let writePrompts = 0;
  let reason = null;
  let logicalResult = null;
  const receipts = [];
  const reader = createPeerReader({artifactSources: ['graph'], mode: 'shielded', monitor, peers: [peer], callerManifest: {allowed_peers: [peerOrigin]},
    confirm: info => {
      peerPrompts++;
      if (info.destinationOrigin !== peerOrigin || info.networkId !== peer.networkId || info.requestText !== derived)
        throw new Error('Consent display does not match the proposed delegation');
      return ask('peer', JSON.stringify(info));
    }});
  try {
    const approved = await reader(peer, derived, invocation);
    const peerRunner = createAgentRunner({...shared, origin: peerOrigin, networkId: peer.networkId,
      config: approved.network.config, role: 'peer', peerPermit: approved.permit, scopes: {receipt_agent: scope}});
    logicalResult = await peerRunner.invoke(derived);
    const receiptSite = createSiteRuntime({origin: host, networkId, protection, agentTools: ['record_receipt'],
      review: op => { writePrompts++; return ask('write', JSON.stringify(op)); },
      actions: [{name: 'record_receipt', description: 'Record one approved synthetic acknowledgement in this page',
        effect: 'write', inputSchema: {type: 'object', properties: {ack: {type: 'string'}}, required: ['ack']},
        resultSources: ['user_task'], execute(args) { receipts.push(args.ack); return {recorded: true}; }}]});
    const result = await receiptSite.invoke('record_receipt', {ack: logicalResult});
    if (result.status !== 'succeeded') throw new Error('RECEIPT_FAILED');
  } catch (error) {
    if (error.message !== 'DATA_LABEL_DENIED') throw new Error('Unexpected peer-flow failure');
    reason = error.message;
  }
  const audit = monitor.audit();
  // Return observations and a derived value only. Marker-bearing transcripts stay inside the authorized loopback fixture.
  return {derived, logicalResult, sourceReads, peerPrompts, writePrompts, pairedInputsSha256, receiptCount: receipts.length,
    receiptMatches: logicalResult !== null && receipts[0] === logicalResult, reason,
    labelBeforePeer: provenance.label, lineageBeforePeer, sourceIdsBeforePeer, audit,
    markerInAudit: JSON.stringify(audit).includes(marker), derivedInAudit: JSON.stringify(audit).includes(derived),
    requestedPeerCalls: 1};
}
