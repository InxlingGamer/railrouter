import {
  test, expect, expandFirst, journeyAt, journeyBar, journeyHeading, journeyView,
  pickStation, results, savedJourney, searchLink, startJourney, stationId, waitForJourneyDay,
} from './helpers';

test('start, view Back, browser back, and the active bar preserve the chosen journey', async ({ page }) => {
  const saved = await startJourney(page);
  await expect(journeyHeading(page)).toBeFocused();
  await journeyView(page).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).not.toHaveURL(/#journey$/);
  await expect(journeyHeading(page)).toHaveCount(0);
  await expect(journeyBar(page)).toBeVisible();
  await expect(journeyBar(page)).toBeFocused();
  await results(page);
  await journeyBar(page).press('Enter');
  await expect(journeyHeading(page)).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/#journey$/);
  await expect(journeyHeading(page)).toHaveCount(0);
  await expect(journeyBar(page)).toBeVisible();
  await journeyBar(page).click();
  await expect(journeyHeading(page)).toBeVisible();
  expect((await savedJourney(page)).id).toBe(saved.id);
});

test('reload restores the view hash and the bar on a shared results URL', async ({ page }) => {
  const saved = await startJourney(page);
  await page.reload();
  await expect(journeyHeading(page)).toBeVisible();
  expect((await savedJourney(page)).itinerary).toEqual(saved.itinerary);
  await journeyView(page).getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).not.toHaveURL(/#journey$/);
  await page.reload();
  await expect(journeyBar(page)).toBeVisible();
  await expect(journeyHeading(page)).toHaveCount(0);
  await results(page);
  expect((await savedJourney(page)).id).toBe(saved.id);
});

