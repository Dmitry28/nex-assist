import { sleep } from '../../utils/sleep';
import { EscalatingHtmlFetcher } from '../escalating-html-fetcher';
import type { ScrapingClient } from '../scraping-client.service';

jest.mock('rebrowser-puppeteer', () => ({
  __esModule: true,
  default: { launch: jest.fn(() => Promise.reject(new Error('no browser'))) },
}));
jest.mock('../../utils/sleep', () => ({ sleep: jest.fn(() => Promise.resolve()) }));

describe('EscalatingHtmlFetcher — rate limiting', () => {
  const fetcher = new EscalatingHtmlFetcher({
    isAvailable: () => false,
  } as unknown as ScrapingClient);
  const run = () =>
    fetcher.fetch('https://site.by/', {
      label: 'site',
      isUsable: () => true,
      timeoutMs: 1_000,
      maxBytes: 1_000,
    });
  const answer = (status: number) => new Response('page', { status });

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  it('repeats a 429 after a pause', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(answer(429))
      .mockResolvedValueOnce(answer(200));
    expect(await run()).toBe('page');
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('gives up on a site that keeps answering 429', async () => {
    const spy = jest.spyOn(global, 'fetch').mockImplementation(() => Promise.resolve(answer(429)));
    expect(await run()).toBeNull();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('does not wait on other refusals', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue(answer(403));
    expect(await run()).toBeNull();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});
