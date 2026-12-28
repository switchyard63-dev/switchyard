import { expect, test } from './mock-app';
import { messageBox, openTask, place, said } from './steps';

// Writing to the agent. The rules of the command menu are in slash-menu.spec.ts, and the size of the box while typing in keyboard.spec.ts.

test.use({ viewport: { width: 1500, height: 900 } });
test.beforeEach(({ page }) => page.goto('/'));

test('the message box is one line again as soon as a long message is sent', async ({ page }) => {
  await openTask(page, 'Fix footer');
  const box = messageBox(page);
  const height = async () => (await place(box)).height;
  const line = await height();
  await box.fill(Array.from({ length: 8 }, (_, i) => `line ${i}`).join('\n'));
  await expect.poll(height).toBeGreaterThan(line + 60);
  await box.press('Enter');
  await expect(box).toHaveValue('');
  await expect.poll(height).toBeLessThanOrEqual(line + 2);
});

test('commands are offered and queued while the agent is working', async ({ page }) => {
  await openTask(page, 'Add login');
  const box = messageBox(page);
  await expect(box).toHaveAttribute('placeholder', /working/i);
  const offered = page.getByRole('listbox', { name: 'Commands' }).getByRole('option');
  await box.fill('/');
  for (const name of ['/compact', '/review', '/init']) await expect(offered.filter({ hasText: name })).toHaveCount(1);
  await box.fill('/comp');
  await expect(offered).toHaveCount(1);
  await box.press('Tab');
  await expect(box).toHaveValue('/compact ');
  await box.press('Enter');
  await expect(box).toHaveValue('');

  // Typed in full, so Enter sends it and does not complete it again.
  await box.fill('/review');
  await expect(offered).toHaveCount(1);
  await box.press('Enter');
  const queued = page.getByRole('list', { name: 'Queued messages' }).getByRole('listitem');
  await expect(queued).toContainText(['/compact', '/review']);
  await expect(queued).toHaveCount(2);
});

test('/clear waits until the agent is ready, and is not sent as a message', async ({ page }) => {
  await openTask(page, 'Add login');
  await messageBox(page).fill('/clear');
  await messageBox(page).press('Enter');
  const queued = page.getByRole('list', { name: 'Queued messages' }).getByRole('listitem');
  await expect(queued).toContainText(['/clear']);
  await queued.getByRole('button', { name: 'Send now' }).click();
  await expect(queued).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  await expect(said(page).filter({ hasText: '/clear' })).toHaveCount(0);
});
