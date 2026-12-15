import assert from 'node:assert/strict';
import { waitForAppState } from './wait-for-app-state.mjs';

// Read-only connected check. Never activate a light, scene, or range input.
export async function checkInstalledHueControls(page, capture) {
  await page.evaluate(() => window.wallTouch.navigate('home-control'));
  await page.locator('[data-active-module="home-control"]').waitFor();
  await waitForAppState(page, async () => {
    const snapshot = await window.wallTouch.getSnapshot();
    return snapshot.activeRoute === 'home-control' && snapshot.connections.hue.state === 'live' && snapshot.smartHome.lights.length > 0;
  }, undefined, { timeout: 30000, label: 'connected Hue inventory' });
  const before = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).smartHome);
  const view = page.locator('.home-control-view');
  await view.getByRole('heading', { name: 'Mood lighting', exact: true }).waitFor();
  const moodRoom = view.getByLabel('Mood room or zone', { exact: true });
  const firstGroup = [...before.rooms, ...before.zones].find(group => group.lightIds.some(id => before.lights.some(light => light.id === id && light.reachable)));
  if (firstGroup) {
    await moodRoom.selectOption(firstGroup.id);
    assert(await view.getByRole('button', { name: 'Apply mood', exact: true }).isEnabled(), 'Live selected room should expose mood application');
  }
  await page.waitForFunction(counts =>
    document.querySelectorAll('.home-light-row').length === counts.lights &&
    document.querySelectorAll('.home-group-tile').length === counts.groups &&
    document.querySelectorAll('.home-scene-action').length === counts.scenes,
  { lights: before.lights.length, groups: before.rooms.length + before.zones.length, scenes: before.scenes.length });
  assert(await view.locator('.home-all-off').isEnabled(), 'Connected All off must be available');
  const controls = await view.locator('button, input[type="range"]').evaluateAll(nodes => nodes.map(node => {
    const box = node.getBoundingClientRect();
    return { width: box.width, height: box.height };
  }));
  assert(controls.length > 0);
  for (const box of controls) assert(box.width >= 72 && box.height >= 72, `Hue control too small: ${box.width}x${box.height}`);
  const overflow = await view.evaluate(node => node.scrollWidth > node.clientWidth + 1);
  assert(!overflow, 'Hue controls must not overflow horizontally');
  await capture('installed-hue-controls-top.png');
  const last = before.scenes.length ? view.locator('.home-scene-action').last() : view.locator('.home-light-toggle').last();
  await last.scrollIntoViewIfNeeded();
  const bottomReachable = await last.evaluate(node => {
    const box = node.getBoundingClientRect();
    const dock = document.querySelector('.portrait-dock-shell')?.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= (dock?.top ?? innerHeight) + 1;
  });
  assert(bottomReachable, 'Last Hue control must be reachable above the dock');
  await capture('installed-hue-controls-bottom.png');
  const after = await page.evaluate(async () => (await window.wallTouch.getSnapshot()).smartHome);
  assert.deepEqual(after.recentCommands, before.recentCommands, 'Read-only check must not send Hue commands');
  const roomCovered = new Set(before.rooms.filter(room => room.groupedLightId).flatMap(room => room.lightIds));
  await page.evaluate(() => window.wallTouch.navigate('today'));
  await page.locator('[data-active-module="today"]').waitFor();
  return {
    lights: before.lights.length, rooms: before.rooms.length, zones: before.zones.length,
    zoneLightCounts: before.zones.map(zone => zone.lightIds.length),
    scenes: before.scenes.length, lightsOutsideControllableRooms: before.lights.filter(light => !roomCovered.has(light.id)).length,
    checkedControls: controls.length, minimumTouchTarget72px: true, bottomReachable,
    commandsSent: 0, physicalAllOffTested: false, moodPanelVisible: true, moodTargetSelectable: Boolean(firstGroup), physicalMoodTested: false
  };
}
