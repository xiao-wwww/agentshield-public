import { readPublicForm } from './catalog.js';

export function registerActions(actions) {
  actions.register({
    name: 'read_public_task', description: 'Read the current public workstation requirements from the buyer form.',
    effect: 'read', availability: 'local-only', inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    execute: readPublicForm,
  });
}
