import {createRequire} from 'node:module';
import assert from 'node:assert/strict';

const {chromium} = createRequire(import.meta.url)(process.env.ANNOTAFLOW_PLAYWRIGHT_MODULE);
const base = process.argv[2];
const browser = await chromium.launch({headless: true, executablePath: process.env.ANNOTAFLOW_BROWSER_EXECUTABLE || undefined});
const pages = [];
async function open(url) {
  const page = await browser.newPage();
  page.setDefaultTimeout(13000);
  pages.push(page);
  page.on('pageerror', error => console.error(error.message));
  page.on('response', response => {
    if (response.status() >= 400) console.error(response.status(), new URL(response.url()).pathname);
  });
  await page.goto(url);
  await page.locator('#login-form').waitFor();
  return page;
}
try {
  const host = await open(base + '/#host=' + process.env.ONLINE_TEST_KEY);
  await host.fill('[name=username]', 'owner');
  await host.fill('[name=password]', 'Test-Pass!47');
  await host.click('#login-form [type=submit]');
  await host.waitForSelector('#sidebar');
  await host.goto(base + '/#members');
  await host.click('[data-action="members:invite"]');
  const form = host.locator('form[data-submit="members:invite"]');
  await form.locator('[name=email]').fill('student@example.test');
  const send = form.locator('[name=send_email]');
  const submit = form.locator('[type=submit]');
  const smtp = process.env.TEST_SMTP === '1';
  if (smtp) {
    assert.ok(await send.isChecked());
    assert.match(await submit.innerText(), /Gửi lời mời|Send invitation/);
    await send.uncheck();
    assert.match(await submit.innerText(), /Chỉ tạo liên kết|Create link only/);
    await send.check();
  } else {
    assert.equal(await send.count(), 0);
    assert.match(await form.innerText(), /CONFIG_EMAIL.bat/);
  }
  const delivery = host.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/studio/invite'));
  await form.locator('[type=submit]').click();
  const invitation = await (await delivery).json();
  assert.equal(invitation.email_sent, smtp);
  if (smtp) {
    await host.getByRole('dialog', {name:/Đã gửi lời mời|Invitation sent/}).waitFor();
    assert.equal(await host.locator('#invite-link').isVisible(), false);
    await host.locator('#modal-root summary').click();
  }
  const url = await host.inputValue('#invite-link');
  assert.ok(url.startsWith(base + '/#invite='));
  const guest = await open(url);
  await guest.click('.auth-mode-switch a[href="#register"]');
  const values = {first_name:'Thành viên', email:'student@example.test', username:'guest',
                  password:'New!Letter73-Pass', password_confirm:'New!Letter73-Pass'};
  for (const [name, value] of Object.entries(values)) await guest.fill('#register-form [name=' + name + ']', value);
  const accepted = guest.waitForResponse(r => r.url().endsWith('/api/studio/accept-invite'));
  await guest.click('#register-form [type=submit]');
  assert.equal((await accepted).status(), 200);
  await guest.waitForSelector('#sidebar');
  await host.reload();
  await host.locator('.member-card').filter({hasText:'@guest'}).waitFor();
} catch (error) {
  for (const page of pages) console.error((await page.locator('body').innerText()).slice(0, 480));
  throw error;
} finally {
  await browser.close();
}
