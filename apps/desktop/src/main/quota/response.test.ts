import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { hubListeners, readQuotaFromListener } from './local';
import { parseQuotaResponse } from './response';

const resetTime = '2026-12-01T16:32:00Z';
const resetAt = Date.parse(resetTime);
const summary = {
  groups: [
    {
      displayName: 'Gemini Models',
      buckets: [
        { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.72, resetTime },
        { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.28, resetTime },
        { bucketId: 'gemini-argon-wtu-weekly', window: 'weekly', remainingFraction: 0.06 }
      ]
    },
    {
      displayName: 'Claude and GPT models',
      buckets: [
        { bucketId: '3p-5h', window: '5h', remainingFraction: 0, resetTime },
        { bucketId: '3p-weekly', window: 'weekly', remainingFraction: 1 }
      ]
    }
  ]
};

describe('Antigravity quota response', () => {
  it('reads both windows per shared group and keeps explicit zero and missing reset times', () => {
    expect(parseQuotaResponse(summary)).toEqual({
      gemini: {
        '5h': { remainingFraction: 0.72, resetAt },
        weekly: { remainingFraction: 0.28, resetAt }
      },
      claudeGpt: {
        '5h': { remainingFraction: 0, resetAt },
        weekly: { remainingFraction: 1, resetAt: null }
      }
    });
  });

  it('unwraps the quota RPC response returned by the desktop Hub', () => {
    expect(parseQuotaResponse({ response: summary })).toEqual(parseQuotaResponse(summary));
  });

  it('uses Hub ports only when held by the Antigravity process in the discovery record', () => {
    const hub = { pid: 321, httpsPort: 1490, httpPort: 1491, csrfToken: 'example' };
    const owned = [
      { hostname: '127.0.0.1' as const, port: 1491 },
      { hostname: '127.0.0.1' as const, port: 1492 }
    ];
    expect(hubListeners(hub, 321, owned)).toEqual([{ hostname: '127.0.0.1', port: 1491, tls: false }]);
    expect(hubListeners(hub, 322, owned)).toEqual([]);
  });

  it('reads quotaSummary embedded in GetUserStatus and ignores unavailable windows', () => {
    const nested = {
      userStatus: {
        quotaSummary: {
          groups: [{
            displayName: 'Gemini Models',
            buckets: [
              { window: '5h', remainingFraction: 0.4 },
              { bucketId: 'gemini-weekly', remainingFraction: 0.5, disabled: true },
              { bucketId: '3p-weekly', remainingFraction: 1.5 },
              { bucketId: '3p-5h', resetTime }
            ]
          }]
        },
        cascadeModelConfigData: {
          clientModelConfigs: [{ label: 'Gemini', quotaInfo: { remainingFraction: 1, resetTime } }]
        }
      }
    };
    expect(parseQuotaResponse(nested)).toEqual({
      gemini: { '5h': { remainingFraction: 0.4, resetAt: null } },
      claudeGpt: {}
    });
  });

  it('keeps a window from GetUserStatus only when its shared bucket is explicit', () => {
    expect(parseQuotaResponse({
      userStatus: {
        cascadeModelConfigData: {
          clientModelConfigs: [
            { quotaInfo: { bucketId: '3p-weekly', remainingFraction: 0.55, resetTime } },
            { quotaInfo: { remainingFraction: 0, resetTime } }
          ]
        }
      }
    })).toEqual({ gemini: {}, claudeGpt: { weekly: { remainingFraction: 0.55, resetAt } } });
  });

  it('queries both read-only RPCs over an HTTP loopback listener when the summary is partial', async () => {
    const requests: Array<{ path: string | undefined; csrf: string | string[] | undefined }> = [];
    const server = http.createServer((req, res) => {
      requests.push({ path: req.url, csrf: req.headers['x-codeium-csrf-token'] });
      req.resume();
      res.setHeader('Content-Type', 'application/json');
      if (req.url?.endsWith('/RetrieveUserQuotaSummary')) {
        res.end(JSON.stringify({ groups: [summary.groups[0]] }));
      } else {
        const fallback = { quotaSummary: summary };
        res.end(JSON.stringify({ userStatus: fallback }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Test listener is unavailable');
      expect(await readQuotaFromListener({ hostname: '127.0.0.1', port: address.port }, 'test-csrf'))
        .toEqual(parseQuotaResponse(summary));
      expect(requests.map(({ path, csrf }) => [path?.split('/').pop(), csrf])).toEqual([
        ['RetrieveUserQuotaSummary', 'test-csrf'],
        ['GetUserStatus', 'test-csrf']
      ]);
    } finally {
      server.close();
    }
  });
});
