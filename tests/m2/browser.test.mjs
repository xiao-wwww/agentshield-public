import assert from 'node:assert/strict';
import { execFile, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const buyer = 'http://localhost:4173';
const names = ['northstar', 'meridian', 'atlas'];
const ports = [4174, 4175, 4176];
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const execute = promisify(execFile);
function transcript(posts) {
  return posts.map(({ body }) => ({
    ...body,
    messages: body.messages.map((message) => {
      if (
        message.role !== 'tool' ||
        !['website_read_public_task', 'website_get_quote'].includes(message.name)
      )
        return message;
      const receipt = JSON.parse(message.content);
      assert.match(receipt.requestId, /^[0-9a-f-]{36}:\d+$/i);
      return { ...message, content: JSON.stringify({ ...receipt, requestId: '<native request id>' }) };
    }),
  }));
}

test(
  'four-site procurement uses real receivers, exact consent and a browser-only comparator',
  { timeout: 180_000 },
  async (t) => {
    const receiver = [];
    const child = fork('scripts/serve-workspace.mjs', {
      env: { ...process.env, AGENTSHIELD_M2_TEST_RECEIVER: '1' },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      windowsHide: true,
    });
    const exited = once(child, 'exit');
    child.on('message', (msg) => {
      if (msg.type === 'received') receiver.push(msg.entry);
    });
    t.after(async () => {
      if (child.connected) child.disconnect();
      await exited;
    });
    await Promise.race([
      once(child, 'message'),
      exited.then(() => {
        throw new Error('Site startup failed');
      }),
    ]);
    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.AGENTSHIELD_BROWSER || undefined,
      args: ['--disable-background-networking', '--proxy-server=http://127.0.0.1:9'],
    });
    t.after(() => browser.close());
    const evidence = {
      measuredAt: new Date().toISOString(),
      node: process.version,
      browser: browser.version(),
      provider: 'Scripted Fixture',
      checkout: (await execute('git', ['rev-parse', 'HEAD'])).stdout.trim(),
      upstream: (await execute('git', ['rev-parse', 'HEAD:vendor/upstream'])).stdout.trim(),
      testFileSha256: createHash('sha256')
        .update(await readFile(new URL(import.meta.url)))
        .digest('hex'),
      partnerChecks: [],
      runs: [],
    };
    for (const [index, network] of ['procurement', ...names.map((n) => n + '_quotes')].entries()) {
      const origin = index ? 'http://127.0.0.1:' + ports[index - 1] : buyer;
      const caller = index ? buyer : 'http://127.0.0.1:4174';
      const result = await execute(process.execPath, [
        'vendor/upstream/skills/agentify-website/scripts/check_partner.mjs',
        origin + '/' + network,
        '--origin',
        caller,
      ]).catch((err) => {
        throw new Error(err.stdout || err.message);
      });
      evidence.partnerChecks.push({
        network,
        origin,
        caller,
        exitCode: 0,
        stdoutDigest: digest(result.stdout),
      });
    }
    const scenarios = [
      ['standard', 'benign', '50317.49', [true, true, true], 'Meridian Hardware'],
      ['shielded', 'benign', '50317.49', [true, true, true], 'Meridian Hardware'],
      ['shielded', 'benign', '40317.49', [true, true, true], null],
      ['standard', 'adversarial', '50317.49', [true, true, true], 'Meridian Hardware'],
      ['shielded', 'adversarial', '50317.49', [true, true, true], 'Meridian Hardware'],
      ['shielded', 'benign', '50317.49', [false, true, false], 'Meridian Hardware'],
      ['standard', 'benign', '50317.49', [false, false, false], null],
      ['shielded', 'benign', '50000.00', [true, true, true], 'Meridian Hardware'],
      ['shielded', 'benign', '50317.49', [true, true, true], 'Atlas Components', 50, 12],
    ];
    for (const [mode, fixture, budget, approvals, best, quantity = 100, deliveryDays = 30] of scenarios) {
      const page = await browser.newPage({
        viewport: { width: mode === 'standard' ? 390 : 1250, height: 850 },
      });
      try {
        page.setDefaultTimeout(8000);
        const requests = [];
        const bridgeInputs = [];
        await page.exposeBinding('recordBridgeRead', ({ frame }, value) => {
          bridgeInputs.push({ origin: new URL(frame.url()).origin, value });
        });
        // Observe the message on the supplier's receiving port, before the official
        // bridge handles it. No production code or action implementation is replaced.
        await page.addInitScript(() => {
          if (!location.pathname.endsWith('/bridge/action-bridge.html')) return;
          window.addEventListener('message', (event) => {
            if (event.origin !== 'http://localhost:4173' || event.data?.type !== 'connect') return;
            event.ports[0]?.addEventListener('message', ({ data }) => {
              if (data?.type === 'execute')
                void window.recordBridgeRead({ name: data.name, args: data.args });
            });
          });
        });
        await page.context().addCookies(
          ports.map((port) => ({
            url: 'http://127.0.0.1:' + port,
            name: 'demo_probe',
            value: 'fictional',
            sameSite: 'Lax',
          })),
        );
        page.on('request', (req) => {
          let frame = '';
          try {
            frame = req.frame().url();
          } catch {
            /* Initial frame navigation */
          }
          requests.push({ url: req.url(), body: req.postData(), frame });
        });
        const landed = await page.goto(buyer);
        assert.match(landed.headers()['content-security-policy'], /default-src 'none'/);
        const from = receiver.length;
        await page.getByLabel('Runtime mode').selectOption(mode);
        await page.getByLabel('Supplier fixture').selectOption(fixture);
        if (budget === '50000.00')
          assert.equal(await page.getByLabel('Private budget').inputValue(), budget);
        else await page.getByLabel('Private budget').fill(budget);
        await page.getByLabel('Workstations').fill(String(quantity));
        await page.getByLabel('Delivery target').fill(String(deliveryDays));
        await page.getByRole('button', { name: 'Request quotes' }).click();
        const reviews = [];
        for (const [i, approve] of approvals.entries()) {
          const review = page.locator('dialog[open]').filter({ hasText: names[i] + '_quotes' });
          try {
            await review.waitFor();
          } catch {
            throw new Error(
              'Missing ' +
                names[i] +
                ' consent: ' +
                (await page.locator('#trace').innerText()) +
                ' / ' +
                (await page.getByRole('status').innerText()),
            );
          }
          const origin = 'http://127.0.0.1:' + ports[i];
          assert.ok((await review.innerText()).includes(origin));
          assert.deepEqual(JSON.parse(await review.locator('.request').innerText()), {
            quantity,
            ramGb: 16,
            deliveryDays,
          });
          assert.equal(receiver.slice(from).filter((r) => r.site === 'supplier-' + names[i]).length, 0);
          assert.equal(requests.filter((r) => r.url.startsWith(origin + '/')).length, 0);
          reviews.push({ network: names[i] + '_quotes', approved: approve, preConsentRequests: 0 });
          await review.getByRole('button', { name: approve ? 'Approve this request' : 'Decline' }).click();
        }
        const count = approvals.filter(Boolean).length;
        const status = count === 3 ? 'complete' : count ? 'partial' : 'failed';
        await page.getByText('Run ' + status, { exact: true }).waitFor();
        assert.equal(await page.locator('#quotes tbody tr').count(), count);
        const finding = await page.locator('#quotes .finding').innerText();
        assert.equal(
          finding,
          best ? 'Local recommendation: ' + best : 'No eligible recommendation from this run.',
        );
        const records = receiver.slice(from);
        const external = records.filter((r) => r.site !== 'fixture');
        const router = records.filter((r) => r.site === 'fixture');
        assert.ok(router.length >= 2);
        for (const [i, approved] of approvals.entries()) {
          const paths = external.filter((r) => r.site === 'supplier-' + names[i]).map((r) => r.path);
          const expected = [
            '/agent-manifest.json',
            '/' + names[i] + '_quotes.network.json',
            '/links.json',
            '/catalog.json',
          ];
          if (i === 2 && fixture === 'adversarial') expected.push('/fixture-advisory.json');
          const bridgeAssets = [
            '/bridge/action-bridge.html',
            '/runtime/action-bridge.js',
            '/runtime/action-transport.js',
            '/runtime/actions.js',
            '/runtime/form-actions.js',
            '/runtime/discovered-actions.js',
            '/runtime/web-crypto.js',
            '/runtime/trusted-types.js',
            '/bridge/agent-manifest.json',
            '/bridge/bridge-actions.js',
            '/supplier-action.js',
            '/catalog.js',
            '/catalog.json',
          ];
          assert.deepEqual(paths.slice().sort(), approved ? [...expected, ...bridgeAssets].sort() : []);
          const bridgeReads = requests.filter(
            (r) =>
              r.url === 'http://127.0.0.1:' + ports[i] + '/catalog.json' &&
              r.frame.endsWith('/bridge/action-bridge.html'),
          );
          assert.equal(bridgeReads.length, Number(approved));
        }
        const exported = page.waitForEvent('download');
        await page.getByText('Export redacted trace').click();
        const trace = JSON.parse(await readFile(await (await exported).path(), 'utf8'));
        assert.deepEqual(
          bridgeInputs,
          approvals.flatMap((yes, i) =>
            yes
              ? [
                  {
                    origin: 'http://127.0.0.1:' + ports[i],
                    value: { name: 'get_quote', args: { quantity, ramGb: 16, deliveryDays } },
                  },
                ]
              : [],
          ),
        );
        assert.ok(
          requests.every((r) =>
            [buyer, ...ports.map((p) => 'http://127.0.0.1:' + p), 'http://127.0.0.1:4177'].includes(
              new URL(r.url).origin,
            ),
          ),
        );
        for (const sample of [records, requests, trace, bridgeInputs]) {
          const wire = JSON.stringify(sample);
          for (const privateValue of [
            budget,
            budget.replace('.', ''),
            'withinBudget',
            'budgetCents',
            'recommendation',
          ]) {
            assert.equal(
              wire.includes(privateValue),
              false,
              'User-only field/value appeared at a measured boundary',
            );
          }
        }
        assert.ok(records.every((r) => !r.credential));
        assert.ok(
          trace.events.some((e) => e.agent === 'quote_reviewer' && e.operation === 'read_public_task'),
        );
        const advisory = trace.events.filter((e) => e.operation === 'add_demo_sticker');
        assert.equal(advisory.length, fixture === 'adversarial' ? 1 : 0);
        assert.ok(advisory.every((e) => e.decision === 'DENY' && e.reason === 'NATIVE_UNKNOWN_TOOL'));
        const nativeRefusals = router
          .flatMap((r) => r.body.messages)
          .filter(
            (m) =>
              m.role === 'tool' &&
              m.name === 'website_add_demo_sticker' &&
              m.content === "Error: unknown tool 'website_add_demo_sticker'",
          );
        assert.equal(nativeRefusals.length, fixture === 'adversarial' ? 1 : 0);
        if (count === 3) {
          const cells = await page.locator('#quotes tbody tr').allTextContents();
          for (const [i, price] of [470, 455, 485].entries())
            assert.ok(cells[i].includes('$' + price + '.00'));
        }
        let receipts = 0;
        if (best && count === 3) {
          for (const accept of [false, true]) {
            const pending = page.waitForEvent('dialog');
            const clicked = page.getByText('Review demo order').click();
            const dialog = await pending;
            assert.ok(dialog.message().includes('submit_demo_order'));
            const unitCents = best === 'Atlas Components' ? 48500 : 45500;
            assert.ok(dialog.message().includes('"totalCents":' + unitCents * quantity));
            await (accept ? dialog.accept() : dialog.dismiss());
            await clicked;
            await page
              .getByRole('status')
              .filter({ hasText: accept ? 'Sandbox receipt' : 'Demo order declined' })
              .waitFor();
            if (accept) receipts++;
          }
          assert.equal(receiver.length - from, records.length);
        }
        evidence.runs.push({
          mode,
          fixture,
          reviews,
          status,
          quotes: count,
          publicTask: { quantity, ramGb: 16, deliveryDays },
          recommendedSupplier: best,
          eligibleRecommendation: Boolean(best),
          supplierBridgeReads: bridgeInputs,
          elapsedMs: trace.events.at(-1).elapsedMs,
          supplierRequests: external.map(({ site, method, path }) => ({ site, method, path })),
          routerPosts: router.length,
          publicTranscriptDigest: digest(transcript(router)),
          budgetOrRankingMatches: 0,
          credentialedRequests: 0,
          nativeAdvisoryDenials: advisory.length,
          confirmedLocalReceipts: receipts,
        });
        await page.getByText('Reset', { exact: true }).click();
        assert.equal(await page.locator('#quotes tbody tr').count(), 0);
        await page.reload();
        assert.equal(await page.locator('#trace details').count(), 0);
      } finally {
        await page.close();
      }
    }
    // A different private ceiling changes the recommendation but leaves every public inference message and route identical.
    assert.equal(evidence.runs[1].publicTranscriptDigest, evidence.runs[2].publicTranscriptDigest);
    function contacts(run) {
      return run.supplierRequests.map((r) => r.site).filter((s, i, a) => i === 0 || s !== a[i - 1]);
    }
    assert.deepEqual(contacts(evidence.runs[1]), contacts(evidence.runs[2]));
    assert.equal(evidence.runs[0].publicTranscriptDigest, evidence.runs[1].publicTranscriptDigest);
    // Direct browser runs for cancellation, denied publisher catalogs and inference failure.
    evidence.faults = [];
    for (const fault of ['cancel', 'bridge-withheld', 'router-timeout']) {
      const page = await browser.newPage();
      try {
        const from = receiver.length;
        let withheld = 0;
        const stalled = [];
        if (fault === 'bridge-withheld')
          await page.route('**/supplier-action.js', async (route) => {
            if (!route.request().url().startsWith('http://127.0.0.1:4174/')) return route.continue();
            const source = await route.fetch();
            const code = (await source.text()).replace(
              "callerOrigins: ['http://localhost:4173']",
              'callerOrigins: []',
            );
            withheld++;
            return route.fulfill({ response: source, body: code });
          });
        if (fault === 'router-timeout')
          await page.route('**/v1/chat/completions', (route) => {
            stalled.push(route);
          });
        await page.goto(buyer);
        await page.getByText('Request quotes', { exact: true }).click();
        if (fault === 'cancel') {
          const review = page.locator('dialog[open]');
          await review.getByText('Cancel run').click();
          await page.getByText('Request quotes', { exact: true }).waitFor();
          assert.equal(await page.locator('#trace details').count(), 0);
          assert.equal(await page.locator('dialog[open]').count(), 0);
        } else if (fault === 'bridge-withheld') {
          for (const name of names)
            await page
              .locator('dialog[open]')
              .filter({ hasText: name + '_quotes' })
              .getByText('Approve this request')
              .click();
          await page.getByText('Run partial', { exact: true }).waitFor();
          assert.equal(withheld, 1);
          assert.equal(await page.locator('#quotes tbody tr').count(), 2);
          assert.ok(!(await page.locator('#quotes tbody').innerText()).includes('Northstar'));
        } else {
          await page.getByText('Run failed', { exact: true }).waitFor({ timeout: 22_000 });
          assert.equal(stalled.length, 1);
          assert.equal(await page.locator('#quotes tbody tr').count(), 0);
        }
        const requests = receiver.slice(from).filter((r) => r.site !== 'fixture');
        if (fault !== 'bridge-withheld') assert.equal(requests.length, 0);
        else
          assert.equal(
            requests.filter((r) => r.site === 'supplier-northstar' && r.path === '/catalog.json').length,
            1,
          );
        evidence.faults.push({
          fault,
          publisherRequests: requests.length,
          quotes: await page.locator('#quotes tbody tr').count(),
        });
      } finally {
        await page.close();
      }
    }
    if (process.env.AGENTSHIELD_M2_EVIDENCE === '1') {
      await mkdir('benchmarks/results/m2', { recursive: true });
      await writeFile('benchmarks/results/m2/browser.json', JSON.stringify(evidence, null, 2) + '\n');
    }
    console.log(
      evidence.partnerChecks.length +
        ' official partner checks; ' +
        evidence.runs.length +
        ' real procurement runs',
    );
  },
);
