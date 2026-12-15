import assert from 'node:assert/strict';
import { waitForAppState } from './wait-for-app-state.mjs';

export async function checkInstalledUpgrades(page, capture, { portfolioOnly = false } = {}) {
  const result = {};
  const route = async id => {
    await page.evaluate(id => window.wallTouch.navigate(id), id);
    await page.locator(`[data-active-module="${id}"]`).waitFor();
    await waitForAppState(page, async id => (await window.wallTouch.getSnapshot()).activeRoute === id, id, { label: `active ${id} route` });
  };
  if (!portfolioOnly) {
  await route('calendar');
  await page.getByRole('region', { name: 'Month calendar' }).waitFor().catch(() => page.locator('.calendar-month').waitFor());
  await page.getByRole('button', { name: 'Next month' }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
  assert.equal(await page.locator('.calendar-month-day').count(), 42);
  const monthLabel = await page.locator('.calendar-month-navigation h2').innerText();
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.waitForFunction(before => document.querySelector('.calendar-month-navigation h2')?.textContent !== before, monthLabel);
  await page.getByRole('button', { name: 'Previous month' }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
  await page.getByRole('button', { name: 'Previous month' }).click();
  await page.getByRole('button', { name: 'Add event', exact: true }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
  await capture('upgrades-calendar-month.png');
  result.calendarGrid = true;
  }

  if (portfolioOnly) {
    await route('today');
    const picker = page.getByRole('combobox', { name: 'Home portfolio graph' });
    await picker.waitFor();
    const choices = await picker.locator('option').evaluateAll(options => options.map(option => option.value));
    const stocks = choices.filter(value => value !== 'allocation');
    assert(stocks.length > 1, 'Connected Home should expose multiple real stock graphs');
    await picker.selectOption(stocks[1]);
    await page.getByRole('img', { name: new RegExp(`^${stocks[1]} · Stock price ·`) }).waitFor();
    assert.equal(await page.locator('.today-portfolio-history-axis span').count(), 2);
    assert.equal(await page.locator('.today-portfolio-history-dates time').count(), 2);
    assert.equal(await page.locator('[data-active-module="today"]').count(), 1);
    await capture('portfolio-home-stock-graph.png');
    await picker.selectOption('allocation');
    await page.getByRole('img', { name: /^Asset allocation:/ }).waitFor();
    await capture('portfolio-home-allocation-graph.png');
    await picker.selectOption(stocks[0]);
    await page.getByRole('img', { name: new RegExp(`^${stocks[0]} · Stock price ·`) }).waitFor();
    result.homeGraphs = { stockChoices: stocks.length, stockSwitch: true, allocationSwitch: true, priceAndDateScales: true, stayedOnHome: true };
    const openCharts = page.getByRole('button', { name: 'Open portfolio', exact: true });
    await openCharts.waitFor();
    assert.equal(await openCharts.innerText(), 'Charts');
    await openCharts.click();
    await page.locator('[data-active-module="robinhood"]').waitFor();
    await waitForAppState(page, async () => (await window.wallTouch.getSnapshot()).activeRoute === 'robinhood', undefined, { label: 'Home Charts opens portfolio' });
  } else await route('robinhood');
  await page.getByRole('heading', { name: 'Equity holdings', exact: true }).waitFor();
  const graphNavigation = page.getByRole('navigation', { name: 'Portfolio graphs', exact: true });
  await graphNavigation.waitFor();
  const graphJumps = [];
  for (const name of ['Allocation', 'Gain & loss', 'Price history']) {
    const button = graphNavigation.getByRole('button', { name, exact: true });
    await button.click();
    const targetId = await button.getAttribute('aria-controls');
    await page.waitForFunction(id => {
      const target = document.getElementById(id);
      const rect = target?.getBoundingClientRect();
      return document.activeElement === target && rect && rect.top >= 0 && rect.top < innerHeight / 2;
    }, targetId);
    const bounds = await button.boundingBox();
    assert(bounds && bounds.height >= 72, 'Graph navigation must remain touch-sized');
    graphJumps.push(name);
  }
  result.graphNavigation = { jumps: graphJumps, focusFollowsGraph: true };
  await page.getByRole('button', { name: 'Refresh portfolio', exact: true }).and(page.locator(':enabled')).click();
  await page.waitForFunction(() => Number(document.querySelector('.portfolio-price-plot')?.getAttribute('data-point-count')) >= 2, undefined, { timeout: 45000 });
  await page.getByRole('button', { name: 'Refresh portfolio', exact: true }).and(page.locator(':enabled')).waitFor({ timeout: 45000 });
  const expectedHoldings = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).today.portfolio?.holdings?.length);
  await page.waitForFunction(expected => { const count = document.querySelector('.portfolio-chart-selector select')?.options.length; return Number.isInteger(count) && count > 1 && count === expected; }, expectedHoldings);
  const pricePlot = page.locator('.portfolio-price-plot');
  await pricePlot.waitFor();
  assert(Number(await pricePlot.getAttribute('data-point-count')) >= 2);
  const quoteComparison = await page.evaluate(async () => {
    const snapshot = await window.wallTouch.getSnapshot();
    const symbol = document.querySelector('.portfolio-chart-selector select').value;
    const holding = snapshot.today.portfolio.holdings.find(item => item.symbol === symbol);
    const money = new Intl.NumberFormat(snapshot.today.locale, { style: 'currency', currency: snapshot.today.portfolio.currency });
    const quote = document.querySelector('.portfolio-price-quote');
    const close = document.querySelector('.portfolio-history-close');
    return { quoteMatches: quote?.querySelector('strong')?.textContent === money.format(holding.price),
      closeMatches: close?.querySelector('strong')?.textContent === money.format(holding.priceHistory.at(-1).value),
      closeHasDate: Boolean(close?.querySelector('time')?.dateTime), separateValues: quote !== close,
      valuesCoherent: snapshot.today.portfolio.holdings.every(item => item.price === null || item.value === null || Math.abs(item.price * item.quantity - item.value) < .01) };
  });
  assert(Object.values(quoteComparison).every(Boolean), 'Reported quotes and dated chart closes must stay separate and holdings must be internally consistent');
  result.quoteComparison = quoteComparison;
  const labelClearance = await page.locator('.portfolio-price-chart-frame').evaluate(frame => {
    const plot = frame.querySelector('.portfolio-price-plot').getBoundingClientRect();
    const axis = frame.querySelector('.portfolio-price-axis').getBoundingClientRect();
    return axis.left - plot.right;
  });
  assert(labelClearance >= 8, 'Price labels must not collide with the plotted line');
  result.priceLabelClearance = labelClearance;
  await page.getByRole('button', { name: '1Y', exact: true }).click();
  await page.getByRole('button', { name: '1Y', exact: true }).and(page.locator('[aria-pressed="true"]')).waitFor();
  const yearPoints = Number(await pricePlot.getAttribute('data-point-count'));
  await page.getByRole('button', { name: '1W', exact: true }).click();
  await page.waitForFunction(yearCount => Number(document.querySelector('.portfolio-price-plot')?.getAttribute('data-point-count')) < yearCount, yearPoints);
  const slider = page.getByRole('slider', { name: 'Inspect price date' });
  await slider.focus();
  await slider.press('Home');
  assert.equal(await slider.inputValue(), '0');
  await page.getByRole('button', { name: '1M', exact: true }).click();
  assert(await page.getByRole('button', { name: 'All', exact: true }).isVisible(), 'All reported history must be available');
  const symbols = await page.locator('.portfolio-chart-selector select').evaluate(select => [...select.options].map(option => option.value));
  console.log('Chart selection diagnostic', JSON.stringify({ options: symbols.length, rows: await page.locator('.portfolio-holdings tbody tr').count(), snapshotHoldings: await page.evaluate(async () => (await window.wallTouch.getSnapshot()).today.portfolio?.holdings?.length) }));
  assert(symbols.length > 1, 'Connected verification expects multiple holdings to exercise chart selection');
  if (symbols.length > 1) {
    await page.locator('.portfolio-chart-selector select').selectOption(symbols[1]);
    await page.getByRole('region', { name: `${symbols[1]} stock chart`, exact: true }).waitFor();
    await page.locator('.portfolio-chart-selector select').selectOption(symbols[0]);
  }
  await page.getByRole('button', { name: 'Stocks & ETFs', exact: true }).click();
  await page.getByRole('img', { name: /Stock allocation:/ }).waitFor();
  await page.getByRole('button', { name: 'Asset mix', exact: true }).click();
  await page.getByRole('img', { name: /Asset mix:/ }).waitFor();
  result.portfolioCharts = { realHistory: true, yearPoints, changedRange: true, inspectedDate: true, switchedHolding: symbols.length > 1, allocationViews: true };
  await page.locator('.portfolio-chart-region').scrollIntoViewIfNeeded();
  await capture('upgrades-portfolio-holdings.png');
  const movers = page.getByRole('region', { name: 'Holdings gain and loss', exact: true });
  await movers.waitFor();
  const holdings = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).today.portfolio.holdings);
  const daily = holdings.filter(item => item.dayChange !== null);
  assert.equal(await movers.locator('li').count(), Math.min(6, daily.length));
  if (daily.length > 6) {
    await movers.getByRole('button', { name: `Show all ${daily.length} holdings`, exact: true }).click();
    await page.waitForFunction(count => document.querySelectorAll('.portfolio-movers-list li').length === count, daily.length);
  }
  await movers.getByRole('button', { name: 'Unrealized', exact: true }).click();
  await movers.getByRole('button', { name: 'Unrealized', exact: true }).and(page.locator('[aria-pressed="true"]')).waitFor();
  const returns = holdings.filter(item => item.totalChange !== null).sort((a, b) => Math.abs(b.totalChange) - Math.abs(a.totalChange) || a.symbol.localeCompare(b.symbol));
  const plottedReturns = daily.length > 6 ? returns : returns.slice(0, 6);
  await page.waitForFunction(count => document.querySelectorAll('.portfolio-movers-list li').length === count, plottedReturns.length);
  const maximum = Math.max(...returns.map(item => Math.abs(item.totalChange)), 0);
  const rowData = await movers.locator('.portfolio-mover-row').evaluateAll(buttons => buttons.map(button => {
    const bar = button.querySelector('.portfolio-mover-bar');
    return { symbol: button.querySelector('strong').textContent, left: parseFloat(bar.style.left), width: parseFloat(bar.style.width), direction: bar.dataset.direction, height: button.getBoundingClientRect().height };
  }));
  assert.deepEqual(rowData.map(row => row.symbol), plottedReturns.map(row => row.symbol));
  for (const [index, row] of rowData.entries()) {
    const value = plottedReturns[index].totalChange;
    const width = maximum > 0 ? Math.abs(value) / maximum * 50 : 0;
    assert(Math.abs(row.width - width) < .001 && Math.abs(row.left - (value < 0 ? 50 - width : 50)) < .001, 'Gain/loss bars must share a real-data zero scale');
    assert(row.height >= 72, 'Holdings comparison rows must remain wall-touch sized');
  }
  assert.equal(await movers.evaluate(element => element.scrollWidth > element.clientWidth + 1), false, 'Comparison must not overflow horizontally');
  await movers.scrollIntoViewIfNeeded();
  await capture('upgrades-portfolio-gain-loss.png');
  const target = plottedReturns.find(item => item.symbol !== symbols[0]);
  assert(target, 'Connected holdings must support a comparison-to-chart tap');
  await movers.locator('.portfolio-mover-row').filter({ has: page.locator('strong', { hasText: new RegExp(`^${target.symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).click();
  await page.getByRole('region', { name: `${target.symbol} stock chart`, exact: true }).waitFor();
  assert.equal(await page.locator('.portfolio-chart-selector select').inputValue(), target.symbol);
  result.portfolioCharts.gainLoss = { dailyRows: daily.length, unrealizedRows: returns.length, expandedAll: daily.length > 6, signedScale: true, tapOpenedStockChart: true };
  result.holdings = await page.evaluate(async () => { const p = (await window.wallTouch.getSnapshot()).today.portfolio; const h = p?.holdings ?? []; return { state: p?.holdingsState ?? 'unavailable', count: h.length, prices: h.filter(item => item.price !== null).length, values: h.filter(item => item.value !== null).length, dailyGains: h.filter(item => item.dayChange !== null).length, unrealizedGains: h.filter(item => item.totalChange !== null).length }; });
  if (portfolioOnly) { await route('today'); return result; }

  await route('recipes');
  await page.getByLabel('Sort recipes').selectOption('time');
  await page.getByLabel('Under 30 minutes').check();
  await page.getByLabel('Search recipes or ingredients').fill('chicken');
  await capture('upgrades-recipes-filter.png');
  await page.getByLabel('Search recipes or ingredients').fill('');
  await page.getByLabel('Under 30 minutes').uncheck();
  await page.getByLabel('Sort recipes').selectOption('ingredients');
  result.recipeControls = true;

  await route('chatgpt');
  await page.getByRole('heading', { name: 'Ask AI', exact: true }).waitFor();
  await page.getByLabel('Your message').and(page.locator(':enabled')).waitFor();
  await page.getByLabel('Your message').fill('What can I make for dinner?');
  const ai = await page.evaluate(() => window.wallTouch.getAskAi());
  if (!ai.configured) assert(await page.getByRole('button', { name: 'Send message', exact: true }).isDisabled());
  await capture('upgrades-ask-ai.png');
  result.askAi = { configured: ai.configured, sentMessages: 0 };

  await route('today');
  const original = await page.evaluate(() => window.wallTouch.getHomeWidgets());
  await page.getByRole('button', { name: 'Edit Home', exact: true }).and(page.locator(':enabled')).click();
  await page.getByRole('button', { name: 'Reset arrangement', exact: true }).click();
  const clockCard = page.locator('[data-home-widget="clock"]');
  const weatherCard = page.locator('[data-home-widget="weather"]');
  const dragClock = page.getByRole('button', { name: 'Drag Clock & date', exact: true });
  await dragClock.scrollIntoViewIfNeeded();
  const [clockRect, weatherRect, handleRect] = await Promise.all([clockCard.boundingBox(), weatherCard.boundingBox(), dragClock.boundingBox()]);
  assert(clockRect && weatherRect && handleRect);
  const start = { x: handleRect.x + handleRect.width / 2, y: handleRect.y + handleRect.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + weatherRect.x + weatherRect.width / 2 - clockRect.x - clockRect.width / 2, start.y, { steps: 12 });
  await page.waitForFunction(() => Boolean(document.querySelector('[data-home-widget="clock"]')?.style.transform));
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-home-widget]')?.getAttribute('data-home-widget') === 'weather');
  await page.getByRole('button', { name: 'Select Clock & date widget', exact: true }).click();
  const resizeClock = page.getByRole('button', { name: 'Resize Clock & date', exact: true });
  await resizeClock.scrollIntoViewIfNeeded();
  const resizeRect = await resizeClock.boundingBox();
  assert(resizeRect);
  const row = await page.locator('.home-widget-grid').evaluate(node => parseFloat(getComputedStyle(node).gridAutoRows));
  await page.mouse.move(resizeRect.x + resizeRect.width / 2, resizeRect.y + resizeRect.height / 2);
  await page.mouse.down();
  await page.mouse.move(resizeRect.x + resizeRect.width / 2, resizeRect.y + resizeRect.height / 2 + row, { steps: 10 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('[data-home-widget="clock"]')?.getAttribute('data-widget-height') === '4');
  await page.getByRole('button', { name: 'Select Tasks widget', exact: true }).click();
  await page.getByRole('button', { name: 'Full width', exact: true }).click();
  assert.equal(await page.locator('[data-home-widget="tasks"]').getAttribute('data-widget-width'), '4');
  await page.getByRole('button', { name: 'Hide widget', exact: true }).click();
  await page.getByRole('button', { name: 'Add Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Half width', exact: true }).click();
  await page.getByRole('button', { name: 'Move later', exact: true }).click();
  await capture('upgrades-widget-editor.png');
  await page.getByRole('button', { name: 'Save layout', exact: true }).click();
  await page.getByText('Layout saved', { exact: true }).waitFor();
  const saved = await page.evaluate(() => window.wallTouch.getHomeWidgets());
  assert(saved.customized);
  assert(saved.revision > original.revision);
  await capture('upgrades-custom-home.png');
  // Reload the real renderer and read the persisted main-process layout, not a mock.
  await page.reload();
  await page.locator('.home-widget-grid').waitFor();
  assert.deepEqual(await page.evaluate(() => window.wallTouch.getHomeWidgets()), saved);
  // Reload re-arms WallTouch's intentional first-contact wake guard.
  // A neutral clock contact consumes it without triggering an app action.
  await page.locator('[data-home-widget="clock"] time').click();
  await page.getByRole('button', { name: 'Edit Home', exact: true }).click();
  await page.getByRole('region', { name: 'Edit Home widgets', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Select Tasks widget', exact: true }).click();
  await page.getByRole('button', { name: 'Hide widget', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel editing', exact: true }).click();
  assert.equal(await page.locator('[data-home-widget="tasks"]').count(), 1);
  await page.getByRole('button', { name: 'Open Calendar', exact: true }).click();
  await page.locator('[data-active-module="calendar"]').waitFor();
  result.widgets = { dragged: true, resizedByHandle: true, saved: true, restoredAfterReload: true, cancelPreserved: true, expandsCalendar: true };
  await route('today');
  // Leave the disposable preview in the reference-aligned default arrangement.
  await page.getByRole('button', { name: 'Edit Home', exact: true }).click();
  await page.getByRole('button', { name: 'Reset arrangement', exact: true }).click();
  await page.getByRole('button', { name: 'Save layout', exact: true }).click();
  await page.getByText('Layout saved', { exact: true }).waitFor();
  await capture('upgrades-home-default.png');
  return result;
}
