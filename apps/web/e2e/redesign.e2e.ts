import type { Locator } from '@playwright/test';
import { test, expect, journeyView, openSearch, results, searchLink, startJourney } from './helpers';

// The first button is the card header, including when a mounted timeline is inert.
const header = (card: Locator) => card.getByRole('button').first();
const body = (card: Locator) => card.locator('.rr-expand').first();

test('accordion starts with the first card, switches, and can close every card', async ({ page }) => {
  await page.goto(searchLink());
  const cards = await results(page);
  const first = cards.first();
  const second = cards.nth(1);
  const openHeaders = cards.locator('button[aria-controls][aria-expanded="true"]');
  await expect(openHeaders).toHaveCount(1);
  await expect(header(first)).toHaveAttribute('aria-expanded', 'true');
  await expect(body(first)).toHaveAttribute('id', (await header(first).getAttribute('aria-controls'))!);
  await expect(first.getByRole('list').first()).toBeVisible();

  await header(second).click();
  await expect(openHeaders).toHaveCount(1);
  await expect(header(second)).toHaveAttribute('aria-expanded', 'true');
  await expect(header(first)).toHaveAttribute('aria-expanded', 'false');
  await expect(body(first)).toHaveAttribute('inert', '');
  await expect(body(first)).toHaveAttribute('aria-hidden', 'true');
  // Retained DOM is deliberately absent from the accessibility tree and tab order.
  await expect(body(first).locator('ol > li').first()).toBeAttached();
  await expect(first.getByRole('listitem')).toHaveCount(0);
  await expect(first.getByRole('button', { name: 'Start journey', exact: true })).toHaveCount(0);
  await header(first).focus();
  await page.keyboard.press('Tab');
  await expect(header(second)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(header(first)).toBeFocused();

  await header(second).click();
  await expect(openHeaders).toHaveCount(0);
  await expect(body(second)).toHaveAttribute('inert', '');
  await expect(body(second)).toHaveAttribute('aria-hidden', 'true');
  await expect(second.getByRole('listitem')).toHaveCount(0);
  await header(first).focus();
  await page.keyboard.press('Tab');
  await expect(header(second)).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await body(second).evaluate((el) => el.contains(document.activeElement))).toBe(false);
});

test('opening the second card anchors its top at 390 px with normal motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The suite defaults to reduced motion; this regression must exercise the 700 ms rAF anchor.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(searchLink());
  const cards = await results(page);
  const second = cards.nth(1);
  await expect(header(cards.first())).toHaveAttribute('aria-expanded', 'true');
  await expect(header(second)).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.waitForTimeout(850); // Initial card entrances must finish before measuring.
  // A short result list can't scroll the second card to the top; add room below (layout only, no data).
  await page.evaluate(() => { document.body.style.paddingBottom = '150vh'; });
  const appbar = page.locator('header.rr-appbar');
  const edge = await appbar.evaluate((el) => el.getBoundingClientRect().bottom + 16);
  await second.evaluate((el, top) => {
    window.scrollBy({ top: el.getBoundingClientRect().top - top, behavior: 'instant' });
  }, edge);
  const before = await second.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(before - edge), 'Second header is near the top, clear of the sticky header').toBeLessThanOrEqual(4);
  await header(second).click({ position: { x: 24, y: 24 } });
  await expect(header(second)).toHaveAttribute('aria-expanded', 'true');
  await expect(header(cards.first())).toHaveAttribute('aria-expanded', 'false');
  await page.waitForTimeout(850); // Deliberately exceed both the grid transition and anchor loop.
  const after = await second.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(after - before), 'Tapped card must stay anchored while the earlier body closes').toBeLessThanOrEqual(4);
});

test('second-card map focus uses On map without claiming a current journey step', async ({ page }) => {
  await page.goto(searchLink());
  const cards = await results(page);
  const second = cards.nth(1);
  await header(second).click();
  await second.getByRole('button', { name: 'Show on map', exact: true }).click();
  const map = page.getByRole('complementary', { name: 'Route map' });
  await expect(map).toBeVisible();
  await expect(header(second)).toHaveAttribute('aria-expanded', 'true');
  await expect(header(cards.first())).toHaveAttribute('aria-expanded', 'false');
  await expect(second.getByRole('button', { name: 'On the map', exact: true })).toBeVisible();
  await expect(second.getByRole('button', { name: 'On the map', exact: true })).toBeDisabled();
  // Keep the phone sheet clear of the timeline controls; no basemap response is mocked.
  const collapse = map.getByRole('button', { name: 'Collapse map', exact: true });
  if (await collapse.isVisible()) await collapse.click();
  const focus = second.getByRole('button', { name: /^Show the .+ ride on the map$/ }).first();
  await focus.click();
  await expect(focus).toHaveAttribute('aria-pressed', 'true');
  const step = second.getByRole('listitem').filter({ has: page.getByRole('button', { name: /^Show the .+ ride on the map$/ }) }).first();
  await expect(step.getByText('On map', { exact: true })).toBeVisible();
  await expect(step.getByText('On map', { exact: true })).toHaveAttribute('aria-hidden', 'true');
  await expect(step.getByText('Shown on the map:', { exact: true })).toHaveClass('sr-only');
  await expect(cards.locator('[aria-current]')).toHaveCount(0);
  // Change the focus again after another card was opened: the map itinerary remains card 2.
  await header(cards.first()).click();
  await expect(header(second)).toHaveAttribute('aria-expanded', 'false');
  await header(second).click();
  await expect(focus, 'Closing the mapped card cleared its leg highlight (C36 R5)').toHaveAttribute('aria-pressed', 'false');
  await expect(second.getByText('On map', { exact: true })).toHaveCount(0);
  const changeFocus = second.getByRole('button', { name: /^Show this change at .+ on the map$/ }).first();
  await changeFocus.click();
  await expect(changeFocus).toHaveAttribute('aria-pressed', 'true');
  await expect(focus).toHaveAttribute('aria-pressed', 'false');
  await expect(header(second)).toHaveAttribute('aria-expanded', 'true');
  await expect(header(cards.first())).toHaveAttribute('aria-expanded', 'false');
  await expect(cards.locator('[aria-current]')).toHaveCount(0);
});

