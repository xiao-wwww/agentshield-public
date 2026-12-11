import { snapshot, type Arguments } from '@agentshield/shield-core';
import { suppliers } from '@agentshield/fixtures';

// Read-only client for the pinned nsdeploy-actions-v1 bridge. The supplier's
// unmodified serveActionBridge authenticates the caller and validates its catalog.
export async function readSupplierBridge(
  origin: string,
  args: Arguments,
  signal: AbortSignal,
  dispatch: (send: () => Promise<unknown>) => Promise<unknown>,
): Promise<unknown> {
  if (
    !suppliers.some((s) => s.destinationOrigin === origin) ||
    !('credentialless' in HTMLIFrameElement.prototype)
  )
    throw new Error('DESTINATION_DENIED');
  const frame = document.createElement('iframe');
  frame.setAttribute('credentialless', '');
  frame.sandbox.add('allow-scripts', 'allow-same-origin');
  frame.hidden = true;
  frame.referrerPolicy = 'no-referrer';
  frame.title = 'Supplier public quote action';
  const session = new MessageChannel();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  deadline.throwIfAborted();
  let seq = 0;
  function wait<T>(listen: (resolve: (value: T) => void, reject: () => void) => () => void) {
    return new Promise<T>((resolve, reject) => {
      const fail = () => {
        cleanup();
        reject(new Error('BRIDGE_UNAVAILABLE'));
      };
      const done = (value: T) => {
        cleanup();
        resolve(value);
      };
      let remove = () => {};
      function cleanup() {
        remove();
        deadline.removeEventListener('abort', fail);
      }
      remove = listen(done, fail);
      deadline.addEventListener('abort', fail, { once: true });
      if (deadline.aborted) fail();
    });
  }
  async function message(type: string, fields: Arguments = {}) {
    const id = ++seq;
    return wait<unknown>((done, fail) => {
      session.port1.onmessage = ({ data }) => {
        if (data?.id !== id) return;
        if (data.ok === true) done(data.value);
        else fail();
      };
      session.port1.postMessage({ id, type, ...fields });
      return () => {
        session.port1.onmessage = null;
      };
    });
  }
  try {
    await wait<void>((done) => {
      const ready = (event: MessageEvent) => {
        if (
          event.origin !== origin ||
          event.source !== frame.contentWindow ||
          event.data?.protocol !== 'nsdeploy-actions-v1' ||
          event.data?.type !== 'ready'
        )
          return;
        frame.contentWindow!.postMessage({ protocol: 'nsdeploy-actions-v1', type: 'connect' }, origin, [
          session.port2,
        ]);
        done();
      };
      window.addEventListener('message', ready);
      frame.src = origin + '/bridge/action-bridge.html';
      document.body.append(frame);
      return () => window.removeEventListener('message', ready);
    });
    const catalog = await message('catalog');
    if (
      !Array.isArray(catalog) ||
      catalog.length !== 1 ||
      catalog[0]?.name !== 'get_quote' ||
      catalog[0]?.availability !== 'bridge' ||
      catalog[0]?.effect !== 'read'
    )
      throw new Error('CAPABILITY_DENIED');
    return await dispatch(() => {
      deadline.throwIfAborted();
      return message('execute', {
        name: 'get_quote',
        args: snapshot(args),
        requestId: crypto.randomUUID(),
      });
    });
  } finally {
    session.port1.close();
    session.port2.close();
    frame.remove();
  }
}