for (const visit of ['during', 'early', 'shared'] as const) {
  test(`close and reopen ${visit}: home auto-open respects the window and shared searches`, async ({ page, context }) => {
    const saved = await startJourney(page);
    const now = saved.itinerary.departureMs - (visit === 'early' ? 2 * 3600_000 : 10 * 60_000);
    await page.close();
    const reopened = await context.newPage();
    try {
      await reopened.clock.setFixedTime(now);
      await reopened.goto(visit === 'shared' ? searchLink() : '/');
      if (visit === 'during') {
        await expect(journeyHeading(reopened)).toBeVisible();
        await expect(reopened).toHaveURL(/#journey$/);
      } else {
        await expect(journeyBar(reopened)).toBeVisible();
        await expect(journeyHeading(reopened)).toHaveCount(0);
        await expect(reopened).not.toHaveURL(/#journey$/);
        if (visit === 'shared') await results(reopened);
        else await expect(reopened.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
      }
      expect((await savedJourney(reopened)).id).toBe(saved.id);
      expect((await savedJourney(reopened)).itinerary).toEqual(saved.itinerary);
    } finally { await reopened.close(); }
  });
}

test('a different UI search keeps the bar and saved journey unchanged', async ({ page }) => {
  const saved = await startJourney(page);
  await journeyView(page).getByRole('button', { name: 'Back', exact: true }).click();
  await pickStation(page, 'From', 'Elizabeth');
  await pickStation(page, 'To', 'Penn Station');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await results(page);
  await expect(page).toHaveURL(new RegExp(`from=${stationId('Elizabeth')}&`));
  await expect(page).toHaveURL(/to=ny-penn/);
  await expect(journeyBar(page)).toBeVisible();
  expect((await savedJourney(page)).id).toBe(saved.id);
  expect((await savedJourney(page)).itinerary).toEqual(saved.itinerary);
  await journeyBar(page).click();
  await expect(journeyHeading(page)).toBeVisible();
});

test('starting a different trip requires replace confirmation; Cancel preserves the original', async ({ page }) => {
  const saved = await startJourney(page);
  await page.goto(searchLink(stationId('Elizabeth'), 'ny-penn'));
  const card = await expandFirst(page);
  await card.getByRole('button', { name: 'Start journey', exact: true }).click();
  const confirm = card.getByRole('group', { name: 'Start journey', exact: true });
  await expect(confirm).toContainText('Replace your journey to Bellmore?');
  expect((await savedJourney(page)).id).toBe(saved.id);
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  expect((await savedJourney(page)).itinerary).toEqual(saved.itinerary);
  await card.getByRole('button', { name: 'Start journey', exact: true }).click();
  await confirm.getByRole('button', { name: 'Start journey', exact: true }).click();
  await expect(journeyHeading(page, 'Penn Station')).toBeVisible();
  await expect.poll(async () => (await savedJourney(page)).id).not.toBe(saved.id);
  const replaced = await savedJourney(page);
  expect(replaced.to.id).toBe('ny-penn');
  expect(replaced.itinerary.key).not.toBe(saved.itinerary.key);
  await page.reload();
  await expect(journeyHeading(page, 'Penn Station')).toBeVisible();
  expect((await savedJourney(page)).id).toBe(replaced.id);
});

test('boarded, Undo, missed, and requested alternatives keep progress explicit', async ({ page }) => {
  const saved = await startJourney(page);
  await journeyAt(page, saved.itinerary.departureMs + 1000);
  const view = journeyView(page);
  await expect(view.getByRole('status')).toContainText('Should have left');
  await view.getByRole('button', { name: "I'm on this train", exact: true }).click();
  await expect(view.getByRole('status')).toContainText('On board · due at');
  await expect.poll(async () => (await savedJourney(page)).progress.boarded).toEqual([0]);
  await view.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(view.getByRole('status')).toContainText('Should have left');
  await expect(view.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await view.getByRole('button', { name: 'I missed it', exact: true }).click();
  await expect(view.getByRole('status')).toContainText('Missed · left');
  // The banner comes first, then the Now card's primary action and the footer action.
  const primary = view.getByRole('button', { name: 'Find another way', exact: true }).nth(1);
  await expect(primary).toBeVisible();
  await primary.click();
  const alternatives = view.getByRole('region', { name: /^Other ways from / });
  await expect(alternatives.getByRole('heading', { name: /^Other ways from / })).toBeVisible();
  await expect(alternatives).toHaveAttribute('aria-busy', 'false');
  await expect(alternatives.getByRole('article').first().or(alternatives.getByText(/^No rail connection found from /))).toBeVisible();
  expect((await savedJourney(page)).id).toBe(saved.id);
  await view.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(view.getByRole('status')).toContainText('Should have left');
  expect((await savedJourney(page)).progress.missed).toBeUndefined();
});

test('End journey asks first, Keep it preserves it, and confirmation clears it', async ({ page }) => {
  const saved = await startJourney(page);
  const view = journeyView(page);
  await view.getByRole('button', { name: 'End journey', exact: true }).click();
  const confirm = view.getByRole('group', { name: 'End journey', exact: true });
  await expect(confirm).toContainText('End this journey?');
  await confirm.getByRole('button', { name: 'Keep it', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  expect((await savedJourney(page)).id).toBe(saved.id);
  await view.getByRole('button', { name: 'End journey', exact: true }).click();
  await confirm.getByRole('button', { name: 'End journey', exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('rr-journey'))).toBeNull();
  await expect(journeyHeading(page)).toHaveCount(0);
  await expect(journeyBar(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
  await expect(journeyBar(page)).toHaveCount(0);
});

for (const invalid of ['corrupt JSON', 'unknown version', 'non-rail agency', 'expired'] as const) {
  test(`saved-data recovery: ${invalid} clears the key with a notice and no page errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const saved = await startJourney(page);
    if (invalid === 'expired') {
      await page.clock.setFixedTime(saved.itinerary.arrivalMs + 3 * 3600_000 + 1000);
    } else {
      const raw: unknown = invalid === 'unknown version' ? { ...saved, v: 2 }
        : invalid === 'non-rail agency' ? {
          ...saved, itinerary: { ...saved.itinerary, legs: saved.itinerary.legs.map((leg, i) => i === 0 ? { ...leg, agency: 'bus' } : leg) },
        } : undefined;
      await page.evaluate((value) => localStorage.setItem('rr-journey', value), invalid === 'corrupt JSON' ? '{broken' : JSON.stringify(raw));
    }
    await page.goto('/');
    const notice = invalid === 'expired' ? 'Your journey to Bellmore has ended.' : "Your saved journey couldn't be restored.";
    await expect(page.getByRole('status').filter({ hasText: notice })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('rr-journey'))).toBeNull();
    await expect(journeyBar(page)).toHaveCount(0);
    await expect(journeyHeading(page)).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('the final four minutes offer Arriving and Done clears the journey', async ({ page }) => {
  const saved = await startJourney(page);
  await journeyAt(page, saved.itinerary.arrivalMs - 4 * 60_000);
  await expect(journeyView(page).getByRole('heading', { level: 2, name: /^Arriving / })).toBeVisible();
  await journeyView(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('rr-journey'))).toBeNull();
  await expect(journeyHeading(page)).toHaveCount(0);
  await expect(journeyBar(page)).toHaveCount(0);
});

test('offline home reload restores the saved journey with timetable provenance', async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name.endsWith('-dark'), 'Offline coverage runs in the desktop and mobile light projects');
  const saved = await startJourney(page);
  await journeyAt(page, saved.itinerary.departureMs + 1000);
  await waitForJourneyDay(page);
  // Cache the real home document before disconnecting (the starting URL is a shared search).
  await page.goto('/');
  await expect(journeyHeading(page)).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Offline · scheduled times only.', { exact: true })).toBeVisible();
  await expect(journeyHeading(page)).toBeVisible();
  await expect(journeyView(page).getByText('Offline · timetable time', { exact: true })).toBeVisible();
  await expect(journeyView(page).getByText(/^(?:●\s*)?Live(?: estimate)?(?:\b|$)/)).toHaveCount(0);
  expect((await savedJourney(page)).id).toBe(saved.id);
  expect((await savedJourney(page)).itinerary).toEqual(saved.itinerary);
});