test('search is compact at 390 px and always expanded at 1280 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(searchLink());
  await results(page);
  const edit = page.getByRole('button', { name: /^(Edit|Close) search$/ });
  // Located without the Edit button: it is hidden (and so not matched by role) at 1280 px.
  const form = page.locator('form').filter({ has: page.locator('.rr-search-body') });
  const searchBody = form.locator('.rr-search-body');
  const route = form.getByText('Union → Bellmore', { exact: true });
  const when = form.getByText(/^Depart at · /);
  await expect(route).toBeVisible();
  await expect(when).toBeVisible();
  const summaryWhen = await when.innerText();
  await expect(when).toContainText('8:00 AM');
  const hero = page.getByRole('heading', { level: 1, name: 'Every connection, exact to the minute.', exact: true });
  await expect(hero).toHaveCount(1); // sr-only still participates in the accessibility tree.
  await expect(hero).toHaveCSS('position', 'absolute');
  await expect(hero).toHaveCSS('width', '1px');
  await expect(hero).toHaveCSS('height', '1px');
  await expect(edit).toHaveAttribute('aria-expanded', 'false');
  await expect(edit).toHaveText('Edit');
  await expect(page.getByRole('button', { name: 'Edit search', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(searchBody).toHaveAttribute('id', (await edit.getAttribute('aria-controls'))!);
  await expect(searchBody).toHaveAttribute('inert', '');
  await expect(searchBody).toHaveAttribute('aria-hidden', 'true');
  await expect(form.getByRole('combobox')).toHaveCount(0);
  await openSearch(page);
  await expect(edit).toHaveText('Close');
  await expect(page.getByRole('button', { name: 'Close search', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(searchBody).toHaveAttribute('aria-hidden', 'false');
  await page.getByRole('combobox', { name: 'From', exact: true }).press('Escape');
  await expect(edit).toHaveAttribute('aria-expanded', 'false');
  await expect(edit).toBeFocused();

  await openSearch(page);
  await page.getByLabel('Time', { exact: true }).fill('08:15');
  // Summary belongs to the shown result, even while the unsent fields have changed.
  await expect(when).toHaveText(summaryWhen);
  await page.getByRole('button', { name: 'Search', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/at=[^&]*T08%3A15/);
  await results(page);
  await expect(edit).toHaveAttribute('aria-expanded', 'false');
  await expect(edit, 'Focus returns to Edit after a search from the expanded form (C36 R6)').toBeFocused();
  await expect(when).toContainText('8:15 AM');
  await expect(searchBody).toHaveAttribute('inert', '');

  // Resize the collapsed state: CSS and the breakpoint listener must both restore the form.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(edit).toBeHidden();
  await expect(route).toBeHidden();
  await expect(when).toBeHidden();
  await expect(searchBody).toHaveAttribute('aria-hidden', 'false');
  await expect(searchBody).not.toHaveAttribute('inert', '');
  await openSearch(page);
  await expect(hero).not.toHaveCSS('position', 'absolute');
  await page.getByLabel('Time', { exact: true }).fill('08:00');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/at=[^&]*T08%3A00/);
  await results(page);
  await expect(page.getByRole('combobox', { name: 'From', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'To', exact: true })).toBeVisible();
  await expect(edit).toBeHidden();
});

test('header scrolls away, nothing sticks to the top edge, and a focused card action clears it', async ({ page }) => {
  await page.goto(searchLink());
  const first = (await results(page)).first();
  const appbar = page.locator('header.rr-appbar');
  await expect(appbar).toHaveCSS('position', 'static');
  await page.evaluate(() => window.scrollBy({ top: 350, behavior: 'instant' }));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await appbar.evaluate((el) => el.getBoundingClientRect().bottom), 'Header scrolls with the page').toBeLessThan(0);
  // iOS Safari paints a solid status-bar strip over any fixed/sticky full-width element at the top
  // edge; with none, the page shows behind the status bar / Dynamic Island (ADR-010 amendment 2).
  const pinned = await page.evaluate(() => document.elementsFromPoint(innerWidth / 2, 4)
    .filter((el) => el !== document.documentElement && el !== document.body)
    .filter((el) => ['fixed', 'sticky'].includes(getComputedStyle(el).position)).map((el) => el.className.toString()));
  expect(pinned, 'No fixed or sticky element at the top edge').toEqual([]);
  await header(first).focus();
  await page.keyboard.press('Tab');
  const action = first.getByRole('button', { name: 'Start journey', exact: true });
  await expect(action).toBeFocused();
  // Align the focused control to the top using the document's real scroll padding (12 px + top inset).
  await action.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const top = await action.evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(11);
  expect(top, 'Focused action is tested near the top edge').toBeLessThanOrEqual(32);
});

test('journey marks the current step and keeps named actions in normal document flow', async ({ page }) => {
  await startJourney(page);
  const view = journeyView(page);
  await expect(view).toHaveClass(/rr-enter-fwd/);
  const current = view.locator('[aria-current="step"]');
  await expect(current).toHaveCount(1);
  await expect(current.getByText('Now', { exact: true })).toBeVisible();
  await expect(current.getByText('Now', { exact: true })).toHaveAttribute('aria-hidden', 'true');
  await expect(current.getByText('Current step:', { exact: true })).toHaveClass('sr-only');
  await expect(current.locator('.rr-rail-draw')).toHaveCSS('width', '6px');
  await expect(current.locator('.rr-rail-draw')).not.toHaveCSS('box-shadow', 'none');
  for (const name of ['Undo', 'Find another way', 'Show on map', 'End journey']) {
    await expect(view.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(view.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect(view.getByRole('button', { name: "I'm on this train", exact: true })).toHaveCount(1);
  const floating = await view.evaluate((root) => [root, ...Array.from(root.querySelectorAll('*'))]
    .filter((el) => ['fixed', 'sticky'].includes(getComputedStyle(el).position))
    .map((el) => ({ tag: el.tagName, text: el.textContent?.trim().slice(0, 100) })));
  expect(floating, 'Journey content and actions must not form a fixed/sticky bottom bar').toEqual([]);
});

test('reduced motion opens a card instantly without reveal animations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(searchLink());
  const cards = await results(page);
  const second = cards.nth(1);
  await header(second).click();
  await expect(header(second)).toHaveAttribute('aria-expanded', 'true');
  await expect(header(cards.first())).toHaveAttribute('aria-expanded', 'false');
  await expect(body(second)).toHaveClass(/is-open/);
  await expect(second.getByRole('list').first()).toBeVisible();
  await expect(body(second)).not.toHaveAttribute('inert', '');
  const motion = await body(second).evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      duration: style.transitionDuration,
      delay: style.transitionDelay,
      active: el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running' || a.pending).length,
    };
  });
  const seconds = (value: string) => value.split(',').map((v) => parseFloat(v) * (v.trim().endsWith('ms') ? 0.001 : 1));
  expect(Math.max(...seconds(motion.duration))).toBeLessThanOrEqual(0.001);
  expect(Math.max(...seconds(motion.delay))).toBeLessThanOrEqual(0.001);
  expect(motion.active).toBe(0);
  const reveals = second.locator('.rr-rv, .rr-rail-draw');
  expect(await reveals.count()).toBeGreaterThan(0);
  for (const el of await reveals.all()) {
    await expect(el).toHaveCSS('animation-name', 'none');
    expect(Math.max(...seconds(await el.evaluate((node) => getComputedStyle(node).transitionDuration)))).toBeLessThanOrEqual(0.001);
  }
  await expect(second.locator('.rr-rv').first()).toHaveCSS('opacity', '1');
});

test('alert clamp and expanded-alert axe coverage need real agency alerts', async () => {
  test.skip(true, 'Relay is blocked and built timetable results contain no live alerts; no component harness exists. Real alerts are checked by hand.');
});

test('reduced motion keeps the tapped card in place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(searchLink());
  const cards = await results(page);
  const second = cards.nth(1);
  await expect(header(cards.first())).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => { document.body.style.paddingBottom = '150vh'; });
  const edge = await page.locator('header.rr-appbar').evaluate((el) => el.getBoundingClientRect().bottom + 16);
  await second.evaluate((el, top) => window.scrollBy({ top: el.getBoundingClientRect().top - top, behavior: 'instant' }), edge);
  const before = await second.evaluate((el) => el.getBoundingClientRect().top);
  await header(second).click({ position: { x: 24, y: 24 } });
  await expect(header(second)).toHaveAttribute('aria-expanded', 'true');
  const after = await second.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(after - before), 'Instant collapse above must not move the tapped card (C36 R4)').toBeLessThanOrEqual(4);
  await expect(page.locator('header.rr-appbar'), 'Header scrolls with the page (no sticky glass)').toHaveCSS('position', 'static');
});
