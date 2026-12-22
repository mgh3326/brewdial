import { describe, it, expect, vi, afterEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { QUICK_FEEDBACK_TAGS, validateUpdateRecipeInput } from '@brewdial/shared';
import { createBrewdialMcpServer } from './server.js';
import { handleListGrinders } from './tools.js';
import type { ApiConfig } from './config.js';

// Wrap the real handler so one test can make it throw; the rest pass through.
vi.mock('./tools.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./tools.js')>();
  return { ...actual, handleListGrinders: vi.fn(actual.handleListGrinders) };
});

const EXPECTED_ANNOTATIONS: Record<string, { readOnlyHint?: boolean; destructiveHint?: boolean; openWorldHint: boolean }> = {
  find_bean: { readOnlyHint: true, openWorldHint: false },
  list_beans: { readOnlyHint: true, openWorldHint: false },
  list_grinders: { readOnlyHint: true, openWorldHint: false },
  list_drippers: { readOnlyHint: true, openWorldHint: false },
  get_recent_context: { readOnlyHint: true, openWorldHint: false },
  get_recipe_context: { readOnlyHint: true, openWorldHint: false },
  review_recipe: { readOnlyHint: true, openWorldHint: false },
  list_brews: { readOnlyHint: true, openWorldHint: false },
  get_brew: { readOnlyHint: true, openWorldHint: false },
  link_xbloom_recipe: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  create_recipe: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  create_feedback: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  update_feedback: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  update_recipe: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  archive_recipe: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  supersede_recipe: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  set_recipe_parent: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  update_bean_attributes: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  update_preferences: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
};

const baseConfig: ApiConfig = {
  baseUrl: 'https://api.brewdial.example.com',
  agentToken: 'test-agent-token',
};

async function connect(api: ApiConfig, opts?: Parameters<typeof createBrewdialMcpServer>[1]) {
  const server = createBrewdialMcpServer(api, opts);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(handleListGrinders).mockClear();
});

