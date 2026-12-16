import { createHmac, createHash } from 'node:crypto';

const previewTag = run => 'groupi-browser-' + run.runId;
const validId = /^[a-zA-Z0-9_-]+$/;

function requireThat(ok, reason) {
  if (!ok) throw new Error(reason);
}

export function makeProviders({
  config,
  tokens,
  authorize,
  pushBackend,
  fetcher = fetch,
}) {
  const { projects, teamId, webName, repositoryId } = config;
  requireThat(
    /^\d+$/.test(projects.backend) &&
      /^prj_[\w]+$/.test(projects.web) &&
      /^team_[\w]+$/.test(teamId) &&
      /^\d+$/.test(repositoryId) &&
      /^[a-z0-9-]+$/.test(webName) &&
      tokens.convex &&
      tokens.vercel &&
      /^[0-9a-f]{64}$/.test(tokens.fixtureSeed),
    'Dedicated preview provider configuration required'
  );

  async function request(
    url,
    { method = 'GET', auth, body, allowMissing = false } = {}
  ) {
    const response = await fetcher(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: {
        ...(auth && { Authorization: auth }),
        ...(body && { 'Content-Type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (allowMissing && response.status === 404) return null;
    requireThat(response.ok, 'Preview provider request failed');
    const payload = await response.text();
    return payload.length ? JSON.parse(payload) : true;
  }
  const convex = (path, options) =>
    request('https://api.convex.dev/v1/' + path, {
      auth: 'Bearer ' + tokens.convex,
      ...options,
    });
  const vercel = (path, options, query = {}) =>
    request(
      'https://api.vercel.com/' +
        path +
        '?' +
        new URLSearchParams({ teamId, ...query }),
      { auth: 'Bearer ' + tokens.vercel, ...options }
    );
  const githubSha = value =>
    value.gitSource?.sha ?? value.meta?.githubCommitSha;
  const fixtureKey = run =>
    createHmac('sha256', tokens.fixtureSeed)
      .update('fixture:' + run.runId)
      .digest('hex');

  function backendResource(raw, run) {
    requireThat(
      raw.deploymentType === 'preview' &&
        raw.kind === 'cloud' &&
        String(raw.projectId) === projects.backend &&
        raw.reference === previewTag(run) &&
        validId.test(raw.name ?? '') &&
        typeof raw.deploymentUrl === 'string' &&
        /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.convex\.cloud$/.test(
          raw.deploymentUrl
        ),
      'Unexpected Convex deployment'
    );
    return {
      kind: 'backend',
      id: raw.name,
      owner: run.runId,
      project: projects.backend,
      target: 'preview',
      origin: raw.deploymentUrl,
      revision: run.revision,
    };
  }

  function webResource(raw, run) {
    requireThat(
      (raw.target === null || raw.target === 'preview') &&
        raw.projectId === projects.web &&
        raw.meta?.groupiBrowserRun === run.runId &&
        validId.test(raw.id ?? '') &&
        /^[a-z0-9-]+\.vercel\.app$/.test(raw.url ?? ''),
      'Unexpected Vercel deployment'
    );
    return {
      kind: 'web',
      id: raw.id,
      owner: run.runId,
      project: projects.web,
      target: 'preview',
      origin: 'https://' + raw.url,
      revision: githubSha(raw),
    };
  }

  const listBackends = () =>
    convex('projects/' + projects.backend + '/list_deployments');

  async function findBackend(run) {
    const values = await listBackends();
    const matching = values.filter(
      value => value.reference === previewTag(run)
    );
    requireThat(matching.length <= 1, 'Conflicting Convex ownership');
    const backend = matching[0] ? backendResource(matching[0], run) : null;
    if (run.backendId) {
      requireThat(
        backend
          ? backend.id === run.backendId
          : !values.some(value => value.name === run.backendId),
        'Convex ownership changed'
      );
    }
    return backend;
  }

  async function readWeb(id, run) {
    requireThat(validId.test(id ?? ''), 'Invalid Vercel deployment ID');
    const data = await vercel('v13/deployments/' + id, { allowMissing: true });
    if (!data) return null;
    requireThat(
      data.id === id,
      'Vercel lookup returned a different deployment'
    );
    return {
      ...webResource(data, run),
      state: data.readyState,
      aliases: data.alias ?? [],
    };
  }

  async function findWeb(run) {
    const list = await vercel('v7/deployments', undefined, {
      projectId: projects.web,
      'meta-groupiBrowserRun': run.runId,
      limit: '2',
    });
    requireThat(
      list.deployments.length <= 1 && !list.pagination?.next,
      'Conflicting Vercel ownership'
    );
    if (!list.deployments.length) return null;
    requireThat(
      list.deployments[0].meta?.groupiBrowserRun === run.runId,
      'Vercel ownership filter failed'
    );
    const resource = await readWeb(list.deployments[0].uid, run);
    requireThat(resource, 'Vercel control-plane reads disagree');
    return resource;
  }

  const updateEnv = (backend, changes) =>
    request(backend.origin + '/api/v1/update_environment_variables', {
      method: 'POST',
      auth: 'Convex ' + tokens.convex,
      body: {
        changes: Object.entries(changes).map(([name, value]) => ({
          name,
          value,
        })),
      },
    });
  const functionCall = async (backend, path, args) => {
    const result = await request(backend.origin + '/api/function', {
      method: 'POST',
      auth: 'Convex ' + tokens.convex,
      body: { path, args, format: 'convex_encoded_json' },
    });
    requireThat(
      result.status === 'success',
      'Convex verification function failed'
    );
    return result.value;
  };

  async function checkProject() {
    const project = await vercel('v9/projects/' + projects.web);
    requireThat(
      project.id === projects.web &&
        project.name === webName &&
        project.link?.type === 'github' &&
        String(project.link?.repoId) === repositoryId &&
        project.link.productionBranch !== 'test',
      'Unexpected Vercel project or repository'
    );
    const env = await vercel('v10/projects/' + projects.web + '/env');
    requireThat(
      Array.isArray(env.envs) && env.envs.length === 0 && !env.pagination?.next,
      'Disposable Vercel project must have no configured variables'
    );
  }

  async function preflight(kind, run, configValues) {
    if (kind === 'backend') return checkProject();
    const backend = await findBackend(run);
    requireThat(
      backend?.origin === configValues.backendUrl,
      'Convex destination mismatch'
    );
  }

  async function acquire(kind, run, configValues) {
    if (kind === 'backend') {
      const raw = await convex(
        'projects/' + projects.backend + '/create_deployment',
        {
          method: 'POST',
          body: {
            type: 'preview',
            reference: previewTag(run),
            expiresAt: run.expiresAt + 3_600_000,
          },
        }
      );
      return backendResource(raw, run);
    }
    const { backendUrl } = configValues;
    const env = {
      GROUPI_DISPOSABLE_PREVIEW: 'true',
      NEXT_PUBLIC_CONVEX_URL: backendUrl,
      NEXT_PUBLIC_CONVEX_SITE_URL: backendUrl.replace(
        /\.convex\.cloud$/,
        '.convex.site'
      ),
    };
    const raw = await vercel(
      'v13/deployments',
      {
        method: 'POST',
        body: {
          name: webName,
          project: projects.web,
          gitSource: {
            type: 'github',
            repoId: repositoryId,
            ref: 'test',
            sha: run.revision,
          },
          meta: { groupiBrowserRun: run.runId },
          env: {
            ...env,
            E2E_TESTING: 'true',
            E2E_FIXTURE_KEY: fixtureKey(run),
          },
          build: { env },
        },
      },
      { forceNew: '1' }
    );
    const web = await readWeb(raw.id, run);
    requireThat(web, 'Unconfirmed Vercel deployment');
    return web;
  }

  async function prepare(run, { backend, web }) {
    const current = await findBackend(run);
    requireThat(
      current?.id === backend.id && current.origin === backend.origin,
      'Convex ownership changed'
    );
    const secret = createHmac('sha256', tokens.fixtureSeed)
      .update('auth:' + run.runId)
      .digest('hex');
    await updateEnv(backend, {
      SITE_URL: web.origin,
      BETTER_AUTH_URL: web.origin,
      PASSKEY_RP_ID: new URL(web.origin).hostname,
      PASSKEY_RP_NAME: 'Groupi',
      BETTER_AUTH_SECRET: secret,
      E2E_TESTING: 'true',
      E2E_FIXTURE_KEY: fixtureKey(run),
      GROUPI_DISPOSABLE_PREVIEW: 'true',
      EXPO_ALLOWED_PROJECT_IDS: 'project-a',
      EXPO_ALLOWED_APP_IDS: 'gg.groupi.mobile',
      GROUPI_TEST_PUSH_FAIL_FIRST_TOKEN: 'ExpoPushToken[synthetic-delivery]',
      GROUPI_TEST_DELIVERY_MODE: 'capture',
      GROUPI_TEST_RUN_ID: run.runId,
      GROUPI_TEST_RUN_EXPIRES_AT: String(run.expiresAt),
    });
    const path = 'deployments/' + backend.id + '/';
    const { deployKey } = await convex(path + 'create_deploy_key', {
      method: 'POST',
      body: {
        name: previewTag(run),
        expiresAt: run.expiresAt,
        allowedActions: ['deployment:deploy', 'deployment:env:view'],
      },
    });
    requireThat(
      typeof deployKey === 'string' &&
        ['dev:', 'preview:'].some(prefix =>
          deployKey.startsWith(prefix + backend.id + '|')
        ),
      'Unexpected Convex key type'
    );
    try {
      await pushBackend({ run, backend, deployKey });
    } finally {
      await convex(path + 'delete_deploy_key', {
        method: 'POST',
        body: { id: previewTag(run) },
      });
    }
  }

  async function inspect(run, { backendId, webId }) {
    const backend = await findBackend(run);
    requireThat(backend?.id === backendId, 'Convex target changed');
    let web;
    for (let attempt = 0; attempt < 60; attempt++) {
      requireThat(Date.now() < run.expiresAt, 'Preview expired during build');
      web = await readWeb(webId, run);
      requireThat(
        web?.revision === run.revision &&
          !['ERROR', 'CANCELED'].includes(web.state),
        'Vercel build failed or revision changed'
      );
      if (web.state === 'READY') break;
      await new Promise(resolve => setTimeout(resolve, 10_000));
    }
    requireThat(web.state === 'READY', 'Vercel build did not become ready');
    const manifest = await request(web.origin + '/.well-known/e2e-config.json');
    requireThat(
      manifest.environment === 'preview' && manifest.commit === run.revision,
      'Incorrect web artifact'
    );
    const health = await request(
      backend.origin.replace(/\.convex\.cloud$/, '.convex.site') +
        '/api/v2/health'
    );
    const sourceRevision = await functionCall(
      backend,
      'disposableVerificationRevision:read',
      {}
    );
    const isolation = await deliveryProof(backend, run);
    return {
      backend: { ...backend, healthy: health.status === 'ok', sourceRevision },
      web: {
        ...web,
        immutable: !web.aliases.includes(new URL(web.origin).hostname),
        backendUrl: manifest.convexUrl,
      },
      isolation,
    };
  }

  async function deliveryProof(backend, run) {
    try {
      const proof = await functionCall(
        backend,
        'deliveryCapture/queries:proof',
        {
          runId: run.runId,
        }
      );
      requireThat(
        proof.runId === run.runId &&
          proof.expiresAt === run.expiresAt &&
          [...proof.channels].sort().join(',') === 'discord,email,push,webhook',
        'Delivery capture proof mismatch'
      );
      return proof;
    } catch {
      const error = new Error('Delivery isolation not established');
      error.code = 'ISOLATION_UNVERIFIED';
      throw error;
    }
  }

  async function auditDelivery(run) {
    const backend = await findBackend(run);
    requireThat(backend?.id === run.backendId, 'Convex ownership changed');
    await deliveryProof(backend, run);
    const counts = { discord: 0, email: 0, push: 0, webhook: 0 };
    let cursor = null;
    for (let batch = 0; batch < 100; batch++) {
      const result = await functionCall(
        backend,
        'deliveryCapture/queries:list',
        {
          runId: run.runId,
          paginationOpts: { numItems: 100, cursor },
        }
      );
      for (const entry of result.page) {
        requireThat(
          entry.runId === run.runId && Object.hasOwn(counts, entry.channel),
          'Unexpected delivery capture'
        );
        counts[entry.channel]++;
      }
      if (result.isDone === true) return counts;
      requireThat(
        typeof result.continueCursor === 'string' &&
          result.continueCursor !== cursor,
        'Incomplete delivery capture inventory'
      );
      cursor = result.continueCursor;
    }
    throw new Error('Delivery capture inventory limit reached');
  }

  async function retireFixtures(run) {
    const backend = await findBackend(run);
    if (!backend) return Boolean(run.backendId) && !run.backendPending;
    let cursor = null;
    for (let batch = 0; batch < 100; batch++) {
      const result = await functionCall(
        backend,
        'e2e/mutations:cleanupFixtureRunBatch',
        { runId: run.runId, cursor }
      );
      requireThat(
        Array.isArray(result.receipts) &&
          result.receipts.every(
            row => row.success === true && row.runId === run.runId
          ),
        'Fixture retirement receipt mismatch'
      );
      cursor = result.nextCursor;
      if (cursor === null) break;
      requireThat(
        typeof cursor === 'string' && batch < 99,
        'Fixture retirement did not complete'
      );
    }
    for (let batch = 0; batch < 100; batch++) {
      const result = await functionCall(
        backend,
        'deliveryCapture/mutations:retire',
        { runId: run.runId }
      );
      if (result.complete === true) return true;
    }
    return false;
  }

  async function revoke(run) {
    const backend = await findBackend(run);
    if (!backend) return;
    const path = 'deployments/' + backend.id + '/';
    const keys = await convex(path + 'list_deploy_keys');
    if (keys.some(key => key.name === previewTag(run))) {
      await convex(path + 'delete_deploy_key', {
        method: 'POST',
        body: { id: previewTag(run) },
      });
    }
    await updateEnv(backend, {
      E2E_FIXTURE_KEY: null,
      E2E_TESTING: 'false',
    });
  }

  async function inventory(run) {
    return (await Promise.all([findBackend(run), findWeb(run)])).filter(
      Boolean
    );
  }

  async function destroy(kind, run, id) {
    if (kind === 'backend') {
      const backend = await findBackend(run);
      if (!backend) return;
      requireThat(backend.id === id, 'Convex cleanup ownership changed');
      await convex('deployments/' + id + '/delete', { method: 'POST' });
      return;
    }
    const web = await readWeb(id, run);
    if (web) await vercel('v13/deployments/' + id, { method: 'DELETE' });
  }

  async function confirmCleanup(run) {
    const remaining = await inventory(run);
    const knownWeb = run.webId && (await readWeb(run.webId, run));
    const backends = await convex(
      'projects/' + projects.backend + '/list_deployments'
    );
    const knownBackend =
      run.backendId && backends.some(value => value.name === run.backendId);
    const absent =
      remaining.length === 0 &&
      !knownWeb &&
      !knownBackend &&
      !run.backendPending &&
      !run.webPending;
    const evidenceId = createHash('sha256')
      .update(
        JSON.stringify({
          runId: run.runId,
          backendId: run.backendId,
          webId: run.webId,
          absent,
        })
      )
      .digest('hex');
    return {
      deploymentsAbsent: absent,
      credentialsRevoked: absent,
      evidenceId,
    };
  }

  // The worker's exclusive host lock serializes all mutating provider operations
  // with sweep. Pending intent markers keep ambiguous creates unconfirmed.
  return {
    authorize,
    preflight,
    acquire,
    prepare,
    inspect,
    auditDelivery,
    fence: async () => {},
    retireFixtures,
    revoke,
    inventory,
    destroy,
    confirmCleanup,
    credentials: async run => ({
      owner: run.runId,
      expiresAt: run.expiresAt,
      fixtureKey: fixtureKey(run),
    }),
  };
}
