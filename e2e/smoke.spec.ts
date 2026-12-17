import { expect, test } from '@playwright/test';

test('smoke: 未登录访问根路径进入登录页', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/login/);
  await expect(page.getByTestId('login-username')).toBeVisible();
  await expect(page.getByTestId('login-password')).toBeVisible();
  await expect(page.getByTestId('login-submit')).toBeVisible();
  await expect(page.locator('body')).toContainText('热量PK');
  const html = await page.content();
  expect(html).not.toContain('豆包');
});
