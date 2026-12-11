import { quoteAction } from './supplier-action.js';

export function registerActions(actions) {
  actions.register(quoteAction('atlas', 'local-only'));
}
