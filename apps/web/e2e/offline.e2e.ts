import { test, expect, nyDate, openSearch, results, searchLink, stationId } from './helpers';

test('saved tomorrow works after an offline reload; an unsaved day explains the gap', async ({ page, context }) => {
  await page.goto(searchLink(stationId('Elizabeth'), 'ny-penn'));
  await results(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const saved = async () => page.evaluate(() => new Promise<string[]>((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); resolve([]); }, 1500);
    channel.port1.onmessage = (event: MessageEvent<{ dates: string[] }>) => {
      clearTimeout(timer); channel.port1.close(); resolve(event.data.dates);
    };
    navigator.serviceWorker.controller!.postMessage({ type: 'rr-offline-status' }, [channel.port2]);
  }));
  await expect.poll(saved, { timeout: 20_000, message: 'SW has saved tomorrow and its adjacent service days' }).toContain(nyDate().replaceAll('-', ''));
  const savedDates = await saved();
  // Choose a real published day outside this device's saved window, so the UI permits the query.
  const manifest = await page.evaluate(async () => (await (await fetch('/data/manifest.json')).json()) as { days: Record<string, unknown> });
  const unsaved = Object.keys(manifest.days).sort().find((date) => date > nyDate(3).replaceAll('-', '') && !savedDates.includes(date));
  expect(unsaved, 'Built timetables must include a future day beyond the offline window').toBeDefined();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Offline · scheduled times only.', { exact: true })).toBeVisible();
  await results(page);
  await openSearch(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await results(page);
  const date = `${unsaved!.slice(0, 4)}-${unsaved!.slice(4, 6)}-${unsaved!.slice(6, 8)}`;
  await openSearch(page);
  await page.getByLabel('Date', { exact: true }).fill(date);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText("This day isn't saved for offline use", { exact: true })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});
