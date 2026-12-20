import { test, expect, expandFirst, nyDate, openSearch, pickStation, results, searchLink, stationId, timetableOn } from './helpers';

test('depart share link renders a connecting journey, timeline, and map', async ({ page }) => {
  await page.goto(searchLink());
  const card = await expandFirst(page);
  await expect(card).toContainText(/(?:Comfortable|OK|Tight) connection/);
  await expect(card).toContainText(/\d+ min to connect/);
  await card.getByRole('button', { name: 'Show on map', exact: true }).click();
  const map = page.getByRole('complementary', { name: 'Route map' });
  await expect(map).toBeVisible();
  await expect(map.getByLabel('Loading map', { exact: true })).toHaveCount(0);
  await expect(map.locator('canvas').or(map.getByText(/needs an internet connection|Couldn't load the map|WebGL/i)).first()).toBeVisible();
  await map.getByRole('button', { name: 'Close map' }).click();
  await expect(map).toHaveCount(0);
});

test('PATH-only search finds PATH trains', async ({ page }) => {
  // PATH comes from its GTFS or, once that runs out, its website's regular schedule (ADR-014). A
  // PATH holiday (special timetable, not published as tables) honestly has none: skip, don't fail.
  test.skip(!timetableOn(nyDate(), 'path'), `no PATH timetable for ${nyDate()} (holiday or feed gap)`);
  await page.goto(searchLink('path-name-journal-square', 'path-33rd', 'depart', '08:00'));
  const card = (await results(page)).first();
  await expect(card).toContainText('JSQ–33');
  await expect(card).toContainText(/Direct/);
});

test('arrive-by share link restores fields and renders results', async ({ page }) => {
  // Arrive-by cannot roll forward to the next day with service the way a depart search does, so the
  // destination must have trains tomorrow whatever the date: Newark Penn (NEC, NJCL, PATH) rather
  // than Union, whose only line was replaced by buses on Saturday 2026-11-07 (Conrail track work).
  await page.goto(searchLink('bellmore', 'newark-penn', 'arrive', '17:30'));
  await results(page);
  await openSearch(page);
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toHaveValue('Bellmore');
  await expect(page.getByRole('combobox', { name: 'To', exact: true })).toHaveValue('Newark Penn Station');
  await expect(page.getByRole('radio', { name: 'Arrive by' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(nyDate());
  await expect(page.getByLabel('Time', { exact: true })).toHaveValue('17:30');
});

test('UI station search, swap, and generated share URL round trip', async ({ page }) => {
  await page.goto('/');
  // A first-time visitor starts with an empty From (no personal default, decided 2026-10-12).
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toHaveValue('');
  await page.waitForLoadState('networkidle');
  await pickStation(page, 'From', 'Elizabeth');
  await pickStation(page, 'To', 'Penn Station');
  await page.getByRole('button', { name: 'Swap origin and destination' }).click();
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toHaveValue('Penn Station');
  await expect(page.getByRole('combobox', { name: 'To', exact: true })).toHaveValue('Elizabeth');
  await page.getByRole('button', { name: 'Swap origin and destination' }).click();
  await page.getByRole('radio', { name: 'Depart at' }).click();
  await page.getByLabel('Date', { exact: true }).fill(nyDate());
  await page.getByLabel('Time', { exact: true }).fill('08:00');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await results(page);
  const shared = page.url(); // The app creates this URL with history.replaceState after planning.
  const params = new URL(shared).searchParams;
  expect(Object.fromEntries(params)).toMatchObject({ from: stationId('Elizabeth'), to: 'ny-penn', mode: 'depart', at: `${nyDate()}T08:00` });
  await page.goto('/');
  await page.goto(shared);
  await results(page);
  await openSearch(page);
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toHaveValue('Elizabeth');
  await expect(page.getByRole('combobox', { name: 'To', exact: true })).toHaveValue('Penn Station');
  await expect(page.getByRole('radio', { name: 'Depart at' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(nyDate());
  await expect(page.getByLabel('Time', { exact: true })).toHaveValue('08:00');
});

test('pin persists on the home page, has a truthful preview, and can be unpinned', async ({ page }) => {
  await page.goto(searchLink(stationId('Elizabeth'), 'ny-penn'));
  await results(page);
  await page.getByRole('button', { name: 'Pin', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pinned', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'RailRouter', exact: true }).click();
  const pins = page.getByRole('region', { name: 'Pinned commutes' });
  await expect(pins).toBeVisible();
  await expect(pins).toContainText('Penn Station');
  await expect(pins).toContainText('from Elizabeth');
  // Late-night runs may legitimately have no train in the two-hour preview window.
  await expect(pins.getByText(/scheduled|No connection found from now|Timetable unavailable/).first()).toBeVisible();
  await expect(pins.getByLabel('Loading next departure')).toHaveCount(0);
  await expect(pins.getByText("Couldn't check right now")).toHaveCount(0);
  await pins.getByRole('button', { name: 'Unpin Elizabeth to Penn Station', exact: true }).click();
  await expect(pins).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Pin a trip from its results', { exact: false })).toBeVisible();
});