describe('createBrewdialMcpServer', () => {
  it('lists exactly the 19 snake_case tools', async () => {
    const { client } = await connect(baseConfig);
    const { tools } = await client.listTools();

    expect(tools).toHaveLength(19);
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(EXPECTED_ANNOTATIONS).sort());
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z][a-z0-9_]{0,63}$/);
    }
  });

  it('gives every tool a title and the annotations from the contract table', async () => {
    const { client } = await connect(baseConfig);
    const { tools } = await client.listTools();

    for (const tool of tools) {
      expect(typeof tool.title).toBe('string');
      expect(tool.title!.length).toBeGreaterThan(0);
      expect(tool.annotations, tool.name).toEqual(EXPECTED_ANNOTATIONS[tool.name]);
    }
  });

  it('routes every API call through api.fetchImpl instead of global fetch', async () => {
    const globalSpy = vi.fn(() => {
      throw new Error('global fetch must not be used');
    });
    vi.stubGlobal('fetch', globalSpy);

    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;

    const { client } = await connect({ ...baseConfig, fetchImpl });
    const result = await client.callTool({ name: 'list_grinders', arguments: {} });

    expect(result.isError).not.toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url.startsWith(baseConfig.baseUrl)).toBe(true);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${baseConfig.agentToken}`);
    expect(globalSpy).not.toHaveBeenCalled();
  });

  it('review_recipe includes a reference ancestor and uses agent feedback GETs', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const referenceRow = {
      id: 'recipe:COF-4100', code: 'COF-4100', method: 'v60', title: 'Reference ancestor', version: 1,
      params: {}, steps: [], bean_id: null, bean_snapshot: null, intent: null, notes: null,
      adjustment_from_previous: null, created_by: 'agent', status: 'reference', supersedes: null,
      superseded_by: null, parent_code: null, created_at: '2026-10-01T00:00:00.000Z', updated_at: '2026-10-01T00:00:00.000Z'
    };
    const recipeRow = {
      id: 'recipe:COF-4101', code: 'COF-4101', method: 'v60', title: 'Synthetic review fixture', version: 1,
      params: {}, steps: [], bean_id: null, bean_snapshot: null, intent: null, notes: null,
      adjustment_from_previous: null, created_by: 'agent', status: 'active', supersedes: null,
      superseded_by: null, parent_code: 'COF-4100', created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-01T00:00:00.000Z'
    };
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const requestUrl = String(url);
      const method = init?.method ?? 'GET';
      calls.push({ url: requestUrl, method });
      if (requestUrl.endsWith('/api/agent/recipes/COF-4101')) return new Response(JSON.stringify(recipeRow), { status: 200 });
      if (requestUrl.endsWith('/api/agent/recipes/COF-4100')) return new Response(JSON.stringify(referenceRow), { status: 200 });
      if (requestUrl.includes('/api/agent/recipes?parentCode=COF-4101')) return new Response('[]', { status: 200 });
      if (requestUrl.includes('/api/agent/recipes?parentCode=COF-4100')) return new Response('[]', { status: 200 });
      if (requestUrl.endsWith('/api/agent/xbloom-recipe-links')) return new Response('[]', { status: 200 });
      if (requestUrl.endsWith('/api/agent/recipes/COF-4101/feedback')) return new Response('[]', { status: 200 });
      if (requestUrl.endsWith('/api/agent/recipes/COF-4100/feedback')) return new Response('[]', { status: 200 });
      if (requestUrl.includes('/api/agent/brews?')) return new Response('[]', { status: 200 });
      throw new Error(`Unexpected fixture request: ${requestUrl}`);
    }) as typeof fetch;
    const { client } = await connect({ ...baseConfig, fetchImpl });
    const result = await client.callTool({ name: 'review_recipe', arguments: { code: 'COF-4101' } });
    expect(result.isError).not.toBe(true);
    const output = JSON.parse((result as unknown as { content: Array<{ text: string }> }).content[0]!.text);
    expect(output.lineage.nodes.map((node: { status: string; relation: string }) => [node.status, node.relation])).toEqual([
      ['reference', 'ancestor'],
      ['active', 'self'],
    ]);
    expect(calls.filter((call) => call.url.endsWith('/feedback')).map((call) => call.url)).toEqual([
      `${baseConfig.baseUrl}/api/agent/recipes/COF-4101/feedback`,
      `${baseConfig.baseUrl}/api/agent/recipes/COF-4100/feedback`,
    ]);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call.method === 'GET')).toBe(true);
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === 'review_recipe')?.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
  });

  it('keeps get_recipe_context output unchanged for a fixed fixture', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T00:00:00.000Z'));
    const recipeRow = {
      id: 'recipe:COF-4102', code: 'COF-4102', method: 'v60', title: 'Synthetic context fixture', version: 1,
      params: {}, steps: [], bean_id: null, bean_snapshot: null, intent: null, notes: null,
      adjustment_from_previous: null, created_by: 'agent', status: 'active', supersedes: null,
      superseded_by: null, parent_code: null, created_at: '2026-11-01T00:00:00.000Z', updated_at: '2026-11-01T00:00:00.000Z'
    };
    const fetchImpl = (async (url: string | URL | Request) => {
      const requestUrl = String(url);
      if (requestUrl.endsWith('/api/agent/recipes/COF-4102')) return new Response(JSON.stringify(recipeRow), { status: 200 });
      if (requestUrl.endsWith('/api/agent/preferences/global')) return new Response('null', { status: 200 });
      if (requestUrl.endsWith('/api/agent/recipes/COF-4102/feedback')) return new Response('[]', { status: 200 });
      if (requestUrl.includes('/api/agent/brews?')) return new Response('[]', { status: 200 });
      throw new Error(`Unexpected fixture request: ${requestUrl}`);
    }) as typeof fetch;
    const { client } = await connect({ ...baseConfig, fetchImpl });
    const result = await client.callTool({ name: 'get_recipe_context', arguments: { code: 'COF-4102' } });
    expect(JSON.parse((result as unknown as { content: Array<{ text: string }> }).content[0]!.text)).toEqual({
      generatedAt: '2026-11-10T00:00:00.000Z',
      preferences: null,
      recipe: {
        _id: 'recipe:COF-4102', type: 'recipe', code: 'COF-4102', method: 'v60', title: 'Synthetic context fixture',
        version: 1, params: {}, steps: [], createdBy: 'agent', status: 'active',
        createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', isOfficial: false
      },
      feedback: [],
      feedbackSummary: {
        count: 0, latestAt: null, averageOverall: null, commonDesiredDirections: [], latestComment: null,
        latestRawComment: null, latestQuickTags: [], latestSource: null
      },
      guidance: ['Recipe COF-4102 has no feedback yet; collect tasting notes before changing parameters.']
    });
  });

  it('documents and forwards structured xBloom recipe fields', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      if ((init?.method ?? 'GET') === 'GET') return new Response('[]', { status: 200 });
      return new Response(JSON.stringify({
        id: 'recipe:COF-1234', code: 'COF-1234', method: 'other', title: 'xBloom', version: 1,
        params: { bypass: { waterG: 40, tempC: 30 } }, steps: [{ note: 'Pour', pattern: 'spiral', rpm: 100, vibrationBefore: true, vibrationAfter: false, pauseSec: 10, tempC: 92 }],
        bean_id: null, bean_snapshot: null, intent: null, notes: null, adjustment_from_previous: null,
        created_by: 'agent', status: 'active', supersedes: null, superseded_by: null, parent_code: null,
        created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z'
      }), { status: 201, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const { client } = await connect({ ...baseConfig, fetchImpl });
    const args = {
      method: 'other', title: 'xBloom', params: { bypass: { waterG: 40, tempC: 30 }, doseG: 15, components: [{ name: 'Kirkland decaf', grams: 10 }, { name: 'Momos', grams: 5 }] }, parentCode: 'COF-4321',
      steps: [{ note: 'Pour', pattern: 'spiral', rpm: 100, vibrationBefore: true, vibrationAfter: false, pauseSec: 10, tempC: 92 }]
    };
    const result = await client.callTool({ name: 'create_recipe', arguments: args });
    expect(result.isError).not.toBe(true);
    const body = JSON.parse(String(calls.find((c) => c.init.method === 'POST')!.init.body));
    expect(body.params).toEqual(args.params);
    expect(body.parentCode).toBe(args.parentCode);
    expect(body.steps).toEqual(args.steps);
    const { tools } = await client.listTools();
    const create = tools.find((tool) => tool.name === 'create_recipe')!;
    const schema = create.inputSchema as unknown as {
      properties: Record<string, { description?: string; items?: { properties?: Record<string, unknown> }; properties?: Record<string, unknown> }>;
    };
    expect(schema.properties.steps.items?.properties).toHaveProperty('vibrationBefore');
    expect(schema.properties.params.properties).toHaveProperty('bypass');
    expect(schema.properties.params.properties).toHaveProperty('components');
    expect(create.inputSchema.properties).toHaveProperty('parentCode');
    expect(schema.properties.steps.description).toContain('최대 9회');
    expect(schema.properties.steps.items?.properties?.rpm).toMatchObject({
      description: expect.stringContaining('첫 붓기의 값을 전체 추출에 적용')
    });
    expect(schema.properties.steps.items?.properties?.pauseSec).toMatchObject({ maximum: 127 });
    expect(schema.properties.params.properties?.bypass).toMatchObject({
      description: expect.stringContaining('범위 밖 값을 거부'),
      properties: { waterG: { minimum: 5, maximum: 100 } }
    });
    expect(create.description).toContain('범위 밖 값은 BrewDial이 거부하며');
    expect(create.description).toContain('note 태그를 대체');
    const update = tools.find((tool) => tool.name === 'update_recipe')!;
    expect(update.description).toContain('첫 붓기의 값을 전체 추출에 적용');
  });

  it('advertises input schemas that match what the validators accept', async () => {
    const { client } = await connect(baseConfig);
    const { tools } = await client.listTools();
    type Prop = { description?: string; maxItems?: number; anyOf?: unknown[]; items?: { enum?: string[] }; properties?: Record<string, Prop> };
    const props = (name: string) => tools.find((t) => t.name === name)!.inputSchema.properties as unknown as Record<string, Prop>;

    // update_recipe: null removes a params key, so every key create accepts must also take null.
    const createParams = props('create_recipe').params.properties!;
    const updateParams = props('update_recipe').params.properties!;
    expect(Object.keys(updateParams)).toEqual(Object.keys(createParams));
    const removeAll = Object.fromEntries(Object.keys(updateParams).map((key) => [key, null]));
    expect(validateUpdateRecipeInput({ params: removeAll })).toMatchObject({ ok: true, value: { params: removeAll } });
    for (const [key, schema] of Object.entries(updateParams)) {
      expect(schema.anyOf, key).toEqual([createParams[key], { type: 'null' }]);
    }

    expect(props('update_feedback').quickTags).toMatchObject({ maxItems: 20, items: { enum: [...QUICK_FEEDBACK_TAGS] } });
    expect(props('create_feedback')).toHaveProperty('comment');
    expect(props('list_beans')).toEqual({});
  });

  it('reports a thrown handler error once through onToolError, then surfaces it as an error', async () => {
    const onToolError = vi.fn();
    const { client } = await connect(baseConfig, { onToolError });
    vi.mocked(handleListGrinders).mockRejectedValueOnce(new Error('boom'));

    await expect(client.callTool({ name: 'list_grinders', arguments: {} })).rejects.toThrow();

    expect(onToolError).toHaveBeenCalledTimes(1);
    expect(onToolError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(onToolError.mock.calls[0][1]).toBe('list_grinders');
  });

  it('returns isError for an unknown tool name', async () => {
    const onToolError = vi.fn();
    const { client } = await connect(baseConfig, { onToolError });

    const result = await client.callTool({ name: 'no_such_tool', arguments: {} });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: 'text', text: 'Unknown tool: no_such_tool' }]);
    expect(onToolError).not.toHaveBeenCalled();
  });
});
