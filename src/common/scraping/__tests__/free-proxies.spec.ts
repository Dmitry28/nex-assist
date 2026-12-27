import type { Logger } from '@nestjs/common';
import { fetch } from 'undici';
import { fetchViaFreeProxy, parseProxyList } from '../free-proxies';

jest.mock('undici', () => ({
  fetch: jest.fn(),
  ProxyAgent: class {
    close = (): Promise<void> => Promise.resolve();
  },
}));

describe('parseProxyList', () => {
  it('keeps public IPv4 HTTP proxies as ip:port', () => {
    expect(parseProxyList('http://93.84.1.2:8080\r\nhttps://178.124.9.9:3128\n')).toEqual([
      '93.84.1.2:8080',
      '178.124.9.9:3128',
    ]);
  });

  it('drops private, loopback, link-local and malformed entries', () => {
    const list = [
      'http://10.0.0.1:80',
      'http://127.0.0.1:80',
      'http://169.254.169.254:80',
      'http://192.168.1.1:80',
      'http://100.64.0.1:80',
      'http://proxy.example.com:80',
      'socks5://93.84.1.2:1080',
      'http://93.84.1.2:0',
      'http://93.84.1.2:70000',
      'http://999.1.1.1:80',
    ].join('\n');
    expect(parseProxyList(list)).toEqual([]);
  });
});

describe('fetchViaFreeProxy', () => {
  const PAGE = 'https://site.by/';
  const logger = { log: jest.fn(), warn: jest.fn() } as unknown as Logger;
  const fetchMock = fetch as unknown as jest.Mock;

  /** One listed proxy; `outcomes` are its answers in order (true = the page, false = a drop). */
  const setup = (outcomes: boolean[]) => {
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => {
      if (url === PAGE) {
        return outcomes.shift()
          ? Promise.resolve({ ok: true, text: () => Promise.resolve('page') })
          : Promise.reject(new Error('dropped'));
      }
      const body = url.includes('proxifly') ? 'http://93.84.1.2:8080' : '{"data":[]}';
      return Promise.resolve({ ok: true, text: () => Promise.resolve(body) });
    });
  };
  // Proxy state is kept per country, so each test uses its own.
  const run = (country: string) =>
    fetchViaFreeProxy(PAGE, {
      logger,
      label: 'feed',
      country,
      isUsable: html => html === 'page',
      maxBytes: 100,
    });

  it('tries the only listed proxy again after it drops a connection', async () => {
    setup([false, true]);
    expect(await run('aa')).toBe('page');
  });

  it('keeps a proxy that worked, through a page it then fails', async () => {
    setup([true, false, false, false, true]);
    expect(await run('bb')).toBe('page');
    expect(await run('bb')).toBeNull();
    expect(await run('bb')).toBe('page');
  });
});
