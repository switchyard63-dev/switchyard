import { expect, test } from './mock-app';

// A dialog once cancelled every mouse press inside it. Clicking a box did not focus it, and no drop-down list opened.
test('the mouse works on the fields of a dialog', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Repo options', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Repo options' });
  const branch = dialog.getByRole('combobox', { name: 'Base branch' });
  await page.evaluate(() =>
    window.addEventListener('mousedown', (event) => {
      (window as unknown as { pressed: string }).pressed = (event.target as Element).tagName;
    }),
  );

  await branch.click();
  await expect(branch).toBeFocused();
  // A drop-down opens on mousedown, which a cancelled pointer press never sends.
  expect(await page.evaluate(() => (window as unknown as { pressed: string }).pressed)).toBe('SELECT');

  await page.keyboard.press('Escape');
  const words = dialog.getByRole('textbox').first();
  await words.click();
  await expect(words).toBeFocused();
});
