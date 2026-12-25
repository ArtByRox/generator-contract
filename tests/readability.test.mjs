import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage, unreadable, PHONE, DESKTOP } from './helpers.mjs';

let server, browser;

before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await server?.close(); });

for (const [name, device] of [['telefon', PHONE], ['calculator', DESKTOP]]) {
  test(`tot textul se poate citi (${name}): pe fiecare pas, cu mesaje de eroare, și în contract`, async () => {
    const { context, page } = await openPage(browser, server.url, device);
    const check = async (where) => { await page.waitForTimeout(500); assert.deepEqual(await unreadable(page), [], where); };
    await check('pasul 1');
    await page.click('#sec-1 .btn-next');
    await check('pasul 1 cu erori');
    await page.fill('#f-nume', 'Ana Popescu');
    await page.fill('#c-nume', 'Firma SRL');
    await page.click('#sec-1 .btn-next');
    await check('pasul 2');
    await page.fill('#p-titlu', 'Site web');
    await page.click('#sec-2 .btn-next');
    await page.selectOption('#pl-tva', 'da');
    await check('pasul 3');
    await page.fill('#pl-valoare', '2500');
    await page.click('#sec-3 .btn-next');
    await check('pasul 4');
    await page.click('.btn-generate');
    await check('contractul');
    await context.close();
  });
}
